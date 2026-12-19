# 资源中心与更新（RESOURCES-UPDATES）

> 日期：2026-12-20 · 模块：`electron/main/resources/*`、`electron/main/updates/*`、`resources/index.json`、`resources/examples/*`。**第一批（独立模块+测试+文档）已完成；第二批接线（IPC/主进程/设置页）已完成并真实联调，见 §10（§7 为接线设计参考）。**
> 依赖：仅 Node 内置模块 + 仓库现有 zod 4；模块不 import electron（fetch、时钟、路径均可注入），单测不触真实网络/真实 %APPDATA%。

## 1. 结论摘要

| 项 | 结果 |
| --- | --- |
| 资源索引 | `resources/manifest.ts`：zod strict schema（`schemaVersion:1`、`generatedAt`、`adapters[]`、`releases[]`、`resources[]` 可选）；未知字段拒绝；sha256 64hex；size 上限；相对路径（拒绝对路径/`..`/反斜杠/协议）；URL 仅 https + 白名单 `raw.githubusercontent.com` / `cdn.jsdelivr.net` |
| 本地缓存 | `resources/cache.ts`：`userData/resource-cache`（注入 baseDir）；`put` 先校验 size+sha256 再落盘；`get` 每次校验内容完整性；保留 current+previous（回滚指针）；损坏/缺文件回退 null；state.json 原子写、损坏改名 `.corrupt-*`；容量上限 64MB（超出按 LRU 丢弃 previous，始终保留 current） |
| 资源客户端 | `resources/client.ts`：`fetchIndex`（超时 8s、≤2MB、严格校验；成功缓存索引；失败/离线回退上次成功索引 cached+offline，不抛）；`checkAdapterUpdates`（版本比较+权限变化；离线用缓存索引）；`downloadAdapter`（下载→size+sha256→cache）；`applyAdapterUpdate`（未授权→unauthorized；权限变化未确认→requires-confirmation 不下载；无变化→更新并保留旧版回滚）；`rollbackAdapter`；状态记录 `client-state.json` |
| 主程序更新 | `updates/updater.ts`：`checkForUpdate` 自动检查（只读;可 offline/incompatible/error，不抛）；`downloadUpdate` **显式调用**（校验 size+sha256→`updatesDir/KM-Hub-Setup-<ver>.exe`；失败清理临时文件、保留旧记录）；`openInstaller` **显式调用**（校验路径在 updatesDir、文件存在、size+sha256 与记录一致后才调用注入 opener；不静默安装）；状态 `update-state.json` |
| 仓库侧清单 | `resources/index.json`（合法示例：`adapters:[]`、`releases:[]`、`resources[]` 1 条真实示例 manifest）+ `resources/examples/adapter-manifest.example.json` |
| 测试 | 第一批 7 文件 60 项；接线后新增 `tests/resources-hub.test.ts` 9 项 → **8 文件 69 项**；全量 39 文件 307 项（见 §6、§10.5） |
| 未验证 | 真实断网离线、真实适配器更新（线上 adapters 为空）、真实大安装包下载/打开、真实文件对话框人工操作、UI 目视、i18n、打包复验（详见 §8、§10.6）；TOFU 风险无法消除（见 §5） |

## 2. 仓库结构与发布流程

公开仓库 `MrLongK/unified-device-control` 的 `main` 分支：

```text
resources/
  index.json                          资源索引（唯一入口，客户端校验）
  examples/adapter-manifest.example.json  声明式 manifest 示例（模板，非可安装适配器）
  adapters/<adapter-id>/<version>.json   声明式适配器 manifest（发布时放入）
  release/latest.json                 主程序最新版本信息（发布时放入）
  <其他文件>                            resources[] 可引用（例如资料；≤2MB/项）
```

**发布流程（建议）**：

1. 生成/更新要发布的文件（适配器 manifest、`release/latest.json`、资源文件）。
2. 计算每个文件 `sha256`（64 位小写 hex，按文件原始字节）与字节数 `size`。
3. 更新 `resources/index.json`：
   - `adapters[]`：`id`（3–64 小写字母数字 . _ -）、`name`、`brand`、`version`（x.y.z）、`description`（≤200）、`sha256`、`size`（≤64KB）、`path`（必须 `adapters/` 开头）、`models[]`（1–8 个；`modelId`/`displayName`/`vendorId`/`productId`）、`requiredPermissions?`（`identity|display|read|write`）。
   - `releases[]`：`channel`（stable/beta）、`platform`（win32-x64）、`version`、`url`（https + 白名单主机；指向安装包）、`sha256`、`size`（≤512MB）、`notes`（≤4000）、`minAppVersion`。
   - `resources[]`（可选）：`id`、`version`、`path`、`sha256`、`size`（≤2MB）、`description?`。
   - `generatedAt`：ISO 8601 UTC（`YYYY-MM-DDTHH:mm:ss(.sss)Z`）；同一 `id` 的 adapter、同一 `channel/platform` 的 release、同一 `id` 的 resource 不允许重复。
4. 提交并推送 `main`；客户端以默认 `https://raw.githubusercontent.com/MrLongK/unified-device-control/main/resources/index.json` 读取（`baseUrl + indexPath`；备源可用 `https://cdn.jsdelivr.net/gh/MrLongK/unified-device-control@main/`）。
5. **不发布**适配器可执行代码（manifest 仅声明）；不发布用户数据/配置/日志/截图（沿用公开仓库边界）。

