# 01 · 架构与数据流

> 新增旁路子系统 `electron/main/adapter-platform/` + 独立契约 `electron/shared/adapter-platform.ts` + 数据目录 `resources/adapter-catalog/`。**没有修改**旧 `contracts.ts` schema 语义、旧 IPC 行为、RS7 协议/传输/控制器/写入事务、`showcase/identity/profile/hub` 链路；`contracts.ts` 仅追加 5 个 IPC 通道键。

## 1. 分层结构

```text
resources/adapter-catalog/catalog.json         品牌 / 协议族 / 型号资料（A–D 来源、L0–L4、逐能力）
resources/adapter-catalog/virtual-profiles.json 虚拟设备档案（仅测试；virtual.* 型号）
electron/shared/adapter-platform.ts            Zod 契约（数据/虚拟/故障/统一读写/目录更新/研究/验证等级）
electron/main/adapter-platform/
  catalog.ts        加载 + 严格校验 + 交叉引用校验（brand/protocol/model/capability/evidenceId/initialValues）
  protocols.ts      协议家族：QMK Raw HID 32B 帧、VIA 子集 0x01–0x04 帧编解码 + ViaVirtualKeyboard / VirtualQmkRawHid 内存模拟器
  adapters.ts       DeviceAdapter 实现：AtkRs7 / AtkCompx / GenericHid / Qmk / Via / Virtual（+ detectHidKind / createDefaultAdapters）
  registry.ts       AdapterRegistry：按 modelId → 协议族/VID-PID/productIncludes 评分选择；virtualOnly 只匹配虚拟
  virtual/provider.ts        VirtualDeviceProvider：虚拟设备 CRUD/切型号/断连/能力启停/范围/故障注入/日志/重置（内存态）
  unified-service.ts         AdapterPlatformService：真实+虚拟统一列表、read、write 事务与门控、平台日志、per-device 锁
  catalog-release.ts         签名目录更新：Ed25519 验签 + sha256/size + semver/minAppVersion + apply/rollback + JSONL 审计
  research/hub-research.ts   官方 Hub 只读静态研究（https/白名单/拒内网；正则提取；不执行远程代码/WASM）
  fallback.ts       资料库加载失败时最小兜底（Generic HID 两参考型号；防止启动阻断）
  virtual-actions.ts 虚拟控制动作分发（IPC/CLI 共用）
electron/main/index.ts       createRuntime 组装；--adapter-platform-smoke / --adapter-lab-ui-smoke / --hub-research
electron/main/ipc.ts         5 个新通道（snapshot/read/write/virtual/catalog-update）
electron/preload/index.ts    window.deviceAPI.adapterPlatform
src/renderer/src/pages/adapter-lab.tsx  开发者测试台（隐藏路由 adapterLab；诊断页入口）
```

## 2. 品牌 / 协议家族 / 型号资料库

`catalog.json` 顶层：`{ schemaVersion: 1, catalogVersion, generatedAt, brands[], protocols[], models[] }`；`virtual-profiles.json`：`{ schemaVersion: 1, profiles[] }`。

- **BrandRecord**：`id/name/officialUrl?/note?/sources[]`（至少 1 条来源）。
- **ProtocolFamilyRecord**：`id/name/description/transport(generic-hid|raw-hid|vendor-hid|virtual)/reportSizeBytes?/usagePage?/usage?/supportedModels[]/firmwareCompatibility/knownLimits[]/evidenceGrade/verificationLevel/sources[]`。
- **ModelRecord**：`modelId/brandId/brand/displayName/kind(keyboard|mouse|other)/usb{vendorId?,productIds[],productNameIncludes[],minInterfaces?,interfaces[]}/connectionModes[]/protocolFamily/hardwareRevisions[]/firmwareSupport{known,range?,note?,evidenceIds[]}/capabilities[]/functions[]/officialProductUrl?/officialHubId?/sources[]/evidenceGrade/verificationLevel/notes[]/updatedAt`。
- **CapabilityBinding**：`id(旧 capabilityIdSchema)/access(read-only|read-write)/kind(numeric|boolean|mapping)/unit?/min?/max?/step?/options?/level(L0–L4)/read/write/simulatedOnly?/unifiedScalar?/evidenceIds[]/note?`。
- **FunctionSupport**：统一功能模型（`key_test/keymap/macro/layers/lighting/polling_rate/actuation/rapid_trigger/release_distance/socd/dynamic_keys/analog/dpi/button_mapping/device_info`）→ `{ id, capabilityId?, level, available, simulatedOnly?, note? }`。
- **SourceRef**：`{ id, grade: A|B|C|D, method: E0|E1|E2|E3|E4, title, url?(https), retrievedAt?, artifactSha256?, note? }`。A=官方资料证明、B=公开代码证明、C=代码分析推测、D=尚未获得证据；方法与来源两维分开（E0 内部定义/E1 静态公开资料/E2 抓包/E3 真机只读/E4 受控写入恢复）。
- **验证等级**：L0 已发现资料；L1 已建立设备识别；L2 协议已实现 + 虚拟测试通过（真实硬件未验证）；L3 真实设备验证通过；L4 正式发布。**整体等级不自动推导能力状态**：每个 capability 独立 `level/read/write`。

