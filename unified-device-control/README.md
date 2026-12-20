# KM Hub（KeyMouse Hub）

> 产品名：**KM Hub**（KeyMouse Hub）· 工程目录：`unified-device-control`

跨品牌键盘/鼠标统一控制平台（Windows 10/11 x64 优先）。当前进度：**S0–S5 已完成；路线 A「统一入口 + 原厂 Hub」S7-A~E 全部完成；KM Hub 自绘 ATK 风格主界面与独立原厂 Hub 入口完成（已撤销 Web 嵌入主界面方案）**（见 [docs/ROUTE-A.md](docs/ROUTE-A.md)、[docs/S7-B 验证报告](docs/S7-HUB-VERIFY.md)、[docs/S7-C 界面验收](docs/S7-C-UI.md)、[docs/S7-D 注册表契约](docs/S7-D-REGISTRY.md)、[docs/S7-E 回归验收](docs/S7-E-REGRESSION.md)、[首页键鼠卡片](docs/HOME-DEVICE-CARDS.md)、[UI 纠偏说明](docs/ATK-UI-OWN-MAIN.md)、[历史重构记录](docs/ATK-UI-REFACTOR.md)）。2026-12-19 负责人选择选项 B：恢复“自研统一控制”主线，S6 解冻；**S6-R1 完成首个真实设备能力验证：ATK RS7 RGB 回报率（读取→写入→回读→重开接口重读→恢复原值，E3/E4 通过）并接入设备详情页；灯光状态可只读查看**。原厂 Hub 独立窗口保留为补充/回退入口（见 [docs/S6-R1-PLAN.md](docs/S6-R1-PLAN.md)、[docs/STATUS-REPORT-2026-12-19.md](docs/STATUS-REPORT-2026-12-19.md)、[docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)、[证据 §7](docs/s6-evidence/keyboard-hid-lighting-protocol.md)）。同期按《UI 简洁性与文案规范》完成界面整理：只展示设备、功能、数值与状态；实现细节移入「诊断」页。**C1 配置档案完成**：每设备独立配置、修改即自动保存并自动写入已验证能力、同步状态、自动/定期备份与恢复、导入导出（见 [docs/C1-PROFILES.md](docs/C1-PROFILES.md)）。**D1 设备管理完成**：自定义名称、分组（图标/颜色/排序/折叠）、设备移动与组内排序（拖拽）、全局搜索与可配置定位（见 [docs/DEVICE-MANAGEMENT.md](docs/DEVICE-MANAGEMENT.md)）。RS7 回报率四档 1000/2000/4000/8000 均经真机 E4 验证（证据 §7.2.1）；本轮缺陷修复见 [docs/FIXES-2026-12-19.md](docs/FIXES-2026-12-19.md)。

**平台波次二（P1/C2）完成**：系统托盘、关闭/最小化到托盘、开机自启动（默认关闭）、前台应用自动切换（关联应用→切配置 / 桌面默认 / 退出策略 / 手动覆盖 / 自身与桌面过滤）、设置页真实开关、配置中心自动切换区；真机与桌面验证（含 RS7 2000↔1000 真实写入、HKCU Run 开→关清理）见 [docs/PLATFORM-AUTOMATION.md](docs/PLATFORM-AUTOMATION.md)。

**i18n 完成**：简体中文 / 繁體中文 / English / 日本語四语言（键源 zh-Hans，四语键集与占位符一致）；设置→外观→语言即时切换并持久化（preload 事件 zod-JIT 吞事件已修复）；官方名/型号/真实 HID 产品名/诊断技术值不翻译（见 [docs/I18N.md](docs/I18N.md)）。