示例索引（当前仓库状态，见 `resources/index.json`）：

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-20T01:20:00.000Z",
  "adapters": [],
  "releases": [],
  "resources": [
    {
      "id": "adapter-manifest-example",
      "version": "1.0.0",
      "path": "resources/examples/adapter-manifest.example.json",
      "sha256": "<实际 sha256>",
      "size": 754,
      "description": "声明式适配器 manifest 示例（模板，非可安装适配器）"
    }
  ]
}
```

说明：`adapters` 与 `releases` 目前为空——**不发布任何可安装适配器或安装包**，避免客户端提示虚假更新；示例 manifest 只列在 `resources[]` 且不匹配任何已安装适配器 id（`atk.example-adapter`），因此 `checkAdapterUpdates` 不会提示它。新增适配器/安装包时按上面流程补条目并填真实哈希；`tests/resource-index-file.test.ts` 会校验索引合法性、以及 `resources[]` 条目的 sha256/size 与实际文件一致。

## 3. 数据格式与存储

### 3.1 缓存布局（主进程传 `app.getPath('userData')/resource-cache` 作为 baseDir）

```text
<baseDir>/state.json                        缓存元数据（原子写；损坏改名 .corrupt-*）
<baseDir>/files/<id>/<version>-<sha12>.bin  内容文件（sha12 = sha256 前 12 位）
```

- `state.json`：`{ schemaVersion:1, maxBytes, updatedAt, entries:{ "<id>": { id, current:{version,sha256,size,file,savedAt}, previous?, lastAccessAt } } }`。
- `previous` 仅保留最近一个旧版本；更新成功时旧 current 变为 previous，更早 previous 文件被删除。
- 回滚 `rollback(id)`：先校验 previous 文件 size+sha256，再把 previous 与 current 互换；previous 损坏/缺失 → 失败且不改 current。
- 容量：`maxBytes` 默认 64MB（构造器下限 1024B，便于测试传小值）；超出时按 `lastAccessAt` 从旧到新丢弃 previous（删文件），**永不删除 current**；若仅 current 已超限，保持可用（可能暂时超过上限，返回 `snapshot().totalBytes` 供诊断）。
- 单文件上限默认 2MB（`maxEntryBytes`，适配器 manifest 自身 ≤64KB 由索引校验保证）。

### 3.2 客户端状态（`<stateDir>/client-state.json`、`<stateDir>/index-cache.json`，stateDir 默认 = cache.baseDir，主进程可传 userData 根）

- `client-state.json`：`lastIndexCheckAt/lastIndexOk/lastIndexOffline/lastIndexSha256/lastIndexError`、`lastAdapterCheckAt`、`lastAdapterUpdates[]`、`lastApplied[]`、`lastRollbacks[]`（各保留最近 30 条）。损坏时改名 `.corrupt-*` 后回退空状态。
- `index-cache.json`：`{schemaVersion:1, sha256, fetchedAt, raw}`（原始索引文本）；载入时校验 raw 的 sha256，不符视为无缓存；用于离线回退与离线更新检查。
- `update-state.json`（`updatesDir/update-state.json`，主进程传 `app.getPath('userData')/updates`）：`lastCheckedAt/lastCheckStatus/lastAvailable/downloaded{version,path,sha256,size,downloadedAt}/lastOpenedAt/versions[]/lastError`；损坏时回退空状态。

### 3.3 资源客户端行为细节

| 方法 | 行为 |
| --- | --- |
| `fetchIndex()` | URL = `baseUrl + indexPath`（默认 raw 主源）；路径必须安全相对路径且最终 URL 过白名单；读取 ≤2MB、超时 8s；严格 schema 校验；成功写 `index-cache.json` 并记录状态；**任何失败回退到 `index-cache.json`**（返回 `ok:true, offline:true, cached:true, error`），无缓存则 `ok:false, offline:true`。不抛错。 |
| `checkAdapterUpdates(installed)` | 输入已安装/已授权适配器 `[{id, version, requiredPermissions?}]`；仅对索引中已安装的 id 比较版本（`x.y.z` 数值比较，候选 > 已安装才算更新）；`permissionChanged` 与 `addedPermissions/removedPermissions` 由索引条目 `requiredPermissions` 与 `installed.requiredPermissions` 对比（索引未给 `requiredPermissions` 时视为无权限信息、不标记变化；因此**发布适配器更新时应在条目中写全 `requiredPermissions`**）；离线时基于缓存索引比较（`cached/offline=true`）。 |
| `downloadAdapter(entry)` | 下载 `entry.path`（白名单+安全路径）→ 必须 `byteLength === entry.size` 且 `sha256 === entry.sha256` → `cache.put`；失败不改旧缓存、不抛错。 |
| `applyAdapterUpdate(entry, authorized, options?)` | `authorized=false` → `unauthorized`（不下载）；权限基线：优先 `options.installedPermissions`，否则从缓存中旧版本 manifest 的 `requestedPermissions` 推导（无旧版本则无基线、不判权限变化）；有变化且未 `confirmedPermissions:true` → `requires-confirmation`（**不下载、不改变缓存、不启用**）；无变化（或已确认变化）→ 同版本同 sha → `up-to-date`；否则下载→缓存→记录 `applied`（保留旧版、`rollbackAvailable`）。**本方法只管理声明式 manifest 的下载/缓存与授权衔接，不授予任何写入能力。** |
| `rollbackAdapter(id)` | 调用缓存回滚；记录 `lastRollbacks`；无旧版/损坏 → `ok:false`。 |

### 3.4 主程序更新行为细节

| 方法 | 行为 |
| --- | --- |
| `checkForUpdate(currentVersion)` | 读取 `baseUrl + 'resources/release/latest.json'`（≤2MB、超时 8s、schema 严格）；比较 semver：新版本且 `currentVersion >= minAppVersion` → `available`；新版本但 `currentVersion < minAppVersion` → `incompatible`（不提示可用、清 `lastAvailable`）；否则 `up-to-date`；网络失败/超时 → `offline`，若之前 `lastAvailable` 仍新于当前版本则作为 `cachedAvailable` 返回；HTTP 非 2xx/校验失败 → `error`。**不下载、不安装、不弹窗**；失败不抛错。 |
| `downloadUpdate(release)` | **必须由用户确认后显式调用**；校验 release 对象与 URL 白名单；下载（≤`size` 上限、默认超时 120s）；必须 `byteLength === size` 且 `sha256 === release.sha256`；写入 `updatesDir/KM-Hub-Setup-<version>.exe`（临时文件+rename；失败清理临时文件）；成功更新 `downloaded` 与 `versions`；失败保留旧 `downloaded` 与旧状态，写 `lastError`。 |
| `openInstaller(downloaded, opener)` | **必须由用户确认后显式调用**；校验路径严格等于 `updatesDir/KM-Hub-Setup-<downloaded.version>.exe`（拒绝越界路径）、文件存在、内容 size+sha256 与记录一致；调用注入 `opener(path)`（Electron 接线传 `(p) => shell.openPath(p)`；返回非空字符串视为失败）；成功写 `lastOpenedAt`；**不静默安装、不传静默安装参数**。 |

### 3.5 状态机

- 适配器：`needs-confirmation`（首次/哈希变化/权限变化/版本变化）→ `authorized` → `revoked`（撤销后需显式重新授权）；`invalid`（manifest 不合法）；见 `docs/ADAPTERS.md`。
- 主程序更新：`idle` →（检查）`available | up-to-date | incompatible | offline | error` →（用户确认下载）`downloaded` →（用户确认打开）`opened`；任一步失败保留上一稳定状态。

## 4. 离线与回退边界

| 场景 | 行为 |
| --- | --- |
| 断网/超时，已有成功索引缓存 | `fetchIndex` → `ok:true, offline:true, cached:true`；`checkAdapterUpdates` 基于缓存索引给出更新（`cached:true`）；不阻塞界面 |
| 断网且无缓存 | `fetchIndex` → `ok:false, offline:true`；`checkAdapterUpdates` → `ok:false, offline:true`；不抛错、不崩溃 |
| 断网/下载失败（适配器） | 保留旧版本缓存与授权；`applyAdapterUpdate` → `failed`（offline=true）；不改变 current |
| 断网/下载失败（主程序） | 保留旧 `downloaded` 记录与文件；`downloadUpdate` → `ok:false, offline`；不留下临时文件 |
| 校验失败（sha/size/schema） | 拒绝采用；旧缓存/旧版本/旧下载保留；错误写入状态 `lastError` |
| 缓存/索引/状态文件损坏 | 索引缓存 sha 不符视为缺失；state 文件损坏改名 `.corrupt-*` 并回退空状态；内容文件损坏 -> `get` 返回 null、回滚失败 |
| 回滚 | 适配器：`rollbackAdapter(id)` 恢复 previous；主程序：保留旧安装包文件（`updatesDir` 内），用户可重新运行上一版安装包（本模块不做自动降级安装） |

离线边界：资源中心/更新仅依赖本地缓存与本地文件；**不要求登录/Token**；不上传任何用户数据；本地配置/档案/授权/缓存均在 `%APPDATA%\KM Hub`（或接线方传入的 userData）。

## 5. 安全边界与已知限制（TOFU）

1. **索引与文件同源**（TOFU）：索引来自公开仓库 `main` 分支，无内置公钥/签名；sha256 只保证“下载内容与索引一致”，**不能防止仓库或账号被攻破后同时篡改索引与文件**。缓解：
   - 适配器必须用户确认 + 权限清单展示；授权只登记识别/展示/读取/写入意图；**写入门禁仍由本地 evidence/已验证能力/KeyboardControlService 决定**（授权≠写入许可）；
   - 主程序更新：自动检查、下载需用户确认、打开/安装需用户确认，并展示/校验 sha256；不静默安装；无签名（见下）；
   - 后续可引入 Ed25519 离线签名（公钥内置）作为 P2，未在本批实现。
2. **无代码签名**：本批不涉及安装包签名；主程序更新包完整性仅依赖 sha256 + 用户确认；未签名 exe 可能触发 SmartScreen（见 `docs/BUILD-RELEASE.md`）。
3. **不执行远程代码**：资源中心只下载声明式 JSON/数据；适配器 manifest 只是声明，驱动必须内置白名单；网页 Hub 分析生成适配器仍暂缓（见 `docs/ADAPTERS.md`）。
4. **`api.github.com` 不可用**（PLAN §1 实测 000）：本设计不依赖 GitHub REST API；仅 raw 主源 + jsdelivr 备源（均实测 200）。client 默认只走 raw；jsdelivr 需接线时通过 `baseUrl` 切换（可选回退）。
5. **网络白名单**：URL 仅 https + `raw.githubusercontent.com` / `cdn.jsdelivr.net`，无凭据/端口/片段；重定向：默认 `createHttpFetch` 使用 `redirect: 'error'`（拒绝重定向），避免被跳转到非白名单主机；若接线使用自定义 fetch 必须保持同约束。
6. **大小/超时**：索引 ≤2MB/8s；资源 ≤2MB；安装包 ≤512MB/120s；解析前检查 content-length 与读取后大小。
7. **`resources/index.json` 当前不含可安装适配器/安装包**：不触发虚假更新；候选更新需发布真实文件与真实哈希。
8. **未实现**：`resources[]` 的下载/消费（本批只校验 schema 与示例文件一致性；主进程接线可后续 `cache.put` 复用）；自动检查定时器（建议主进程启动后延迟 ~8s 首次、每 6h；由接线方控制，本批不内置）；jsdelivr 自动切换；Ed25519 签名；增量/差分下载。

## 6. 测试结果（2026-12-20，实际运行）

命令（`unified-device-control/` 下，使用 DSH 运行时 Node/pnpm；不改 out/、不跑 build）：

```bash
export PATH="/c/Users/32302/.dsh/dsh-runtimes/dsh-next-primary-runtime/dependencies/node/bin:$PATH"
unset ELECTRON_RUN_AS_NODE
PNPM="C:/Users/32302/.dsh/dsh-runtimes/dsh-next-primary-runtime/dependencies/pnpm/bin/pnpm.mjs"
node "$PNPM" exec vitest run tests/resource-manifest.test.ts tests/resource-cache.test.ts tests/resource-client.test.ts tests/updater.test.ts tests/adapter-import.test.ts tests/adapter-authorization.test.ts tests/resource-index-file.test.ts
```

结果：**Test Files 7 passed (7)；Tests 60 passed (60)**（耗时约 0.3s）。

| 测试文件 | 项数 | 覆盖 |
| --- | --- | --- |
| `tests/resource-manifest.test.ts` | 7 | 合法索引；未知字段/版本/时间；sha256/size/version；路径穿越/绝对/协议/反斜杠/adapters 前缀；URL 白名单（http/非白名单/凭据/端口/file/片段）；重复 id；文本非法 JSON/超 2MB/结构错误 |
| `tests/resource-cache.test.ts` | 8 | put 成功/失败（sha/size/超大/非法 id/version）；get/list/current/previous；更新保留 previous 与回滚；无 previous/损坏/缺文件；state 损坏回退；容量 LRU 丢弃 previous 且保留 current；remove 持久化；重复 put 命中 |
| `tests/resource-client.test.ts` | 13 | fetchIndex 在线/离线回退/校验失败/超限/越界 baseUrl；索引缓存与状态损坏；checkAdapterUpdates 更新/相同/更高/未安装/权限增减/离线缓存/无缓存；download 成功与 sha/size 失败/非法路径；未授权不下载；首次应用/up-to-date/权限变化 requires-confirmation/确认后应用；缓存旧 manifest 推导权限、回滚；下载失败保留旧版 |
| `tests/updater.test.ts` | 15 | latest 解析（未知字段/URL/sha/版本/大小/文本）；semver；checkForUpdate available/up-to-date/incompatible/offline（cachedAvailable）/error/非法当前版本/状态损坏；downloadUpdate 成功/篡改拒绝且保留旧记录/大小不符/离线/非白名单；openInstaller 成功/篡改/缺失/越界/opener 字符串失败/抛错/非法参数 |
| `tests/adapter-import.test.ts` | 7 | 合法 manifest 与写入提示；规范化哈希与内容哈希（键顺序/空白）；verified 顶层/嵌套/能力拒绝；未知字段/非内置 driver/权限/能力/型号/版本/来源 URL 拒绝；超大/空/非法 JSON；sourceSha256 一致/不一致；警告（无 write、声明可写无 write、缺来源）；validateAdapterManifestObject |
| `tests/adapter-authorization.test.ts` | 8 | 首次 needs-confirmation→authorize→authorized；哈希/权限/版本/名称/能力变化→needs-confirmation 不生效；撤销→revoked 不生效；重新授权；id 不匹配/非法 manifest/未知 id 拒绝；evaluateManifest 纯函数；持久化重载；损坏回退；篡改记录丢弃；snapshot 克隆 |
| `tests/resource-index-file.test.ts` | 2 | 仓库 `resources/index.json` 合法且 resources 条目 sha256/size 与文件一致；示例 manifest 通过导入校验（含写入提示）且索引 adapters 为空 |

其它门禁：`eslint` 对本批新增模块与测试 → 0 error；`tsc --noEmit`（全工程）在跑本批时通过（TC_EXIT=0）。未运行：`build`/`lint` 全量/`capture`/打包（按任务要求不跑）。

## 7. 接线设计（最小接口；第二批已按此接线，实际落地与联调见 §10）

> 本批**未修改** `electron/shared/contracts.ts`、`electron/main/ipc.ts`、`electron/preload/index.ts`、`electron/main/index.ts`、renderer、`package.json`、`electron-builder.yml`。以下为建议的最小接线（供接线人参考，不改变本批模块接口）。

### 7.1 主进程组装（`index.ts`，userData 路径注入）

```ts
import { ResourceCache } from './resources/cache'
import { ResourceClient, createHttpFetch } from './resources/client'
import { Updater, createUpdaterFetch } from './updates/updater'
import { AdapterAuthorizationStore } from './adapter-registry/authorization'

