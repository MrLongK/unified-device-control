# 05 · 跨品牌设备适配系统 · 最终验收报告（2026-12-21）

> 代码提交：`0d948dd`（feat(adapter-platform)，干净工作树）；新安装包由该提交构建（见 §5）；文档提交 `0d948dd` 之后。
> 证据目录（本地、gitignore）：`_toolchain/adapter-system-2026-12-21/`（`shots/` 4 张、`logs/` 16 份、`hub-research/` 2 份）与 `_toolchain/lead-smoke/`。
> 原任务书原文未在仓库落盘；以下按任务书章节与 12 项最终验收标准逐条对照。**模拟/虚拟验证与真机验证严格分列**。

## 0. 结论摘要

| 项 | 结果 |
| --- | --- |
| 项目审计 | ✅ `docs/adapter-system/00-project-audit.md`：现状（已完成/部分/未开发）+ 文件:行号证据 + 12 项差距 + 风险 + 模块/顺序 |
| 资料库 | ✅ 独立数据 `resources/adapter-catalog/{catalog,virtual-profiles}.json`：4 品牌 / 7 型号 / 6 协议族 / 5 虚拟档案；A–D 来源 + L0–L4 + 逐能力状态；严格 Zod + 交叉引用校验；不伪造 VID/PID（未知标 D/缺省） |
| 统一适配器 | ✅ `DeviceAdapter` + `AdapterRegistry`：ATK RS7、ATK COMPX、Generic HID、QMK Raw HID、VIA Raw HID、Virtual 六适配器；按型号/协议族/VID-PID/productIncludes 匹配；virtualOnly 隔离；无按型号复制通信代码（QMK/VIA 共享 Raw HID 帧层；RS7 复用既有协议实现） |
| 虚拟设备与协议模拟 | ✅ 5 虚拟档案（机械 QMK/VIA、磁轴、无线、游戏鼠标）；统一业务接口；7 类故障注入 + 一次性/持续；协议帧编解码 + VIA/QMK 内存模拟器；全程内存态、不写真实存储 |
| 开发者测试台 | ✅ 隐藏路由 `adapterLab`（诊断页入口；普通导航不可见）+ 四语言 85 键；统一设备/虚拟设备/能力参数/故障注入/通信日志/资源更新面板；开发版与打包版 UI smoke 32/32、consoleErrors=[]；截图 4 张 |
| 统一 API | ✅ `adapterPlatform.{snapshot,read,write,virtual,catalogUpdate}` 同时服务真实与虚拟；真实 RS7 回报率读写经既有 `KeyboardControlService` 代理（未改协议/门禁/事务）；真实写仅 L3+/write=true；未验证能力拒绝；虚拟结果恒 `simulated:true` |
| Hub 研究 | ✅ 只读静态研究模块 + 22 单测；对真实 `hub.atk.pro` 实跑产出报告（grade C，13 artifacts/9 fetched，0 过滤器——入口页为 SPA 壳，已如实记录）；不执行远程代码/WASM、不绕登录/内网 |
| 签名目录更新 | ✅ Ed25519 验签 + sha256/size + semver/minAppVersion + apply/rollback + JSONL 审计 + 损坏回退；26 单测；未知/可执行字段拒绝；**未接真实 GitHub 远端**（默认 not-configured） |
| 真机回归 | ✅ RS7 回报率只读 2000 Hz（平台 smoke）；既有 `--keyboard-ui-smoke`（详情/等尺寸/回报率/灯光）通过；既有 416 测试未改动；本轮**未执行**任何真实设备写入（不碰用户 RS7 配置） |
| 自动化 | ✅ **573/573（53 文件）**（原 416 + 新增 157）；tsc 0 错误、eslint 0 错误、build 通过；开发版与打包版：platform smoke 29/29、lab UI smoke 32/32、routes smoke 15/15、keyboard UI smoke 全 flags |
| 新安装包 | `release/KM-Hub-Setup-0.1.0.exe` **129,954,567 B** sha256 `bb1171d032834fb9e71e4ff10412fa6672a40feffc2c03d8f77b9d9382ab9372`（HEAD `0d948dd` 干净树；app.asar 含 `adapter-platform`/`adapter-catalog`/`virtual-profiles`；打包版全部 smoke 通过） |
| 总体判定 | **有条件通过**：基础设施、资料库、统一适配器、虚拟/故障/测试台、研究、签名目录更新与自动化验证完成；**真实第二品牌/QMK/VIA/COMPX 硬件验证、真实 GitHub 签名更新、安装/卸载真机、可执行适配器（明确不开放）仍为未完成/未验证**；既有架构 P0 风险见 §4 |