**校验**（`catalog.ts`）：Zod strict + 交叉引用——brand/protocol 必须存在；`protocol.supportedModels` 必须包含该 model；capability id 不重复；`evidenceIds` 必须命中该 model 的 `sources[].id`；`functions[].capabilityId` 必须存在于 model.capabilities；min≤max、step>0；虚拟档案 `modelId` 必须 `virtual.` 前缀、`protocolFamily` 必须登记且 supportedModels 含该 virtual 型号、`initialValues` 键必须 ⊆ capabilities 且类型与 kind 一致。失败抛 `CatalogValidationError`（聚合 issues）。

**当前数据（2026-12-21）**：品牌 4（ATK / QMK / VIA / Generic HID）；协议族 6（atk.rs7-hid、atk.compx-hid、qmk.raw-hid、via.raw-hid、generic.hid、virtual.hid）；型号 7（ATK RS7 RGB L3；ATK 烈空 Z1 L2；ATK Horizon L1 other；qmk.generic-keyboard L2；via.generic-keyboard L2；generic.hid-keyboard L1；generic.hid-mouse L1）；虚拟档案 5。

**真实型号等级依据**：RS7 为既有真机 E3/E4 证据（回报率/改键/磁轴 travel/RT/deadband）；其中仅 `keyboard.polling_rate` 进入统一标量 API（其余标量/结构化能力 `unifiedScalar:false`，仍走既有独立功能页）；灯光为只读功能（不进入可写能力）。烈空 Z1 协议实现 + 测试向量 + 虚拟模拟通过（L2），真实 E3/E4 未完成 → 真实不开放。QMK/VIA 仅公开协议事实（B 级；本轮在线复核未完成，文档标注待复核），无真实硬件验证 → 真实不开放，仅虚拟设备可模拟；不虚构 VID/PID/具体产品。

## 3. 统一适配器接口

`electron/main/adapter-platform/types.ts`：

- `DeviceAdapter`：`adapterId / protocolFamily / virtualOnly / modelIds / match(input) / capabilities(context) / functions(context) / read(context, capabilityId) / write(context, capabilityId, value)`。
- `AdapterContext`：`{ deviceKey, source: real|virtual, modelId, protocolFamily, catalogModel, virtualProfile, connected, virtual?: VirtualIo }`。
- `AdapterRegistry.resolve(input)`：对全部适配器 `match()`，取 `matched && score>=0` 最高分（同分按构造顺序）；无匹配返回 `null`（设备不进入统一列表，如未识别 other 设备）。
- `AdapterRuntimeError(code, message)`：稳定错误码（`DEVICE_NOT_FOUND / DEVICE_NOT_VERIFIED / UNSUPPORTED_CAPABILITY / PROTOCOL_TIMEOUT / WRITE_REJECTED / INTERFACE_BUSY / INVALID_DATA / READBACK_MISMATCH / PROFILE_NOT_FOUND`）。

| 适配器 | adapterId | 协议族 | 匹配规则（高分→低分） | 真实读/写 |
| --- | --- | --- | --- | --- |
| AtkRs7Adapter | atk.rs7-rgb.keyboard | atk.rs7-hid | modelId `atk.aero-rs7-rgb` (100)；real + VID 0x373b/PID 0x1044/product 含 `atk rs7 rgb` (90) | 标量回报率由服务层桥接既有 `KeyboardControlService`；适配器自身 read/write 抛 UNSUPPORTED（避免重复实现协议） |
| AtkCompxAdapter | atk.compx.mouse-8k-dongle | atk.compx-hid | modelId `atk.mouse-liekong-z1` (100)；real + 0x373b/0x101b/product 含 `atk mouse 8k dongle` (90) | L2、read/write=false → 服务层拒绝（DEVICE_NOT_VERIFIED） |
| GenericHidAdapter | generic.hid | generic.hid | real 且 modelId ∈ {generic.hid-keyboard, generic.hid-mouse} (80)；real 且 modelId=null、kind keyboard/mouse (10)；other 不匹配 | 仅识别/只读，0 能力 |
| QmkAdapter | qmk.raw-hid | qmk.raw-hid | virtual + 协议族 qmk.raw-hid (100)；real + modelId qmk.generic-keyboard (90) | 虚拟：经 VirtualIo 读写；真实：未验证拒绝 |
| ViaAdapter | via.raw-hid | via.raw-hid | virtual + 协议族 via.raw-hid (100)；real + modelId via.generic-keyboard (90) | 同上 |
| VirtualAdapter | virtual.hid | virtual.hid | virtual + 协议族 virtual.hid (100)；不匹配真实设备 | 仅虚拟（VirtualIo） |

