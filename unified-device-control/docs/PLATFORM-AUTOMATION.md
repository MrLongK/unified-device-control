# 平台基础与前台自动切换（P1/C2：托盘、关闭最小化、开机自启动、前台自动切换、设置）

> 日期：2026-12-20 · 状态：**波次一模块 + 波次二接线与真机验证完成；工作区改动待 lead 复核提交**（本代理未 commit/push）。
> 本轮（波次二）改动文件见 `15；共享文件（contracts / ipc / preload / main index / profile service / renderer 设置与配置中心）均由 exec-platform 在本轮按接线清单修改，未触碰其他代理的文件（package.json、.gitignore、electron-builder.yml、packaging/、release/、scripts/generate-icons.mjs、devices.tsx、device-detail.tsx、library.tsx 等）。
> 说明：任务期间 i18n 代理并行接线（dictionaries/routes/device-catalog/hub-view 等）。本轮全量 typecheck/lint/test 的部分失败来自其进行中的改动，见 `11；平台模块与新增测试 84/84 通过。

## 1. 模块与交付物

| 文件 | 职责 | 测试 |
| --- | --- | --- |
| `electron/main/platform/foreground.ts` | 前台检测（PowerShell 一次性检测）；纯函数 `parseForegroundJson` / `normalizeForegroundApp` / `normalizeProcessName` / `normalizeExecutablePath`；`classifyForeground(app, own)`（self / desktop / app） | `tests/foreground.test.ts`（16） |
| `electron/main/automation/profile-automation.ts` | 自动切换纯状态机 `ProfileAutomationEngine`：关联匹配、桌面默认、退出策略（desktop/keep/restore）、手动覆盖、多设备、失败回退、幂等；默认 `enabled=true`（未配置设备/关联前不轮询不切换） | `tests/profile-automation.test.ts`（13） |
| `electron/main/automation/controller.ts` | 轮询控制器 `AutomationController`：检测 → 分类（self 跳过 / desktop→null / app 原样）→ 状态机 → 应用配置；失败回退重试；手动切换通知；`handleForeground` | `tests/automation-controller.test.ts`（10） |
| `electron/main/automation/config.ts` | 自动切换配置默认值 / 严格解析 / 校验（`parseAutomationConfig`、`validateAutomationConfig`、`getDefaultAutomationConfig`、`AUTOMATION_LIMITS`、`EXIT_BEHAVIOR_LABEL`） | `tests/automation-config.test.ts`（9） |
| `electron/main/automation/runtime.ts`（新） | 接线运行时 `AutomationRuntime`：档案快照 → 索引、启停条件、每设备 10s 失败冷却、设置变更重配、档案变更重配、手动切换转发、状态摘要 | `tests/automation-runtime.test.ts`（8） |
| `electron/main/platform/app-settings-store.ts` | 应用设置：`language` / `autoStart` / `minimizeToTray` / `closeToTray` / `foregroundPollMs` / `automation`；`validateSettingsPatch` / `applySettingsPatch`；`userData/app-settings.json` | `tests/app-settings-store.test.ts`（9） |
| `electron/main/platform/auto-start.ts` | 开机自启动：`buildLoginItemSettings` + `AutoStartController`（注入 Electron app）；**本轮修复 Windows 回读查询参数**（`path`/`args` 与写入一致） | `tests/auto-start.test.ts`（6） |
| `electron/main/platform/tray.ts` | 托盘薄封装 `TrayController` + `createElectronTrayAdapter`：四语言菜单（显示 KM Hub / 打开原厂 Hub 可选 / 退出）、左键/双击显示、失败降级、幂等销毁 | `tests/tray.test.ts`（8） |
| `electron/main/profile/service.ts` | 新增 `activateForAutomation(deviceKey, profileId)`：不生成更改备份；未连接本地切换 pending 返回 true；已连接写入失败返回 false 并回退活动配置；已是活动且有 pending 时尝试补写 | `tests/profile-service.test.ts`（17，含新增 5） |
| `electron/shared/contracts.ts` | 新增设置/自动切换契约与通道（`automationConfigSchema`、`appSettingsSchema`、`settingsPatchSchema`、`settingsUpdateResultSchema`、`settingsChangedEventSchema`、`pickedExecutableSchema`；`settings:get`/`settings:update`/`events:settings-changed`/`automation:pick-executable`） | `tests/settings-contracts.test.ts`（5，新） |
| `electron/main/ipc.ts` | 新增 handlers：`settings:get` / `settings:update` / `automation:pick-executable`；`profile:activate` 成功后通知手动切换；`broadcastSettingsChanged`；契约字段剥离内部 `schemaVersion` | 由平台测试与 smoke 覆盖 |
| `electron/preload/index.ts` | 暴露 `getSettings` / `updateSettings` / `onSettingsChanged` / `pickExecutable` | 同上 |
| `electron/main/index.ts` | 单实例锁、`--hidden`、托盘创建与降级、close/minimize 拦截、自启动同步、自动切换 runtime 启停与重配、设置广播、档案变化重配、手动切换通知、退出清理 | CLI smoke / 真机 `10 |
| `src/renderer/src/state/settings-store.tsx`（新） | `useAppSettings`：读取、订阅、保存（失败保留原值并显示首条问题） | — |
| `src/renderer/src/components/app/automation-panel.tsx`（新） | 配置中心「自动切换」总卡片（开关 + 离开应用时）+ 每设备卡片（桌面默认、关联应用列表、添加应用 Dialog、选择程序） | UI smoke |
| `src/renderer/src/pages/settings.tsx` | 真实开关：开机启动、最小化到托盘、关闭窗口时最小化到托盘、自动切换；搜索两开关补 `aria-label` | `catalog:ui-smoke` 断言 |
| `src/renderer/src/pages/profiles.tsx` | 接入自动切换总卡片与每设备卡片（真实 IPC 持久化） | `ui:routes-smoke` / `catalog:ui-smoke` |
| `resources/tray-icon.png` / `packaging/icon.ico` | 自绘 32×32 托盘图标 / 应用图标（已存在，直接使用，未覆盖） | 图标加载校验（`10.1） |
| `scripts/generate-icons.mjs` | 图标生成脚本（自绘橙底白闪电，无厂商素材；保留不动） | 生成产物 sha256 见 `7 |

**未包含/未触碰**：多语言界面文案（layout i18n 由 i18n 代理进行；托盘菜单四语言已具备）、打包/安装器（researcher）、资源中心/更新/适配器导入（其他人）。

## 2. 前台检测与自身/桌面过滤

### 2.1 检测方式

- `ForegroundDetector.detect()`：固定 PowerShell 脚本（`-EncodedCommand` UTF-16LE），`GetForegroundWindow` + `GetWindowThreadProcessId` + `GetWindowText` + `GetClassName` + `Get-Process`；`[Console]::OutputEncoding=UTF8`；超时 3000ms；失败/超时/非 Windows 返回 `null`；只读当前前台窗口，不枚举后台进程。
- 单次耗时实测 247–269ms（PowerShell 启动开销为主）；1000ms 轮询约 25% 墙钟在等待 PowerShell，CPU 低。

### 2.2 分类规则 `classifyForeground(app, own)`

| 顺序 | 条件 | 结果 |
| --- | --- | --- |
| 0 | `app` 为 null/undefined（无前台窗口） | `desktop` |
| 1 | 归一化进程名 ∈ `own.processNames`（默认 electron / km hub / kmhub / km-hub）**或** 归一化可执行路径 = `own.execPath` | `self` |
| 2 | 进程名 ∈ SearchHost / ShellExperienceHost / StartMenuExperienceHost / LockApp / TextInputHost | `desktop` |
| 3 | 进程名 = explorer 且类 ∈ Progman / WorkerW / Shell_TrayWnd / Shell_SecondaryTrayWnd | `desktop` |
| 4 | 其余（含 explorer 的 CabinetWClass / ExploreWClass / 其它类） | `app` |

- 接线时 `own = { execPath: process.execPath }`（开发模式是 electron.exe；打包后是 KM Hub.exe）。
- 控制器语义：self 完全跳过（不调状态机、不改配置、不写设备，返回 `filtered:'self'` 空决策）；desktop 映射为 `null` 交退出策略；app 原样；检测抛错/超时保持现状并返回 `null`（不当作桌面，避免误切）；`handleForeground` 与 `pollOnce` 共用逻辑。

### 2.3 真机证据（2026-12-20）

| 场景 | 实测输出 | 分类 |
| --- | --- | --- |
| KM Hub 自身窗口（开发 electron，进程 78472，`KM Hub · KeyMouse Hub`） | `AUTOMATION_DECISION={"filtered":"self","foregroundKey":null,...,"switches":[],"skipped":[]}` | `self` |
| Notepad（前台 Notepad，进程路径 `C:\Program Files\WindowsApps\...\Notepad.exe`） | `filtered:"app", foregroundKey:"notepad|c:/program files/windowsapps/.../notepad.exe", appLinkId:"notepad"` | `app`（按进程名回退命中，见 `3.1） |
| DSH NEXT（未关联应用，`E:\Pro\DSH NEXT\DSH NEXT.exe`） | `filtered:"app"`，未关联 → 按退出策略回桌面默认 | `app` 未匹配 |
| 任务栏/桌面壳前台（Win+B 聚焦任务栏时） | 日志出现 `{"filtered":"desktop","foregroundKey":null,...,"switches":[{"profileId":"…","reason":"exit-desktop"}]}` | `desktop` 真实触发（explorer 任务栏） |
| 文件资源管理器窗口（非桌面类） | 日志出现 `{"filtered":"app","foregroundKey":"explorer|c:/…"}` | `app`（按规则，会触发退出策略） |

