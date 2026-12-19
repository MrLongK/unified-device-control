# 声明式适配器：manifest、授权与安全边界（ADAPTERS）

> 日期：2026-12-20 · 模块：`electron/main/adapter-registry/{constants,import,authorization}.ts` 与资源中心 `resources/manifest.ts` / `resources/client.ts` / `resources/hub.ts`。**第一批（模块+测试+文档）与第二批接线（IPC/主进程/设置页）均已完成；联调与冒烟见 §11。**
> 一句话：**适配器 = 纯 JSON 声明 + 内置驱动白名单 + 用户授权登记；不执行第三方代码，授权≠写入许可。**

## 1. 目标与边界

| 目标 | 本批做法 |
| --- | --- |
| 扩展设备识别/展示 | 导入声明式 manifest（id/品牌/版本/适用型号/声明能力/请求权限），引用随应用构建的内置 driver |
| 用户确认后长期授权 | 首次导入必须确认；授权持久化（id+version+规范化哈希+权限）；哈希/版本/权限变化需重新确认；可撤销 |
| 诚实、最小权限 | 未授权/已撤销/已变化 manifest **绝不生效**；授权只登记意图；**写入门禁仍由本地证据与已验证能力决定** |
| 安全 | 不接受可执行代码/脚本/原生模块；未知字段拒绝；大小/数量/长度上限；请求权限超出范围拒绝；不得声明 verified |
| 不做的 | 网页 Hub 分析自动生成适配器（§8.4）**暂缓**；第三方代码执行/沙箱**不做**；不改写现有设备写入门禁；不在本批接线 IPC/UI |

## 2. Manifest 格式（v1，纯 JSON，≤64KB，未知字段拒绝）

必填/可选字段（`electron/main/adapter-registry/import.ts` 的 `adapterManifestSchema`，Zod strict）：

| 字段 | 约束 | 说明 |
| --- | --- | --- |
| `schemaVersion` | 必须 `1` | 版本兼容；其他值拒绝 |
| `id` | `^[a-z0-9][a-z0-9._-]{2,63}$` | 适配器唯一标识（小写） |
| `name` / `brand` | 1–64 / 1–40 字符 | 展示名/品牌 |
| `version` | `x.y.z`（semver 数值） | 与资源索引条目、授权记录比较 |
| `description` | ≤200 字符 | 展示 |
| `sourceUrl`（可选） | https URL（无凭据；仅展示，不会被访问） | 来源说明；缺失时预览给出提示 |
| `driver` | `{kind:'builtin', id: <内置白名单>}` | 只允许内置 driver（见 §5）；不接受外部驱动/路径 |
| `models[]` | 1–8 项；`modelId`（小写格式）、`displayName`、`vendorId`、`productId`；modelId 不重复 | 适用设备型号（VID/PID 合法 0–65535） |
| `declaredCapabilities[]` | 0–8 项；`id`（小写格式）、`label`、`access` 为 `read-only` 或 `read-write`；id 不重复 | **仅用于展示与意图声明，不授予能力**；不得声明 verified |
| `requestedPermissions[]` | 1–4 个，取值仅 `identity` / `display` / `read` / `write`；不重复 | 权限意图；`write` 仍需本地门禁 |

**不允许的内容**：

- 任意位置的 `verified` 键（顶层/模型/能力/任意嵌套）→ 直接拒绝 `VERIFIED_CLAIM`（能力验证状态只由本地证据决定）；
- 未知字段 → `SCHEMA`；
- 非内置 driver、`kind!=='builtin'`、driver 附带额外字段 → `SCHEMA`；
- 非法权限/重复权限/空权限、非法能力`access`、非法 modelId、非法版本、http/带凭据 sourceUrl → `SCHEMA`；
- 空文件/非法 JSON → `INVALID_JSON`；>64KB → `TOO_LARGE`；
- 若提供 `sourceSha256`（来自资源索引 `sha256` 或下载内容）：必须等于原始文本 UTF-8 字节的 sha256，否则 `SOURCE_SHA_MISMATCH`。

示例（`resources/examples/adapter-manifest.example.json`，**模板，非可安装适配器**）：