> 「Adapter」概念区分：本平台 `DeviceAdapter` 是运行时协议适配器；旧 `adapter-registry/` 是“声明式 manifest 授权与更新”子系统（保持原语义，未改）。旧 manifest 的 `driver.id` 白名单与运行时 adapterId 同名对齐（`atk.rs7-rgb.keyboard` / `atk.compx.mouse-8k-dongle`），但两者不互相驱动；manifest 仍不能声明 verified / 不能授予写入。

## 4. 统一服务与门控（`AdapterPlatformService`）

**真实设备候选**（`index.ts` 的 `realDeviceCandidates`）：每次 `identity.map()`（内部 `hid.scanNow()`）+ `hid.getSnapshot()` 得到 deviceKey/modelId/VID/PID/product/接口 usage；型号种类来自 catalog 或 `detectHidKind(usages)`。虚拟设备从不进入此函数。

**`listDevices()`**：真实候选经 Registry 解析 → `AdapterDeviceView`（`source:'real'`、`simulatedOnly:false`、model 等级）；虚拟设备 `VirtualDeviceProvider.list()` 经 Registry → `source:'virtual'`、`simulatedOnly:true`、`verificationLevel:'L2'`、`fault` 标记。`snapshot()` 汇总 catalog 概要、adapters、devices、virtual（profiles+devices+logs）+ IPC 层附 `catalogUpdate` 状态。

**`read(input)`**：
1. 解析目标（`virtual:*` → provider；否则真实候选）；不存在/未连接 → `DEVICE_NOT_FOUND`；
2. 能力未声明/未开放读/unifiedScalar=false（仅真实结构化能力）→ `UNSUPPORTED_CAPABILITY`；
3. 真实 RS7 `keyboard.polling_rate` → `RealRateBridge.read`（既有 `keyboard.readReportRate`，只读 GET）；
4. 其它可读能力 → 适配器 read（虚拟经 VirtualIo；目前实际可读多为虚拟设备）；
5. 成功/失败均写平台日志（`source/operation/capabilityId/ok/errorCode/message/value`）并返回带 `source/simulated/level` 的结果。

**`write(input)`**（门控在事务前）：
- 目标/连接检查；能力存在检查；
- 真实设备：`unifiedScalar === false` → `UNSUPPORTED_CAPABILITY`（结构化能力请走功能页）；`level ∉ {L3,L4}` → `DEVICE_NOT_VERIFIED`；`write !== true || access !== read-write` → `UNSUPPORTED_CAPABILITY`；虚拟：只读能力 → `UNSUPPORTED_CAPABILITY`；
- 输入校验：mapping 拒绝；boolean 类型；numeric 有限数 + options + min/max + step 对齐（`WRITE_REJECTED`）；
- 事务（per-device promise 锁）：
  1. **读前值**（失败即拒绝盲写）；
  2. **写**：真实 RS7 回报率 → `RealRateBridge.write`（既有 `KeyboardControlService.writeReportRate` 内部含 E4 门禁、写→重开回读→失败恢复原值；本服务不重复实现）；其它 → 适配器 write；
  3. **settle**（默认 40ms，可注入）；
  4. **回读**并比对；
  5. 一致 → `status:'verified'`（虚拟文案注明“仅虚拟设备，不代表真机验证”）；不一致 → 尝试恢复原值并返回 `mismatch` + `restored`；异常 → `error`（错误码映射）；
- 返回 `AdapterCapabilityWriteResult`（`ok/status/requestedValue/beforeValue/readbackValue/restored/errorCode/message/source/simulated/level/at`）。

**验证等级与模拟隔离**：虚拟写入即使 `status:'verified'` 也是 `simulated:true`、`level:'L2'`；不更新 `identity/evidence.ts`、`CAPABILITY_VERIFICATION`、`profiles.json`、`catalog.json`、`device-presence.json`、`identity-selections.json`（smoke 检查虚拟键不出现在真实存储；临时 userData 验证）。

## 5. 契约 / IPC / preload

