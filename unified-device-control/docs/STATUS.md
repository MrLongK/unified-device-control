# 状态（STATUS）

> **最新：2026-12-21「跨品牌设备适配平台」（HEAD `0d948dd`；新安装包 `bb1171d0…`）见下方第一张表；其后「问题整合整改」「设备详情页重构 v2」「最终集成」「后续阶段」为历史记录。**

## 跨品牌设备适配平台（2026-12-21，HEAD `0d948dd`）

| 项 | 结果 |
| --- | --- |
| 项目审计（R1） | `docs/adapter-system/00-project-audit.md`：现状（已完成/部分/未开发）+ 文件:行号证据 + 12 项验收差距 + 风险/迁移建议 + 模块与实施顺序；源码核对（非仅文档/注释） |
| 资料库 / 统一适配器（R2） | 独立数据 `resources/adapter-catalog/{catalog,virtual-profiles}.json`：4 品牌 / 7 型号 / 6 协议族 / 5 虚拟档案；A–D 来源 + L0–L4 验证等级 + 逐能力状态（read/write/unifiedScalar/simulatedOnly/evidenceIds）；严格 Zod + 交叉引用校验；`DeviceAdapter` 接口 + `AdapterRegistry` 6 适配器（ATK RS7/COMPX、Generic HID、QMK Raw HID、VIA Raw HID、Virtual），按 modelId/协议族/VID-PID/productIncludes 匹配；QMK/VIA 帧编解码（32B Raw HID；VIA 子集 0x01–0x04）+ 内存模拟器；不伪造 VID/PID |
| 虚拟设备 / 故障注入 / 测试台（R3） | `VirtualDeviceProvider`：5 虚拟档案（QMK/VIA 机械、磁轴、无线、游戏鼠标）、添加/移除/切型号/连接/能力启停/范围覆盖/日志/重置；7 类故障（write-rejected/write-ignored/read-timeout/write-timeout/device-busy/invalid-data/disconnect；一次性或持续；作用域）；`AdapterPlatformService` 统一真实+虚拟列表与读写事务（per-device 锁→读前值→写→settle→回读→比对→恢复；真实 RS7 回报率委托既有 `KeyboardControlService`；真实写仅 L3+/write=true；结构化能力不在标量 API；虚拟结果恒 `simulated:true` 且注明不代表真机验证）；隐藏路由 `adapterLab`（诊断页入口、普通导航不可见）+ 四语 85 键 + 统一设备/虚拟设备/能力参数/故障/日志/资源更新面板 |
| Hub 研究（R4） | `research/hub-research.ts` 只读静态研究（仅 https/拒内网与凭据/白名单主机；抓公开页+同源脚本并记录 sha256；正则提取 WebHID 过滤器/机制/端点/型号/参数候选；A–D 分级最高 B；不执行远程代码/WASM/不触设备）；`--hub-research` 对真实 `hub.atk.pro` 实跑：grade C、13 artifacts/9 fetched、8 脚本分析、30 端点、20 型号候选、0 过滤器（入口页为 SPA 壳，已如实记录）；22 单测 |
| 签名目录更新（R5） | `CatalogReleaseService`：Ed25519 验签 + sha256/size + semver/minAppVersion + apply/rollback + JSONL 审计 + 损坏回退；拒绝 executable 等未知字段；默认 `not-configured`；26 单测（篡改签名/bundle/不兼容/未知 key/回滚/审计/损坏回退）；**未接真实 GitHub 远端** |
| 自动化与回归（R6） | **573/573（53 文件）**（原 416 未改 + 新增 157：catalog 24/protocols 18/registry 17/virtual 32/unified 18/release 26/research 22）；tsc 0、eslint 0、build 通过；开发版与打包版 `--adapter-platform-smoke` 29/29、`--adapter-lab-ui-smoke` 32/32（consoleErrors=[]）、`--ui-routes-smoke` 15/15、`--keyboard-ui-smoke` 全 flags；真实 RS7 仅只读 GET 2000 Hz（本轮未执行真实写入）；旧 416 测试/UI/协议/写入链路未改；截图 4 张 + 日志 16 份 + hub-research 报告 |
| 当前安装包 | `release/KM-Hub-Setup-0.1.0.exe`（HEAD `0d948dd`，干净树）**129,954,567 B** sha256 `bb1171d032834fb9e71e4ff10412fa6672a40feffc2c03d8f77b9d9382ab9372`；app.asar `94b2cc0d…`（65,317,738 B，含 adapter-platform/adapter-catalog/virtual-profiles）；portable `600bfc49…`（115,393,997 B，未验证运行）；打包版全部 smoke 通过；详见 `docs/BUILD-RELEASE.md` §6.14 |
| 未完成/风险 | 真实第二品牌/QMK/VIA/COMPX 硬件验证；真实 GitHub 签名目录发布/更新；新包安装/卸载真机、第二台电脑、portable 运行时；可执行适配器**明确不开放**（无沙箱/证书/审查流水线）；既有架构 P0（同型号多台合并、传输未按 deviceKey 绑定、真实写入未用 InterfaceLockManager/无事件/无持久审计）未迁移；既有 UI 回报率/灯光仍按 RS7 modelId 门控；虚拟设备不进主界面（仅测试台/统一 API）；详见 `docs/adapter-system/05-acceptance-report.md §4`。**总体：有条件通过** |

## 问题整合整改（2026-12-20 晚，HEAD `d6df615`）