```json
{
  "schemaVersion": 1,
  "id": "atk.example-adapter",
  "name": "ATK Example Adapter",
  "brand": "ATK",
  "version": "1.0.0",
  "description": "声明式适配器 manifest 示例（模板，非可安装适配器；仅用于演示字段与校验规则）",
  "sourceUrl": "https://github.com/MrLongK/unified-device-control",
  "driver": { "kind": "builtin", "id": "atk.rs7-rgb.keyboard" },
  "models": [
    { "modelId": "atk.aero-rs7-rgb", "displayName": "ATK RS7 RGB", "vendorId": 14139, "productId": 4164 }
  ],
  "declaredCapabilities": [
    { "id": "keyboard.polling_rate", "label": "回报率", "access": "read-write" }
  ],
  "requestedPermissions": ["identity", "display", "write"]
}
```

**两种哈希（`importAdapterManifest` 预览返回）**：

- `contentSha256` = sha256(原始文本 UTF-8 字节)：与资源索引/下载内容一致性校验（`sourceSha256`）；文件格式/空白变化会改变它；
- `manifestSha256` = sha256(规范化 JSON：对象键排序、无多余空白、数组保序)：授权绑定；语义内容变化才变（键顺序/空白不影响），用于 `evaluateManifest` 判断授权是否仍匹配。

**预览警告**（`preview.warnings`，仅提示，不影响校验通过）：

- 请求 `write` 权限 → 附“写入仍受本地证据与已验证能力门禁约束：授权适配器不等于获得写入许可”；
- 声明了 `read-write` 能力但未请求 `write` → 提示“写入不会开放”；
- 缺 `sourceUrl` → 提示未提供来源链接。

## 3. 授权状态机（`AdapterAuthorizationStore` + `evaluateManifest`）

### 3.1 状态与评估

```text
evaluateManifest(manifest, record):
  manifest 不合 schema                    → 'invalid'
  无 record（首次导入）                     → 'needs-confirmation'
  record.status === 'revoked'（或含 revokedAt） → 'revoked'
  record 与 manifest 的 id / version / manifestSha256 / 权限集合不一致 → 'needs-confirmation'
  全部一致且 status='authorized'           → 'authorized'
```

- **未 authorized 的 manifest 绝不生效**：`effectiveManifests()` 仅返回 `evaluate() === 'authorized'` 的记录；撤销后的记录保留为 `revoked`（审计），不再出现在生效列表。
- 变化触发重新确认：`version`、`manifestSha256`（任何语义字段变化：名称/描述/型号/声明能力/驱动/权限/来源）、权限集合任一变化。重新启用必须显式 `authorize(id, manifest)`。
- 撤销后不会自动恢复；重新授权需再次确认当前 manifest（新哈希/权限）。

### 3.2 操作与错误

| 操作 | 行为 | 错误码 |
| --- | --- | --- |
| `authorize(id, manifest)` | 校验 schema 与 `manifest.id === id`；写入/覆盖记录：`adapterId, version, manifestSha256, permissions（排序去重）, status:'authorized', authorizedAt, manifest 快照`；持久化 | `INVALID_MANIFEST`（schema 不符/含 verified）、`ID_MISMATCH`、`IO` |
| `revoke(id)` | 记录保留并置 `status:'revoked'`、`revokedAt`；立即不生效 | `NOT_FOUND`、`IO` |
| `evaluate(manifest)` / `isAuthorized(manifest)` / `effectiveManifests()` / `getRecord(id)` / `listRecords()` / `snapshot()` | 只读查询；`snapshot()`/记录返回克隆 | — |

### 3.3 持久化

- 文件：`<userData>/adapter-authorizations.json`（`AdapterAuthorizationStore(dir)` 注入目录；单测用临时目录，不写真实 %APPDATA%）。
- 内容：`{ schemaVersion:1, updatedAt, records: { "<adapterId>": { adapterId, version, manifestSha256, permissions[], status, authorizedAt, revokedAt?, manifest } } }`。
- 原子写（临时文件 + rename）；损坏/不可读 → 改名为 `.corrupt-<ts>` 后回退空状态（不阻断启动）。
- **载入时逐条复核**：manifest 通过 schema、`adapterId/version` 与 manifest 一致、`permissions` 与 `manifest.requestedPermissions` 相同、`manifestSha256` 与规范化哈希一致；任一不符即丢弃该条（防止手改文件绕过确认）。
- 多版本：当前按 `adapterId` 单条记录（同 id 的授权记录以最新 authorize 为准；如需多版本并存需扩展）。