- Win+D 在本机被第三方 Dock（BitDock）接管，前台落为 BitDock.exe（未关联应用）→ 同样按退出策略回桌面默认；纯桌面 Progman/WorkerW 与开始菜单/锁屏的分类由单测覆盖（`tests/foreground.test.ts` 16 项）。

## 3. 自动切换状态机与匹配

配置模型（`config.ts` 严格校验）：`{ enabled, exitBehavior: 'desktop'|'keep'|'restore', devices: { [deviceKey]: { desktopProfileId?, appLinks: [{ id, processName, executablePath?, profileId, label? }] } } }`。

### 3.1 关联匹配（本轮调整：两轮，路径优先、进程名回退）

`matchAppLink` 改为两轮：
1. 第一轮：带 `executablePath` 且与前台可执行文件**完整路径一致** → 命中（同名不同路径时精确路径规则优先）；
2. 第二轮：按**进程名**匹配（同类按配置顺序取第一条）。

原因（真机发现）：Windows 11 Notepad 的 `C:\Windows\System32\notepad.exe` 是存根，实际运行路径为 `C:\Program Files\WindowsApps\microsoft.windowsnotepad_...\Notepad.exe`；“选择程序”得到的路径与前台路径不同；若路径不匹配即判失败，Notepad 等应用永远无法命中。故路径作为精确优先线索，进程名作为必填主键兜底。代价：同名不同路径且只有一条路径规则时，另一路径的同名进程也会命中（已由单测明确记录）。

### 3.2 状态机规则（13 项单测）

- 仅在关联命中的前台切到该配置（`app-linked`）；同一前台重复观察幂等（`unchanged`）；同一配置关联多应用不重复写；
- 未匹配（桌面或未关联应用）且当前在应用配置：`desktop` → 桌面默认（`exit-desktop`）；`keep` → 保持当前并进入 `hold`（后续未匹配不再切回）；`restore` → 恢复进入应用前的配置（`exit-restore`）；已在桌面/非应用状态则只切桌面默认（`desktop-default`）；
- 手动覆盖（`manualSwitch`）：记录「手动配置 + 当前前台键」；当前前台不变期间跳过（`manual-override`）；前台一变立即释放并恢复自动。接线：`profile:activate` 成功后调用（手动应用由 `ProfileService.activate` 写设备，控制器不重复写）；
- 关闭自动切换（`enabled=false`）：不产生切换；重新启用时清理手动/进入前记录；
- 多设备独立；关联指向已删除配置 → `profile-missing` 跳过；
- 应用失败 → `notifyApplyFailed` 回退，下次观察重试；
- 默认 `enabled` 改为 **true**（devices 为空时无动作）；原型污染设备键在契约与状态机两层拒绝。