| 项 | 结果 |
| --- | --- |
| 跨电脑设备隔离（P0） | 根因：首页 `showcase` 以静态型号注册表为“设备目录”遍历（无设备也输出 ATK 卡片）+ `ProfileService` 无条件播种 RS7 默认档案 + 演示 Mock 默认可见。修复：首页/侧栏/标题栏/详情只输出本机 HID 当前在连且可解析的鼠标/键盘（断开即移除）；配置档案仅对“当前连接或已有档案”型号展示/建默认档案；演示页/演示控制仅开发构建或用户「设置→演示模式」开启；移除 RS7 deviceKey 硬编码兜底。**第二台电脑/无 ATK 真机验收未完成**（空列表由 showcase/profile 单测覆盖） |
| 独立功能页与设计统一（P1–P3） | 设备详情只留概览+功能入口+原厂 Hub 入口+信息摘要；拆出独立路由 `deviceInfo`/`keymap`/`magnetic`/`rate`/`lighting`（统一 `PageShell`+`FeaturePage` 设备上下文+`SectionCard` 设计语言）；改键/磁轴由后端 `getKeyboardFeatureSupport` 门控、未连接/不支持显示空态；四语言同步新增 26+ 键；演示页默认隐藏；原厂 Hub 不嵌入主界面；旧 `keyboard-section.tsx` 堆叠组件删除；截图 16 张（1440×900 双主题） |
| 回归验证 | typecheck/lint/**test 416/416（46 文件）**/build；开发与打包版 `--ui-routes-smoke`（14 路由+演示开关，`consoleErrors=[]`）与 `--keyboard-ui-smoke`（6 功能入口、回报率 2000Hz、灯光只读原值）通过；真机写入 `--profile-smoke`（2000→1000→2000，verified）、`--keymap-e4`/`--magnetic-e4`（8/8、finalDiff=[]）全部恢复；详见 `docs/REMEDIATION-2026-12-20.md` §5 |
| 设备详情页重构 v2（2026-12-20 晚，HEAD `ddac0e9`） | 左栏合并为「设备展示 + 设备概况」单卡（名称/Logo/图片/连接状态/原厂 Hub + 品牌/设备类型/连接方式/分组紧凑两列 + 「更多设备参数」入口），删除右下独立「设备信息」卡；右栏单张「设备功能」卡只列当前支持入口；**左右两卡等宽等高**（`lg:grid-cols-2` + 同行拉伸；实测 RS7 646×553 = 646×553、鼠标 651×553 = 651×553），入口少时列表居中 + 底部「仅显示当前设备已验证可用的功能。」说明；完整参数改为 `deviceInfo` 二级页（设备识别 / 连接信息两卡）；鼠标连接方式去掉 `0x101B` 后缀；960/1280/1440 双主题截图（RS7 `after/` 12 张 + 鼠标 `after-mouse/` 12 张）；`--keyboard-ui-smoke` 新增布局/二级页/等宽等高/鼠标断言（开发版与打包版 `ok=true`、flags 全 true，含 equalSizeOk/mouseLayoutOk）；打包版 `--ui-routes-smoke` 14 路由、`consoleErrors=[]`；详见 `docs/DEVICE-DETAIL-REDESIGN-2026-12-20.md`、`docs/BUILD-RELEASE.md` §6.13 |
| 新安装包（当前交付） | `release/KM-Hub-Setup-0.1.0.exe`（HEAD `ddac0e9`，干净树）**129,900,585 B** sha256 `af5627edb6218b47afd06697d424c5236019db82b86980eac8a2a586541afe55`；app.asar `db800be5…`（65,002,255 B，含 `detail-columns`/`detail-verified-only-note`）；portable `854057fe…`（115,349,303 B，运行未验证）；旧包 `4be0f669…`/`2825cf9f…`/`68ed3157…` 已取代；**全新安装/升级/卸载/自启动清理未重跑**（用户生产安装运行中）；详见 `docs/BUILD-RELEASE.md` §6.13 |
| 未完成/风险 | 第二台电脑/无 ATK 真机、新包覆盖安装/卸载、portable 运行时、UI 写入按钮点击、回报率/灯光仍按型号（非后端能力字段）门控、真实鼠标功能页未实现、同型号多台共享档案、Mock 评审钩子残留（默认不可见）；详见 `docs/REMEDIATION-2026-12-20.md` §6 |

## 最终集成（2026-12-20）

| 项 | 结果 |
| --- | --- |
| i18n 四语言 | 简体中文/繁體中文/English/日本語；`I18nProvider` 读取 `settings.language` 即时切换并持久化；设置→外观→语言选择器；四语言全页 CDP 实测（8 主页面无溢出；CJK 仅剩官方型号/连接描述/真实 HID 产品名/语言原生名）；四语言截图 `tools/i18n-shots/<lang>/`（本地）；见 `docs/I18N.md` |
| 资源与更新 / 适配器 | 设置页「资源与更新」（真实 raw index 联调、在线/离线/校验/不自动下载、下载与打开均需确认）与「适配器」（示例 manifest 导入→预览→确认启用→撤销→重启持久化 14/14 UI smoke 通过；授权≠写入许可）；见 `docs/RESOURCES-UPDATES.md`、`docs/ADAPTERS.md` |
| 门禁 | 2026-12-20 晚（键盘改键与磁轴后）：typecheck/lint/**test 413/413（46 文件）**/build/smoke/UI smokes；此前最终验收门禁 313/313（40 文件）+ 全部 smoke 通过 |
| 键盘改键与磁轴（2026-12-20 新增） | 改键：单键映射/交换/禁用/恢复、4 层（6×16、5 空位/91 有效键）、多套配置 sets（保存/应用/重命名/删除、上限 20）、启动/重连自动恢复 active 配置、失败回读恢复；磁轴：触发点 0.10–3.40mm、RT 0.02–3.40mm、死区 0.02–0.50mm（单位 0.01mm），全局（跳过 SOCD 管理键）与单键、恢复基线、SOCD 3 槽只读；**真机 E4**：改键 `05`（F12↔F11/交换/禁用/恢复，整层 diff=0，app 层 `--keymap-e4` 通过）、磁轴 `03 96 03/07/0b`（F12 travel 1.50↔2.00、RT 0.50↔0.60、deadband 0.16↔0.20，全量 diff=0，`--magnetic-e4` 通过）、SOCD 槽 point/rt 联动（researcher E4，恢复）；能力 `keyboard.keymap/actuation/rapid_trigger/deadband` verified；SOCD/RS/OKS/AKS/MT/TGL/DKS 写入未开放；功耗/断电持久化、批量写未验证；见 `docs/KEYBOARD-CONTROL.md`、`docs/s6-evidence/keyboard-remap-magnetic-protocol.md`、`keyboard-advanced-actions.md` |
| 打包（历史包，键盘改键/磁轴；已被上文「问题整合整改」新包 2825cf9f… 取代） | `release/KM-Hub-Setup-0.1.0.exe`（HEAD `291d55a`）**129,895,676 B**，sha256 `68ed315702e292041ea24591dc50140221fd0cdeb6aa77de134cb73bdd4e0fb9`；win-unpacked app.asar `da988484…` 与 NSIS 内同源；打包版 `--smoke`/`--hid-discover`（6 设备/23 接口）/`--s6-keyboard-probe`（2000Hz/灯光原值）、`--keymap-e4`（8/8、diff=0）、`--magnetic-e4`（8/8、diff=0）、UI 只读 CDP（改键/磁轴/SOCD 3 槽）通过；**静默安装/卸载/自启动清理本轮未重跑**（用户生产安装 `E:\Apps\KM HUB` 运行中，避免覆盖；NSIS 配置/脚本与 `8605d38` §6.9 相同，仅 app.asar 变化）；portable sha `548544e4…` 未验证运行；**未签名**；见 `docs/BUILD-RELEASE.md` §6.10（§6.9 为历史） |
| 最终验收 | 2026-12-20：QA 对键盘改键/磁轴回归（HEAD `291d55a`，task-14）：全门禁绿（typecheck/lint/test **413/413（46 文件）**/build/smoke/ui:routes-smoke 10 路由/keyboard:ui-smoke/catalog:ui-smoke 21+catalog:persist-check/resources:ui-smoke 15+verify+resources:check）；真机只读基线/`--keymap-e4`/`--magnetic-e4`（no-force，各 8/8、finalDiff=[]）/服务层受控写入（F12↔F11、F12 travel 2.00↔1.50）全部通过并恢复；UI 只读 1440/1280/960 四语言无溢出；文档 `docs/QA-REPORT.md`（终版 v2.0，评分 **86/100**，结论**通过（附已知限制与未验证项）**）、`docs/TEST-CHECKLIST.md`（终版 v2.0，新增 Q1–Q22 改键、R1–R21 磁轴/高级、X1–X26）；**用户当前默认 rate=2000 Hz（用户真实设置），测试全程未改** |
| 未验证/限制 | 托盘菜单人工点击与图标位置（通知区域被 BitDock 接管）、真实登录自启、安装版自动切换复验、鼠标 Z1 E3/E4（离线）、灯光写入、断电保持（onboard_saved）、大安装包下载与真实断网、Win+D 被 BitDock 接管、TOFU 无签名、网页 Hub 分析生成适配器暂缓、适配器更新为显式确认（非自动下载安装）；干净机器/交互式向导/升级/多用户/portable 未验证；**键盘改键/磁轴**：断电/重启持久化（仅 HID 重开保持）、磁轴批量写（0d/0e）、keymap 批量 0x13/reset 0x06、SOCD/RS/OKS/AKS/MT/TGL/DKS 写入、SOCD 键独立写优先级、物理拔插重连恢复、RS/OKS/AKS 语义、自动切换/配置档案不含 keymap/磁轴 |