## 4. 导入→确认→启用→撤销流程（接线后的产品流程）

```text
1) 用户选择 manifest（文件对话框，≤64KB）或从资源索引选择条目
        │  （从资源索引时：downloadAdapter → cache；读取缓存内容 + sourceSha256=entry.sha256）
        ▼
2) 主进程校验：importAdapterManifest(text, {sourceSha256?})
        │  失败 → 明确错误（TOO_LARGE/INVALID_JSON/SCHEMA/VERIFIED_CLAIM/SOURCE_SHA_MISMATCH），不保存
        ▼
3) 预览（不入库、不启用）：来源/作者、适用设备、声明能力、权限、警告、哈希
        │  同时 evaluateManifest(manifest, 现有 record) 得出：首次 needs-confirmation / 已变化 needs-confirmation / 已撤销 revoked / 已授权 authorized
        ▼
4) 用户点击“确认授权” → 主进程 authorize(id, manifest)（Renderer 只传 id/hash，不信任 Renderer 传入的权限）
        ▼
5) 生效：effectiveManifests() 仅供识别/展示/读取意图登记；真实读取/写入仍走既有适配器与门禁
        ▼
6) 后续更新：资源中心 checkAdapterUpdates → applyAdapterUpdate（权限无变化可自动；变化 → requires-confirmation）
        │  适配器授权记录需按新 manifest 哈希更新：重新 authorize（用户确认后）
        ▼
7) 撤销：revoke(id) → 立即不生效；记录保留审计
```

**关键约束（必须保留）**：

- **授权 ≠ 写入许可**：`requestedPermissions:['write']` 或 `declaredCapabilities[].access='read-write'` 都**不会**打开设备写入；写入仍由 `identity/evidence.ts`（证据状态）、`profile/capabilities.ts`（已验证能力注册表）、`control/keyboard-control.ts`（仅已验证型号+能力）决定；
- 适配器 manifest 不参与协议执行；驱动执行器只来自内置 `electron/main/adapters/atk/*`；
- 第三方 manifest 只能登记“识别/展示/意图”；若内置驱动未验证某能力，界面不得显示可操作控件、不得写入；
- 不因网页解析成功而信任（网页 Hub 分析生成适配器暂缓）；
- 导入/确认前不落库、不生效；撤销立即生效；哈希/权限/版本变化必须重新确认。

## 5. 内置 driver 白名单（`constants.ts` 的 `BUILTIN_DRIVER_IDS`）

| driver id | 含义 | 现状（2026-12-20） |
| --- | --- | --- |
| `atk.rs7-rgb.keyboard` | ATK RS7 RGB 键盘（32B HID 报告协议） | 仅 `keyboard.polling_rate` 经真实设备 E3/E4 验证；灯光只读；其它能力未验证 |
| `atk.compx.mouse-8k-dongle` | ATK 烈空 Z1 / ATK Mouse 8K Dongle（COMPX Report 8） | 协议/适配器代码 + fake 测试已有；真实鼠标离线，**E3/E4 未完成**；`mouse.polling_rate` `verified=false`，写入不可用 |

- 导入 manifest 只能引用以上 id；新增 driver 必须由内置代码实现并随应用发布（代码审查 + 单测），manifest 不能自带实现。
- 权限词汇 `ADAPTER_PERMISSIONS = ['identity','display','read','write']`；`ADAPTER_PERMISSION_LABELS` 为 UI 短标签（识别设备/展示信息/读取参数/写入参数）。
- `WRITE_PERMISSION_NOTE` 为写入权限的唯一提示文案（预览警告与 UI tooltip 复用）。

## 6. 安全分析（要点）