## 4. 自动切换配置 schema（`config.ts`）

`parseAutomationConfig` 严格（IPC 边界另由 Zod strict 校验）：顶层仅 `enabled/exitBehavior/devices` 且必填；`devices` ≤64 台、键 `[A-Za-z0-9:._#-]` 1–160、禁原型键；每设备仅 `desktopProfileId/appLinks`；`appLinks` ≤64 条，字段 `id/processName/executablePath/profileId/label`；`processName` 必填 trim 非空 ≤128；`profileId` 1–80 `[A-Za-z0-9._-]`；路径 ≤1024 归一化小写正斜杠；label ≤48；重复关联合并并给 warnings。`validateSettingsPatch` 给错误路径加 `settings.` 前缀（如 `settings.automation.devices.<key>.appLinks[0].processName`）。

## 5. 设置存储与 IPC 契约

- 字段/默认：`language` zh-Hans、`autoStart` false、`minimizeToTray` true、`closeToTray` true、`foregroundPollMs` 1000（500–5000）、`automation` 默认 enabled=true/devices={}。文件 `userData/app-settings.json`，原子写、损坏改名 `.corrupt-<ts>` 回退、订阅通知、`get()` 返回克隆。
- 写入严格校验：`validateSettingsPatch`（契约 `settingsPatchSchema` strict：字段均可选；automation 必须是**完整对象** `{enabled,exitBehavior,devices}`，防部分更新清空关联；`foregroundPollMs` 整数 500–5000）。
- 内部 `schemaVersion` 不下发：IPC `toPublicSettings` 剥离后按 `appSettingsSchema` strict 解析；`broadcastSettingsChanged` 同理。
- `settings:update` 流程：Zod strict → `validateSettingsPatch` →（若有 `autoStart`）先写系统登录项并回读，失败返回 `ok:false + issues` 且**不改设置** → 写设置 → 返回 `{ ok, message, issues, settings }`。失败/成功都带当前完整 settings。
- `automation:pick-executable`：主进程 `dialog.showOpenDialog`（filters exe）→ `{ executablePath, processName, label }`（取消返回 null）。
- `profile:activate` 成功后 → `notifyAutomationManual(deviceKey, profileId)` → `engine.manualSwitch`。
- 设置变更统一广播 `events:settings-changed`，index 侧订阅后更新托盘语言、重配自动切换、广播；renderer hook 刷新。

## 6. 开机自启动（AutoStartController）