## 1. 实施轮次与交付物

| 轮 | 任务书要求 | 本轮完成 | 证据 |
| --- | --- | --- | --- |
| R1 | 项目审计、差异分析、实施计划 | `00-project-audit.md`；共享 Zod 契约；`catalog.json` + `virtual-profiles.json`；`catalog.ts` 校验 | 24 单测；文档 00 |
| R2 | 统一适配器架构 + 设备资料库 | `types.ts`、`adapters.ts`、`registry.ts`、`protocols.ts`、`virtual/provider.ts`、`unified-service.ts`；`catalog-release.ts`（并行）；`hub-research.ts`（并行）；`catalog-release`/`hub-research` 单测 | 157 新增单测；文档 01/02/03/04 |
| R3 | 虚拟设备 + 协议模拟 + 完整测试 | Provider（5 档案/7 故障/日志/重置）+ 协议帧/模拟器 + 统一服务事务 + CLI smoke（`--adapter-platform-smoke` 29 检查） | `tests/adapter-virtual.test.ts` 32、`adapter-protocols` 18、`adapter-unified` 18；`logs/final-platform.out` |
| R4 | 官方 Hub 研究 + 协议证据管理 | `research/hub-research.ts` + `--hub-research` + 真实 `hub.atk.pro` 实跑（grade C） | 22 单测；`hub-research/*.{json,md}` |
| R5 | 协议家族 + 统一键盘功能接口 + 安全更新 | QMK/VIA/Generic/ATK 协议族 + 统一功能模型（`functions[]` 15 种）；签名目录更新（Ed25519/rollback/audit）；开发者测试台 + 四语 | 26 单测；UI smoke |
| R6 | 自动化测试、安全更新、发布流程 | 全量门禁；开发版+打包版 smoke；NSIS 打包 + asar 核验；文档/记录 | §5；`BUILD-RELEASE.md §6.14` |

## 2. 12 项最终验收标准逐条对照

| # | 标准 | 结果 | 证据/说明 |
| --- | --- | --- | --- |
| 1 | 可以建立多个品牌的设备档案 | ✅ | 4 品牌（ATK/QMK/VIA/Generic HID）、7 型号、6 协议族；数据独立于代码；来源 A–D 与证据 ID 必填校验；QMK/VIA 为协议参考型号（不虚构 VID/PID），通用 HID 为未登记设备回退；真实已知型号 ATK 3 个来自既有证据 |
| 2 | 可以为没有实体设备的型号建立虚拟设备 | ✅ | 5 虚拟档案（含磁轴/无线/QMK/VIA/游戏鼠标）；`add` 序号化；不对应真实产品、不写入资料库真实型号 |
| 3 | 虚拟设备可以完整运行设备连接和配置流程 | ✅ | UI smoke：添加→统一列表→读（1.5）→写（2，模拟成功）→IPC 回读 2→故障 write-ignored→写→mismatch 恢复 2→日志→清空→重置；服务 smoke 29 项；32+18+29 单测/检查 |
| 4 | 可以模拟多种协议异常 | ✅ | 7 类：write-rejected / write-ignored / read-timeout / write-timeout / device-busy / invalid-data / disconnect；一次性/持续/作用域；写忽略→回读不一致→恢复；断开→重连 |
| 5 | 统一设备 API 可以同时服务真实设备和虚拟设备 | ✅ | `AdapterPlatformService` 统一 `listDevices/read/write`；同一 IPC/preload；真实（RS7/COMPX/Generic）与虚拟同时出现在 `snapshot.devices`；真实 RS7 只读 2000 Hz 实测；真实写入经既有服务代理（本轮未写） |
| 6 | 适配器可以按型号和协议家族选择 | ✅ | `AdapterRegistry.resolve`：modelId 100 / VID-PID-product 90 / 通用回退 10 等评分；virtual 按协议族→QMK/VIA/Virtual；virtualOnly 不匹配真实；`adapter-registry` 17 单测；注册表 6 适配器 |
| 7 | 不同型号的能力可以独立声明 | ✅ | 逐型号 `capabilities[]`+`functions[]`；RS7 7 能力（polling rate 统一标量；keymap/actuation/RT/deadband 结构化 L3；SOCD/DKS 只读/研究）；鼠标 3 能力（L2/L1/L0）；QMK/VIA 各 1 能力（L2）；Generic 0 能力；虚拟独立 |
| 8 | 未验证功能不会被错误开放 | ✅（本平台内） | 真实写仅 `L3+ && write && read-write && unifiedScalar`；COMPX/QMK/VIA 真实读写均 DEVICE_NOT_VERIFIED/UNSUPPORTED；RS7 结构化能力不在标量 API；虚拟只读能力拒绝写；越界/非法档位/布尔类型拒绝；虚拟结果 `simulated:true` 且文案“不代表真机验证” |
| 9 | 已有 ATK 真实设备功能没有被破坏 | ✅（既有测试 + 只读回归） | 旧 416 测试全部通过；`--keyboard-ui-smoke` 全 flags（详情 6 入口、回报率 2000 Hz、灯光只读、等尺寸、鼠标场景）；r16 协议/控制器/事务代码未改；本轮未执行真实写入（避免碰用户设备配置）；RS7 协议/写入链路改动 = 0 |
| 10 | GitHub 资源可以安全更新 | ✅（数据/新通道；未接真实远端） | 签名目录更新 26 单测（篡改/未知 key/不兼容/bundle 篡改/回滚/审计/损坏回退）；拒绝 executable 等未知字段；不执行任何远程代码；旧资源/适配器链路不变；**真实 GitHub 发布/验签闭环未验证** |
| 11 | 所有阶段都有自动化测试 | ✅（已执行） | 新增 7 个测试文件 157 项；全量 573/573；CLI smoke 29 + UI smoke 32；路由 smoke 15；打包版复跑全部通过；见 §3 |
| 12 | 真实验证与模拟验证明确区分 | ✅ | 数据：`source: real|virtual`、`simulatedOnly`、`level L0–L4`、`simulated` 结果字段；文档/UI 徽标（“虚拟设备”“仅开发/测试”“模拟写入成功，回读一致（仅虚拟环境）”“虚拟/模拟成功不代表真机验证”）；虚拟键不进入真实存储（smoke 断言）；真机证据仅 RS7 既有 E3/E4 与本次只读 2000 Hz |