| 字段 | 内容 |
| --- | --- |
| 当前阶段 | **键盘改键与磁轴完成（真机 E4 通过）**：在既往成品（RS7 回报率四档、C1 配置档案、D1 设备管理、平台波次二、i18n 四语言、资源中心/更新/适配器授权、Windows 打包、QA 通过 85/100）之上，新增 RS7 **改键**（单键映射/交换/禁用/恢复、4 层、多套配置、启动重连恢复、失败回读恢复）与 **磁轴**（触发点/快速触发/死区全局与单键、SOCD 只读槽与 SOCD 管理键保护、恢复基线），能力 `keyboard.keymap/actuation/rapid_trigger/deadband` verified；SOCD/RS/OKS/AKS/MT/TGL/DKS 写入未开放；QA 回归与最终安装包重打在途 |
| 更新时间 | 2026-12-20 晚（键盘改键与磁轴；QA 回归/提交/重打安装包在途） |
| 阶段结论 | 在负责人选项 B 下实现 RS7 32B HID 报告协议模块/传输/适配器、受控 CLI、`KeyboardControlService`、`keyboard:rate-read`/`keyboard:rate-write`/`keyboard:lighting-read` IPC 与设备详情页“回报率”“灯光”卡片；真实设备 E3（GET 1000 Hz、GET 灯光）与 E4（1000→2000→回读→重开重读→恢复 1000）通过，`keyboard.polling_rate` `verified=true`、RS7 证据 `intake→verified`。随后整理全部页面文案与信息层级：去掉实现细节、证据与长说明，状态改为短标签，原「设置与诊断」拆为「设置」+「诊断」；`pnpm test` **98/98**（16 文件），typecheck/lint/build/smoke、`keyboard:ui-smoke`、`ui:routes-smoke`（9 页逐页加载，0 控制台错误）、`hid:discover` 通过；鼠标 Z1 仍休眠离线。随后完成 C1 配置档案：`ProfileStore`（本地 JSON + 备份）、`ProfileService`（自动保存/自动写入/同步状态/重连补同步/导入导出/恢复）、`profile:*` IPC 与 preload、真实「配置中心」页、设备详情回报率“选择即保存并写入”；`pnpm test` **114/114**（18 文件），`profile:smoke` 真实设备通过（1000→2000→回读→1000，备份 2 份），`ui:routes-smoke` 9 页通过；详见 `docs/C1-PROFILES.md` |
| 阶段结论 | 在 C1/S6-R1 基础上完成 D1：`catalog.json` 目录存储（分组图标/颜色/顺序/折叠覆盖、自定义名称、设备归属与排序、搜索偏好）、`catalog:*` IPC/preload、设备页分组 UI（新建/编辑/删除分组、拖拽排序与移动、卡片重命名/移动、折叠、搜索与定位、高亮）、设置页搜索开关、侧栏/标题栏/详情/设备库自定义名称；并修复 lead 实测缺陷：P1 恢复备份丢失目标（先校验读入内存再恢复前备份）、配置档案标签（最多 2 个）、备份列表默认 5 条/展开、保留份数显式保存、灯光原始值标注、重复「打开原厂 Hub」去重、侧栏品牌重复、设备库全量 HID + 支持标签、F9 断连文案、F10 移除 syncing、F11 导入大小/字段限制；F1 按 lead 四档真机 E4 结果保持 1000/2000/4000/8000。`--data-dir` 已生效；`pnpm test` **204/204**（27 文件），typecheck/lint/build/smoke、`ui:routes-smoke`、`keyboard:ui-smoke`、`catalog:ui-smoke`（18 项全部通过）、`--catalog-persist-check`（重启后持久化 ok）通过；详见 `docs/DEVICE-MANAGEMENT.md`、`docs/FIXES-2026-12-19.md` |
| 阶段结论 | **平台波次二（exec-platform）**：classifyForeground（self/desktop/app）防误切；托盘 TrayController（四语言、失败降级、resources/tray-icon.png）；closeToTray/minimizeToTray/--hidden/单实例；开机自启动（AutoStartController，回读带 path/args 修复，真机 HKCU Run 开→关并清理）；AutomationRuntime + ProfileService.activateForAutomation（不生成更改备份、未连接本地切换、失败回退、每设备 10s 冷却）；设置/自动切换契约与 IPC/preload（严格 Zod + validateSettingsPatch，内部 schemaVersion 不下发）；设置页真实开关（开机启动/最小化到托盘/关闭到托盘/自动切换）；配置中心「自动切换」总卡片 + 每设备卡片（桌面默认/关联应用/添加应用「选择程序」）；catalog:ui-smoke autoOpen 等待改轮询后 3/3 通过；导入/导出默认目录改为「文档」。真机证据：关闭→隐藏(4 进程存活)/第二实例唤起；closeToTray=false 关闭→真退出(0 进程)；Notepad→「竞技」2000 applied（app-linked，备份数不变）；KM Hub 自身→self 跳过保持 2000；未关联应用/任务栏→exit-desktop 回「默认配置」1000 applied；手动应用保持（manual-override）且切窗释放；关闭自动切换→轮询停止（活动保持 2000），重开恢复；重启持久化；--hidden 隐藏运行且自动切换生效；开机启动注册表值 electron.exe + 工程目录 + --hidden 开→关清理。详见 [docs/PLATFORM-AUTOMATION.md](PLATFORM-AUTOMATION.md) |
| 下一阶段 | lead 复核提交键盘改键与磁轴 + QA 回归 + 重打安装包；后续：SOCD/RS/OKS/AKS/MT/TGL/DKS 写入（另需 E4 批准与语义确认）、断电持久化验证、磁轴批量写、鼠标 Z1 唤醒后 E3/E4 |

## 平台波次二结果（2026-12-20 实测）