- Windows 打包：`{ openAtLogin, path: execPath, args?: ['--hidden'] }`；开发：`{ openAtLogin, path: execPath, args: [appPath, '--hidden'] }`；macOS 仅打包版；Linux 不支持。
- **本轮修复**：Windows 回读必须用与写入相同的 `{ path, args }` 调 `getLoginItemSettings`（否则 Electron 用默认 argv 比较，会误报 `openAtLogin:false` → 出现「已写注册表但被判失败、设置未保存」的假失败，并留下未清理的登录项）。已由单测覆盖（开发模式含 appPath 与 `--hidden`）。
- 接线：启动时仅当 `settings.autoStart===true` 调用 `apply(true)`（幂等）；设置页切换时由 IPC 先调 `applyAutoStart`，失败不保存设置。日志 `AUTOSTART_APPLY=…` / `AUTOSTART_SYNC=…`。
- **真机证据（`10.3）**：开启后 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 出现 `electron.app.Electron` = `"…\electron.exe" "E:\…\unified-device-control" --hidden`（开发模式名称由 Electron 取 `app.name`；安装包内为产品名）；关闭后该值删除、设置回到 `autoStart:false`。**测试后已清理为关闭，无残留注册表项。**

## 7. 托盘与图标

- `TrayController`（注入 `TrayAdapter`）：菜单「显示 KM Hub」/「打开原厂 Hub」（本轮接线**未传** `onOpenHub`，故不出现；能力保留）/ 分隔线 /「退出」；左键与双击 → `onShow`；四语言标签；create/destroy 幂等；创建失败返回 false + `onError`；回调异常隔离；销毁/重建后旧事件不再触发。`createElectronTrayAdapter({ Tray: 子类包装, Menu, nativeImage })` 在 index 装配（Tray 构造签名与 `unknown` 注入类型差异用子类包装兼容）。
- 接线：`iconPath = app.isPackaged ? join(process.resourcesPath,'tray-icon.png') : join(app.getAppPath(),'resources','tray-icon.png')`；`tooltip 'KM Hub'`；`onShow = showMainWindow`；`onQuit = () => { isQuitting = true; app.quit() }`；`onError` 写日志 `TRAY_ERROR`；启动日志 `TRAY_CREATED={created,iconPath,language}`。
- **降级**：托盘未创建时 `closeToTray/minimizeToTray` 不生效（关闭即退出）；测试中托盘创建成功（`TRAY_CREATED.created=true`）。
- 图标：`resources/tray-icon.png` 32×32 RGBA 700 B sha256 `f4dfc195…1b`；`packaging/icon.ico`（与 build/icon.ico 同内容）7 帧 106,883 B sha256 `c036e8c6…72`；Node 解析 + PowerShell `System.Drawing` 加载验证过（波次一）；本轮直接使用，未覆盖。

## 8. 主进程接线（`electron/main/index.ts`）

- **单实例**：正常 GUI 模式在入口最早处 `requestSingleInstanceLock()`，失败 `app.quit()`；`second-instance` → `showMainWindow()`。所有 CLI/smoke 模式（`isCliMode`，含 enumerate/smoke/capture/discover/identity/s6-*/keyboard-ui/routes/profile/catalog/hub 等）不加锁、不建托盘、不启动自动切换，行为不变。
- `--data-dir` 在取锁前设置 userData：不同数据目录实例互不干扰（测试用临时目录）。
- `--hidden`：`createWindow({ show: !isHiddenLaunch })`（`ready-to-show` 才 show）；托盘与后台服务/自动切换照常。
- 窗口事件：`close` → 若 `!isQuitting && tray.created && closeToTray` 则 `preventDefault + hide`，否则标记 `isQuitting=true` 让窗口真正关闭；`minimize` → 若 `tray.created && minimizeToTray` 则 `window.hide()`（Electron minimize 事件不可取消；先最小化再隐藏，`showMainWindow` 会 `restore+show+focus`）；`closed` 清空 `activeWindow`。
- `showMainWindow()`：存在 → restore/show/focus；不存在 → `createWindow({show:true})`。
- 启动顺序：`createRuntime()` → 自启动同步（仅 true 时）→ 托盘创建 → 前台检测器 + `AutomationRuntime` → `registerIpcHandlers({...runtime, applyAutoStart, notifyAutomationManual})` → 设置订阅 → `createWindow` → 定时备份 → HID 启动并补同步 → `automation.initialize(settings)` → `APP_READY` 日志。
- 设置订阅（`settings.subscribe`）：`broadcastSettingsChanged`、`tray.updateLanguage`、`automationRuntime.reconfigure(next)`（重配状态机；轮询间隔变化重建控制器；按启停条件 start/stop）。启停条件：`automation.enabled && Object.keys(automation.devices).length > 0`。
- 档案变化：`ProfileService` 的 `emit` 接 `handleProfileChanged` → 广播 `profile:changed` + `automationRuntime.onProfilesChanged()`（重建索引 → `engine.configure` → 运行中立即评估）；档案 CRUD/默认/关联变更后不丢自动切换。
- 手动切换：`profile:activate` 成功 → `automation.manualSwitch`（仅记录，不重复写设备）。
- 应用失败：`AutomationRuntime.applyProfile` 调 `activateForAutomation`；失败（false/抛错）→ 每设备冷却 `AUTOMATION_COOLDOWN_DEFAULT_MS=10s`（冷却期内直接返回 false 不写设备）；成功清除冷却。
- 退出：`before-quit` 置 `isQuitting=true`、停自动切换、停 HID/档案服务、销毁托盘；`window-all-closed`：托盘存在且未退出 → 保持后台；否则清理并 `app.quit()`（`closeToTray=false` 与托盘退出都走「标记退出 → 窗口关闭 → window-all-closed 清理 → quit」）。
- 日志标签（stdout，供真机验证）：`TRAY_CREATED` / `TRAY_ERROR` / `APP_READY` / `AUTOSTART_APPLY` / `AUTOSTART_SYNC` / `AUTOMATION_DECISION`（含 filtered/foregroundKey/appLinkId/switches/skipped）/ `AUTOMATION_ERROR` / `AUTOMATION_DETECT_ERROR` / `AUTOMATION_INIT_ERROR`。

### 8.1 `ProfileService.activateForAutomation`

- 已是活动配置：无 pending 或未连接 → 返回 true 不写；有 pending 且在线 → 尝试补写并返回是否 verified；
- 切换：`store.setActive`（值标 pending）→ 未连接：本地切换、返回 true；已连接：`syncActive`（写入→回读，复用 `writeReportRate`）；全部成功/无待写 → true；失败/回读不一致 → 回退活动配置到切换前并返回 false；
- **不生成“更改时备份”**（手动 `activate` 仍会备份）；发生异常返回 false。
- 仅写入档案已验证能力（当前 RS7 `keyboard.polling_rate`），未验证能力不进入档案、不写入。

## 9. UI 接线

- **设置页**（`settings.tsx`）：
  - 外观：主题（localStorage 不变）、语言显示「简体中文」（i18n 后接）；设备：搜索时展开分组 / 搜索时打开设备页（均补 `aria-label`，真实开关）；
  - 启动与行为：开机启动、最小化到托盘、关闭窗口时最小化到托盘（真实开关，保存中禁用，失败显示一行原因并回到实际值，不假成功）；
  - 自动切换：前台应用自动切换配置开关；
  - 不暴露轮询间隔等高级项（保持简洁）。
- **配置中心**（`profiles.tsx` + `automation-panel.tsx`）：
  - 顶部「自动切换」卡片：标题 + 开启/关闭徽标 + 开关 + 「离开应用时」分段（回到桌面默认 / 保持当前 / 恢复进入前，tooltip 短句）；
  - 每设备卡片：桌面默认配置下拉（「档案默认」= 不写 `desktopProfileId`；或选具体档案）；关联应用列表（应用名/短路径、使用配置下拉、删除）；空态「暂无关联」；「添加应用」Dialog：选择程序（系统文件对话框选 .exe，自动填名称/进程名/路径）、应用名称、进程名（必填）、可执行文件路径（可选）、使用配置；添加即持久化；删除/改配置/改桌面默认即持久化；
  - 保存统一走 `updateSettings({ automation: nextFullConfig })`（完整对象）；失败显示首条 issue 短句。
- **设置状态 hook**（`state/settings-store.tsx`）：读取 `getSettings`、订阅 `onSettingsChanged`、保存后回填 `result.settings`；失败保留当前状态并显示首条问题；`saving` 期间禁用开关防连点。
- 证据（DOM，`10.4）：设置页 6 个开关 `aria-label` 与状态正确；配置中心显示「自动切换 开启 / 离开应用时 回到桌面默认 保持当前 恢复进入前 / ATK RS7 RGB / 自动切换 开启 / 桌面默认配置 默认配置 / 关联应用 / 记事本 …/system32/notepad.exe 竞技 / 添加应用」。

## 10. 真机 / 桌面验证（2026-12-20 00:20–01:55，临时数据目录 `_toolchain/platform-test-data`）

