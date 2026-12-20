# 02 · 虚拟设备、协议模拟与故障注入

> 范围：`electron/main/adapter-platform/virtual/provider.ts`、`protocols.ts`、`tests/adapter-virtual.test.ts`、`tests/adapter-protocols.test.ts`、`src/renderer/src/pages/adapter-lab.tsx`、`--adapter-platform-smoke`、`--adapter-lab-ui-smoke`。
> 原则：虚拟设备与真实设备共用同一业务接口（`DeviceAdapter` / `AdapterPlatformService` / 统一 IPC）；但**虚拟/模拟成功永不等于真机验证**，且不得覆盖真实设备状态或写入真实存储。

## 1. 虚拟设备档案（`resources/adapter-catalog/virtual-profiles.json`）

| profileId | modelId | 类型 | 协议族 | 能力（模拟） | 说明 |
| --- | --- | --- | --- | --- | --- |
| `virtual.qmk-65` | `virtual.qmk-65` | keyboard | qmk.raw-hid | `keyboard.polling_rate`（rw, 125/250/500/1000）、`keyboard.keymap`（ro） | 虚拟 QMK Raw HID 机械键盘 65% |
| `virtual.via-65` | `virtual.via-65` | keyboard | via.raw-hid | `keyboard.keymap`（ro） | 虚拟 VIA 兼容键盘 65%（子集命令） |
| `virtual.magnetic-75` | `virtual.magnetic-75` | keyboard | virtual.hid | actuation(0.1–4, step0.1, rw)、rapid_trigger(bool, rw)、deadband(0.02–0.5, step0.02, rw)、polling_rate(1000/2000/4000/8000, rw)、keymap(ro)、socd(ro)、dks(ro) | 虚拟磁轴键盘 75% |
| `virtual.keyboard-wireless` | `virtual.keyboard-wireless` | keyboard | virtual.hid | polling_rate(125/250/500/1000, rw)、keymap(ro) | 虚拟 2.4G 无线键盘 |
| `virtual.mouse-gaming` | `virtual.mouse-gaming` | mouse | virtual.hid | dpi(100–26000, step100, rw)、polling_rate(125…8000, rw)、button_mapping(ro) | 虚拟游戏鼠标 8K |

- 所有虚拟能力 `simulatedOnly: true`、`level: 'L2'`、`evidenceIds: []`；virtual 档案的 `modelId` 必须以 `virtual.` 开头（校验器强制），**不对应任何真实产品**，不写入真实型号目录。
- 初始值来自 `initialValues`（校验器校验键 ⊆ capabilities 且类型与 kind 匹配）；缺省按类型回落（numeric: options[0]→min→0；boolean: false；mapping: ''）。

## 2. 虚拟设备生命周期（`VirtualDeviceProvider`）

- `add(profileId, displayName?)`：deviceKey = `virtual:<profileId>:<序号>`（按档案独立计数，从 1 递增；remove 不回收；reset 归 1）；缺省 displayName = `<profile.displayName> #<序号>`；connected=true；写 'connect' 日志。
- `remove`：写 'disconnect' 日志（“已移除虚拟设备”）；`setConnected`：切换 connected 并写 connect/disconnect 日志。
- `switchProfile`：保留 deviceKey/序号/connected/createdAt，重置值/禁用/范围/故障为新档案默认；写 'model' 日志。
- `setCapabilityEnabled`：禁用后该能力从 `view.capabilities` 过滤（`view.values` 保留），后续 read/write 抛 `UNSUPPORTED_CAPABILITY`。
- `setCapabilityRange`：仅 numeric；校验 step>0、有效 min≤max（与原范围参与合并校验）；覆盖反映到 `view.capabilities[].min/max/step`，越界写入被拒（`WRITE_REJECTED`）。
- 日志：`{ at, deviceKey, source:'virtual', operation: read|write|connect|disconnect|fault|model|reset, capabilityId?, ok, errorCode?, message, value? }`；旧→新追加，默认上限 200（超出丢最旧）；`clearLogs()`；`reset()` 清空设备/计数/故障/日志并留一条 `deviceKey:'virtual:*'` 的 reset 日志。
- 纯内存实现（不 import `node:fs`/Electron）；`snapshot()` 返回深拷贝并通过 `virtualLabStateSchema.parse`（测试断言）。

## 3. 故障注入矩阵

故障配置 `{ kind, capabilityId?, remaining: 1..1000 | null }`（`null`=持续生效；缺省 1 次）；`setFault` 指定 capabilityId 只替换该能力的旧 fault（保留 scope=all 与其它能力），缺省清空全部并设 scope=all；`none`/`clearFaults` 清除。命中后 `remaining` 非 null 则减 1，减到 0 自动移除（一次性）。