**跨品牌设备适配平台（2026-12-21，新增旁路子系统）**：独立数据文件 `resources/adapter-catalog/catalog.json`（品牌/协议族/型号资料，A–D 来源等级 + L0–L4 验证等级 + 逐能力状态，独立于可执行代码）与 `virtual-profiles.json`（5 个虚拟设备档案：QMK/VIA 机械键盘、磁轴键盘、无线键盘、游戏鼠标）；统一 `DeviceAdapter` 接口与 `AdapterRegistry`（ATK RS7 / ATK COMPX / Generic HID / QMK Raw HID / VIA Raw HID / Virtual 六个内置适配器，按型号/协议族/VID-PID 匹配）；`VirtualDeviceProvider` 虚拟设备 + 协议模拟 + 故障注入（写被拒/写被忽略/读超时/写超时/设备忙/无效数据/断开/重连）+ 通信日志；`AdapterPlatformService` 统一真实+虚拟设备视图与读写事务（真实 RS7 回报率经既有 `KeyboardControlService` 代理；未达 L3 的真实能力一律拒绝写入；虚拟结果恒带 `simulated:true` 且不代表真机验证）；`Hub Research` 只读静态研究模块（公开 https 页面/JS 静态分析、WebHID 过滤器/端点/参数候选、A–D 证据分级，不执行远程代码）；签名目录更新（Ed25519 验签 + sha256/size + minAppVersion 兼容 + apply/rollback + JSONL 审计，不执行远程代码）。开发者测试台为隐藏路由 `adapterLab`（诊断页入口；普通导航不可见）。详见 [docs/adapter-system/00-project-audit.md](docs/adapter-system/00-project-audit.md) 及同目录 01–05 文档。**未验证**：第二品牌/真实 QMK/VIA/COMPX 写入、可执行适配器（明确不开放）、断电持久化。

**资源中心 / 更新 / 适配器授权完成**：设置页「资源与更新」（自动检查、下载与安装前确认、主程序更新不静默安装）与「适配器」（声明式 manifest 导入→预览→确认启用→撤销；授权不等于写入许可，写入仍由本地证据与已验证能力门禁约束；见 [docs/RESOURCES-UPDATES.md](docs/RESOURCES-UPDATES.md)、[docs/ADAPTERS.md](docs/ADAPTERS.md)）。

**Windows 打包**：electron-builder 26.18.0 + NSIS x64（未签名）。**当前最终交付包**：`release/KM-Hub-Setup-0.1.0.exe`（HEAD `291d55a`，含键盘改键/磁轴；129,895,676 B；sha256 `68ed315702e292041ea24591dc50140221fd0cdeb6aa77de134cb73bdd4e0fb9`）；打包版探针/改键与磁轴 app 层 E4/UI 只读已验证；**静默安装/卸载未在本轮重跑**（本机用户生产安装运行中，原因与升级路径见 §6.10）；此前 `8605d38` 包的安装/卸载/自启动清理/保留用户数据验证见 §6.9（历史）。详见 [docs/BUILD-RELEASE.md](docs/BUILD-RELEASE.md) §6.10。

**键盘改键与磁轴（2026-12-20）**：基于已验证的 RS7 HID 读写链路新增 **改键**（单键映射 / 交换 / 禁用 / 恢复默认、4 层、多套按键配置保存/应用/重命名/删除、启动与重连自动恢复 active 配置、写入失败回读恢复）与 **磁轴**（触发点、快速触发、死区；全局与单键；SOCD 只读展示与 SOCD 管理键保护；恢复基线），并接入 RS7 设备详情页「改键」「磁轴」页签。协议与证据见 [docs/s6-evidence/keyboard-remap-magnetic-protocol.md](docs/s6-evidence/keyboard-remap-magnetic-protocol.md)、[docs/s6-evidence/keyboard-advanced-actions.md](docs/s6-evidence/keyboard-advanced-actions.md)，统一能力/架构见 [docs/KEYBOARD-CONTROL.md](docs/KEYBOARD-CONTROL.md)。**真机 E4 已验证并可写**：keymap、actuation、rapid_trigger、deadband；**未开放写入**：SOCD / RS / OKS / AKS / MT / TGL / DKS（仅只读研究，SOCD 3 槽只读展示）；断电持久化、磁轴批量写未验证。

## 页面

设备（KM Hub 自绘主界面：统一的鼠标 / 键盘设备列表，按分组/排序/搜索定位；侧栏「键鼠设备」为每台设备的快捷入口，点开即进入该设备自己的页面）· 配置中心（每设备配置档案与备份）· 设备库（全部真实 HID，含未识别/未登记只读展示）· 原厂 Hub（独立窗口入口页）· 功能演示（鼠标控制 / 磁轴键盘，展开侧栏后可见）· 设置（开机启动 / 最小化到托盘 / 关闭窗口时最小化到托盘 / 自动切换真实开关）· 诊断。配置中心新增「自动切换」区：总开关与「离开应用时」策略（回到桌面默认 / 保持当前 / 恢复进入前）+ 每设备桌面默认与关联应用（选择程序/手填）。RS7 设备详情新增「改键」「磁轴」页签：改键（4 层键位、点击键修改/交换/禁用/恢复默认、按键配置 sets）与磁轴（触发点、快速触发、死区；全局/各键不同；SOCD 只读块）。