> 全部验证以独立 `--data-dir` 临时目录启动真实 Electron 应用，并通过 CDP 读取界面/调用 preload API、PowerShell 读窗口/注册表、真实键盘/点击切换前台、真实 RS7 写入/回读；测试后设备恢复 1000 Hz、自启动清理为关闭、测试实例已退出、无残留 electron 进程。

### 10.1 托盘与进程生命周期

| 项 | 结果 |
| --- | --- |
| 托盘创建 | 启动日志 `TRAY_CREATED={"created":true,"iconPath":"…resources/tray-icon.png","language":"zh-Hans"}`（Electron `Tray` 实例化成功；图标文件加载校验见 `7） |
| **托盘菜单/图标点击** | **未验证**：本机通知区域被 BitDock（`BitTrayBlock`，UIA 无子节点）接管/遮挡；无法可靠定位 KM Hub 图标；Win+B+Enter 打开溢出只见 BitDock/网易UU远程/蓝牙设备。**如实记录**：托盘菜单项、四语言、`onQuit`/`onShow` 回调由 `tests/tray.test.ts` 8 项覆盖，但未被真实鼠标点击 |
| 关闭按钮 → 托盘 | CDP 点击标题栏 `button[aria-label="关闭"]`（调用 `window:control close`）→ PowerShell：主窗口 `MainWindowHandle=0 / 标题空`（隐藏），`electron` 进程 4 个仍存活（main+GPU+utility+renderer）；HID 后台服务继续运行 |
| 托盘「显示」恢复（等效路径） | 关闭态启动第二实例 → 第二进程快速退出（仅缓存告警），原进程（pid 78472）窗口 `visible=true`、`hwnd=139201420`、`minimized=false`；单实例锁 + `second-instance` → `showMainWindow` 生效（托盘 `onShow` 使用同一函数） |
| 最小化按钮 | 点击 `button[aria-label="最小化"]` → 窗口隐藏（`MainWindowHandle=0`、4 进程存活），前台自然切到 Notepad；符合 minimizeToTray=true |
| closeToTray=false → 真退出 | 设置页点关闭「关闭窗口时最小化到托盘」（`closeToTray:false` 已持久化）→ 点标题栏关闭 → 2.5s 后 `0` 个 electron 进程、后台 job `completed`；再次启动后设置仍为 false；随后通过设置页恢复 true |

### 10.2 自动切换（真实 RS7 + 真实前台切换）

测试配置（临时数据目录）：默认配置 1000 Hz；新建「竞技」2000 Hz；桌面默认 = 默认配置；关联应用 = Notepad → 竞技（exe 路径选 `C:\Windows\System32\notepad.exe`，真机前台路径为 WindowsApps 包路径 → 由进程名回退命中）。手动/自动写入均以回读为准（`activateForAutomation` 走 `writeReportRate`）。

| 步骤 | 前台 | 观测（profiles snapshot + 日志） |
| --- | --- | --- |
| 建立档案 | — | 手动「激活竞技 + 设 2000」回读 verified；「切回默认」回读 1000 verified；备份 4 份（均为手动更改备份） |
| 启用自动切换 | Notepad | `updateSettings` 保存成功（devices 1、link notepad→竞技）；轮询后：`switches:[{profileId:"…2-5sb4",reason:"app-linked"}]` → 活动配置「竞技」`2000:applied`；备份仍 4 份（自动切换不产生备份） |
| **Alt-Tab / 聚焦 KM Hub 自身** | KM Hub（electron） | `filtered:"self"`、`switches:[]`、`skipped:[]`；活动配置保持「竞技」2000 applied；无写入、无状态变化（连续多轮均 self） |
| 切到未关联应用 | DSH NEXT | `filtered:"app"`、`switches:[{profileId:"…1-rwg8",reason:"exit-desktop"}]` → 活动配置「默认配置」`1000:applied`；备份 4 份 |
| 桌面壳前台 | 任务栏（explorer，Win+B 聚焦时） | 日志 `filtered:"desktop"`、`foregroundKey:null`、`switches:[{reason:"exit-desktop"}]` → 默认配置 1000 |
| 手动覆盖保持 | Notepad（仍在前台） | 手动 `activateProfile` 回读 verified 1000 → 活动默认（`source:manual`）；随后多轮 `skipped:[{reason:"manual-override"}]`，保持默认 1000 不被自动切回；此手动操作产生 1 份更改备份（4→5） |
| 手动覆盖释放 | DSH NEXT | 前台变化后 `skipped` 不再含 manual-override（`unchanged`）；手动记录释放；再切回 Notepad → `app-linked` 回「竞技」2000 applied；再切 DSH → `exit-desktop` 回默认 1000 |
| 重启持久化 | 重启应用（同一数据目录） | `APP_READY: automationEnabled=true, automationDevices=1, pollMs=1000`；`getSettings` 含关联/桌面默认；启动时前台为自身 → 连续 `self` 跳过；聚焦 Notepad → `switches:[{reason:"app-linked"}]` → 「竞技」2000 applied；备份 5 份不变 |
| 关闭自动切换 | Notepad→先切到竞技 2000；关闭开关后切 DSH | 关闭后 `getSettings.automation.enabled=false`；切到 DSH 等 4s：活动配置**保持「竞技」2000**、日志无新 `AUTOMATION_DECISION`（轮询已停）；重新开启（DSH 前台）→ `exit-desktop` 回默认 1000 |
| --hidden 启动 | 隐藏启动后聚焦 Notepad | `APP_READY hidden=true`、`TRAY_CREATED.created=true`；所有 electron 进程 `HWND=0`（无可见窗口）；CDP 可访问；隐藏期间自动切换仍生效：活动变「竞技」2000 applied；随后启动第二实例 → 原实例窗口 `visible=true` |
| 最终设备状态 | — | 活动配置「默认配置」`1000:applied`；`readKeyboardReportRate` 实测 `1000`；备份 5 份；测试实例已退出（0 electron） |

失败/边界实测：自动切换真机未触发写入失败（2000↔1000 均 verified）；失败回退、10s 冷却、冷却期不写、到期重试、抛错冷却由 `tests/automation-runtime.test.ts` 覆盖。

### 10.3 开机自启动（真机注册表）

| 步骤 | 结果 |
| --- | --- |
| 设置页点「开机启动」开 | `AUTOSTART_APPLY={"enabled":true,"ok":true,"openAtLogin":true,"error":null}`；`getSettings.autoStart=true`、开关 `aria-checked=true` |
| 注册表读回 | `reg query HKCU\Software\Microsoft\Windows\CurrentVersion\Run`：`electron.app.Electron    REG_SZ    "E:\…\electron.exe" "E:\…\unified-device-control" --hidden`（路径 + 参数与预期一致；开发模式值名由 Electron app.name 决定） |
| 设置页点「开机启动」关 | `AUTOSTART_APPLY={"enabled":false,"ok":true,"openAtLogin":false,"error":null}`；`getSettings.autoStart=false`、开关 `false`；`reg query` 中该项已消失（仅 `---END---`）；`app-settings.json` `autoStart:false` |
| 清理 | 已保持关闭；无残留注册表项（`reg query` 匹配 0 条） |

- 首轮曾因回读参数不一致报「登录项状态与期望不一致」并留下注册表项、设置未保存；修复后第二轮验证通过，并已通过「开→关」清理归零。**注意**：开发模式注册的是 `electron.exe + 工程目录 + --hidden`，仅用于验证；打包后以安装 exe 为准，安装路径变化需重新开关；卸载清理待安装包阶段验证。

### 10.4 设置/配置中心 UI

- 设置页开关（DOM `aria-label` → `aria-checked`）：搜索时展开分组 `true`、搜索时打开设备页 `false`、开机启动 `false`、最小化到托盘 `true`、关闭窗口时最小化到托盘 `true`、自动切换 `true`（随后通过真实点击逐一验证了开机启动/关闭到托盘/自动切换，见 `10.2/`10.3）。
- 配置中心 DOM：`自动切换 开启` / `离开应用时 回到桌面默认 保持当前 恢复进入前` / `ATK RS7 RGB` / `自动切换 开启` / `桌面默认配置 默认配置` / `关联应用` / `记事本 …/system32/notepad.exe 竞技` / `添加应用` / 档案卡「默认配置 回报率 1000 Hz 当前 已应用」「竞技 回报率 2000 Hz 应用 设为默认」。
- 「选择程序」系统文件对话框与导入/导出对话框的**实际默认目录**：本轮改为 `app.getPath('documents')`（导出 `join(documents, fileName)`）与代码审查通过；**未用人工点击系统对话框逐项确认默认目录**（测试中通过 IPC 直接配置关联；对话框打开需人工交互）。请 lead 或用户在验收时顺带目视确认：导出默认在「文档」且文件名保留 `ATK-<配置名>.json`、导入默认在「文档」、选择程序默认在「文档」。

## 11. 回归与门禁（真实结果）

| 命令 | 结果 |
| --- | --- |
| `vitest run`（本模块 9 个文件） | **84/84 通过**：foreground 16、controller 10、config 9、tray 8、app-settings 9、auto-start 6、profile-automation 13、runtime 8、settings-contracts 5（另有 `profile-service.test.ts` 17 项含新增 5 项；合计平台相关 101 项通过） |
| `electron-vite build` | 成功（renderer 1,561.40 kB / CSS 61.90 kB；main/preload 构建通过） |
| `electron . --smoke` | `SMOKE_OK`，crashed=false，exit 0 |
| `electron . --ui-routes-smoke` | 9 页全部 `ok:true`，`consoleErrors:[]`；settings 页含「启动与行为」，profiles 页含「自动切换」；exit 0 |
| `electron . --keyboard-ui-smoke` | `ok:true`；回报率 1000 Hz（当前）、灯光只读；exit 0 |
| `electron . --catalog-ui-smoke` ×3（各自临时 `--data-dir`） | **3/3 全部通过（exit 0）**：含 `search auto-open detail: ok`、`settings reflect saved`、`platform switches present`、`settings toggle persisted`。修复：autoOpen 步骤由固定 `pause(900)` 改为每 100ms 轮询 `main h1 == 设备详情` 且含设备名（超时 4s）；设置开关断言改用 `aria-label` 精确读取 |
| `pnpm test`（全仓，含 i18n 并行改动） | **35/38 文件、285/292 通过**；失败 7 项：5 项来自 i18n 代理进行中的 `tests/device-catalog.test.ts`（2）与 `tests/hub-view.test.ts`（supportLabel→supportLabelKey，4）——非本模块；1 项为 `auto-start.test.ts` 新增断言位置错误（已修，本模块 9 文件重跑 84/84）；其余为 device-catalog 解析相关。i18n 接线完成后需 lead 复跑全量 |
| `pnpm typecheck`（全仓） | 当前被 i18n 进行中改动阻断：`tests/device-catalog.test.ts`（TS2554 多处）、`tests/hub-view.test.ts`（`supportLabel` 不存在，应为 `supportLabelKey`）。本模块负责人范围无类型错误（tsc 报错仅上述文件） |
| `pnpm lint`（全仓） | 当前 6 error 均在 i18n 进行中文件：`device-card.tsx:147`、`device-detail.tsx:360`、`devices.tsx:650/721/722/818`（unsafe assignment，error typed value，来自 i18n key 类型未收口）；本模块修改文件 0 error |

> 结论：本模块自身门禁（类型/静态/构建/平台单测/平台相关 smoke）全部通过；全仓门禁与全量单测需等 i18n 代理收口后复跑。

## 12. 已知限制与未验证

1. **托盘菜单真实点击未验证**（见 `10.1）：BitDock 接管通知区域；托盘创建=true、图标加载、菜单模板与回调单测通过；「显示」恢复由第二实例（同一 `showMainWindow`）真实验证；「退出」由 `closeToTray=false` 真退出路径（同一 `isQuitting + `before-quit`/`window-all-closed` 清理链）验证。
2. **桌面/Win+D**：本机 Win+D 被 BitDock 接管 → 前台为 BitDock.exe（未关联应用，同样走退出策略）；纯 Progman/WorkerW、开始菜单、锁屏由单测覆盖；任务栏（`Shell_TrayWnd`）真实前台已触发 `desktop`。其余桌面壳未逐一实拍。
3. **导入/导出/选择程序对话框默认目录**未人工目视确认（见 `10.4）；代码已改为文档目录。
4. **Win11 Notepad 路径**：System32 存根 vs WindowsApps 实际路径 → 关联匹配按进程名回退（`3.1）；同名不同路径的应用无法只靠路径区分。
5. **检测开销**：每次 PowerShell ≈0.25s；1000ms 轮询约 25% 墙钟等待（CPU 低）；后续可换常驻 watcher（`detectForeground` 接口不变）。检测失败/超时保持现状（不误切）。
6. **自动切换写入副作用**：仅 RS7 回报率进入档案；写入触发设备短暂重枚举，冷却 10s + 幂等 + 同值不写（`KeyboardControlService`）降低风险；实测 2000↔1000 写入均 verified。
7. **手动/自动边界**：手动切换只在当前前台不变期间保持；前台一变即恢复自动（UI 用短标签/无长说明；本次未在设备详情加「自动/手动/桌面」来源标签——可选后续）。
8. **自启动**：开发模式注册项名称 `electron.app.Electron`；打包/安装/卸载清理待安装包阶段（researcher）；项目目录移动后旧注册表项失效需重新开关（已文档说明）。
9. **i18n**：语言值与托盘菜单四语言已持久化/使用；界面文案 i18n 由 i18n 代理接线；设置页语言暂显示「简体中文」。
10. **多设备**：状态机/运行时/冷却按设备键独立；真机仅 RS7 一台可配；鼠标 Z1 离线未验证（不进入档案/自动切换）。
11. **编辑中的他人文件**：`electron/main/index.ts` 等共享文件现含本代理改动；请 lead 复核时按 `15 清单区分并发改动（i18n 代理的 dictionaries/routes/device-catalog/hub-view 等不在本代理范围）。
12. **未提交**：按 lead 指示未 commit/push；改动全在工作区。