| kind | 作用操作 | 行为 | 上层（`AdapterPlatformService`）结果 |
| --- | --- | --- | --- |
| `write-rejected` | write | 不写值，抛 `WRITE_REJECTED` | `status:'rejected', errorCode:'WRITE_REJECTED'` |
| `write-ignored` | write | 不修改存储值，日志 ok（message 含 ignored） | 回读仍为原值 → `status:'mismatch', errorCode:'READBACK_MISMATCH', restored:true`；一次性故障第二次写成功 |
| `write-timeout` | write | 抛 `PROTOCOL_TIMEOUT` | `status:'error', errorCode:'PROTOCOL_TIMEOUT'` |
| `read-timeout` | read | 抛 `PROTOCOL_TIMEOUT` | 读失败 errorCode `PROTOCOL_TIMEOUT` |
| `device-busy` | read/write | 抛 `INTERFACE_BUSY` | 读/写失败 `INTERFACE_BUSY` |
| `invalid-data` | read | 抛 `INVALID_DATA` | 读失败 `INVALID_DATA`（不影响写） |
| `disconnect` | read/write | 置 `connected=false` 并抛 `DEVICE_NOT_FOUND` | 失败 `DEVICE_NOT_FOUND`；后续操作均 `DEVICE_NOT_FOUND` 直到 `set-connected` 重连 |

> 真实设备无故障注入（不向真机注入错误）；真实路径的失败恢复仍由既有 `KeyboardControlService`（读前值→写→回读→失败恢复）保证。

## 4. 协议模拟器（`protocols.ts`）

- **QMK Raw HID**：`buildRawHidReport(command, payload≤31)` → 32 字节；`parseRawHidReport(raw)`（长度必须 32）。`VirtualQmkRawHid` 实现项目定义的简单扩展子集：`0x01` get polling rate → `[0x01, hi, lo]`；`0x02` set polling rate → 校验 options 后设置并回显；未知命令/非法档位抛错。（项目扩展子集，非 QMK 官方协议；注释明确。）
- **VIA 子集**（32 字节报告，首字节命令；按公开 VIA 惯例实现，注释与文档标注“子集、需真机复核”）：
  - `0x01` 取协议版本 → 响应 `[0x01, hi, lo]`（`VIA_PROTOCOL_VERSION=0x0009`）；
  - `0x02` 取键盘信息 → `[0x02, rows, cols]`；
  - `0x03` 动态键位读取 `[0x03, layer, row, col, 0,0,0,0]` → 响应 `[0x03, layer, row, col, hi, lo]`；
  - `0x04` 动态键位写入 `[0x04, layer, row, col, hi, lo]` → 写入并回显；layer 0..15、row/col 0..15、keycode 0..0xffff 校验；未知命令/越界抛错。
  - `ViaVirtualKeyboard`：内存 4 层×8×8 键位表，`keymapSnapshot()` 深拷贝。
- 说明：`protocols.ts` 的帧编解码/模拟器是“可被真实 codec 与虚拟传输共同复用”的协议层演示；本轮虚拟设备读写走 `VirtualDeviceProvider` 的标量值通道（`VirtualAdapter/QmkAdapter/ViaAdapter` 经 `context.virtual`），未把 VIA/QMK 模拟器直接接到真实 HID 传输（真实 QMK/VIA 硬件未验证，不开放）。后续接真机时以 `ProtocolTransport` + 这些帧实现替换适配器内部读写即可。

## 5. 开发者测试台（`adapterLab` 隐藏路由）

- **入口**：诊断页「适配器测试台」卡片（`data-testid="lab-open"`）→ 隐藏路由 `adapterLab`（不进侧栏/全局导航；普通用户界面不暴露开发信息；已有 15 路由 `--ui-routes-smoke` 覆盖）。
- **页面**（`src/renderer/src/pages/adapter-lab.tsx`，全部沿用 `PageShell/SectionCard/Button/Badge/StatusDot/Input` 与语义 token；无新样式体系/无硬编码颜色）：
  - 左列：**统一设备**（真实+虚拟同一视图：名称/来源徽标/型号/协议族/适配器/能力数/验证等级；虚拟故障标记；目录概要 1.0.0 · 7 型号 · 6 协议 · 6 适配器）；**虚拟设备**（5 档案按钮、添加、列表行：显示名/deviceKey/连接状态/断开|重连/移除）；**能力与参数**（每能力：标签+id+访问/等级/模拟徽标+当前值+读取+写入目标+写入+启用/禁用开关+数值范围 min/max/step 编辑）；**资源更新（签名校验）**（当前版本/状态/签名/消息 + 检查/应用/回滚）；
  - 右列：**故障注入**（8 种 kind 按钮含 none、作用域 select（全部能力或指定能力）、注入/清除、当前故障）；**通信日志**（时间/操作/能力/ok|fail/消息/值，新在上最多 50 条、清空）；**重置测试台**（清空虚拟设备/故障/日志）。
  - 页面标题旁「仅开发/测试」徽标；`lab.unifiedHint` 明示“真实设备与虚拟设备共用同一视图；虚拟/模拟成功不代表真机验证”。