| 威胁 | 缓解 |
| --- | --- |
| 恶意 manifest 执行代码 | 只解析 JSON；无 `eval`/`require`/`import`/动态加载/脚本字段；未知字段拒绝；driver 白名单 |
| 伪造“已验证”骗取写入 | `verified` 任意位置直接拒绝 `VERIFIED_CLAIM`；写入不看 manifest 能力声明，只看本地证据/已验证能力 |
| 权限提升/静默扩权 | 权限集合 4 种白名单内；权限/哈希/版本变化 → `needs-confirmation`，不自动启用；下载不等于授权 |
| 手改授权文件 | 载入时复核 manifest schema、id/version、权限集合、规范化哈希，不符丢弃；记录含 manifest 快照；文件原子写 |
| 撤销后仍生效 | `effectiveManifests` 每次复核评估；撤销记录 `status:'revoked'` 固定不进结果；重新启用需显式 authorize |
| 超大/畸形文件 DoS | ≤64KB；字段长度/数量上限；JSON 解析失败即拒；预览不含外部请求 |
| 来源不可信/TOFU | 索引与 manifest 同源无签名：必须用户确认 + 权限清单展示；不自动启用；写入仍需本地门禁；Ed25519 签名列为 P2 |
| 未授权 manifest 生效 | 无任何“默认启用”路径；导入仅返回预览；授权存储是唯一切换点 |
| 路径/URL 注入 | manifest 不含文件路径/URL 下载；`sourceUrl` 仅展示且必须 https；资源索引路径/URL 单独校验 |

## 7. 与现有门禁的关系（重要）

```text
适配器授权（本模块）          设备真实写入（既有模块）
  识别 / 展示 / 意图登记   ≠   evidence.status === 'verified'（identity/evidence.ts）
                              + 已验证能力注册表（profile/capabilities.ts）
                              + KeyboardControlService：仅白名单型号 + 已验证能力 + 回读 + 失败恢复
```

- 当前真实可写能力：仅 `atk.aero-rs7-rgb` 的 `keyboard.polling_rate`（见 `docs/COMPATIBILITY.md`、`docs/s6-evidence/keyboard-hid-lighting-protocol.md` §7）。
- 本批**未修改** `evidence.ts` / `capabilities.ts` / `keyboard-control.ts` / `identity/rules.ts`；导入 adapters 只存于 `adapter-registry` 与 `resources`，不影响现有设备识别/写入路径，直到接线方选择消费 `effectiveManifests()`。
- 接线时建议收敛项（PLAN §6.4，后续）：把型号/能力/证据三处硬编码登记收敛到“内置适配器 + 证据注册表”，避免 manifest 与硬编码名单矛盾；本次不做。

## 8. 测试结果（2026-12-20，实际运行）

命令与资源中心相同（`node "$PNPM" exec vitest run tests/adapter-import.test.ts tests/adapter-authorization.test.ts` 等；全部 7 个新测试文件 60 项通过，见 `docs/RESOURCES-UPDATES.md` §6）。

- `tests/adapter-import.test.ts`（7 项）：合法 manifest + 哈希 + 写入提示；规范化/内容哈希；verified 顶层/嵌套/能力拒绝；未知字段/非内置 driver/权限/能力/型号/版本/sourceUrl 拒绝；超大/空/非法 JSON；sourceSha256 一致/不一致；警告；validateAdapterManifestObject。
- `tests/adapter-authorization.test.ts`（8 项）：首次/授权/生效列表；哈希/权限/版本/名称/能力变化→needs-confirmation；撤销/重新授权；id 不匹配/非法 manifest/未知 id；evaluateManifest 纯函数；持久化重载；损坏回退；篡改记录丢弃（修改 manifest 或 permissions 均丢）；snapshot 克隆。
- `tests/resource-index-file.test.ts`（2 项）：仓库索引合法、示例 manifest 通过导入校验且索引 adapters 为空。

门禁：`eslint` 新模块与测试 0 error；`tsc --noEmit` 全工程通过（TC_EXIT=0）。未运行 build/打包（按任务要求）。

## 9. 未验证项与风险

