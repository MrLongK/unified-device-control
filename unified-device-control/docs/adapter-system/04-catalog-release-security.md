# 04 · GitHub 资源与安全更新（签名目录更新）

> 模块：`electron/main/adapter-platform/catalog-release.ts`；测试：`tests/adapter-catalog-release.test.ts`（26 项）。**本轮未接入真实 GitHub 远端目录**（默认 `not-configured`；真实网络更新未验，见 §6）。

## 1. 与旧资源更新链路的关系

- 旧链路（`electron/main/resources/*`、`updates/updater.ts`、`adapter-registry/*`）：声明式适配器 manifest 导入/授权/更新 + 主程序安装包更新 + 资源索引/缓存；**保持不变**（sha256/size、白名单、显式确认、TOFU 无签名）。
- 新链路（本模块）：**签名目录更新**——面向 `resources/adapter-catalog` 资料库的独立更新通道；用 Ed25519 验签 + sha256/size + 版本/兼容检查 + apply/rollback + JSONL 审计。**只接受数据（Zod 校验后的 catalog JSON）；任何远程代码/可执行字段都被拒绝**（`catalogReleaseManifestSchema` strict；测试断言含 `executable` 字段的清单被共享 schema 拒绝）。

## 2. 发布格式与密钥

- 发布清单位于 `releaseUrl`（示例：`https://raw.githubusercontent.com/MrLongK/unified-device-control/main/release/catalog/release.json`；同目录下 bundle 约定文件名 `catalog.bundle.json`）。
- `CatalogReleaseManifest`：`{ schemaVersion:1, catalogVersion: semver, publishedAt, notes, minAppVersion: semver, bundle:{ sha256, size≤8MB }, signature:{ algorithm:'ed25519', keyId, value(base64) } }`（strict）。
- **签名对象**：去掉 `signature` 字段后的清单，递归按键排序、数组保序、无空白的规范 JSON（`canonicalizeCatalogReleaseManifest`）；`value = base64(Ed25519.sign(null, canonicalBytes))`（`signCatalogReleaseManifest` 供离线发布工具/测试使用，私钥不入库/不进应用）。
- **信任锚**：应用内置/配置信任公钥列表 `TrustedKey[]{ keyId, publicKeyPem }`（`--catalog-trusted-keys=<JSON或文件>` 或 `KMHUB_CATALOG_TRUSTED_KEYS`；缺省空 → 任何远端清单验签失败即 `invalid-signature`，等同不接受远程更新）。验签：按 `keyId` 找公钥 → `crypto.verify`；未知 keyId/坏 PEM/坏 base64/坏签名一律 false 不抛错。轮换可用多 keyId 并存，移除旧公钥即拒绝旧清单（文档约定，无在线轮换机制）。
- **bundle**：`catalog.bundle.json` 文本 = `JSON.stringify(CatalogBundle)`；`sha256`/size 按 UTF-8 字节。发布前用 `createReleaseBundle(catalog)` 计算。

## 3. 更新流程

| 步骤 | 行为 |
| --- | --- |
| `status()` | 不联网；`releaseUrl` 空 → `not-configured`（signature `not-checked`）；否则返回上次记录（`lastCheck`）或 `up-to-date` |
| `check()` | 拉清单 → JSON/schema → 验签 → `minAppVersion > appVersion`（`incompatible`，不抓 bundle）→ 抓 `catalog.bundle.json` → size/sha256 → `catalogBundleSchema` → `catalogVersion === manifest.catalogVersion` → 比较版本（相等/更旧 `up-to-date`；更新 `available`，带 availableVersion/notes）。失败状态：`offline`/`error`/`invalid-signature`/`invalid-bundle`/`incompatible`；**失败不抛错、不写 bundles/current**，仅更新 `lastCheck` |
| `apply()` | 重新执行完整校验（含二次核对 sha256/大小，防 TOCTOU）；仅 `available` 才写 `<stateDir>/bundles/<version>.json`（tmp+rename 原子写）并更新 state（`previous ← 旧 current`，`current ← 新`；首次 apply 把内置 catalog 物化为 previous 支持回滚）；审计 `apply ok=true`。失败/up-to-date 不改 state |
| `rollback()` | 无 previous → `error`（“没有可回滚的上一版本”）；有 previous → 校验其文件存在且 sha256 匹配 → 交换 current/previous 并写 state；校验失败不改 state；审计 `rollback` |
| `loadActiveCatalog()` | 有 current：读文件、校验 sha256、`catalogBundleSchema`、`catalogVersion === current.version`；任一失败回退内置 `bundledCatalog`（不阻断启动） |

- **状态文件**：`userData/adapter-catalog/state.json`（`schemaVersion:1, current?{version,sha256,file,appliedAt}, previous?, lastCheck?`；`file` 为相对 stateDir 的路径）；损坏/缺字段回退空状态。
- **审计日志**：`userData/adapter-catalog/audit.jsonl`（或 `options.auditLogPath`）；每条 `{ at, action:'check'|'apply'|'rollback'|'verify-failed'|'bundle-rejected', ok, state, version?, sha256?, signature?, message }`；`appendFileSync` 自动建目录；写失败不中断业务；测试逐行 `JSON.parse` 校验。
- **失败/攻击面**：篡改清单签名 → `invalid-signature`；篡改 bundle → `invalid-bundle`（sha256/大小/JSON/schema/版本任一不符）；未知 keyId/错公钥 → 拒绝；不兼容版本 → `incompatible`；不可达 → `offline`；**任何失败均不写入 current/不改变生效目录**。