> 主界面完全由 KM Hub 自己的 React 组件绘制：设备名、产品图与品牌 Logo 来自官方资源，连接状态来自 KM Hub 自己的 HID 发现；原厂 Hub 通过独立隔离窗口打开，不占用主界面。配置中心与设备详情为真实设备数据（仅已验证能力）；功能演示页为虚构示例（页面标注“演示数据”），**不构成任何真实型号的支持或能力声明**；实现与诊断信息集中在「诊断」页。

## 结构

```
electron/main/        主进程：IPC、只读诊断、窗口控制、截图模式、原厂 Hub（注册表/隔离 Session/控制器/探测）
  platform/           应用设置存储、前台检测与分类、托盘封装、开机自启动封装
  automation/         自动切换配置校验、纯状态机、轮询控制器、接线运行时（索引/冷却/启停）
  profile/            配置档案存储与服务（含 activateForAutomation）
  resources/          资源索引 schema、校验、本地缓存、资源客户端（在线/离线回退/回滚）
  updates/            主程序更新检查/确认下载/确认打开（不静默安装）
  adapter-registry/   声明式适配器 manifest 校验与授权状态机（内置 driver 白名单）
  catalog/            设备目录（分组/自定义名/排序/折叠/搜索偏好）
  keymap/             按键配置本地存储（keymaps.json 多套 sets、keymap-baseline.json、magnetic-baseline.json）
  control/            KeyboardControlService（回报率/灯光/改键/磁轴读写事务）、keymap-controller、magnetic-controller
  adapters/atk/       RS7 协议：rs7-keyboard-protocol（回报率/灯光）、rs7-keymap-protocol（VIA keymap + 高级槽）、rs7-keymap-defaults（内置层 0 默认）、rs7-magnetic-protocol（travel/RT/deadband）
  adapter-platform/   跨品牌适配平台（旁路）：catalog（资料库加载/校验）、protocols（QMK/VIA Raw HID 帧编解码+内存模拟器）、adapters（统一 DeviceAdapter 实现）、registry（按型号/协议族选择）、virtual/provider（虚拟设备+故障注入+日志）、unified-service（真实+虚拟统一读/写事务与门控）、catalog-release（Ed25519 签名目录更新/回滚/审计）、research/hub-research（只读静态研究）、fallback（资料库加载失败兜底）
electron/preload/     最小 typed API（window.deviceAPI）；事件解析 helper（CSP 下 zod jitless）
electron/shared/      Zod 契约与 IPC 信道；adapter-platform（跨品牌适配平台 Zod 契约）；event-parse（事件安全解析）
resources/adapter-catalog/  adapter 资料库 catalog.json + virtual-profiles.json（独立数据文件，随应用打包；Zod 严格校验/交叉引用校验）
src/renderer/src/
  app/                壳层（标题栏 44px、侧栏 232px、路由）
  pages/              设备 + 设备详情（设备展示+设备概况+功能入口；完整参数在二级设备信息页）+ 独立功能页（键盘改键/磁轴设置/回报率/灯光/设备信息）+ 适配器测试台（隐藏路由，诊断页入口）+ 设备库 + 原厂 Hub + 功能演示页（仅演示模式）+ 配置中心 + 设置 + 诊断
  i18n/               四语言字典（zh-Hans 键源）、I18nProvider/useI18n、消息映射（translateMessage）
  components/ui/      深度定制 UI 原语（Button/Card/Badge/Slider/Switch/Select/Tabs/Dialog/Tooltip/Input）
  design-system/      主题 Provider
  lib/                Hub 兼容性视图模型、设备连接状态展示映射、demo-mode（演示模式开关）、use-showcase-item/use-keyboard-support（设备上下文与能力门控）
  state/              DeviceStore（演示数据）+ HubStore（Hub 状态、键鼠展示、设备目录/自定义名/分组、设备切换）+ settings-store（应用设置读取/订阅/保存）
  components/app/     页面壳、卡片、参数行、feature-page（独立功能页外壳与设备上下文）、keymap-panel/keymap-key-dialog/magnetic-panel/keyboard-rate-panel/keyboard-lighting-panel（独立功能页面板）、automation-panel（配置中心自动切换区）、resource-panel（资源与更新）、adapter-panel（适配器）
  data/               演示数据（档案 / 键盘布局）
  styles/             语义 token + 全局样式
docs/                 STATUS / STATUS-REPORT / COMPATIBILITY / KEYBOARD-CONTROL / S6-R1-PLAN / C1-PROFILES / DEVICE-MANAGEMENT / FIXES-2026-12-19 / ROUTE-A / S7-* / HOME-DEVICE-CARDS / ATK-UI-OWN-MAIN / ATK-UI-REFACTOR（历史） / S0 计划 / 设计系统 / Mock UI / 硬件日志 / 截图 / adapter-system/（跨品牌适配平台审计/设计/验证/发布报告）
```