## 3. 自动化与实测结果

### 3.1 门禁（HEAD `0d948dd`，2026-12-21 00:46–00:52）

| 项 | 结果 |
| --- | --- |
| `tsc --noEmit` | 0 错误 |
| `eslint .` | 0 错误 0 警告 |
| `vitest run` | **53 文件 / 573 通过**（原 46/416 未改；新增 7 文件 157 项：adapter-catalog 24、adapter-protocols 18、adapter-registry 17、adapter-virtual 32、adapter-unified 18、adapter-catalog-release 26、adapter-hub-research 22） |
| `electron-vite build` | 通过（main/preload/renderer） |

### 3.2 开发版 smoke（临时 `--data-dir`，不污染真实 `%APPDATA%\KM Hub`）

| 命令 | 结果 |
| --- | --- |
| `--adapter-platform-smoke` | `ok=true`，**29/29 检查**（真实只读 RS7 2000Hz + 虚拟全流程 + 故障 + 隔离 + 目录状态） |
| `--adapter-lab-ui-smoke` | `ok=true`，**32/32 检查**，`consoleErrors=[]`（真实窗口操作；真实设备行 3 台；虚拟添加/读写/故障/日志/重置；诊断页入口） |
| `--ui-routes-smoke` | `ok=true`，**15 路由**（新增 adapterLab）、演示开关生效、`consoleErrors=[]` |
| `--keyboard-ui-smoke` | `ok=true`，flags 全 true（connected/opened/entriesOk/layoutOk/equalSizeOk/infoOk/backFromInfo/rateOk/lightingOk/mouseLayoutOk） |
| `--hub-research`（真实只读 `hub.atk.pro`） | 报告生成：grade C；13 artifacts（9 fetched/2 failed/2 skipped）；8 脚本分析；30 端点；20 型号候选；0 过滤器/0 参数候选；来源 9 条（带 sha256）；`HUB_RESEARCH` 输出正常 |

### 3.3 打包版 smoke（`release/win-unpacked/KM Hub.exe`，与 NSIS 同源；临时 `--data-dir`）

| 命令 | 结果 |
| --- | --- |
| `--adapter-platform-smoke` | `ok=true`，29/29 检查（打包版内置资料库加载：目录 1.0.0 / 型号 7 / 协议 6 / 适配器 6；node-hid 正常读 RS7 2000Hz） |
| `--adapter-lab-ui-smoke` | `ok=true`，32/32 检查，`consoleErrors=[]` |
| `--ui-routes-smoke` | `ok=true`，15 路由，`consoleErrors=[]` |
| `--keyboard-ui-smoke` | `ok=true`，flags 全 true |

> 说明：全部 smoke 均使用临时 `--data-dir`；**本轮未对真实 RS7 执行任何写入**（平台 smoke 只 GET 回报率；既有 E4 写命令未运行）。用户真实 `%APPDATA%\KM Hub` 未被本次运行写入；真实设备状态未被修改。