- **四语文案**：新增 `nav.adapterLab`、`nav.adapterLabDescription` 与 80+ `lab.*` 键（zh-Hans/zh-Hant/en/ja 键集与占位符完全一致，`tests/i18n.test.ts` 通过）。

## 6. 实跑结果

| 项 | 结果 |
| --- | --- |
| `tests/adapter-virtual.test.ts`（Provider） | **32/32 通过**：add/序号/displayName/remove/has、断连→读写拒绝→重连、switchProfile 重置、能力禁用、范围覆盖与越界、numeric/boolean/mapping/只读写入校验、7 类故障（一次性/持续/作用域/优先级）、write-ignored 二次写成功、日志/清空/上限/reset、snapshot schema 与隔离、纯内存 |
| `tests/adapter-protocols.test.ts`（协议/模拟器） | **18/18 通过**：QMK 帧编解码/长度/越界、VIA 0x01–0x04 编解码、ViaVirtualKeyboard get/set/未知命令/越界/回读、VirtualQmkRawHid 读写/非法档位 |
| `--adapter-platform-smoke`（开发版 + 打包版） | **29/29 检查通过**：snapshot schema、目录计数、6 适配器、真实 RS7/鼠标列出、RS7 回报率只读 2000 Hz、RS7 结构化能力写拒绝、RS7 只读 SOCD 不暴露、鼠标真实写 DEVICE_NOT_VERIFIED、目录更新 not-configured、虚拟磁轴添加/读 1.5/写 2（模拟成功+文案含“不代表真机验证”）/越界拒绝/只读拒绝、write-ignored→mismatch 恢复 2、一次性故障后二次写成功、read-timeout、write-rejected、disconnect、重连读 2.5、虚拟不在 identity/showcase/profiles、日志记录与清空、reset、真实存储无 virtual 键 |
| `--adapter-lab-ui-smoke`（开发版 + 打包版） | **32/32 检查通过、consoleErrors=[]**：页面标题、统一列表加载、真实设备行（3 台本机 HID：Z1/RS7/HID VHF Driver→Generic HID）、目录概要、选择虚拟磁轴档案、添加虚拟设备（`virtual:virtual.magnetic-75:1`）、统一列表出现虚拟行、7 能力行、读取→“读取成功：1.5”、设置目标 2→写入→“模拟写入成功，回读一致（仅虚拟环境）”、IPC 回读 value=2/simulated=true、注入 write-ignored→写入→“回读不一致”、IPC 回读恢复 2、日志 12 条、清空日志、重置清空虚拟设备、目录更新面板、诊断页入口存在且“设备扫描”保持 |
| 截图 | `_toolchain/adapter-system-2026-12-21/shots/`：`1440x900-{dark,light}-adapterLab.png`（含已添加的虚拟磁轴设备与日志）、`1440x900-{dark,light}-diagnostics.png`（含「适配器测试台」入口）；`--capture --virtual-profile=virtual.magnetic-75` |
| 文案/钥匙 | 浏览器中文界面实跑；四语键集一致由 `i18n.test` 校验；其它语言页面未逐页截图 |

## 7. 限制与未验证

- 虚拟设备仅测试/开发用途：不代表任何真实产品，不进入资料库真实型号/证据/配置；不能作为真机验证依据。
- 虚拟写事务使用 40ms settle（内存）；真实路径 settle 由既有服务决定（如键盘 12s 读回窗口）。
- 故障注入只作用于虚拟设备；真实设备错误处理沿用既有服务（本轮未改）。
- `--adapter-lab-ui-smoke` 依赖本机存在 RS7/鼠标时额外断言真实设备行；在无设备机器上该断言也接受（`realRows >= 0`），但“统一列表含真实设备”的真实效果需在有设备的机器上看（本次本机有 3 台真实 HID）。
- VIA/QMK 协议模拟器与真实固件未联调；真实 QMK/VIA 硬件读写未验证（L2 封顶）。