## 命令

```bash
pnpm install
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm smoke                 # Electron 启动自检
pnpm hid:enum-node         # Node 运行时只读枚举
pnpm hid:enum-electron     # Electron 运行时只读枚举
pnpm hub:probe             # S7-B 官方 Hub 实测探测（ATK；产物写入 ../tools/hub-probe）
pnpm hub:open-smoke        # 入口回归：preload→IPC→HubController 在独立窗口打开并关闭 ATK HUB
pnpm adapter-platform:smoke # 适配平台 headless 回归（真实只读+虚拟读写/故障/隔离/签名目录状态；临时 userData，不写真实设备）
pnpm adapter-lab:ui-smoke   # 适配器测试台 UI 回归（真实窗口操作虚拟设备/故障/日志/重置；不写真实设备）
pnpm hub:research -- --brand=ATK --model=RS7 --hub-url=https://hub.atk.pro/ --hub-research-out=<dir>  # Hub 静态研究（仅 https 公开页/JS；不执行远程代码）
pnpm capture               # 截图到 docs/screenshots（1280×800 全页）
electron . --capture --pages=mouse --sizes=1440x900,1920x1080 --out=<dir>
pnpm s6:keyboard-probe    # S6-R1：RS7 键盘只读探测（GET 回报率/灯光）
pnpm keyboard:ui-smoke    # S6-R1：RS7 回报率界面回归（真实读取，不写入）
pnpm ui:routes-smoke      # 全页面回归：逐页加载并检查标题，收集控制台错误
pnpm profile:smoke        # C1：配置档案自动保存+自动写入+回读（真实设备，写入 2000→恢复 1000）
pnpm keymap:e4            # 改键 app 层 E4：F12↔F11 set/交换/恢复/配置保存应用（真实写入并恢复，整层 diff=0）
pnpm magnetic:e4          # 磁轴 app 层 E4：F12 触发点/RT + 死区 写入并恢复（真实写入并恢复，全量 diff=0）
pnpm catalog:ui-smoke     # D1：分组/自定义名/搜索/折叠/删除/设置/设备库界面回归（临时 userData；可加 --data-dir=<dir>）
pnpm catalog:persist-check -- --data-dir=<dir>  # D1：重启后只读复核（配合上一命令的同一目录）
pnpm resources:check       # 资源中心真实联调（只读：拉取远端 index 并校验；不下载/不打开）
pnpm resources:ui-smoke    # 适配器界面回归（预览→确认→撤销→重启用，临时 userData）
pnpm resources:smoke-verify -- --data-dir=<dir>  # 重启后确认已授权适配器持久化
dist:dir / dist:nsis / dist:portable  # electron-builder 打包（见 docs/BUILD-RELEASE.md）
# 测试用独立数据目录（不污染真实 %APPDATA%/KM Hub）：pnpm exec electron . --data-dir="<绝对路径>"
electron . --s6-keyboard-verify=2000 --confirm-write  # S6-R1：受控回报率写入验证（写→回读→重开→恢复）

# 平台波次二（P1/C2）：托盘/关闭最小化/开机自启动/自动切换/设置
electron . --data-dir="<绝对路径>" --hidden   # 隐藏启动（托盘+后台服务+自动切换）；再启第二实例可唤起已有窗口
# 验证日志写 stdout：TRAY_CREATED / TRAY_ERROR / APP_READY / AUTOSTART_APPLY / AUTOMATION_DECISION（filtered/switches/skipped）
```

> 平台功能说明：托盘图标为自绘 `resources/tray-icon.png`；开机启动默认关闭（开启写 HKCU Run 当前用户项，关闭即移除）；自动切换默认开启但没有任何设备配置时不轮询；关闭窗口/最小化行为由设置中的「关闭窗口时最小化到托盘」「最小化到托盘」控制。详见 [docs/PLATFORM-AUTOMATION.md](docs/PLATFORM-AUTOMATION.md)。