## 13. 使用与验证命令

- 启用/配置：设置 → 自动切换开关；配置中心 → 每设备「自动切换」区设桌面默认、关联应用（选择程序或手填进程名/路径）、使用配置；离开应用时在配置中心顶部选择策略（三选一，两处共享同一份 automation，改后读回刷新）。
- 手动应用配置（配置中心「应用」/设备详情档位）：当前前台不变期间保持；切到其他窗口后恢复自动。
- 退出：托盘菜单「退出」（真实点击未验证）或关闭「关闭窗口时最小化到托盘」后点 X；真正退出会停止 HID 监测与自动切换。
- 测试隔离：`pnpm exec electron . --data-dir="<绝对路径>"`；验证日志（`TRAY_CREATED`/`APP_READY`/`AUTOSTART_APPLY`/`AUTOMATION_DECISION`）写到进程 stdout。
- 复跑本模块测试：`pnpm exec vitest run tests/foreground.test.ts tests/automation-controller.test.ts tests/automation-config.test.ts tests/automation-runtime.test.ts tests/profile-automation.test.ts tests/tray.test.ts tests/auto-start.test.ts tests/app-settings-store.test.ts tests/settings-contracts.test.ts tests/profile-service.test.ts`。
- `catalog:ui-smoke` 建议加 `--data-dir` 隔离；本代理使用的临时目录 `_toolchain/platform-test-data`、`_toolchain/platform-test/` 为本地验证辅助（未入库）。