- 新增 `electron/shared/adapter-platform.ts`（约 650 行）：全部新结构的 Zod strict 契约；导出 schema 同时用于主进程校验、preload 类型与测试。
- `contracts.ts` 追加 `IpcChannel`：`adapterPlatformSnapshot: 'adapter-platform:snapshot'`、`adapterPlatformRead`、`adapterPlatformWrite`、`adapterPlatformVirtual`、`adapterPlatformCatalogUpdate`。**未改旧通道**。
- `ipc.ts`：`IpcDependencies.adapterPlatform?` 可选；存在时注册 5 个 handler（参数/返回值全部 Zod parse）；缺省不注册（旧测试/旧 smoke 兼容）。
  - snapshot：`service.snapshot()` + `catalogRelease.status()` → `adapterPlatformSnapshotSchema`；
  - read/write：input/result 各自 schema；
  - virtual：`virtualActionSchema` → `applyVirtualAction(provider, action)` → 返回最新 snapshot；
  - catalog-update：`status/check/apply/rollback` → `catalogUpdateStatusSchema`。
- `preload/index.ts`：`window.deviceAPI.adapterPlatform.{snapshot, read, write, virtual, catalogUpdate}`（typed，不暴露 ipcRenderer）。
- 无新的事件广播通道（本轮 UI 采用操作返回快照 + 手动刷新；平台日志随 snapshot.virtual.logs 返回）。

## 6. 运行时组装（`index.ts createRuntime`）

```text
adapterCatalogDir = options.adapterCatalogDir ?? app.getAppPath()/resources/adapter-catalog
try loadAdapterCatalogFromDir → 失败写 ADAPTER_CATALOG_LOAD_ERROR 并用 fallbackCatalogBundle()/fallbackVirtualProfiles()
adapterRegistry   = new AdapterRegistry(createDefaultAdapters())
virtualProvider   = new VirtualDeviceProvider({ profiles })
realRateBridge    = { read: keyboard.readReportRate, write: keyboard.writeReportRate }
realDeviceCandidates = identity.map() + hid.getSnapshot() → RealDeviceCandidate[]
adapterPlatformService = new AdapterPlatformService({ catalog, virtualProfiles, registry, virtual, realDevices, realRateBridge })
catalogRelease = new CatalogReleaseService({
  stateDir: userData/adapter-catalog, bundledCatalog: catalog, fetchImpl: createHttpFetch()(8s, ≤2MB),
  releaseUrl: --catalog-release-url | KMHUB_CATALOG_RELEASE_URL (缺省 '' → not-configured),
  appVersion: app.getVersion(), trustedKeys: --catalog-trusted-keys | KMHUB_CATALOG_TRUSTED_KEYS (JSON/文件)
})
return { ..., adapterPlatform: { service, catalogRelease, virtual: virtualProvider } }
```

`registerIpcHandlers(runtime)` 直接把 runtime（含 `adapterPlatform`）传入；打包后资源位于 `app.asar/resources/adapter-catalog/`（`electron-builder.yml files` 已含 `resources/**`；打包版 smoke 已验证加载：目录 1.0.0 / 型号 7 / 协议 6 / 适配器 6）。

## 7. CLI 与截图

| 命令 | 作用 |
| --- | --- |
| `--adapter-platform-smoke` | 无窗口 headless：临时 userData；真实只读（RS7 回报率 GET）+ 真实门控 + 虚拟添加/读取/模拟写/范围与只读门控/7 类故障中代表项/断连重连/日志/重置/隔离检查/目录更新 not-configured。29 项检查 |
| `--adapter-lab-ui-smoke` | 真实窗口加载 `?route=adapterLab`：添加虚拟磁轴、读取 1.5、写入 2（模拟成功）、注入 write-ignored → 回读不一致并恢复、日志、清空、重置、目录更新面板、诊断页入口。32 项检查 + consoleErrors=[] |
| `--hub-research` | 只读静态研究（见 03）；参数 `--brand/--model/--hub-url/--product-url/--hub-research-out` |
| `--capture --pages=adapterLab[,diagnostics] [--virtual-profile=virtual.magnetic-75] --sizes=1440x900` | 截图（可先添加虚拟设备用于统一设备列表证据）；main.tsx 对 `?theme=` 首帧同步根类，避免主题切换混合帧 |

## 8. 明确未改动 / 未开放

- 未改：RS7 协议/传输/控制服务/改键/磁轴事务、`identity/rules` 与 `evidence`、`showcase` 只输出本机在连身份、`ProfileService`、`CatalogService`、`HubController`、旧 `adapter-registry` 与 `resources/**` 安全更新链路。
- 未开放：可执行适配器（远程/本地第三方代码执行）、真实鼠标/未知键盘的写入、真实 QMK/VIA 读写、固件刷写、远程代码执行、自动安装/授权。
- 未解决旧问题（审计发现，超出本轮范围，见 00 §4/05 §4）：同型号多台 HID 合并（`hid/discovery.ts` 的 `#n` 分支不可达）；真实传输按“第一台匹配接口”打开而非 deviceKey 绑定；真实写入不经 `InterfaceLockManager`/不发事件/无持久审计；回报率/灯光 UI 入口仍按 RS7 modelId（本次未改既有 UI 门控）。