| 项 | 结果 |
| --- | --- |
| 托盘/关闭/最小化 | 托盘创建 TRAY_CREATED.created=true（图标 resources/tray-icon.png）；标题栏关闭→窗口隐藏、4 个 electron 进程存活；第二实例→原窗口 visible=true（单实例）；最小化→隐藏且前台转 Notepad；closeToTray=false 关闭→0 进程真退出（随后恢复 true） |
| 托盘点击/菜单 | 托盘菜单真实鼠标点击**未验证**：本机通知区域被 BitDock（BitTrayBlock）接管不可定位；菜单/语言/回调由 tests/tray.test.ts 8 项覆盖；「显示」用第二实例（同一 showMainWindow）验证；「退出」用 closeToTray=false 真退出链验证 |
| 自动切换（真机 RS7） | Notepad→竞技 2000 app-linked/applied；KM Hub 自身→self 跳过；DSH NEXT/任务栏→exit-desktop 回默认 1000；备份数不因自动切换增加；手动应用→manual-override 保持、切窗释放；关闭自动切换→无轮询（保持竞技 2000）；重开→回默认；重启后关联/策略保持；--hidden 下仍切换 |
| 开机自启动 | 开启：AUTOSTART_APPLY={enabled:true,ok:true,openAtLogin:true}，HKCU Run 项为 "…electron.exe" "…unified-device-control" --hidden；关闭：ok:true,openAtLogin:false，注册表项消失、app-settings.json autoStart:false（已清理，无残留） |
| 门禁（本模块） | 平台相关单测 **101 项通过**（9 文件 84 + profile-service 17）；electron-vite build 成功；--smoke、--ui-routes-smoke（9 页 0 控制台错误）、--keyboard-ui-smoke（1000 Hz）、--catalog-ui-smoke **3/3** 全部通过 |
| 全仓门禁 | 当前被 i18n 并行改动阻断：typecheck 报 tests/device-catalog.test.ts / tests/hub-view.test.ts；lint 6 error 在 device-card.tsx/device-detail.tsx/devices.tsx（i18n key 类型未收口）；全量测试 285/292（失败在 device-catalog/hub-view 与一处已修 auto-start 断言）。i18n 收口后需复跑 |
| 未验证/限制 | 托盘菜单真实点击；导入/导出/选择程序对话框默认目录的目视确认（代码已改 app.getPath('documents')）；Win+D 被 BitDock 接管（未关联应用同样走退出策略），纯桌面壳分类由单测覆盖；自动切换仅 RS7 回报率；详见 docs/PLATFORM-AUTOMATION.md §10/§12 |

## 各阶段实测结果

| 阶段 | 交付 | 实测 |
| --- | --- | --- |
| S0 | Electron + electron-vite + React + TS 骨架；node-hid 只读枚举；启动自检 | typecheck/lint/test/build 通过；Electron 与 Node 两路各枚举 23 个 HID interface |
| S1 | 语义 token（浅/深）、11 个定制 UI 原语、主题机制 | 双主题截图一致性检查通过；组件全部走自有 token |
| S2 | 7 个页面、Mock 状态闭环、26 张双主题截图 | 1280×800 / 1440×900 / 1920×1080 截图产出；写入状态（pending/success/mismatch/error）可演示 |

## 本阶段验证命令（真实结果）

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过（0 error） |
| `pnpm lint` | 通过（0 error） |
| `pnpm test` | 通过（4/4） |
| `pnpm build` | 通过；renderer 1,433.99 kB / CSS 52.78 kB |
| `pnpm smoke` | `SMOKE_OK`，crashed=false |
| `pnpm hid:enum-electron` | 通过，23 个只读接口 |
| `pnpm capture` | 26 张截图写入 docs/screenshots |

## 文档

- 计划与验收：`docs/S0-PLAN.md`
- 设计系统：`docs/S1-DESIGN-SYSTEM.md`
- Mock UI：`docs/S2-MOCK-UI.md`
- 硬件日志：`docs/HARDWARE-TEST-LOG.md`
- 只读枚举快照：`docs/reference/s0-hid-enum-electron.json` / `s0-hid-enum-node.json`

## 远端同步（公开仓库仅含必要代码）

| 项 | 值 |
| --- | --- |
| 远端 | `git@github.com:MrLongK/unified-device-control.git`（origin / main，公开） |
| 认证 | SSH ed25519（指纹 `SHA256:XR2601zX0/TnedzRmmzlxzOwzhrq6fvGwjiezqazhsg`） |
| 当前 main | 以 `git ls-remote origin refs/heads/main` 为准（2026-12-19 实测已含 S6-R1 提交；见 commit 记录） |
| 不公开（仅本地） | 合同 docx、合同提取文本（`docs/reference`）、`docs/S0-PLAN.md`、`docs/HARDWARE-TEST-LOG.md`、`docs/screenshots`、`tools/` |
| 完整历史归档 | 本地 tag `archive/full-2026-12-16`（= `1a9da57`，含 7 个提交，**不推送**） |
| 历史重写 | 2026-12-16 用 `--force-with-lease` 重写 main；远端旧对象在 GitHub GC/缓存清理前可能仍可被直接 sha 访问，如需彻底不可见应转私有 |
| 维护约定 | 每次修改用 `E:\Pro\Git\cmd\git.exe` 提交并 push；`.git/info/exclude` 已排除本地私有文件，防止误提交 |

## 环境性约束（沿用 S0 结论）

1. 启动 Electron 前必须 `unset ELECTRON_RUN_AS_NODE`。
2. Node 不在系统 PATH，pnpm 脚本需注入 DSH 运行时 Node 目录。
3. pnpm 11 配置在 `pnpm-workspace.yaml`（`allowBuilds` / `storeDir`），store 在工作区 `_toolchain/pnpm-store`。
4. electron 二进制经 npmmirror 镜像下载；无 MSVC，node-hid 走 N-API 预编译。
5. 本地 Git 为 `E:\Pro\Git`（PortableGit 2.56.1，官方 sha256 校验）；所有提交使用该 git。
## S3 结果（2026-12-16）

| 项 | 结果 |
| --- | --- |
| 交付 | Main Mock 服务（transport/adapter/registry/capability service）、typed preload、Zod IPC、设备事件、IPC 驱动渲染层 |
| 校验 | typecheck / lint / build 通过；`pnpm test` 22/22；`pnpm smoke` SMOKE_OK |
| 截图 | 26 张双主题截图已按 IPC 数据重截（设备、能力、回读值均来自 Main） |
| 已知限制 | 档案未落库、键盘参数为整机级、映射只读；真实 HID 仍只读枚举 |
| 下一阶段 | S4 真实 HID 只读发现（枚举/多 interface/插拔差集/设备锁） |
## S4 结果（2026-12-16）

| 项 | 结果 |
| --- | --- |
| 交付 | 真实 HID 异步枚举、物理设备聚合（多 interface 保留）、4s 轮询差集事件、设备锁机制、设置页只读发现卡片、`--hid-discover` CLI |
| 实测 | 23 个 HID interface → 6 个物理设备；ATK 8K Dongle 聚合 10 interface；`readOnly: true` |
| 门禁 | typecheck/lint/build 通过；`pnpm test` 30/30；`pnpm smoke` SMOKE_OK |
| 限制 | Windows 设备通知未接入（无原生模块），插拔为 4s 轮询差集；未验证任何真实设备能力 |
| 下一阶段 | S5 型号身份与能力注册（需负责人确认样机型号/固件） |
## S5 结果（2026-12-16）