## 4. 威胁模型与边界

| 威胁 | 现有缓解 | 残余风险 |
| --- | --- | --- |
| 仓库/账号被篡改（同时改索引+文件） | Ed25519 签名（私钥不在仓库/应用）；清单严格 schema；bundle 绑定清单 sha256+size | 私钥管理、公钥分发/轮换需运维流程；本轮无真实私钥、未接入真实远端 |
| 供应链/恶意资料 | 资料库只是数据（Zod 校验）；不执行任何远程代码；可执行适配器不开放；未知字段（executable 等）被拒绝 | 数据本身可能误导展示（等级/evidenceIds 由发布者填写；客户端不强制上限，读取时信任已验签目录） |
| 降级/重放 | 版本比较（仅接受更高版本为 available；同/旧为 up-to-date）；apply 只保留 current/previous | 无时间戳/nonce 防重放（重放旧签名清单仅显示 up-to-date，不会降级） |
| 本地状态损坏 | 原子写、损坏回退空状态、hash 校验失败回退 bundled | 并发写无文件锁（单进程假设） |
| 网络劫持/中间人 | 仅 https + 白名单主机（fetch redirect:'error'、超时 8s、≤2MB）；验签失败拒绝 | CLI 复用 `createHttpFetch` 但模块本身不限 URL scheme；**集成时`--catalog-release-url`/`KMHUB_CATALOG_RELEASE_URL` 必须为 https 白名单地址（建议写入 §7 运维约束）** |
| 可执行代码 | 明确不支持：旧 manifest 仅 JSON + 内置 driver 白名单；新目录拒绝未知字段/可执行字段 | 未来若开放可执行适配器，需独立安全设计：离线私钥签名 + 静态扫描/人工审查 + 独立进程沙箱 + 细粒度权限（VID/PID/能力/读写）+ 用户确认 + 回滚；**在此之前不实现“签名即可执行”** |

**为何不开放可执行适配器（如实）**：任务书要求“可执行代码必须经过签名验证和安全检查”，当前项目没有证书/插件沙箱/代码审查流水线；仅加签名不等于安全。因此本轮将“GitHub 资源”限定为**数据/声明式 manifest**，所有协议实现随应用内置（Timeline: 旧 adapter-registry 白名单 + 新 DeviceAdapter 内置）；可执行适配器列为**未实现/明确不开放**，需独立立项。

## 5. 配置与运维

- `--catalog-release-url=<https release.json>` 或环境变量 `KMHUB_CATALOG_RELEASE_URL`；
- `--catalog-trusted-keys=<JSON 字符串或 JSON 文件路径>` 或 `KMHUB_CATALOG_TRUSTED_KEYS`（`[{"keyId":"...","publicKeyPem":"-----BEGIN PUBLIC KEY-----..."}]`）；
- 缺省：`not-configured`（不联网、不尝试更新；UI「资源更新（签名校验）」显示该状态）；
- 发布步骤（建议，尚未执行真实发布）：离线生成 keypair → 发布公钥到应用配置/信任锚 → 生成 catalog.bundle.json + release.json（`createReleaseBundle` + `signCatalogReleaseManifest`）→ 提交 GitHub raw 路径 → 客户端 check/apply。

## 6. 测试与未验证

- `tests/adapter-catalog-release.test.ts` **26/26 通过**（临时 `mkdtemp` stateDir、Ed25519 动态 keypair、假 fetch）：canonicalize 稳定/签名 roundtrip/各类篡改；bundle 计算；executable 未知字段拒绝；not-configured（status/check/apply）；status 不联网；available 全字段+审计；同/旧版本 up-to-date；不兼容不抓 bundle；fetch 抛错/503/404/空 body offline；非法 JSON/未知字段/缺签名 error；篡改清单 invalid-signature（apply 不改 state、loadActiveCatalog 旧版）；未知 keyId/错公钥/空信任列表；bundle sha256 篡改/大小不符/非 JSON/版本不一致；bundle 抓取失败 offline；check→apply 全流程（current/previous/文件/审计/status/无临时文件）；直接 apply 与二次 apply；rollback 回 bundled/回上一版本/无 previous error/previous 删除或篡改 error；loadActiveCatalog 文件删除/破坏/版本不符回退 bundled；state.json 损坏回退空状态并可重新更新；自定义 auditLogPath；JSONL 逐行解析与字段齐全。
- **未验证**：真实 GitHub 远端清单/下载/验签闭环（无真实发布密钥与远端文件；全部用假 fetch 验证）；真实网络断网/超时；多 keyId 轮换实操；并发写；应用内 UI 的 check/apply/rollback 交互仅验证到状态显示（`--adapter-lab-ui-smoke` 断言状态：`状态：` 出现、not-configured；未点真实远端更新）。