## 远端同步（GitHub）

- 远端：`git@github.com:MrLongK/unified-device-control.git`（`origin`，公开仓库，默认分支 `main`）
- 认证：SSH 专用密钥 `%USERPROFILE%\.ssh\id_ed25519_github`（ed25519，指纹 `SHA256:XR2601zX0/TnedzRmmzlxzOwzhrq6fvGwjiezqazhsg`），`~/.ssh/config` 固定 `IdentityFile` + `IdentitiesOnly yes`；仓库级 `core.sshCommand` 指向 `E:/Pro/Git/usr/bin/ssh.exe`
- 首次推送验收（2026-12-16）：远端 `refs/heads/main` = 本地 HEAD = `d6c44c0ee680e0c8288f6de0dbe36aa36ef2805f`，`git status -sb` 为 `## main...origin/main`
- 日常同步：

```bash
E:/Pro/Git/cmd/git.exe -C "E:/Data/DSH-Work/Workspace-KM Hub" add -A
E:/Pro/Git/cmd/git.exe -C "E:/Data/DSH-Work/Workspace-KM Hub" commit -m "<说明>"
E:/Pro/Git/cmd/git.exe -C "E:/Data/DSH-Work/Workspace-KM Hub" push
```

- 不会推送的内容：`_toolchain/`（pnpm store/electron 缓存）、`node_modules/`、`out/` 构建产物（均由 .gitignore 拦截，已用 `git check-ignore` 核实）。
- **公开仓库只含必要代码与源码**：合同文档（docx 及其提取文本）、内部计划 `docs/S0-PLAN.md`、硬件测试日志、验收截图、`tools/` 均保留在本地，由 `.git/info/exclude` 排除，不进公开历史；完整历史归档在本地 tag `archive/full-2026-12-16`。

## 本机环境注意事项

1. **必须先 `unset ELECTRON_RUN_AS_NODE`**，否则 electron 以纯 Node 运行（`require('electron').app` 为 undefined）。
2. Node 不在系统 PATH：运行 pnpm 脚本前把 DSH 运行时 `node/bin` 加入 PATH，否则依赖 postinstall 找不到 `node`。
3. pnpm 11 设置只读 `pnpm-workspace.yaml`（`allowBuilds`、`storeDir`）；store 固定在工作区 `_toolchain/pnpm-store`。
4. electron 二进制从 npmmirror 镜像下载（GitHub 直连本机不可用）。
5. 无 MSVC：node-hid 3.x 使用 N-API 预编译产物；源码编译原生模块需先装构建工具。
6. 本地 Git：`E:\Pro\Git\cmd\git.exe`（PortableGit 2.56.1.windows.2，sha256 与官方 release 一致）。
7. **直接启动 `electron.exe` 必须用绝对路径**：本机 Windows 11 build 26300 上以相对路径启动会在 `app.whenReady()` 前以 `0x80000003`（退出码 `-2147483645`）崩溃；`pnpm` 脚本内部解析为绝对路径，手工调用请用绝对路径。
8. 本机 `webContents.debugger` 的 CDP `Network.enable` 会挂起；`--hub-probe` 的网络观测改用 `session.webRequest`。
9. 测试隔离：`--data-dir=<绝对路径>` 会把 `userData` 指向该目录（目录/档案/设置等数据均写入其中）；不传则使用默认 `%APPDATA%/KM Hub`。`catalog:ui-smoke` 默认用系统临时目录并自动清理。

## 安全边界