| 项 | 结果 |
| --- | --- |
| 交付 | 型号规则（3 条，含证据/置信度）、身份解析（unknown/identified/ambiguous/confirmed）、用户选择持久化、设备库身份区块与候选 Dialog、`--identity-map` CLI |
| 实测 | 6 台真实设备：3 identified（RS7 medium / 8K Dongle low / Horizon low）、3 unknown；全部 readOnly |
| 门禁 | typecheck/lint/build 通过；`pnpm test` 38/38 |
| 限制 | 规则证据仅自报描述、无握手；真实型号能力登记为空；未打开任何接口 |
| 下一阶段 | S6 需负责人指定样机 + 协议证据 + 可恢复写入方案，缺一即保持只读 |
## S5 更新 · 样机确认与写入证据门禁（2026-12-16）

| 项 | 结果 |
| --- | --- |
| 鼠标样机 | 用户确认为 **ATK 烈空 Z1**（经 8K 无线接收器），身份规则已更新并标注 `confidence=low` |
| 键盘样机 | ATK RS7 RGB 仍待确认 |
| 证据门禁 | 新增 `identity/evidence.ts`；真实型号 `status='missing'` → 身份结果 `writeAllowed=false` |
| 实测 | `pnpm identity:map`：烈空 Z1 识别成功且 `writeAllowed=false`；其余 unknown/identified 同为只读 |
| S6 状态 | **阻塞**：缺固件/连接方式/协议文档或可审计抓包；在拿到前不进入真实读写 |
## S6 证据获取调查（2026-12-16）

| 项 | 结论 |
| --- | --- |
| 内核 USB 抓包 | 不可行：非管理员，USBPcap/Npcap/ETW 均需管理员 |
| 官方网页 Hub | 非 WebHID 客户端（公开 JS 0 命中），依赖厂商桌面壳 IPC |
| 厂商 ATK HUB | 已安装 Electron 应用；只读解包确认 HID I/O 在 worker（node-hid/usb），协议逻辑在 main bundle |
| 当前状态 | **S6 阻塞**：需负责人授权对厂商专有实现取证（A/B/C 三选一），未发送任何真实报文 |
| 证据位置 | 本地 `tools/atk-probe/`（解包与公开 CDN JS，仅本地，未推送） |
## S6 取证尝试（A/B，2026-12-16）

| 路径 | 结果 |
| --- | --- |
| A 静态分析（已授权） | vendor app.asar 解包完整性 3464/3464 SHA256 校验通过；确认 HID I/O 在 worker（node-hid/usb）、协议在压缩 main bundle；具体报文字段仍待逐条提取 |
| B 内核抓包 | **不可行**：GitHub Releases 下载被重置 + 非管理员无法装 USBPcap 驱动；ETW USB profile 缺失 |
| 设备操作 | 全程未运行/修改厂商程序，未打开真实接口，未发送任何报文 |
| 当前状态 | S6 仍阻塞：等 A 深挖完成或 B 在管理员会话执行 |
## S6 抓包实验（2026-12-16 暂停）