### 3.4 截图（`_toolchain/adapter-system-2026-12-21/shots/`）

- `1440x900-dark-adapterLab.png` / `1440x900-light-adapterLab.png`：适配器测试台（已添加虚拟磁轴设备 `virtual:virtual.magnetic-75:1`；统一设备列出 3 台真实 + 1 台虚拟；虚拟档案 5 个；目录概要；日志含 connect 条目）。
- `1440x900-dark-diagnostics.png` / `1440x900-light-diagnostics.png`：诊断页（含「适配器测试台」入口卡片；设备扫描保持）。
- 深/浅主题一致（main.tsx 首帧同步 `?theme=` 根类后重拍；此前主题切换首帧混合帧已消除）。

## 4. 未解决问题、风险与迁移方案

### 4.1 本轮未验证 / 明确不开放（如实）

1. **真实第二品牌硬件**：无 QMK/VIA/其他品牌实体设备；QMK/VIA 仅协议参考型号（L2，虚拟验证），真实读写不开放；真实设备识别/读写需实体设备 + 官方资料。
2. **真实 COMPX 鼠标读写**：协议实现与测试向量已有，但真机 E3/E4 未完成 → 真实不开放；虚拟鼠标可模拟。
3. **真实 GitHub 签名目录更新**：未发布真实密钥/远端目录；全部用假 fetch 单测；默认 `not-configured`；真实网络/断网/多 keyId 轮换未验。
4. **可执行适配器**：**明确不开放**（无沙箱/证书/代码审查流水线；任务书要求“签名+安全检查”未具备，故退回声明式/内置驱动）。后续立项需：离线签名+公钥信任、静态扫描/人工审查、独立进程沙箱、细粒度权限、用户确认、回滚。
5. **安装/卸载真机**：新包静默安装/升级/卸载/自启动清理未重跑（用户生产安装运行中，不干扰）；第二台电脑/无设备机器真机验收未完成（本机有 RS7+鼠标）；portable 运行时未验证。
6. **真实设备写事务增强**：既有真实写入不经 `InterfaceLockManager`（仅快照展示）、不发设备事件、无持久审计；真实 RS7 回报率仍走既有服务串行队列。本轮未改真实写入链路（保护已验功能），新平台真实写也经该服务。
7. **既有 UI 门控遗留**：设备详情/功能页的回报率/灯光入口仍以 `modelId === 'atk.aero-rs7-rgb'` 判断，未改为由后端能力字段驱动（本次任务范围外，00/05 均记录）；新平台本身已用 catalog 能力状态驱动。
8. **虚拟设备不进入真实功能页**：统一 API 已服务真实+虚拟，但主界面设备详情/功能页仍展示真实 showcase；虚拟设备通过开发者测试台（adapterLab）统一视图与能力面板操作；未把虚拟设备接入侧栏/首页（避免污染真实设备语义）。
9. **协议模拟器与真实传输未打通**：QMK/VIA 帧编解码与内存模拟器已实现并测试，但虚拟读写当前走值级 VirtualIo；真实 QMK/VIA 适配器为 L2 占位（不开放）；后续接真机时复用帧实现即可。
10. **Hub 研究自动提取有限**：公开入口页为 SPA 壳；本次 0 WebHID 过滤器/0 参数候选；需人工提供已解包 chunk/官方客户端产物作为输入或扩展动态只读探测；未做多品牌 Hub 实跑。
11. **UI 写入按钮回归**：adapterLab 的虚拟写入/故障点击已自动化；主界面改键/磁轴/回报率真实写入 UI 点击本轮未重跑（上一轮已通过 E4/profile-smoke；本轮未改其代码）。
12. **四语新页面**：adapterLab 仅中文+英文键集一致性测试；未逐语言截图。

### 4.2 审计发现、但非本轮引入的架构风险（建议后续迁移）