## 14. 关键设计决策（供复核）

- 自动切换默认 `enabled=true`，但**无任何设备条目时不轮询**（启停条件 `enabled && devices 非空`），避免空转 PowerShell。
- self 完全跳过、检测失败保持现状；不把“无窗口/出错”当作桌面。
- 路径优先 + 进程名回退（Win11 包应用路径差异）；精确路径规则优先于仅进程名规则（单测固化）。
- 手动切换由 `ProfileService.activate` 写设备、控制器只记录不重复写；自动切换走 `activateForAutomation`（不备份、失败回退、未连接只切本地）。
- 每设备 10s 失败冷却（失败才冷却，成功清零）；重复观察幂等。
- `closeToTray=false` 时关闭即真退出（不留在后台无窗口）；托盘存在时仅 `closeToTray=true` 隐藏；`before-quit` 与 `window-all-closed` 幂等清理。
- `--data-dir` 在单实例锁前生效；CLI/smoke 模式不参与单实例锁、不建托盘、不启自动切换。
- `schemaVersion` 不下发 renderer；automation 写入必须完整对象；设置更新失败不落盘（尤其开机启动失败）。
- Electron `getLoginItemSettings` 回读必须带相同 `path/args`（本轮实测踩坑并修复）。
- 托盘创建失败自动降级（close/minimize 拦截仅在 `trayController.created` 时生效）。
- minimize 事件不可取消：采用“最小化后隐藏”，显示时 `restore+show+focus`。

## 15. 本轮变更文件（均未提交）