| 项 | 结果 |
| --- | --- |
| 抓包链路 | 已打通（无空格输出路径；v4/v6/v7 均产出 5–14MB 可解析 pcap） |
| 动态证据 | ~~鼠标接收器 HID SET_REPORT 捕获到（Report ID 0x08 / 17 字节 / 值 0x10、0x12、0x03，E2）~~ → **已更正**：这些是 Output Report 8 的只读查询帧（GetMouseCIDMID=0x10 / GetMouseVersion=0x12 / GetWirelessMouseOnline=0x03），非配置写入；见 `docs/s6-evidence/mouse-polling-experiment.md` |
| 键盘写入 | 该窗口未捕获到（仅 SET_IDLE 与描述符）；后续 v8/v9 已确认中断 OUT `0x03` 上的 32B 灯光/回报率报告（见下文与 `keyboard-hid-lighting-protocol.md`） |
| 阻塞 | 用户为远程环境，无法完成鼠标物理对照与可控灯光窗口；暂停实验 |
| 门禁 | 真实设备仍然 writeAllowed=false，未发起任何本产品写入 |
| 证据 | docs/s6-evidence/*.md，本地 capture/*.pcapng 未公开 |

## S6 协议还原与只读探测（2026-12-16）

| 项 | 结果 |
| --- | --- |
| 键盘协议（E1+E2） | RS7 RGB 灯光 `07 41 <effect> 00 7f ff 00 00 64`（int OUT 0x03，32B）/ GET `08 41 ...` / 回报率 `03 96 22 xx`（1/2/4/8 = 1k/2k/4k/8k）；跨重枚举回读验证；见 `docs/s6-evidence/keyboard-hid-lighting-protocol.md` |
| 鼠标协议（E1+E2 查询） | COMPX Output Report 8：wire 17B（ReportID 8 + 16B 帧），校验 `85 - sum([8, frame[0..14]]) & 0xff`；配置块 `GetEEPROM(8)/SetEEPROM(7)` @ address 0，len 10；`Re.ReportRate` 编码 `1000→1,500→2,250→4,125→8,2000→16,4000→32,8000→64`；见 `docs/s6-evidence/mouse-polling-experiment.md` |
| 代码交付 | `electron/main/adapters/atk/compx-mouse-protocol.ts`、`compx-mouse-adapter.ts`、`compx-mouse-transport.ts`；`tests/compx-mouse-protocol.test.ts`（固定向量 13 项）；`pnpm s6:mouse-probe` 只读 CLI；`--s6-mouse-verify=<hz> --confirm-write` 受控 E4 入口（显式二次确认、写后回读+重开+恢复原值） |
| 证据门禁 | `PROTOCOL_EVIDENCE` 中 `atk.mouse-liekong-z1` / `atk.aero-rs7-rgb` 从 `missing` 升到 `intake`（有来源+向量）；`status!=='verified'` → 两型号 `writeAllowed` 仍为 **false** |
| 实机只读探测 | 通过 node-hid 打开 COMPX 协议接口 usagePage 0xFF02 / usage 2（MI_01 Col05，Input/Output=17；注意 0xFF04 Col06 仅 Feature=8）；实测 `GetWirelessMouseOnline` → `online=false, rfId=3c 92 22`；`GetDongleVersion` → status=1 Fail；`GetMouseCIDMID` / `GetMouseVersion` / `GetEEPROM(0,10)` → 超时（鼠标休眠/离线，RF 无回包） |
| 边界 | 本产品只发送过只读 Get* 查询（与 HUB 周期查询同族）；未发送任何 SetEEPROM/SetCurrentConfig/灯光 SET；`writeAllowed=false` 未改；未改厂商程序 |
| 当前阻塞 | **E3/E4 需要无线鼠标在线/唤醒**（当前 `GetWirelessMouseOnline.status=0`，EEPROM 查询无响应）；这是物理条件，不是协议缺失 |
| 门禁 | typecheck / lint / build 通过；`pnpm test` **51/51**（原 38 + 13 COMPX 固定向量/适配器单测） |
| 下一步 | 负责人唤醒/打开鼠标（或确认鼠标电源/连接）后：先跑只读 `pnpm s6:mouse-probe` 得到配置块；再执行受控 `--s6-mouse-verify=<hz> --confirm-write` 完成写入→回读→重开→恢复原值；记录 HARDWARE-TEST-LOG 后更新能力 `verified` 与证据 `verified`（才允许 writeAllowed=true） |
## 方向调整：路线 A · 统一入口 + 原厂 Hub（2026-12-19）

| 项 | 状态 |
| --- | --- |
| 产品方向 | 负责人指令：第一阶段 = 统一入口 + 原厂 Hub；参数控制交由原厂 Hub |
| S0–S5 | 保留（发现、身份、Mock、UI、IPC） |
| S6 | **暂停主线**；代码/测试/证据保留；写入门禁 `writeAllowed=false` 不变 |
| 真实设备写入 | 停止写入实验；本产品未向真实设备发送任何写入命令 |
| 新主线 | S7：原厂 Hub 验证 → 界面调整 → Hub 注册表 → 回归验收（见 `docs/ROUTE-A.md`） |
| 边界 | Renderer 不直连 Node/HID；Hub 独立会话最小权限；官方来源核验；外部浏览器回退 |

## S7-B 原厂 Hub 验证（P1，2026-12-19）

| 项 | 结果 |
| --- | --- |
| 交付 | `electron/main/hub/{registry,session,controller,probe}.ts`、`--hub-probe` / `pnpm hub:probe`、`docs/S7-HUB-VERIFY.md` |
| 结论 | `embed.state = verified`（ATK HUB `https://hub.atk.pro/`，静态资产版本 3.2.37） |
| 实测 | 默认 UA 与模拟网页 UA 均加载成功（HTTP 200、标题 ATK HUB）；`navigator.hid` 可用；`getDevices()` 返回 4 个 ATK 设备（0x101B ATK Mouse 8K Dongle×1、0x1044 ATK RS7 RGB×2、0x120C ATK Horizon×1）；页面显示 ATK Horizon / ATK RS7 卡片；截图 1424×881；控制台 0 error/1 warning；网络 87 请求、0 WebSocket、0 本地请求；加载失败/崩溃 0 |
| 静态过滤器 | `useDevice-Bb8fueP-.js` 含 RS7 过滤器（vendorId 14139 / productId 4164 / usagePage 65376 / usage 97）；`filter-WLBxHWcC.js` 含 8K Dongle 接收器登记（productId 4123 / usagePage 65284 / usage 2 / receiver:true） |
| 未确认 | 烈空 Z1 的 8K 接收器型号支持（页面无对应卡片，仍 `unconfirmed`）；本地服务是否影响控制交互（加载与枚举不依赖）；官方页面自动 `open` 3 个设备，HID 报文级写入未抓包；真实控制交互未执行 |
| 边界 | 本产品 HID 写入 0；`writeAllowed=false` 未改；S6 冻结未动；探针不调用 `requestDevice`、不点击页面 |
| 门禁 | `typecheck` / `lint` / `build` 通过；`pnpm test` 51/51 |
| 下一步 | 待确认进入 S7-C（P2） |

## S7-C 界面接入（P2，2026-12-19）

| 项 | 结果 |
| --- | --- |
| 交付 | 共享 Hub strict 契约 + 6 条 IPC 信道 + preload API；`HubStore`、`lib/hub-view.ts`；首页/设备库/官方 Hub 改真实数据与入口；壳层路由/侧栏/标题栏；`docs/S7-C-UI.md` |
| 首页 | 真实 HID 设备 6 台（已识别 3 / 已匹配 ATK HUB 3）、设备卡片含 Hub 匹配/支持等级/兼容性、原厂 Hub 入口与运行状态、未确认清单、路线 A 边界；Mock 能力主视觉移除 |
| 设备库 | 真实设备筛选/搜索、身份与支持徽标、兼容性/故障提示、证据折叠、选择/确认型号仍可用；右侧注册表/图例/证据要求；Mock 设备列表与 `MOCK_HUBS` 移除 |
| 官方 Hub | 真实注册表条目（ATK HUB 3.2.37、6 条证据、WebHID 白名单、型号支持等级、本地服务实测、外部门户回退）；打开隔离窗口/系统浏览器/关闭窗口与实时状态条 |
| 端到端 | `pnpm hub:open-smoke`：`ok=true`，transitions `[loading, ready, idle]`，hubId `atk-hub`，embedState `verified`，url `https://hub.atk.pro/` |
| 截图复核 | 1440×900 浅/深各 3 页共 6 张（`tools/s7-p2-shots`，本地未入公开仓库）；修复“ATK ATK HUB”重复标题并重截 |
| 自动化 | `typecheck` / `lint` / `build` / `smoke` 通过；`pnpm test` **58/58**（9 文件；新增 hub-contracts 5 + hub-view 4；旧 mock.test 移除 2 项废弃断言） |
| 边界 | KM Hub 自身 HID 写入 0；`writeAllowed=false` 与 S6 冻结未改；官方页面自动 open 设备与 HID 报文级未抓包的限定同 S7-B；Z1 与本地服务控制依赖仍未确认 |
| 下一步 | 待进入 S7-D（P3）注册表契约补全 / S7-E（P4）回归验收 |

## S7-D 注册表与契约（P3，2026-12-19）

| 项 | 结果 |
| --- | --- |
| 交付 | `registry.ts` 增加 `models[].connection`（证据驱动：RS7 USB 有线 / Z1 2.4G 经 8K 接收器 0x101B / Horizon 待确认（官方前端登记 wired1K））；新增纯策略模块 `electron/main/hub/policy.ts` 并被 `session.ts` 复用与重导出；`hubModelSupportSchema` 增 `connection` 必填；`docs/S7-D-REGISTRY.md` |
| 测试 | 新增 `tests/hub-policy.test.ts`（5 项：来源/VID 白名单、Hub URL 精确 HTTPS、origin、外部 URL 仅 http/https、HID 白名单选取）、`tests/hub-controller.test.ts`（3 项：fallback-only 回退、浏览器失败、空白名单拒绝内嵌）、`hub-contracts` 增注册表完整性项（6 项）；`pnpm test` **67/67**、11 文件 |
| 边界 | 仍未确认项与 P2 相同；`writeAllowed=false` 与 S6 冻结未改 |

## S7-E 回归验收（P4，2026-12-19）

| 项 | 结果 |
| --- | --- |
| 发现 / 身份 | `pnpm hid:discover`：readOnly、23 接口、6 设备；`pnpm identity:map`：3 identified + 3 unknown，全部只读、`writeAllowed=false` |
| Hub 入口 | `pnpm hub:open-smoke`：`ok=true`、`hubId=atk-hub`、`embedState=verified`、`url=https://hub.atk.pro/`、transitions `loading → ready → idle` |
| 权限 / 回退 | 策略纯函数 5 项 + controller 3 项测试通过；外部仅 http/https；独立内存 Session 分区 `hub-atk`；无 preload/Node/私有 IPC |
| 截图 | 7 页 × 浅/深 × 1440×900 = 14 张（`tools/s7-e-shots`，本地）；修复设置页“当前阶段 S5”过期文案后重截；全部非空并抽查 |
| 门禁 | typecheck / lint / build / smoke 通过；`pnpm test` **67/67**；`docs/S7-E-REGRESSION.md` |
| 仍未确认 | 烈空 Z1 8K 接收器支持、Horizon 类别/能力、本地服务对控制交互的依赖、真实控制交互与 HID 报文级写入（官方页面自动 open 设备）；均不宣称支持 |

## 首页键鼠设备卡片迭代（2026-12-19）

| 项 | 结果 |
| --- | --- |
| 目标 | 参考 ATK HUB 设备卡片：首页仅鼠标/键盘；品牌 Logo、产品图与名称来自官方 Hub 资源；HID 连接状态；统一展示结构 + HubAssetService |
| 实现 | `HubAssetService`（官方来源白名单、超时/大小/类型校验、成功/失败缓存、data URL）、`HubShowcaseService`、`DevicePresenceStore`、`hub:showcase` IPC、`DeviceCard`、设备详情路由、首页/侧栏过滤（仅鼠标/键盘）；详见 `docs/HOME-DEVICE-CARDS.md` |
| 资源证据 | 官方 index/useDevice/filter chunk（3.2.37）：ATK GEAR 内联 Logo `icons/v3/common/logo.svg`；RS7 图 `rs7-rainbow-D6D8vh2r.webp`；Z1 图 `black-Bgku7NgY.webp`；官方名称 `ATK RS7` / `ATK Mouse 8K Dongle`（VGN HUB 母品牌长 Logo 已弃用） |
| 测试/门禁 | 新增 `hub-assets` 6、`device-presence` 2、`device-showcase` 4；`pnpm test` **79/79**（14 文件）；typecheck/lint/build/smoke 通过；截图 4 张（`tools/s8-home-cards-shots`，本地） |
| 边界 | 未修改 S6 HID 协议、未开启原生写入、`writeAllowed=false` 未改；资源失败使用占位，不阻断发现/渲染 |

## ATK 风格壳层与官方 Hub 主工作区重构（2026-12-19）

| 项 | 结果 |
| --- | --- |
| 视觉/结构 | 52px 深色顶栏（KM HUB 橙色闪电标识、当前键鼠设备、居中 Hub 状态胶囊、重载/外部浏览器/主题/设置/窗口控制）；侧栏默认 58px 仅核心图标，展开 216px 显示完整导航与设备切换；主工作区为真实 hub.atk.pro 官方页面；首页统计卡片、设备大卡片与设备详情页移除 |
| Hub 架构 | `HubController` 改为将官方 Hub `WebContentsView` 嵌入主窗口 `contentView`；Renderer 用 ResizeObserver + `hub:viewport` 下发工作区 bounds；仍用独立内存 Session、来源+VID 白名单、无 preload/Node/私有 IPC、外部浏览器回退 |
| 稳定性 | `dom-ready` + `did-finish-load` 双通道标 ready（去重）；HubStore layout effect 订阅、open 后短轮询与时间戳保护；关闭视图后忽略后续加载/崩溃事件 |
| 交互实测 | 侧栏展开/收起时官方 Hub 视图自适应；点击设备切换当前设备（ATK RS7 → ATK Mouse 8K Dongle → 恢复）；截图 `tools/ui-recon/kmhub-atk-{final,expanded,mouse}.png`（本地） |
| 门禁 | typecheck/lint/build 通过；`pnpm test` **80/80**（14 文件）；`pnpm smoke` 通过；`pnpm hub:open-smoke` ok=true（loading→ready→idle）；`hid:discover` 6 设备/23 接口只读；`identity:map` 3 identified + 3 unknown 全 `writeAllowed=false` |
| 备注 | Windows-MCP 未桥接，桌面验证用 PowerShell 截屏/点击；ATK HUB 客户端窗口最小化且无法由当前会话恢复，视觉参考使用官方 Web Hub 实页与用户历史截图；官方 Web Hub 当前为浅色页面，KM Hub 未改写远程页面样式；详见 `docs/ATK-UI-REFACTOR.md` |

## UI 纠偏：KM Hub 自绘主界面 + 独立原厂 Hub 窗口（2026-12-19）

| 项 | 结果 |
| --- | --- |
| 纠偏 | 撤销“将官方 Web Hub 嵌入 KM Hub 主工作区”的旧方案；主界面恢复为 KM Hub 自己的 React 组件，原厂 Hub 不再覆盖/占据主界面 |
| 主界面 | 深色 ATK 风格顶部栏 + 默认 58px 收缩侧栏（展开 216px）；默认路由 `devices`；设备主页自行绘制（鼠标/键盘卡片、官方 Logo/产品图、HID 只读状态、打开原厂 Hub 按钮）；卡片可进入自绘设备详情页 |
| 原厂 Hub | 独立 `BaseWindow`（1360×900）+ 隔离 `WebContentsView` 打开官方页面；标题 `ATK HUB — ATK 官方 Hub`；独立内存 Session、无 preload/Node/私有 IPC、来源+VID 白名单、系统浏览器回退；实际点击打开/关闭验证通过 |
| 清理 | 移除 `hub:viewport` 契约/preload/IPC、`attachHostWindow` 主窗口挂载与嵌入专用 controller 用例；`HubController` 恢复独立窗口；Renderer 的旧嵌入 HubPage 替换为自绘 Hub 入口页 |
| 测试/门禁 | `pnpm test` **79/79**（14 文件）；typecheck / lint / build / smoke 通过；`pnpm hub:open-smoke` 独立窗口 ok=true（loading→ready→idle）；`hid:discover` 只读 6 设备/23 接口；`identity:map` 3 identified + 3 unknown，全部 `writeAllowed=false` |
| 截图 | 修改前（嵌入错误方案）`tools/ui-recon/kmhub-atk-final.png`；修改后自绘主界面 `tools/ui-recon/kmhub-own-main.png`、展开侧栏 `kmhub-own-expanded.png`、独立 Hub 入口 `kmhub-own-hub.png`、独立官方窗口 `kmhub-own-hub-window.png`、设备详情 `kmhub-own-detail.png`（本地） |
| 边界 | 未修改 S6 HID 协议；`writeAllowed=false` 未改；未做 ATK 桌面客户端自动拉起（未确认安全启动契约）；原厂 Hub 仍由官方页面负责参数写入；旧嵌入文档 `docs/ATK-UI-REFACTOR.md` 已标注历史 |

## D1 设备管理 + 本轮缺陷修复（2026-12-19/20）

| 项 | 结果 |
| --- | --- |
| D1 交付 | `electron/main/catalog/{store,service}.ts`、catalog 契约/IPC/preload、`lib/device-catalog.ts`、设备页分组/搜索/拖拽/弹窗、卡片重命名/移动、侧栏/标题栏/详情/设备库自定义名、设置页搜索开关、`--data-dir`、`--catalog-ui-smoke`、`--catalog-persist-check`、`docs/DEVICE-MANAGEMENT.md` |
| 修复 | P1 恢复备份顺序（先读入内存→恢复前备份→应用）；P3 档案标签≤2、备份列表默认 5 条+展开、保留份数显式保存；P2 灯光原始值标注；P3 重复 Hub 按钮去重；P3 侧栏/标题栏品牌去重；P2 设备库全量 HID + 「支持已登记/支持未确认」；F9 断连文案；F10 移除 syncing；F11 导入 ≤256KB/≤50 字段；F1 按 lead 四档 E4 保持四档；详见 `docs/FIXES-2026-12-19.md` |
| 验证 | typecheck/lint/build/smoke 通过；`pnpm test` **204/204**（27 文件；catalog-store 9 / device-catalog 5 / 新增 restore 回归 3 + store 2）；`ui:routes-smoke` 9 页 0 控制台错误；`keyboard:ui-smoke` 通过（灯光原始值、四档、1000 Hz）；`catalog:ui-smoke` **18/18**；`--catalog-persist-check` **ok=true**（新进程同目录：分组/名称/顺序/折叠/搜索设置保持）；`--data-dir` 实测生效 |
| 未包含 | 首页未登记键鼠（设备库已全量只读可见）；未知设备无候选可选（歧义可选/已识别可确认）；真实鼠标拖拽由 lead 手工实测，自动化覆盖 API+UI 折叠/删除/搜索；真机 profile:smoke 本轮未复跑 |

## C1 配置档案、自动保存与同步（2026-12-19）

| 项 | 结果 |
| --- | --- |
| 交付 | `electron/main/profile/{capabilities,store,service}.ts`、`profile:*` IPC/preload、真实「配置中心」页（档案卡片 + 备份设置/列表 + 恢复确认 + 重命名/删除弹窗）、设备详情回报率“选择档位即自动保存并写入”与同步状态；文档 `docs/C1-PROFILES.md` |
| 行为 | 每设备独立档案；默认配置唯一；新建/重命名/复制/删除/设为默认/切换；修改后自动保存并自动写入已验证能力（回读为准）；失败标记同步失败可重试；未连接保存为等待同步，重连自动写入；更改时/定期备份（默认保留 7 份可调）、恢复前自动备份、恢复后自动回写；导入导出校验格式/版本/型号/能力/取值；型号不匹配或未验证能力拒绝 |
| 实测 | `pnpm test` **114/114**（18 文件，含 profile-store 8 / profile-service 10）；`pnpm profile:smoke` 真实设备：1000→2000（自动保存+写入+回读 2000，`已应用到设备`）→1000（回读 1000）；活动配置 `applied`；设备回读 1000；备份 2 份；`keyboard:ui-smoke` 通过；`ui:routes-smoke` 9 页通过 0 控制台错误；截图 `tools/c1-shots`（本地） |
| 未包含 | 前台应用/游戏自动切换配置；鼠标 Z1 仍离线未验证；仅 RS7 回报率进入档案（未验证能力不进入）；批量导入/单配置恢复未做 |

## UI 简洁化与文案规范落地（2026-12-19）

| 项 | 结果 |
| --- | --- |
| 原则 | 只展示设备、功能、数值与状态；去掉 HID/IPC/协议/证据/实现过程等开发者信息；辅助说明默认隐藏（Tooltip/诊断页） |
| 首页 / 设备卡片 | 标题「我的设备」；移除说明段落、只读提示与页脚；卡片只留品牌 Logo、产品图、类型、名称、状态、原厂 Hub 按钮 |
| 设备详情 | 「回报率」卡片（状态「写入已验证」、当前值、档位、写入并回读/刷新、短状态）；「灯光」卡片（只读，模式/速度/颜色/亮度原始值）；信息卡精简为型号/品牌/类型/状态/连接方式/原厂 Hub/上次发现；移除官方资源说明与长解释 |
| 设备库 | 仅显示鼠标/键盘；列表为名称+状态标签+Hub 操作；右侧仅原厂 Hub 注册表；移除 VID/PID、证据、兼容性图例、警告段落 |
| 原厂 Hub | 入口页只保留品牌、地址、打开/浏览器/重载/关闭、运行状态与支持型号；移除隔离/边界/回退说明卡片 |
| 设置 / 诊断 | 「设置」仅外观（主题/语言）、启动与行为（标注暂未开放）、关于；设备扫描、诊断信息、演示控制移入新「诊断」页 |
| 演示页 | 统一加「演示数据」标签；移除 typed IPC/Mock 传输/Main 能力定义等文案；布局/状态/能力卡片精简 |
| 验证 | `ui:routes-smoke` 9 页全部加载且 0 控制台错误；`keyboard:ui-smoke` 通过（回报率 1000 Hz、灯光只读数据）；`pnpm test` 98/98；18 张 1440×900 截图（`tools/ui-simplify-shots`，本地） |

## S6-R1 首个真实设备能力验证（2026-12-19）

| 项 | 结果 |
| --- | --- |
| 交付 | `rs7-keyboard-protocol/adapter/transport`、`control/keyboard-control.ts`、CLI `--s6-keyboard-probe` / `--s6-keyboard-verify=<hz> --confirm-write`、IPC `keyboard:rate-read`/`keyboard:rate-write`/`keyboard:lighting-read`、设备详情页“回报率（真实设备）”与“灯光状态（只读）”卡片、`keyboard:ui-smoke` |
| E3（只读） | RS7 回报率 GET → `02 96 22 01 ...` = 1000 Hz；灯光 GET → `08 41 04 00 7f ff 00 00 64 ...`（effect=4, speed=127, RGB 255/0/0, brightness=100） |
| E4（受控写入） | `--s6-keyboard-verify=2000 --confirm-write`：before 1000 → 写 `03 96 22 02` → 回读 2000 → 关闭重开接口重读 2000 → 写 `03 96 22 01` 恢复 → 回读 1000；`verified=true`；复跑前一次因重枚举失败，加回读自动重开重试后通过；详见证据文档 §7 |
| 门禁 | typecheck/lint/build/smoke 通过；`pnpm test` **98/98**（16 文件）；`keyboard:ui-smoke` ok=true（真实读到回报率 1000 Hz 与灯光 effect=4/speed=127/RGB 255,0,0/brightness=100）；`hid:discover` 6 设备/23 接口只读；`s6:mouse-probe` 鼠标 online=false 仍阻塞 |
| 边界 | 仅 `keyboard.polling_rate` 与 RS7 升级；灯光写入、断电阻留、其它档位逐档、鼠标与其它型号均未验证；`identity/evidence.ts` 的 RS7 `writeAllowed=true` 仅表示已验证能力可写 |

## 方向决定：恢复自研统一控制（选项 B，2026-12-19）

| 项 | 结果 |
| --- | --- |
| 决定 | 负责人选择选项 B：恢复“自研统一控制”主线，S6 解冻；路线 A 的“参数调整交给原厂 Hub”不再作为第一阶段定位，原厂 Hub 隔离窗口保留为补充/回退入口 |
| 文档 | 新增 `docs/STATUS-REPORT-2026-12-19.md`（现状报告）、`docs/S6-R1-PLAN.md`（解冻计划，待确认）、`docs/COMPATIBILITY.md`（兼容性矩阵）；更新 README、ROUTE-A 与 S6 FROZEN 说明 |
| 实测（2026-12-19） | typecheck/lint/build/smoke 通过；`pnpm test` 79/79；`hid:discover` 只读 6 设备/23 接口；`identity:map` 3 identified + 3 unknown 全 `writeAllowed=false`；`s6:mouse-probe` online=false、其余查询超时；未打开键盘协议接口、未发送 Set* 写入 |
| 门禁 | 真实型号仍 `intake`/`missing`，`writeAllowed=false` 未变；本轮未改代码 |