| 风险 | 证据 | 建议迁移（不破坏现有数据） |
| --- | --- | --- |
| 同型号多台 HID 合并为 1 台（`#n` 分支不可达） | `hid/discovery.ts:28-55`；`tests/hid-discovery.test.ts:28-39` 实为合并断言 | 新增稳定 `instanceKey`（序列号/接口 path 组合）与迁移层；旧 `deviceKey` 保持为“首台”兼容键；profiles/keymaps/catalog/identity-selections 双键读写 + schemaVersion 迁移；先用临时 userData 演练 |
| 真实传输按“第一台匹配接口”打开，未绑定 deviceKey | `rs7-keyboard-transport.ts:54-63`、`compx-mouse-transport.ts`；`keyboard-control.ts:109` | 新增 `openForTarget({deviceKey, interfaces})`；服务默认切换；保留 `openDefault` 兼容测试；补“双 RS7 分别读写”测试 |
| 真实写入不经 `InterfaceLockManager`/不发事件/无持久审计 | `device/locks.ts` 仅测试与快照；`keyboard-control.ts` 单队列 | 将写事务接入 per-device 锁与事件广播/审计日志；与跨进程 E4 并发协调设计 |
| 能力/验证事实源分散（catalog/evidence/capabilities/E4 常量/featureSupport） | 00 §1；`profile/capabilities.ts`、`identity/evidence.ts`、E4 常量、catalog 各一份 | 以 `catalog.json` + 本地证据登记为未来单一来源，旧常量作为投影/兼容导出；先做一致性测试（本轮的 catalog 与既有能力状态已人工对齐并断言 RS7 唯一可写标量） |
| 基于型号硬编码的 UI 门控 | `device-detail.tsx`、`feature-rate/lighting.tsx`、`keymap/magnetic-panel` 回退常量 | 后端 `deviceFeatureSupport`（catalog 能力状态投影）→ UI 由能力驱动；保留 RS7 现有可见性；补 UI smoke |
| 真实写入依赖自动恢复（E4 写后恢复）无独立审计链 | `keyboard-control.ts`、`keymap/magnetic-controller` | 写事务审计与恢复结果持久化（userData 独立 JSONL，不含敏感数据） |

> 上述迁移均**未在本轮实施**：本轮按任务书“不破坏既有功能/协议/事务”原则，采用旁路新增；迁移需单独批准并按“备份→迁移→只读复核→回退”执行。

## 5. 新安装包与构建记录（HEAD `0d948dd`，干净树）

| 产物 | 大小 | sha256 | 说明 |
| --- | --- | --- | --- |
| `release/KM-Hub-Setup-0.1.0.exe` | **129,954,567 B** | `bb1171d032834fb9e71e4ff10412fa6672a40feffc2c03d8f77b9d9382ab9372` | 未签名；x64；NSIS；mtime 2026-12-21 01:00:38；由 HEAD `0d948dd` 干净树构建 |
| `release/KM-Hub-Setup-0.1.0.exe.blockmap` | 136,203 B | `99574ce2485ec6dedb52b7f74526ac16c905a590882e66b2ac4bce9050246a75` | 自动生成 |
| `release/win-unpacked/resources/app.asar` | 65,317,738 B | `94b2cc0da0a0e0dd0b13a7cd143d3d6c135394a6d830a2658369a269283fbb33` | grep 核验含 `adapter-platform`(12)/`adapter-catalog`(3)/`virtual-profiles`(3)；与 NSIS 同源 |
| `release/win-unpacked/KM Hub.exe` | 250,847,232 B | `3fbf54ba7b7fa377f6d7c667e747088c3e127be157fe14160bcb1081c7c4982a` | 内层可执行 |
| `release/KM-Hub-0.1.0-portable.exe` | 115,393,997 B | `600bfc49f99f5b0a8aad85c3c048ffcdbbbad8dd3892beb3819d3d4456f04a75` | 同源 out/ 重建（mtime 01:07:02）；**运行时未验证** |

- 构建命令：`pnpm run dist:nsis`（tsc + electron-vite build + electron-builder --win nsis --x64）exit 0；随后 `electron-builder --win portable --x64` exit 0。
- 旧包取代链：`4be0f669…`（61ea212）→ `af5627ed…`（ddac0e9）→ **`bb1171d0…`（0d948dd，本节）**。旧包不再交付。
- 打包版 smoke：见 §3.3（全部通过）。

## 6. 交付判定

- **有条件通过**：本轮交付的“跨品牌设备适配基础设施”（资料库/统一适配器/虚拟设备+协议模拟+故障注入/统一服务与门控/开发者测试台/Hub 研究/签名目录更新/自动化测试/新安装包）已完成并有可复核证据。
- **条件/未完成项**：第二品牌与 QMK/VIA/COMPX 真机验证；真实 GitHub 签名目录更新；新包安装/卸载真机；portable 运行时；可执行适配器（明确不开放，需独立安全立项）；既有架构 P0（同型号多台、传输绑定、真实事务锁/事件/审计）迁移未实施。
- **不得宣称**：任何虚拟/模拟成功为真机验证成功；任何未连接设备为已支持；GitHub 资源为可信可执行代码；QMK/VIA 为真实支持型号（当前仅协议参考 L2）。