- 设备发现与身份识别只枚举，不打开协议接口、不做探测性写入。
- 原生写入仅对已通过真实设备 E3/E4 验证的具体型号与能力开放（当前：ATK RS7 RGB 的回报率、改键 keymap、触发点 actuation、快速触发 rapid_trigger、死区 deadband）；写入后必须回读确认，不一致/失败时尝试恢复原值；未验证型号/能力保持只读。SOCD / RS / OKS / AKS / MT / TGL / DKS 仅研究/只读展示，未开放写入；改键/磁轴门禁与事务见 [docs/KEYBOARD-CONTROL.md](docs/KEYBOARD-CONTROL.md)。
- Renderer 只能通过 `window.deviceAPI` 固定方法通信，契约由 Zod(strict) 校验；Renderer 禁止 import electron/node-hid/Node API（ESLint 强制）。
- 官方 Hub 使用独立内存 Session + 独立 WebContentsView（无 preload/Node/私有 IPC）；WebHID 仅对白名单来源 `https://hub.atk.pro` 与 VID `0x373B` 放行，离开来源的导航阻断并回退系统浏览器；未通过内嵌验证（`embed.state=fallback-only`）时只使用系统浏览器外部打开。
- 自动切换仅写入档案内已验证能力（当前 RS7 回报率），未验证设备/能力不参与；自身窗口（self）与检测失败不触发切换；关闭自动切换即停止轮询；自动切换不生成更改备份；手动应用只在当前前台不变期间保持。
- 开机自启动仅写当前用户 HKCU Run（默认关闭；关闭时移除）；托盘不可用时自动降级（关闭/最小化拦截不生效）；导入/导出与「选择程序」对话框默认目录为「文档」。
## 阶段进度

| 阶段 | 状态 |
| --- | --- |
| S0 技术验证与骨架 | 完成 |
| S1 Design System | 完成 |
| S2 高保真 Mock UI | 完成（26 张验收截图） |
| S3 Mock 服务与 IPC | 完成（typed preload + Zod IPC + MockTransport/Adapter + 写入事务 + 设备事件） |
| S4 真实 HID 只读发现 | 完成（23 接口 → 6 设备，4s 轮询差集） |
| S5 型号身份与能力注册 | 完成（3 条规则 / 6 设备解析 / 选择持久化，全部只读） |
| S6 真实设备协议研究 | **S6-R1 完成**（2026-12-19 选项 B 解冻）：ATK RS7 RGB 回报率 E3/E4 通过并接入应用；鼠标 Z1 待唤醒；未验证能力保持只读 |
| S7 统一入口 + 原厂 Hub | 完成（S7-A 冻结 / S7-B 验证 `embed.state=verified` / S7-C 界面接入 / S7-D 注册表与契约 / S7-E 回归验收；文档见 `docs/S7-*.md`） |
| C1 配置档案与同步 | 完成（每设备档案、自动保存/自动写入、同步状态、备份/恢复、导入导出；未含前台应用自动切换；见 `docs/C1-PROFILES.md`） |
| D1 设备管理 | 完成（自定义名、分组/图标/颜色/顺序/折叠、移动与拖拽、全局搜索定位、搜索开关；见 `docs/DEVICE-MANAGEMENT.md`） |
| 平台模块（exec-platform 波次一） | 已交付独立模块与单测（app-settings-store / foreground / automation-config / profile-automation / automation-controller / autostart） |
| 平台波次二（P1/C2） | **完成**（托盘/关闭与最小化到托盘/开机自启动/前台自动切换/设置页真实开关/配置中心自动切换区；真机 RS7 2000↔1000 自动切换、自身跳过、退出策略、手动覆盖、关闭停轮询、重启持久化、--hidden、HKCU Run 开→关清理；见 `docs/PLATFORM-AUTOMATION.md`） |
| i18n（四语言） | **完成**（四语字典约 6xx 键、语言选择器即时切换并持久化、四语言全页实测无溢出；官方名/连接方式/真实产品名/诊断技术值不翻译；见 `docs/I18N.md`） |
| 资源中心 / 更新 / 适配器授权 | **完成**（设置页两张卡片；示例适配器导入→预览→确认→撤销→重启持久化真实验证；真实 raw index 拉取校验；主程序更新不静默安装；见 `docs/RESOURCES-UPDATES.md`、`docs/ADAPTERS.md`） |
| 打包（Windows） | **通过**（electron-builder 26.18.0 NSIS x64 + portable；--dir/安装/卸载/只读探针/保留 `%APPDATA%/KM Hub` 已验；未签名；见 `docs/BUILD-RELEASE.md`） |
| 键盘改键与磁轴 | **完成（真机 E4）**（改键：单键映射/交换/禁用/恢复、4 层、多套配置、启动重连恢复、失败回读恢复；磁轴：触发点/快速触发/死区全局与单键、SOCD 只读槽与 SOCD 管理键保护；能力 `keyboard.keymap/actuation/rapid_trigger/deadband` verified；未开放 SOCD/RS/OKS/AKS/MT/TGL/DKS 写入；见 `docs/KEYBOARD-CONTROL.md`、`docs/s6-evidence/keyboard-remap-magnetic-protocol.md`） |