- 修改（共享/主进程）：`electron/shared/contracts.ts`、`electron/main/ipc.ts`、`electron/preload/index.ts`、`electron/main/index.ts`、`electron/main/profile/service.ts`、`electron/main/platform/app-settings-store.ts`、`electron/main/platform/auto-start.ts`、`electron/main/automation/profile-automation.ts`。
- 修改（renderer）：`src/renderer/src/pages/settings.tsx`、`src/renderer/src/pages/profiles.tsx`。
- 新增：`electron/main/automation/runtime.ts`、`src/renderer/src/components/app/automation-panel.tsx`、`src/renderer/src/state/settings-store.tsx`、`tests/automation-runtime.test.ts`、`tests/settings-contracts.test.ts`。
- 修改（测试）：`tests/app-settings-store.test.ts`、`tests/auto-start.test.ts`、`tests/profile-automation.test.ts`、`tests/profile-service.test.ts`（另含波次一已提交的 `tests/foreground.test.ts` 等）。
- 文档：本文件、`docs/STATUS.md`、`README.md`、`docs/C1-PROFILES.md`、`docs/COMPATIBILITY.md`（必要处）。
- 未触碰：`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`.gitignore`、`electron-builder.yml`、`packaging/`、`release/`、`scripts/generate-icons.mjs`、`resources/tray-icon.png`、`docs/DEVICE-MANAGEMENT.md`、`docs/QA-REPORT.md`、`docs/TEST-CHECKLIST.md`、`docs/PLAN-REMAINING.md`、`docs/FIXES-2026-12-19.md`、`src/renderer/src/pages/devices.tsx`、`device-detail.tsx`、`library.tsx`、以及 i18n 代理正在修改的 dictionaries/routes/device-catalog/hub-view。

## 16. 遗留项 / 后续建议

- lead 复核后提交（注意：`docs/PLATFORM-AUTOMATION.md` 等与 i18n 改动可能同工作区；本轮未新增需 force-add 的图标文件——`resources/tray-icon.png` 与 `packaging/icon.ico` 已由前序提交纳入，本轮未改）。
- 待 i18n 收口后复跑全仓 `pnpm typecheck && pnpm lint && pnpm test`；当前 6 lint / 若干 typecheck / 5 测试失败来自 i18n 进行中文件（非本模块）。
- 人工验收项：托盘图标/菜单目视（点击显示/退出）、系统对话框默认文档目录、Win+D/开始菜单/锁屏前台分类、安装包下的自启动注册表与卸载清理。
- 可选后续：常驻前台 watcher（降开销）、设备详情来源标签（自动/手动/桌面）、按窗口标题匹配/多开进程区分、自动切换失败状态的可视化（设备/配置中心短标签）、托盘「打开原厂 Hub」菜单项按需接线。

## 17. 修复记录：preload 事件被吞（zod 4 JIT vs CSP，2026-12-20 02:40）

- **现象（exec-devices 实测）**：preload 事件回调中的 `settingsChangedEventSchema.safeParse(payload)` 及同类（device/hid/hub/profile/catalog）在隔离世界触发 zod 4 JIT，报 `EvalError: Code generation from strings disallowed for this context`（`new Function` 被 CSP 禁止），异常被吞导致事件不触发：`updateSettings({language:'ja'})` 返回 ok、设置已 ja，但 `onSettingsChanged` 回调 0 次、`html lang` 不变、页面仍为旧语言（重载后才生效）。同类问题也影响设备/档案/目录/资源事件的即时刷新。
- **根因**：zod 4 对对象 schema 默认生成 fastpass（`new Function`）；且 zod 在 **schema 创建时** 捕获 `jitless` 开关（`const jit = !core.globalConfig.jitless`），因此只在 preload 模块体里调用 `z.config({ jitless: true })` 不够——contracts 中的 schema 已在 import 求值阶段创建完毕。实测验证：先建 schema 再 config 仍抛 EvalError；config 先于 schema 创建则安全。
- **修复**：
  1. `electron/shared/contracts.ts`：在 `import { z } from 'zod'` 之后、定义任何 schema 之前 `z.config({ jitless: true })`（zod 4.6.7 支持；对所有引入 contracts 的进程生效；重复调用无副作用）。
  2. `electron/preload/index.ts`：顶部 `import { z } from 'zod'` 并在 imports 后再次 `z.config({ jitless: true })`（兜底）；所有事件 handler 改用 `electron/shared/event-parse.ts` 的 `parseEventPayload` / `parseAtEvent`（try/catch 包裹，解析异常返回 null 不抛出；目录/资源等仅含 `at` 的简单事件在异常时回退最小结构仍驱动刷新）；`resourceHub.onChanged` 也改用同一 helper。
  3. 新增 `tests/event-parse.test.ts`（4 项）：断言 `z.config().jitless === true`；在屏蔽 `new Function`（模拟 CSP）下设置事件/自动化/新建 schema 仍可解析；解析抛错被吞并返回 null；`at` 结构回退。`tests/settings-contracts.test.ts` 5 项不变。
- **真机实测（新构建 + `--data-dir=_toolchain/platform-test-data3` + CDP，02:38–02:40）**：
  - 初始 `html lang=zh-Hans`、中文界面；注入 `onSettingsChanged/onCatalogChanged/onProfileChanged/onHidChanged/onDeviceChanged/onHubStateChanged` 监听与 `window.onerror/console.error` 采集；调用 `updateSettings({language:'ja'})` → 返回 `ok:true`；`window.__evts` 收到 1 条 `settings(ja)`；`document.documentElement.lang==='ja'`；界面即时变日文（「接続済み」「マイデバイス」「新しいグループ」「ベンダー Hub を開く」），**未重载**；`errs=[] / consoleErrs=[]`；
  - 切回 `zh-Hans` → 收到第 2 条 settings 事件、`lang=zh-Hans`、界面即时回中文；
  - 创建分组 → catalog 事件到达（1 条）；删除 → 第 2 条（`已删除分组，设备移至未分组`）；
  - 新建配置「临时配置」→ profile 事件到达（1 条）；删除 → 第 2 条；
  - 全程无 `EvalError`/Uncaught（窗口错误采集为空、主进程日志无相关错误；唯一日志错误是我测试脚本传错 `deleteCatalogGroup` 参数的一次 ZodError，已用正确签名清理并复核）；
  - 结束后临时数据目录恢复 `language: zh-Hans`、自动化空配置；测试实例已退出，仅保留他人 review 实例（未触碰）。
- **回归（修复后）**：`pnpm typecheck` 0 error、`pnpm lint` 0 error、`pnpm test` **312/312（40 文件）**、`pnpm exec electron-vite build` 成功、`electron . --smoke` SMOKE_OK。
- **注意**：i18n 测试若复用旧构建产物需重建；本修复已包含在 02:37 的 `out/` 构建中。用户可观察的收益：设置/语言/设备/档案/目录/资源事件即时刷新，无需重载。