| 项 | 说明 |
| --- | --- |
| 真实 IPC/主进程/UI 接线 | **已做（第二批，见 §11）**：设置页「适配器」卡片 + 预览 Dialog + 真实 IPC；导入文件选择 dialog 已实现（smoke 注入路径，人工点选未验证） |
| 真实第三方 manifest | 未实测（仅示例模板 + 测试数据）；无真实外部适配器发布 |
| 索引–manifest 权限一致性 | **部分处理（第二批）**：`applyAdapterUpdate` 绑定前核对索引 `requiredPermissions` 与 manifest `requestedPermissions`，不一致则拒绝并回滚缓存；`checkAdapterUpdates` 仍按索引权限判变化；`confirm-import` 从文件导入时不与索引比对（发布流程仍需保证两者一致）。详见 §11.4 |
| 网页 Hub 分析生成适配器 | 暂缓（§8.4）；本批无网页抓取/代码生成/隔离执行 |
| 第三方可执行适配器/沙箱 | 不做；若未来需要独立安全设计（进程隔离/权限最小化/审计） |
| 适配器多版本并存 | 不支持（按 id 单条授权/缓存保留 previous 供回滚，不并存多版本） |
| 已安装适配器的启用消费 | `effectiveManifests()` 尚未被身份解析/能力面板消费；接线后需设计“已授权但能力未验证 → 只读/不显示写入” |
| Ed25519 签名 | 未实现（TOFU 缓解留 P2） |
| 自动更新启用的“自动”边界 | 模块要求显式调用 `applyAdapterUpdate` / `authorize`；自动检查/自动下载可接线，但**启用/授权变化必须用户确认**，不得自动 `authorize` |

## 10. 文件清单

- 模块：`electron/main/adapter-registry/constants.ts`、`import.ts`、`authorization.ts`（本批新增；未改 `electron/main/adapters/atk/*`、`identity/*`、`profile/*`、`control/*`）。
- 示例/索引：`resources/index.json`、`resources/examples/adapter-manifest.example.json`。
- 测试：`tests/adapter-import.test.ts`、`tests/adapter-authorization.test.ts`。
- 文档：`docs/ADAPTERS.md`（本文件）、`docs/RESOURCES-UPDATES.md`。

---

> 第二批（接线）落地、联调证据与剩余限制见 §11；完整 IPC 表/文件清单见 `docs/RESOURCES-UPDATES.md` §10。

## 11. 第二批：接线结果（2026-12-20，实际运行）

> 资源中心 / 更新 / 适配器授权已接入应用：主进程装配、契约/IPC/preload、设置页「适配器」卡片与预览 Dialog；真实联调与冒烟见 §11.3。详细 IPC 表与文件清单见 `docs/RESOURCES-UPDATES.md` §10。

### 11.1 接线落地

- **主进程**：`electron/main/index.ts` 的 `createRuntime` 装配 `AdapterAuthorizationStore(userData)` 与 `ResourceHubService`；导入文件选择 `dialog.showOpenDialog`（默认 documents、json 过滤、≤64KB 由服务校验）；启动 8s 后 + 每 6h 只读检查（`checkAll`），**不自动 authorize、不自动 apply 权限变化**。
- **IPC（Zod strict）**：`adapters:list`、`adapters:preview-import`、`adapters:confirm-import`（仅 `{adapterId, manifestSha256}`）、`adapters:revoke`、`adapters:check-updates`、`adapters:apply-update`（`{adapterId, version, sha256, confirmPermissions?}`）；状态变化 `events:resources-changed`。preload 暴露 `window.deviceAPI.resourceHub`。
- **编排（`resources/hub.ts`）**：
  - `previewImport`：对话框 → 读文件 → `importAdapterManifest`（≤64KB、schema、verified 拒绝、driver 白名单等）→ 返回预览（名称/品牌/版本/来源/型号/能力/权限/警告/内容指纹）；**不写授权、不写缓存**；预览按 `manifestSha256` 暂存主进程（一次性）。
  - `confirmImport`：仅凭 id+预览哈希核对暂存文本并**重新导入校验**，通过后 `authorize` + 把 manifest 写入缓存（作为更新回滚基线）；哈希/标识不一致或预览过期均拒绝。
  - `revokeAdapter`：撤销（记录保留 revoked）；立即不生效。
  - `applyAdapterUpdate`：重新拉取索引并要求条目 id+version+sha256 匹配；未授权/已撤销 → `unauthorized`；权限变化未确认 → `requires-confirmation`（不下载/不改缓存/不改授权）；通过后下载校验 → 绑定前核对“索引 `requiredPermissions` = manifest `requestedPermissions`” → 一致才 `authorize` 新版本；**绑定失败自动回滚缓存**（缓存版本=授权版本）并保留待更新提示。