const resourceCache = new ResourceCache({ baseDir: join(app.getPath('userData'), 'resource-cache') })
const resources = new ResourceClient({ fetchImpl: createHttpFetch(), cache: resourceCache })
const updater = new Updater({ fetchImpl: createUpdaterFetch(), updatesDir: join(app.getPath('userData'), 'updates') })
const adapterAuth = new AdapterAuthorizationStore(app.getPath('userData'))
```

- 启动后延迟约 8s 执行一次 `resources.fetchIndex()` 与 `updater.checkForUpdate(app.getVersion())`，之后每 6h（`setInterval(...).unref?.()`）；检查/下载**不阻塞窗口与设备流程**；失败仅记状态。
- 已安装适配器列表：当前无适配器安装目录，先由 `adapterAuth.listRecords()` 的 `{adapterId, version, permissions}` 映射为 `InstalledAdapter[]`；或后续扩展 `AdapterAuthorizationStore` 记录已应用版本。
- 适配器自动更新流程（只对声明式 manifest）：`checkAdapterUpdates(installed)` → 对每个 update：`applyAdapterUpdate(entry, adapterAuth.isAuthorized(entry), { installedPermissions: record.permissions })`；`requires-confirmation` 时向 Renderer 提示（展示 `addedPermissions/removedPermissions`），用户确认后以 `confirmedPermissions: true` 重试并更新授权记录（`authorize` 新 manifest）；`applied` 后保留旧版供回滚。
- 主程序更新：`checkForUpdate(app.getVersion())` 只更新状态/事件；`downloadUpdate` 只在 `updates:download` IPC 调用（用户确认）时触发；`openInstaller` 只在 `updates:open` IPC 调用时触发，opener 传 `(p) => shell.openPath(p)`。

### 7.2 建议 contracts（Zod strict；名称可调整）

- `resourceStatusSchema`：`{ checkedAt?: string, online?: boolean, cachedIndexSha256?: string, indexGeneratedAt?: string, adaptersAvailable: number, error?: string }`。
- `adapterUpdateSchema`：`{ id, fromVersion, toVersion, permissionChanged, addedPermissions[], removedPermissions[] }`。
- `updateStatusSchema`：`{ status: 'available'|'up-to-date'|'incompatible'|'offline'|'error', currentVersion, release?: LatestRelease, downloaded?: {version,sha256,size,downloadedAt,path?}, lastCheckedAt?: string, lastOpenedAt?: string, error?: string }`。
- `adapterAuthorizationViewSchema`：`{ adapterId, name, brand, version, status: 'authorized'|'revoked', permissions[], authorizedAt, revokedAt?, sourceUrl?, models: [...] }`。
- `adapterImportPreviewSchema`：`{ fileName?, manifestSha256, contentSha256, size, manifest: AdapterManifest, warnings[] }`。
- 建议 IPC 通道：
  - `resources:status`（GET 状态）、`resources:check`（触发 fetchIndex + 检查更新）、`resources:changed`（事件）。
  - `updates:status`、`updates:check`、`updates:download`（显式确认，入参 `{version?}` 或使用已发现的 release）、`updates:open`（显式确认）、`updates:changed`。
  - `adapters:list`（授权记录+当前生效 manifest 摘要）、`adapters:preview-import`（入参 `{text, sourceSha256?}` → preview 或 error）、`adapters:confirm`（入参 `{id, manifestSha256, manifest?}` 或由主进程保存待确认预览，需与预览哈希一致）、`adapters:revoke`（`{adapterId}`）、`adapters:changed`。
  - 安全：Renderer 不直接访问网络/文件/OpenDialog 的最小化——导入选择文件可走主进程 `dialog.showOpenDialog`（参考 `profile:import` 现有做法）；确认动作只发 id/哈希，不信任 Renderer 传入的权限/verified 字段；主进程重新校验 manifest。

### 7.3 Renderer（简洁 UI，按《UI 简洁性与文案规范》，不写实现说明）

- 设置 → **「资源与更新」**卡片：一行状态（已是最新 / 更新可用 0.2.0 / 离线 · 使用缓存 / 检查失败）+ 最近检查时间 + “检查更新”按钮；当 `available` 时显示“下载更新”（触发确认）→ 下载完成后显示“打开安装包”（再次确认）；下载中/校验失败短提示；长说明/风险放 tooltip。**不得自动下载/自动打开**。
- 设置 → **「适配器」**卡片（或独立分区）：
  - 已授权列表：名称/版本/来源/状态（已授权/已撤销）+ “撤销”；同一行显示权限短标签（识别/展示/读取/写入），写入权限带 tooltip（“写入仍由设备验证决定”）。
  - “导入适配器…”：系统文件对话框选 JSON → 主进程预览 → 确认对话框展示：名称/版本/品牌、来源（sourceUrl 文本）、适用型号、声明能力、权限、警告（写入说明）；按钮“取消”/“确认授权”。
  - 更新提示：当适配器更新需要确认权限变化时，展示新增/移除权限的确认条。
  - 空状态：“暂无适配器”。
- 设备详情回报率卡片无需新增；若接线展示“已应用适配器”来源，小标签即可。
- i18n 接线时：上述文案进字典（本批未改 renderer，现有文案需按 4 语言补键；见 PLAN §7）。

## 8. 未验证项与风险（第一批记录；第二批更新见 §10.6）

| 项 | 状态/说明 |
| --- | --- |
| 真实 GitHub raw 拉取 | **未实测**：模块用注入 fetch；单测以 fake fetch 模拟 200/离线/失败/篡改。接线后需用真实 `resources.fetchIndex()` 对公开仓库测一次（存在索引后） |
| 真实网络异常/超时行为 | 未实测；`createHttpFetch` 用 AbortController 超时 + `redirect:'error'`，需在真实网络（断网/代理/重定向）下验证 |
| 真实主进程/UI 接线 | 未做（本批任务范围）；无 IPC/契约/设置页 UI，客户端目前不可从界面使用 |
| 真实安装包下载/打开 | 未实测（updater 测试用合成字节 + 注入 opener）；实际大文件（~130MB）下载/128MB 内存缓冲/rename 行为待验证；当前 `downloadUpdate` 将整个响应读入内存（arrayBuffer）再写盘，大文件内存峰值需关注（后续可改流式，先行记录） |
| 主程序更新“确认”语义 | 模块只保证“下载/打开只能显式调用”；UI 必须做二次确认（不得在检查时自动调用）；接线需审查 |
| 适配器更新自动应用 | 模块提供 `applyAdapterUpdate`；是否自动应用、何时提示 `requires-confirmation` 由接线/UI 决定；建议首次授权后、权限无变化时静默更新（仍需记录），权限变化必须确认 |
| TOFU/无签名 | 见 §5；无法通过纯哈希消除 |
| jsdelivr 备源自动切换 | 未实现自动 failover；接线可通过 baseUrl 切换或重试 |
| `resources[]` 的实际消费 | 未实现（仅校验/示例） |
| 已安装适配器版本来源 | 当前无“适配器安装目录”，已安装版本需由授权记录映射；后续如支持多版本并存需扩展 |
| `checkAdapterUpdates` 权限变化的信息源 | 依赖发布者在索引 `adapters[].requiredPermissions` 写全；缺失时无法判断权限变化（会按“无变化”处理）——发布流程需校验 |
| 缓存状态文件 | 无并发锁（单进程假定）；若主进程两实例同时写可能覆盖（单实例锁接线后风险低） |
| 内存/CPU | 仅查询/下载，均异步；无后台高频轮询（检查由接线按 6h/手动触发） |

## 9. 文件清单（本批新增；未改其他文件）

- 模块：`electron/main/resources/manifest.ts`、`cache.ts`、`client.ts`；`electron/main/updates/updater.ts`；`electron/main/adapter-registry/constants.ts`、`import.ts`、`authorization.ts`。
- 仓库资源：`resources/index.json`、`resources/examples/adapter-manifest.example.json`。
- 测试：`tests/resource-manifest.test.ts`、`tests/resource-cache.test.ts`、`tests/resource-client.test.ts`、`tests/resource-index-file.test.ts`、`tests/updater.test.ts`、`tests/adapter-import.test.ts`、`tests/adapter-authorization.test.ts`。
- 文档：`docs/RESOURCES-UPDATES.md`（本文件）、`docs/ADAPTERS.md`。

---

> 第二批（接线）新增/改动文件、接口、联调证据与剩余限制见 §10。

## 10. 第二批：接线结果（2026-12-20，实际运行）

> 本批把资源中心 / 更新 / 适配器授权接入应用（主进程 + 契约/IPC/preload + 设置页），并做真实联调与冒烟。**未改**既有 `settings:get/update/changed`、设备/档案/证据/写入门禁，未改 `package.json`/`electron-builder.yml`/`.gitignore`/`release/`/`packaging/`，未改 exec-devices 的 i18n 范围文件。

### 10.1 实际改动文件

- 修改（按 lead 指派）：
  - `electron/shared/contracts.ts`：新增资源/更新/适配器 Zod strict 契约（`resourceHubResourcesSchema`、`updateViewSchema`、`adapterAuthorizationViewSchema`、`adapterUpdateInfoSchema`、`adapterListViewSchema`、`resourceHubSnapshotSchema`、`resourceHubActionSchema`、`adapterPreviewViewSchema`、`adapterPreviewResultSchema`、`adapterConfirmInputSchema`、`adapterIdInputSchema`、`adapterApplyInputSchema`、`adapterApplyResultSchema`、`updateVersionInputSchema`、`resourceChangedEventSchema` 等）与 13 个 `IpcChannel` 通道。
  - `electron/main/ipc.ts`：`IpcDependencies` 增加 `resourceHub`；新增 11 个 handler（入参/出参均 Zod parse）；新增 `broadcastResourcesChanged`。
  - `electron/preload/index.ts`：`deviceAPI.resourceHub`（`getStatus/check/getUpdateStatus/checkUpdates/downloadUpdate/openInstaller/listAdapters/previewImport/confirmImport/revokeAdapter/checkAdapterUpdates/applyAdapterUpdate/onChanged`）；不暴露任意 channel/Node 对象。
  - `electron/main/index.ts`：`createRuntime` 装配 `ResourceCache`（userData/resource-cache）、`ResourceClient`（`createHttpFetch`：Node 原生 fetch + AbortController 超时 + 大小上限 + `redirect:'error'`）、`Updater`（userData/updates；opener=`shell.openPath`）、`AdapterAuthorizationStore`（userData）、`ResourceHubService`；正常启动 8s 后首次 + 每 6h 只读 `checkAll`（`unref`，退出清理）；导入文件选择 `dialog.showOpenDialog`（documents、json、≤64KB 由服务校验）；新增 `--resources-check` / `--resources-ui-smoke` / `--resources-smoke-verify` / `--resources-smoke-out=<dir>`（在 `isCliMode` 内，不占单实例锁）。
  - `src/renderer/src/pages/settings.tsx`：左列追加 `<ResourcePanel />`、`<AdapterPanel />`；不新增路由、不改设置页标题（仍含“外观”）。
- 新增：
  - `electron/main/resources/hub.ts`：`ResourceHubService` 编排（快照 / `checkAll` / `checkUpdates` / `downloadUpdate` / `openInstaller` / `previewImport` / `confirmImport` / `revokeAdapter` / `checkAdapterUpdates` / `applyAdapterUpdate`）；依赖注入，可单测。
  - `src/renderer/src/components/app/resource-panel.tsx`、`adapter-panel.tsx`：两张卡片与预览 Dialog；**本批新增 UI 文案集中在这两个文件**（便于 i18n 第二批接字典）。
  - `tests/resources-hub.test.ts`：9 项编排/状态机/更新/回滚/显式动作测试。
- 模块调整（第一批文件）：`resources/manifest.ts` 默认 base URL 改为 `.../main/unified-device-control/`（单仓库子目录，真实 raw 验证）；`updates/updater.ts`：`latest.json` 404 视为暂无更新（`up-to-date`），不再报错。
- 未改：`evidence.ts`/`capabilities.ts`/`keyboard-control.ts`/`identity/*`、`package.json`、`electron-builder.yml`、`.gitignore`、`release/`、`packaging/`、`docs/STATUS.md`、`README.md`、`docs/PLATFORM-AUTOMATION.md`、`docs/QA-REPORT.md`、`docs/TEST-CHECKLIST.md`、`docs/BUILD-RELEASE.md`。

### 10.2 落地接口（实际命名）

| IPC 通道 | 入参（Zod） | 出参（Zod） | 行为/门禁 |
| --- | --- | --- | --- |
| `resources:status` | 无 | `ResourceHubSnapshot` | 只读快照（不联网） |
| `resources:check` | 无 | `ResourceHubAction` | `fetchIndex` + `checkAdapterUpdates` + `checkForUpdate`；**只读**，不下载/不打开/不授权 |
| `events:resources-changed` | — | `{ at }` | 状态变化广播；Renderer 订阅后重新拉取 |
| `updates:status` | 无 | `ResourceHubSnapshot` | 同 `resources:status` |
| `updates:check` | 无 | `ResourceHubAction` | 仅主程序更新检查（只读） |
| `updates:download` | `{ version }` | `ResourceHubAction` | 仅显式点击；校验 size+sha256 后落盘；不打开/不安装 |
| `updates:open` | `{ version }` | `ResourceHubAction` | 仅显式二次确认；校验路径在 updatesDir、文件存在、size+sha256 与记录一致后 `shell.openPath`；不静默安装 |
| `adapters:list` | 无 | `AdapterListView` | 授权记录 + 待更新（含权限变化） |
| `adapters:preview-import` | 无 | `AdapterPreviewResult` | 系统对话框选文件（documents/*.json）→ ≤64KB → 严格校验 → 预览（不入库、不启用）；预览在主进程暂存（一次性） |
| `adapters:confirm-import` | `{ adapterId, manifestSha256 }` | `ResourceHubAction` | 仅凭 id+预览哈希核对暂存并**重新校验**；`authorize` + 写缓存基线（作为回滚基线）；不信任 Renderer 传入权限/verified |
| `adapters:revoke` | `{ adapterId }` | `ResourceHubAction` | 撤销记录保留 revoked、立即不生效 |
| `adapters:check-updates` | 无 | `ResourceHubAction` | 只读检查（基于当前索引 + 已授权版本） |
| `adapters:apply-update` | `{ adapterId, version, sha256, confirmPermissions? }` | `AdapterApplyResult` | 仅显式；重新拉取索引并要求 id+version+sha256 匹配；权限变化且未确认→`requires-confirmation`（不下载/不改缓存/不改授权）；通过后下载校验、绑定新授权；**绑定失败自动回滚缓存**（缓存版本=授权版本）并保留待更新提示；写入门禁不变 |

安全门禁要点：
- 预览一次性消费；`confirm-import` 重新 `importAdapterManifest` 校验 id/hash；
- `apply-update` 在绑定前核对“索引 `requiredPermissions` = manifest 实际 `requestedPermissions`”，不一致拒绝并回滚（防止按索引判“无变化”而 manifest 实际扩权）；
- 未授权/已撤销 → 不应用；下载/打开/确认/撤销/应用均须显式 IPC 调用，无任何自动路径；
- `broadcastResourcesChanged` 只发 `{ at }`；preload 事件处理不做 zod 解析（原因见 §10.4）。

### 10.3 真实联调证据（2026-12-20 02:2x，实际运行）

1. **远端 raw 可达 + 内容一致**：
   - `git ls-remote origin refs/heads/main` = `9ba9832…`（接线开始时本地 HEAD 与远端一致；`resources/index.json` 已在 `4826cb6` 推送）。
   - `curl -sS -m 12 https://raw.githubusercontent.com/MrLongK/unified-device-control/main/unified-device-control/resources/index.json` → **HTTP 200**，469B，0.51s；正文与本地 `resources/index.json` 一致（`generatedAt/adapters/releases/resources` 相同，sha256 `874d410e…`）。
2. **`electron . --resources-check --data-dir=<临时目录>`（真实网络、真实应用主进程路径）**：
   - 输出 `ok=true`、`message=已是最新`；`resources.online=true`、`cached=false`、`indexSha256=874d410e…`（与本地文件一致）、`adaptersAvailable=0`；`updates.status=up-to-date`（`resources/release/latest.json` 尚未发布 → 404 视为暂无更新）、`release=null`；`adapters.adapters=[]`。
   - 落盘：`client-state.json`、`index-cache.json`、`updates/update-state.json`；**无**下载 exe、**无**适配器授权文件。
3. **`electron . --resources-ui-smoke --data-dir=<临时目录>`（真实窗口 + 真实 IPC + 真实设置页，不联网）**：
   - **14/14 检查通过，`consoleErrors=[]`**：设置页渲染“资源与更新/适配器”卡片与“暂无适配器”；初始按钮无“下载更新/打开安装包/确认打开”；点“导入适配器”→ 预览 Dialog 显示“ATK Example Adapter · ATK · 1.0.0 / ATK RS7 RGB / 回报率 / 写入 / 首次导入 / 内容指纹”；**确认前** `listAdapters=[]` 且全新 `AdapterAuthorizationStore` 实例 records/effective 均为空；点“确认并启用”→ 列表“已授权”、IPC adapters=1 authorized、全新实例 records authorized 且 effective=1、权限 `[display,identity,write]`、版本 1.0.0；点“撤销”→ 列表“已撤销”、全新实例 revoked 且 effective=0；再次导入提示“已撤销，确认后重新启用”→ 确认后恢复 authorized。
   - 截图 4 张（1440x900 PNG，非空 52–121KB）：`_toolchain/resource-smoke-shots/resources-settings-{initial,preview,authorized,revoked}.png`。**我无法目视图片**（当前模型无图像输入）；仅自动断言 + PNG 尺寸/字节核对；视觉请 lead/用户复核。
4. **`electron . --resources-smoke-verify --data-dir=<同一目录>`（新进程，验证重启持久化）**：
   - 磁盘记录 `atk.example-adapter / authorized / 1.0.0 / [display,identity,write]`；`effective=[atk.example-adapter]`；IPC list 同；设置页渲染“ATK Example Adapter 1.0.0 已授权 展示 识别 写入 来源：github.co…”；`ok=true`。
5. **启动自动检查（真实主流程 `electron . --hidden --data-dir=<临时目录>` 运行 14s 后由 timeout 结束；exit 124 为预期终止）**：
   - `APP_READY` 后 8s 自动 `checkAll`：`client-state.json` 的 `lastIndexCheckAt=2026-12-19T18:24:57.810Z`、`lastIndexOk=true`、`lastIndexOffline=false`、`lastIndexSha256=874d410e…`；`update-state.json` `lastCheckStatus=up-to-date`；`index-cache.json` 已写。
   - `updates/` 仅 `update-state.json`（无 exe）、无 `adapter-authorizations.json`、无 `resource-cache/state.json` → **未自动下载、未自动授权**。
6. **回归**：`electron . --ui-routes-smoke` → 9 页全部 `ok`（devices/device/library/hub/settings/diagnostics/mouse/keyboard/profiles），`consoleErrors=[]`。

### 10.4 接线中发现并处理的问题

| 问题 | 处理 |
| --- | --- |
| 默认 base URL 少了 `unified-device-control/` 子目录（工程在单仓库子目录，旧 URL 会 404） | 改为 `https://raw.githubusercontent.com/MrLongK/unified-device-control/main/unified-device-control/`；真实 raw 200 复核（§10.3-1/2） |
| `resources/release/latest.json` 尚未发布时 404 被当作“检查失败” | `updater.checkForUpdate`：HTTP 404 → `up-to-date`（不报错、不提示更新）；其他失败仍 `error`/离线仍 `offline`；有单测覆盖 |
| 确认导入未把 manifest 写入缓存 → 首次更新没有旧版可回滚 | `confirmImport` 确认后把 manifest 写入缓存（`writeCachedManifest`，失败不阻断启用）；更新后 `previous`=旧版；单测断言 `previousVersion` |
| 适配器更新绑定新授权时，索引权限与 manifest 实际权限可能不一致 | `applyAdapterUpdate` 绑定前核对两者；不一致 → `failed` 并**自动回滚缓存**（缓存版本=授权版本）、保留待更新；单测覆盖（1.2.0 保持、提示“索引权限与 manifest 不一致 / 已回滚”） |
| 离线时 `updates:check` 的 ok 语义 | 离线 → `ok=false, message=离线`；`resources:check` 有缓存时 `ok=true, message=离线，使用缓存` |
| preload 事件 `safeParse` 触发 zod 文档生成，在页面 CSP `script-src 'self'` 下产生 `EvalError: Code generation from strings disallowed` 刷 console | `resourceHub.onChanged` 改为最小结构校验（`payload.at` 为 string），不引 zod；UI smoke consoleErrors 归零。既有事件（settings/profile/catalog 等）未改（非本批范围；若后续观察到同类报错可按同法处理） |
| 冒烟误判“打开安装包”（说明文案含该词） | 改为按按钮文本断言（`buttonLabels`），确认初始无“下载更新/打开安装包/确认打开”按钮 |

### 10.5 测试与门禁（实际运行）

- 新增 `tests/resources-hub.test.ts` **9 项**：checkAll 在线/离线（缓存回退/无缓存）；预览→确认→撤销→重新确认 + 全新存储实例持久化核对；索引权限与 manifest 不一致→回滚；适配器更新（权限不变应用、权限变化需确认、未授权不可应用、回滚基线）；主程序更新（检查可用→显式下载→显式打开，未下载不可打开、不自动打开）；检查失败/离线；`checkAdapterUpdates` 只读；契约枚举与未授权不生效。
- 本批相关 8 个测试文件 **69 项全部通过**（60 + 9）。
- 全量 `vitest run`：**39 files / 307 tests passed**（4.27s；含并行成员新测试，无回归）。
- `eslint`（本批模块 + 改动文件 + 新测试）**0 error**；`tsc --noEmit` **exit 0**；`pnpm build`（tsc + electron-vite build）**成功**（out/main、out/preload、out/renderer 重建）。
- Electron 模式：`--resources-check` exit 0；`--resources-ui-smoke` exit 0（14/14）；`--resources-smoke-verify` exit 0；`--ui-routes-smoke` exit 0（9/9）；`--hidden` 自动检查写入状态成功（见 §10.3-5）。

### 10.6 未验证 / 限制（第二批更新）

| 项 | 状态/说明 |
| --- | --- |
| 真实断网/超时/代理/重定向 | 未实测：真实网络仅验证 200 在线路径；离线回退/超时/校验失败由单测 fake fetch 覆盖（`fetchIndex` 回退缓存、`checkUpdates` offline、`checkAll` 离线缓存）；真机断网/代理待验 |
| 真实适配器更新（远端） | 未走远端：线上 `index.json` 的 `adapters` 为空（不发布真实适配器）；更新/权限变化/回滚/绑定失败均以 fake fetch 单测覆盖（含真实 `ResourceClient`+`ResourceCache`+`Updater`+`AdapterAuthorizationStore`+ `ResourceHubService` 全链路） |
| 真实安装包下载/打开（~130MB） | 未实测：updater 测试用合成字节；整包读入内存（arrayBuffer）再写盘，内存峰值待观察；120s 下载超时默认值未在大文件上验证 |
| 真实文件对话框 | 未人工点选：smoke 注入固定示例文件路径（服务层读取/校验路径相同）；`dialog.showOpenDialog` 参数（documents、json、标题）已实现，未人工操作验证；取消路径由单测（picker 返回 null）覆盖 |
| UI 视觉 | 自动断言 + 4 张 1440x900 截图（非空）；我无法目视（模型无图像输入），布局/截断/暗色对比请 lead 或用户查看截图确认 |
| i18n | 新卡片文案中文硬编码（与现有 settings.tsx 一致），集中在 `resource-panel.tsx`/`adapter-panel.tsx`；`resources:check` 等返回的 message 为中文短句；待 exec-devices 第二批接入 4 语言字典（可改为 Renderer 按状态枚举生成文案） |
| 打包后复验 | 未重打安装包（由 lead 在波次完成后统一重打）；打包后资源检查/示例 manifest 不随包（示例仅仓库/开发 smoke 用），设置页卡片在打包版应仍可用（依赖远端 raw） |
| 适配器更新 UI 确认强度 | 更新行“确认更新”一键即带 `confirmPermissions:true`（点击前已展示新增/移除权限与说明）；未做再次弹窗；导入有完整预览 Dialog 二次确认；如需更强确认可后续加 Dialog |
| 6h 周期 | 未实跑 6h；8s 首次自动检查已实跑（§10.3-5）；`unref` + 退出清理已实现 |
| 主程序更新下载/打开真实流程 | 未用真实安装包演练：`updates:download`/`updates:open` 的 IPC 通路只在单测/服务层验证；UI smoke 未触发（无 release）；真机需在发布 latest.json 后演练 |
| 其他 | TOFU/无签名/不自动安装/网页 Hub 分析暂缓不变；`resources[]` 仍未消费；单进程假设（无并发锁）；`adapters` 多版本并存不支持 |