- **设置页（`src/renderer/src/pages/settings.tsx` → `components/app/adapter-panel.tsx`）**：
  - 卡片标题「适配器」，说明「声明式适配器；授权不等于写入许可」；右上「检查更新」「导入适配器」。
  - 空状态「暂无适配器」；列表行：名称、版本、状态徽标（已授权/已撤销）、权限短标签（识别/展示/读取/写入；写入带 tooltip “写入仍受设备验证约束：授权适配器不等于获得写入许可”）、来源主机、「撤销」按钮（仅已授权）。
  - 待更新行：「可更新/需确认更新：{名称} {版本}」；权限变化显示“新增权限：… / 移除权限：…”与“权限有变化：确认后生效；不确认则保持当前版本”；按钮「更新」/「确认更新」（后者带 `confirmPermissions:true`）。
  - 预览 Dialog：「导入适配器」+ 状态提示（首次导入 / 已撤销，确认后重新启用 / 已授权，内容未变化 / 内容有变化，需重新确认）+ 名称·品牌·版本、来源、适用型号、声明能力（可写/只读）、请求权限、内容指纹（完整 `manifestSha256`）、警告（写入说明）；按钮「取消」/「确认并启用」。
  - 文案集中在 `adapter-panel.tsx`（中文硬编码，与现有设置页一致），待 exec-devices 第二批 i18n 接字典。

### 11.2 安全边界在调用链中的落点

| 约束 | 落点 |
| --- | --- |
| 未授权不生效 | 无记录/已撤销/哈希/权限/版本变化 → 列表显示未授权或需确认；`effectiveManifests()` 仅返回 authorized 且复核通过者；`apply` 未授权直接拒绝 |
| 授权 ≠ 写入许可 | `authorize` 只写记录；写入仍由 `identity/evidence` + 已验证能力注册表 + `KeyboardControlService` 决定；本批未改这些门禁与设备写入路径 |
| 不执行第三方代码 | manifest 仅 JSON；driver 必须内置白名单；无 eval/require/动态加载 |
| 权限/哈希变化需确认 | 导入预览提示状态；更新需确认（`requires-confirmation`）；索引权限与 manifest 不一致拒绝并回滚 |
| 撤销立即生效 | `revoke` 后 `effectiveManifests()` 为空；列表可恢复需重新导入+确认 |
| 持久化与防手改 | `adapter-authorizations.json` 原子写、损坏回退、载入逐条复核（篡改 manifest/permissions 丢弃）；smoke 以全新存储实例 + 新进程验证 |
| 不信任 Renderer | `confirm` 只传 id+hash，主进程重读暂存文本重新校验；`apply` 只传 id/version/sha，主进程重新拉索引并核对权限一致性 |

### 11.3 真实联调证据（2026-12-20 02:2x，实际运行；完整记录见 `docs/RESOURCES-UPDATES.md` §10.3）

- **UI 冒烟**（`electron . --resources-ui-smoke`，临时 userData、真实渲染进程 + 真实 IPC + 注入示例 manifest 文件选择）：**14/14 检查通过、`consoleErrors=[]`**。与适配器相关：
  - 初始“暂无适配器”；点「导入适配器」→ 预览 Dialog 显示“ATK Example Adapter · ATK · 1.0.0 / ATK RS7 RGB / 回报率 / 写入 / 首次导入 / 内容指纹”；确认前 IPC list=[]、全新实例 records=[]/effective=[]；
  - 点「确认并启用」→ 列表“已授权”、IPC=1 authorized、全新实例 records=1 authorized/effective=1/权限 `[display,identity,write]`/版本 1.0.0、页面出现“来源：github.co…”与短标签“展示/识别/写入”；
  - 点「撤销」→ 列表“已撤销”、全新实例 revoked/effective=0；
  - 再次导入 → 预览提示“已撤销，确认后重新启用”→ 确认后恢复 authorized。
- **重启持久化**（`--resources-smoke-verify --data-dir=<同一目录>`，新进程）：磁盘记录 authorized、effective 含 `atk.example-adapter`、IPC list 同、设置页渲染“ATK Example Adapter 1.0.0 已授权 …”；`ok=true`。
- **示例文件**：用仓库 `resources/examples/adapter-manifest.example.json`（模板，id=`atk.example-adapter`，不匹配任何真实设备；仅授权/展示，不打开写入）。
- **单元测试**：`tests/adapter-import.test.ts` 7 项、`tests/adapter-authorization.test.ts` 8 项、`tests/resources-hub.test.ts` 9 项（含更新权限变化需确认、索引/ manifest 权限不一致回滚、未授权拒绝、回滚基线）；全量 39 文件 307 项通过；eslint 0 error、tsc exit 0、build 成功。
- **未改真实设备状态**：联调/冒烟全程未做设备写入（键盘保持 1000 Hz；鼠标离线）；未触碰真实 `%APPDATA%\KM Hub`（smoke 用 `--data-dir` 临时目录）。

### 11.4 第二批未验证 / 限制

| 项 | 说明 |
| --- | --- |
| 真实第三方 manifest | 仍未实测；仅示例模板与测试数据。真实发布适配器前需按流程提交 index 条目（id/version/sha256/size/path/requiredPermissions/models），并跑 `tests/resource-index-file.test.ts` |
| 真实适配器更新（远端） | 线上 index `adapters` 为空，未走远端；更新/权限变化/回滚/不一致拒绝/未授权拒绝由 `tests/resources-hub.test.ts` 以 fake fetch 全链路覆盖（真实 ResourceClient/Cache/Updater/AuthorizationStore/Hub） |
| 真实文件对话框 | smoke 注入示例路径（服务层读取/校验一致）；`dialog.showOpenDialog` 人工点选/取消未验证（取消由单测 picker 返回 null 覆盖） |
| 预览暂存生命周期 | 预览在主进程内存暂存（按 manifestSha256，一次性消费；成功确认后删除；取消/关闭不删除，进程退出清空；旧预览无自动过期——仅当哈希相同才会命中，风险低）；未做多窗口并发预览隔离 |
| 从文件导入 vs 索引 | 从任意文件导入的适配器可授权，但只有当索引存在相同 id+version+sha256 的条目时才参与更新/权限校验；否则不提示更新（`checkAdapterUpdates` 仅比较索引条目） |
| 权限一致性的边界 | `apply` 时核对索引权限=manifest 权限；`confirm-import` 从文件导入时不与索引比对（因可能离线/先于发布）；发布流程需保证两者一致 |
| UI 视觉与 i18n | 自动断言 + 截图（1440x900、非空）；我无法目视（模型无图像输入）；文案中文硬编码，待 i18n 第二批 |
| 更新确认强度 | 更新行“确认更新”点击即带 `confirmPermissions:true`（点击前已展示新增/移除权限及“确认后生效”说明）；未二次弹窗；导入有完整预览 Dialog |
| 打包 | 未重打安装包；打包版设置页卡片依赖远端 raw（可用性待打包后复验） |
| 其他 | 网页 Hub 分析生成适配器仍暂缓；Ed25519 签名未实现；多版本并存不支持；`effectiveManifests()` 仍未被身份/能力面板消费（后续“已授权但未验证 → 只读/不显示写入”接线需设计） |

## 12. 文件清单（第二批增量）

- 修改：`electron/shared/contracts.ts`、`electron/main/ipc.ts`、`electron/preload/index.ts`、`electron/main/index.ts`、`src/renderer/src/pages/settings.tsx`、`electron/main/resources/manifest.ts`、`electron/main/updates/updater.ts`。
- 新增：`electron/main/resources/hub.ts`、`src/renderer/src/components/app/resource-panel.tsx`、`src/renderer/src/components/app/adapter-panel.tsx`、`tests/resources-hub.test.ts`。
- 文档：`docs/ADAPTERS.md`（本文件）、`docs/RESOURCES-UPDATES.md`。

