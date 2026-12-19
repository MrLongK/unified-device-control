# 剩余模块技术与实施计划（PLAN-REMAINING）

> 性质：只读调研 + 方案文档。**不改源码、不提交**。日期：2026-12-19（Asia/Shanghai）。
> 调研时工作树处于“波次一”并行开发中：`electron/main/catalog/*`（D1 设备管理）、`electron/main/platform/*`、`electron/main/automation/*`（P1/C2 平台基础与自动切换）已由并行成员新建；调研期间尚未接入共享文件，成稿时负责人已开始波次二接线（共享文件以实际代码为准）。本文件按调研时工作树状态撰写；接线由负责人协调。
> 实测脚本与产物：`_toolchain/research/`（本地、被 `.gitignore` 忽略，未进入版本库）。

## 0. 结论摘要

| 模块 | 可行性 | 推荐方案 | 关键实测 / 依据 | 主要风险 |
| --- | --- | --- | --- | --- |
| 托盘 / 关闭最小化 | **可行** | Electron `Tray` + 窗口 `close` 拦截 + `before-quit` + 单实例锁；图标用自绘 PNG（32×32，16×16 缩放） | 实测 Tray 创建成功、`getBounds` 返回任务栏区域、32×32 PNG 与 16×16 缩放均非空、`createFromDataURL` 真实 PNG 可用、`requestSingleInstanceLock()=true` | Win11 托盘图标可能默认在溢出区（系统设置决定，无法强制）；本机仅验证创建，未截图确认图标外观 |
| 开机自启动 | **可行** | `app.setLoginItemSettings`（默认关闭；打包后 `KM Hub.exe --hidden`，开发模式 `electron.exe <appPath> --hidden`）；启动时用 `AppSettingsStore.autoStart` 幂等同步 | Electron 45.7.0 含 `get/setLoginItemSettings`；实测 `getLoginItemSettings()`：`openAtLogin=false`、`executableWillLaunchAtLogin=false`；当前 `HKCU\...\Run` 无 KM Hub 项 | 本次**未调用** `setLoginItemSettings(true)`（不改注册表）；真实写入/删除与 `--hidden` 启动需实现后实机验证；项目移动后旧注册表项失效 |
| 前台应用检测 | **可行（已有实现）** | 保留现有 `platform/foreground.ts` 一次性 PowerShell 检测（默认 1500ms 轮询）；如 CPU 敏感可换常驻 PS 循环（本次已实测） | 一次性：脚本首行 247–249ms、单次信息读取 47ms；常驻循环（700ms 间隔）：间隔 709–728ms，每 tick 约 15–25ms；必须 `[Console]::OutputEncoding = UTF8`，否则中文标题乱码 | 未过滤 KM Hub 自身窗口/桌面 shell → 会误触发“回桌面默认”并写设备；UWP/受保护进程无 exe 路径；企业策略禁用 PowerShell 时降级 |
| 自动切换规则 | **已具备状态机；接线未完成** | 在 `automation/*` 已实现规则上补：自身/桌面过滤、无备份自动应用、失败冷却、手动切换通知、设置 IPC/UI、档案变更重配置 | 已有 `profile-automation.test.ts`、`automation-controller.test.ts`；见 §3 | 切换会触发 RS7 重枚举；失败重试可能频繁写；手动/自动边界需 UI 清晰 |
| electron-builder 打包 | **可行** | `electron-builder@26.x` + NSIS x64；`electronDist` 指向本地 `node_modules/electron/dist`（免下载）；工具集走镜像或 GitHub 实测均 200；`asarUnpack` 放 node-hid | npm `electron-builder` 最新 26.18.0；`nsis-3.0.4.1`/`winCodeSign-2.6.0` 镜像 200（0.45/0.64s）、GitHub Releases 200（1.59s）；electron zip 已在 `%LOCALAPPDATA%\electron\Cache\3736…`（158,514,720 B，哈希目录对应 npmmirror `v45.7.0`） | **未安装 electron-builder、未实际打包**（不改依赖）；当前 pnpm 符号链接布局（`node_modules/node-hid → .pnpm/...`）可能让依赖收集漏包；无代码签名证书 → 未签名安装包 + SmartScreen |
| GitHub 资源中心 | **可行** | 只走 `raw.githubusercontent.com`（备 `cdn.jsdelivr.net`）；仓库内 `resources/index.json` + 文件 `sha256`；本地缓存 + 离线回退；显式版本 + 用户确认 | `api.github.com` 返回 000（超时/不可达）→ **不能依赖 REST API**；`raw.githubusercontent.com/.../unified-device-control/main/unified-device-control/README.md` 200（1.46s）；jsdelivr 200（1.60s）；`github.com` 页面 200（0.99s） | 无内置公钥，首次信任仍是 TOFU（索引与文件同源）；仓库被篡改则哈希无意义；需靠用户确认 + 权限/写入门禁兜底；raw 在部分网络可能被重置，需缓存与回退 |
| 适配器导入与授权 | **可做最小安全版** | 仅**声明式 manifest**（JSON，无第三方可执行代码）+ 授权状态机（导入→预览→确认→启用→权限/哈希变化重新确认→撤销）；驱动必须是内置白名单；**写入门禁仍由本地证据决定** | 现有内置驱动：`adapters/atk/*`；`identity/evidence.ts`、`profile/capabilities.ts`、`KeyboardControlService` 三处门禁需收敛为注册表 | 不执行代码 → 导入适配器无法凭空新增设备真实控制能力，只能登记识别/展示；网页 Hub 分析自动生成适配器（§8.4）**暂缓** |
| 多语言 i18n | **可行** | 零依赖类型化字典（zh-Hans 为 key 源）+ `I18nProvider`/`useI18n`；语言存 `AppSettingsStore`；主进程消息按错误码映射 | 当前渲染层 20 个文件含中文、共 475 段中文；主进程 45 个文件含中文（含注释）；`AppSettingsStore.language` 已支持 `zh-Hans/zh-Hant/en/ja` | 翻译量大且术语需统一；en/ja 文案变长可能溢出；主进程原始消息需分阶段改码；诊断/证据文本含技术专名 |
| 更新系统 | **可行** | 适配器更新（自动检查/下载/安装，声明式即安全）+ 主程序更新（自动检查；下载/安装均需用户确认，安装包 sha256 校验后交用户运行）；不做静默安装 | 同资源中心；electron-updater **未安装**，且无签名证书，不建议引入静默自动更新 | 无签名 → 更新完整性只能靠 sha256 + 用户确认；主程序安装需用户操作；回滚靠保留旧安装包 |

## 1. 调研方法与环境实测

环境：Windows 11 10.0.26300（AMD64）；Electron 45.7.0；Node v24.21.0（DSH 运行时 `C:/Users/32302/.dsh/dsh-runtimes/dsh-next-primary-runtime/dependencies/node/bin/node.exe`）；pnpm 11.28.5；PowerShell 5.1 / pwsh 7。

| 探测 | 命令/脚本（均在 `_toolchain/research/`） | 结果（真实输出） |
| --- | --- | --- |
| 托盘 + 原生图 + 登录项 + 单实例 | `electron.exe tray-probe.cjs`（创建 Tray 后 600ms 销毁） | `{fromPath:{empty:false,size:32×32}, resized:16×16, fromDataUrl:非空, tray:{created:true,destroyed:false,bounds:{x:0,y:1372,width:2559,height:67}}, login:{openAtLogin:false,executableWillLaunchAtLogin:false}, singleInstanceLock:true}` |
| 托盘图标可用性 | `make-tray-png.ps1` 用 `System.Drawing` 生成 32×32 橙色底白色闪电 PNG（418 B） | 生成成功；`createFromPath`/`createFromDataURL` 均非空；`resize({width:16,height:16})` 非空 |
| 前台窗口信息 | `foreground-probe.ps1`（`GetForegroundWindow`+`GetWindowThreadProcessId`+`GetWindowText`+`GetClassName`+`Get-Process`） | `FOREGROUND={"title":"# KM Hub — AI — DeepSeek Harness","className":"Chrome_WidgetWin_1","processName":"DSH NEXT","exePath":"E:\\Pro\\DSH NEXT\\DSH NEXT.exe","procId":58784}`；`FIRST_CALL_MS=47`；`AVG_LOOP_MS=218`（含 200ms sleep → 约 18ms/tick） |
| 常驻 PowerShell 循环 + Node 读取 | `fg-loop.ps1`（10 行 JSON，700ms 间隔）+ `fg-node-spawn.cjs` | 首行 247–249ms；总 10 行；间隔 709–728ms（每 tick 约 15–25ms）；Node 侧解析成功 |
| PowerShell 中文输出 | 同上，加 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` | 修复前标题为乱码；修复后完整中文（已写入现有 `platform/foreground.ts` 第 40 行） |
| 网络：GitHub | `curl -sS -m 10 -o /dev/null -w '%{http_code} %{time_total}s'` | `api.github.com/repos/MrLongK/unified-device-control` → **000**（1.41s 失败）；`raw.githubusercontent.com/.../main/unified-device-control/README.md` → **200** 1.46s 9181B；`cdn.jsdelivr.net/gh/...@main/...` → **200** 1.60s；`github.com/...` → 200 0.99s |
| 网络：包与工具集 | 同上 | `registry.npmjs.org/electron-builder` 200 0.89s；`registry.npmmirror.com/electron-builder/latest` 200 0.43s（版本 26.18.0，MIT，node ≥14）；`npmmirror.com/mirrors/electron-builder-binaries/nsis-3.0.4.1/nsis-3.0.4.1.7z` 200 0.45s；`winCodeSign-2.6.0/winCodeSign-2.6.0.7z` 200 0.64s；GitHub Release 直链 200 1.59s |
| Electron 缓存 | `find C:/Users/32302/AppData/Local/electron/Cache` | `3736d69bfb32272e86076ab960ef108e6d4af259ec4a80ceb0688fd879604055/electron-v45.7.0-win32-x64.zip`，158,514,720 B；该目录哈希 = `sha256("https://npmmirror.com/mirrors/electron/v45.7.0")`（已核对，前 16 位 `3736d69bfb32272e`） |
| 安装现状 | `ls node_modules`、`pnpm-lock.yaml` | 未安装 `electron-builder` / `electron-updater` / `better-sqlite3` / `i18next`；顶层 22 个链接包；`node_modules/electron`、`node_modules/node-hid` 均为指向 `.pnpm/...` 的符号链接；`node-hid/prebuilds` 含 `HID-win32-x64/node-napi-v4.node` |
| 应用数据目录 | `find %APPDATA% -name profiles.json` | 实际应用数据在 `C:/Users/32302/AppData/Roaming/KM Hub/{profiles.json,profile-backups,device-presence.json}`（`productName` 决定）；另有历史 `Roaming/Electron`、`Roaming/unified-device-control`（非当前） |
| 登录项现状 | `reg query HKCU\Software\Microsoft\Windows\CurrentVersion\Run` | 现有 `AMDNoiseSuppression`、`Weixin`、`GameViewer`、`BitDock`；**无 KM Hub 项** |
| 现有前端/主进程统计 | `grep -rlP '\x{4e00}-\x{9fff}'` | 渲染层：20 文件 / 475 段中文；主进程：45 文件含中文（大量为注释/证据文本） |

**未做（明确未确认）**：未实际安装 electron-builder、未实际打包；未调用 `setLoginItemSettings(true)` 写入注册表；未截图确认托盘图标外观；未执行自动切换的真实窗口切换；未验证 4000/8000 Hz、断电重连与鼠标 E3/E4。

## 2. 托盘、关闭最小化、开机自启动

### 2.1 现状与已有模块

- 现有主进程 `electron/main/index.ts`：`createWindow()`（约 122 行）、`app.whenReady()` 中 `createWindow({show:true})`、`app.on('activate')`（896 行）、`app.on('window-all-closed')`（901 行：非 macOS 且非 probe 模式直接 `app.quit()`）。**无 Tray、无单实例锁、无 `--hidden`、无 close 拦截**。
- 已有（波次一，未接线）：`electron/main/platform/app-settings-store.ts`（`AppSettings{autoStart, closeToTray, language, automation}`，默认 `autoStart=false`、`closeToTray=true`；`app-settings.json` 原子写、损坏回退）、`electron/main/platform/auto-start.ts`（`AutoStartController.read/apply/sync`，开发模式把 `appPath` 作为参数、打包后仅 `execPath`；`extraArgs` 预留）。
- 设置页 `src/renderer/src/pages/settings.tsx` 目前“开机启动/最小化到托盘”是“暂未开放”标签（本轮 UI 简洁化后不再放假开关）；接线后改为真实开关。
- 图标资产现状（本次查找 `tools/`、`src/`、`electron/`）：应用内**无** `.ico`/应用图标 PNG（无 `build/`、`resources/` 目录；`src/renderer` 只有界面代码）；`tools/candidate-*.svg`（`candidate-atk-selected.svg` 等）与 `tools/logo-preview/` 是 ATK 官方品牌 Logo 候选素材（本地私有、`tools/` 不入公开库），属厂商标识，**不应**用作 KM Hub 自身应用/托盘图标；`tools/*-shots`、`docs/screenshots` 为验收截图。结论：需要为 KM Hub 自绘图标（橙色 `#ff5a1f` 底 + 白色闪电，与标题栏 `Zap` 一致），由 `scripts/make-icons.ps1` 生成 `resources/tray-icon.png` 与 `build/icon.ico`（见下）；不要从官方产品图裁剪。

### 2.2 推荐设计

1. **图标资产**（新增）：
   - `resources/tray-icon.png`（32×32，橙色 `#ff5a1f` 圆角底 + 白色闪电，与标题栏 `Zap` 标记一致）；主进程 `nativeImage.createFromPath()` 读取后 `resize({width:16,height:16})`（实测非空）。dev 路径用 `join(app.getAppPath(),'resources','tray-icon.png')`，打包后用 `join(process.resourcesPath,'tray-icon.png')`（`extraResources` 复制）；读取失败则回退到内嵌 base64（实测真实 PNG 的 data URL 可用）。
   - `build/icon.ico`（256×256 及 16/32/48/64/128 多尺寸，供 exe/安装器/快捷方式）；由 `scripts/make-icons.ps1` 一次生成（System.Drawing，同源绘制）；**不复用官方产品图/品牌 Logo**。
2. **`electron/main/platform/tray.ts`**（新增，纯封装便于单测/注入 Electron）：
   - `createTray({ icon, onShow, onOpenSettings, onQuit, language })`：`new Tray(icon)`、`setToolTip('KM Hub')`、`setContextMenu(Menu.buildFromTemplate([显示 KM Hub、设置、退出]))`；`tray.on('click', onShow)`（Windows 左键显示主窗口）；`destroy()` 清理。
   - 菜单文案随 `language` 本地化（4 种语言 3 个词，见 §7）；“退出”必须设置 `quitting=true` 后 `app.quit()`。
3. **主进程接线**（波次二，修改 `index.ts`）：
   - 启动最早处：`if (!app.requestSingleInstanceLock()) app.quit()`；`app.on('second-instance', () => showMainWindow())`（实测锁可用）。
   - `--hidden` 标志：自动启动时以 `--hidden` 启动；`createWindow({show:false})` 且不触发 `ready-to-show→show`；仍创建 Tray、启动 `HidWatcher`、`ProfileService`、后台检查。`showMainWindow()`：`window.show(); window.focus(); if (window.isMinimized()) window.restore()`。
   - 关闭行为：`window.on('close', (event) => { if (!quitting && settings.closeToTray) { event.preventDefault(); window.hide(); } })`；`app.on('before-quit', () => { quitting = true })`；`window-all-closed`：仅当 `quitting || !settings.closeToTray` 才 `app.quit()`（否则托盘继续运行）。
   - 后台继续：窗口隐藏不停止 `HidWatcher`、配置同步、资源检查；原厂 Hub 独立窗口行为不变。
   - 开机自启动：`AppSettingsStore.subscribe`/设置 IPC 变更时调用 `AutoStartController.apply(enabled)`，打包上下文 `{execPath: process.execPath, appPath: app.getAppPath(), isPackaged: app.isPackaged, extraArgs: ['--hidden']}`；启动后以 `settings.autoStart` 幂等同步一次（`sync`），失败信息显示在设置页（`ok=false` 时回写提示，不假装成功）；读取到 `getLoginItemSettings().openAtLogin` 与期望不一致时以实际状态纠正 UI 或重试一次并提示。
   - 应用身份：保持 `productName: KM Hub`（已使 `userData=Roaming/KM Hub`）；如需 `app.setAppUserModelId('com.kmhub.app')` 与安装器 `appId` 一致（打包阶段）。
4. **验证步骤（实现后执行，真机）**：
   - 托盘：启动后托盘出现（Win11 可能需展开溢出区）；右键菜单“显示/设置/退出”可用；点关闭按钮→窗口隐藏、进程与设备监测继续（设备插拔/状态事件仍广播）；托盘“退出”→进程退出；`closeToTray=false` 时点关闭→退出。
   - 自启动：设置开关 true → `reg query HKCU\...\Run` 出现 `KM Hub`（值含 exe 与 `--hidden`）→ `getLoginItemSettings` 一致；开关 false → 项消失；注销/重启或手动运行注册表命令验证 `--hidden` 后台启动不弹窗；测试后必须清理注册表项。开发模式入口是 `electron.exe <appPath> --hidden`，仅用于开发验证；最终以安装包验证。

### 2.3 验收标准

- 关闭窗口默认最小化到托盘（需求 §12.4），托盘可恢复/退出；后台监测持续；不产生重复实例（二次启动只唤起已有窗口）。
- 开机自启动默认关闭（§12.3）；开关真实生效、状态可核对（注册表 + `getLoginItemSettings`），关闭后无残留。
- 设置持久化（`app-settings.json`）重启后保持；失败有可见提示。

## 3. 前台应用检测与自动切换

### 3.1 已有实现（波次一，未接共享文件）

| 模块 | 文件 | 已具备 | 测试 |
| --- | --- | --- | --- |
| 前台检测 | `electron/main/platform/foreground.ts` | `ForegroundDetector.detect()`（`execFile powershell.exe -EncodedCommand` 固定常量脚本；超时 3000ms；失败返回 null；UTF-8 输出已设置）；`normalizeForegroundApp`、`parseForegroundJson` | `tests/foreground.test.ts`（7 项） |
| 规则状态机 | `electron/main/automation/profile-automation.ts` | `AutomationConfig{enabled, exitBehavior: desktop / keep / restore, devices{desktopProfileId, appLinks[{processName, executablePath?, profileId, label}]}}`；`ProfileAutomationEngine`：仅前台应用、路径优先匹配、桌面默认、退出策略、手动覆盖（前台不变期间保持）、失败回退重试、多设备独立、幂等 | `tests/profile-automation.test.ts`（12 项） |
| 运行控制器 | `electron/main/automation/controller.ts` | `AutomationController`：1500ms 轮询、重叠跳过、`applyProfile` 返回 false/抛错→`notifyApplyFailed`、`notifyManualSwitch`、`onDecision/onError`；`createForegroundDetectorAdapter` | `tests/automation-controller.test.ts`（5 项） |
| 设置存储 | `electron/main/platform/app-settings-store.ts` | `AppSettingsStore{get, update, setAutomation, reset, subscribe}`，`app-settings.json` 原子写、损坏回退，`language` 字段已含 4 语言 | `tests/app-settings-store.test.ts` |
| 自启动 | `electron/main/platform/auto-start.ts` | 见 §2 | `tests/auto-start.test.ts` |

### 3.2 实测数据与轮询方案选择

- 一次性检测（现有实现）：每次 `execFile('powershell.exe', ...)` 的**首行返回约 247–249ms**（Node 侧计时），单次信息读取 47ms；1500ms 轮询间隔下约 16% 时间在等 PowerShell 启动（大部分是启动开销，不是 CPU 满载），**对普通桌面机可接受**；只在 `automation.enabled` 且存在关联/设备时启动控制器，关闭自动切换即停止轮询（不做常驻）。
- 备选：常驻 PowerShell 循环（单进程，每 700ms 输出一行 JSON）：启动 0.25s，之后每 700ms 间隔实测 709–728ms（约 15–25ms/tick），CPU 占用明显更低；但需管理子进程生命周期、编码、重启退避与退出清理。
- **建议**：波次二沿用现有一次性检测（改动最小、已有测试）；如实机观察到 UI 抖动/功耗问题，再切换为常驻助手（接口不变：`detectForeground: () => Promise<ForegroundApp|null>`，仅替换实现）。
- 编码：`foreground.ts` 已设置 UTF-8；任何自写脚本都必须带 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`（本次实测：不加时中文标题乱码）。

### 3.3 波次二必须补齐的缺口（重要）

1. **自身窗口与桌面 shell 过滤**（否则会误切并写设备）：
   - 当前 `foreground.ts` 返回任意前台窗口；`ProfileAutomationEngine.observe` 对未匹配前台一律按“桌面默认/退出策略”处理。若用户从游戏 Alt-Tab 到 KM Hub 设置界面，前台是 `electron`（或 `KM Hub`），会立即触发 `desktop-default`/`exit-*` 切换 → 写回报率并触发设备重枚举，属于不可接受的打断。
   - 建议新增纯函数（`platform/foreground.ts` 或 `automation/`，可单测）：`classifyForeground(app, own) → 'self' | 'desktop' | 'app'`：
     - `self`：`executablePath` 等于 `process.execPath`，或进程名为 `electron`/`KM Hub`（打包后）→ **跳过观察**（不改变当前活动配置；实现上可让 controller 跳过该次 `observe`，或返回上一次非自身前台键）。
     - `desktop`：`explorer.exe` 且窗口类为 `Progman`/`WorkerW`/`Shell_TrayWnd`/`Shell_SecondaryTrayWnd`；或 `ShellExperienceHost`/`SearchHost`/`StartMenuExperienceHost`/`LockApp`/`TextInputHost` → 映射为 `null`（桌面）。`explorer.exe` 且类为 `CabinetWClass`/`ExploreWClass` 仍视为应用（否则文件资源管理器会被当作桌面）。
     - 其余为 `app`。
   - 建议在 controller 增加可选 `shouldObserve(app)` 或让包装层返回上一次非自身前台，保持引擎“幂等”语义。
2. **应用配置生效方式**：`applyProfile(switchInfo)` 调用 `ProfileService.activate(deviceKey, profileId)` 的自动变体（新增 `activateForAutomation` 或 `activate(..., {auto:true})`）：
   - 自动切换**不生成“更改时备份”**（避免频繁切换刷掉备份保留份数）；仍更新 `activeByDevice`、把目标配置值标为待同步并尝试写入。
   - 设备未连接：本地切换成功（值 pending，重连后 `syncOnReconnect` 自动写入），**返回 true**（不要因未连接让引擎反复失败重试/回退）；
   - 设备已连接但写入失败：返回 false 让引擎回退，并在包装层加**每设备冷却**（如 10s 内不重复写）与日志，避免每 1500ms 反复写触发重枚举；
   - 目标配置值与设备当前值相同：`KeyboardControlService.writeReportRate` 已实现“相同则不发写入”（读当前值后 `before===target` 返回 verified），无需额外优化。
3. **手动切换协调**：配置中心/设备详情手动应用配置（`profile:activate`）成功后，若 `automation.enabled`，调用 `controller.notifyManualSwitch(deviceKey, profileId)`；引擎在当前前台不变期间保持手动配置，前台变化后自动恢复接管（已实现并测试）。
4. **档案变更重配置**：任何档案增删/重命名/默认变更/关联列表变更后调用 `engine.configure(settings.automation, index)`，其中 `index[deviceKey] = {defaultProfileId, profileIds}`；同时把 automation 配置保存到 `AppSettingsStore.update({automation})`。
5. **设置 IPC/契约**：`settings:get` / `settings:update`（Zod strict：`autoStart?`, `closeToTray?`, `language?`, `automation?`）；`settings:changed` 事件广播给窗口（托盘菜单语言、主题等）。现有 `IpcChannel`（`contracts.ts` 约 474 行起）为唯一通道表。
6. **UI**（遵守《UI 简洁性与文案规范》）：
   - 配置中心 → 每设备增加“自动切换”区：总开关（自动切换）、桌面默认配置下拉、退出行为三选一（桌面默认/保持当前/恢复进入前）、关联应用列表（应用名、配置下拉、删除）、添加应用（系统文件对话框选 `.exe`，或“取当前前台应用”）；顶部仅短状态（如“自动切换：开启 / 已切换：竞技”）。
   - 设置 → “启动与行为”：开机启动、关闭窗口最小化到托盘（已接 `AppSettingsStore` 的真实开关）。
   - 设备详情回报率卡片可显示当前来源小标签（手动/自动/桌面），由 `automation` 状态事件提供；不写长说明。
7. **边界与文档**：UWP/商店应用常以 `ApplicationFrameHost.exe` 出现、提权进程 `Path` 可能为空（回退按进程名）；仅按 exe 路径/进程名匹配，不支持标题/窗口类匹配；轮询存在 0.25–1.5s 延迟；后台运行不抢占（只读前台窗口，不枚举后台应用）；上述限制写入 `docs/PLATFORM-AUTOMATION.md` 与 QA 清单。

### 3.4 验收标准（对应需求 §6.3/§6.4）

| 需求 | 验收方式 |
| --- | --- |
| 仅前台应用决定；多应用同时运行不抢占 | 用合成 `ForegroundApp` 驱动引擎单测（已有）；实机：开两个应用，仅切到前台的那个生效 |
| 前台切换自动切换对应配置 | 关联应用后 Alt-Tab 到它，活动配置变为关联配置并写设备（只对已验证能力，RS7 回报率）；切回桌面/未关联应用按退出策略处理 |
| 退出行为可自定义 | 三种策略各跑一次：回到桌面默认 / 保持 / 恢复进入前；结果与活动配置一致 |
| 手动切换保留 | 自动开启时手动应用配置→当前应用未变期间不被改回；切到别的应用后恢复自动 |
| KM Hub 自身窗口不触发切换 | Alt-Tab 到 KM Hub 再回到应用：活动配置保持正确，**无额外 SET 写入**（可用设备写入日志/探测回报率变化次数验证） |
| 关闭自动切换即停止 | 关闭后不再启动 PowerShell 轮询/无切换；重新开启恢复 |
| 持久化 | 重启后关联、桌面默认、退出策略、开关保持 |

## 4. electron-builder 打包（Windows 安装包）

### 4.1 可行性结论

- **可行**：`electron-builder` 26.18.0（npm 与 npmmirror 均 200）；NSIS 与 winCodeSign 工具集从 npmmirror 镜像与 GitHub Releases 实测均 200；本机已有 Electron 45.7.0 win32-x64 完整 `dist/` 与缓存 zip；`node-hid` 有 win32-x64 N-API 预编译（`prebuilds/HID-win32-x64/node-napi-v4.node`）；`out/` 产物结构（`out/main/index.js`、`out/preload/index.js`、`out/renderer/`）与 `package.json main` 匹配。
- **未验证**：实际安装与构建（本次只读，不改 `package.json`/`pnpm-lock`）；pnpm 符号链接布局下依赖收集是否完整；`app.asar.unpacked` 中 `node-hid` 能否被加载；NSIS 安装/卸载；自启动在打包 exe 下的注册表项。**必须先做“打包 spike”**（见 4.4）。

### 4.2 建议配置（草案 `electron-builder.yml` 或 `package.json build`）

```yaml
appId: com.kmhub.app
productName: KM Hub
copyright: Copyright © 2026 KM Hub
directories:
  output: release
  buildResources: build
files:
  - out/**
  - package.json
  - resources/**
extraResources:
  - from: resources/tray-icon.png
    to: tray-icon.png
electronDist: node_modules/electron/dist
asar: true
asarUnpack:
  - '**/*.node'
  - 'node_modules/node-hid/prebuilds/**'
win:
  target:
    - target: nsis
      arch: [x64]
  icon: build/icon.ico
  artifactName: KM-Hub-Setup-${version}.${ext}
nsis:
  oneClick: false
  perMachine: false
  allowToChangeInstallationDirectory: true
  createDesktopShortcut: true
  createStartMenuShortcut: true
  shortcutName: KM Hub
  deleteAppDataOnUninstall: false
publish: null
```

说明：
- `electronDist` 指向已安装 Electron 的 `dist/`，可绕开 @electron/get 下载与 `SHASUMS256.txt` 离线校验（需在 spike 中确认 electron-builder 26 接受目录形式；若报错则改用 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`，实测缓存目录 `3736d69b…` 与 npmmirror `v45.7.0` URL 对应，可直接命中 158MB 缓存 zip）。
- `files` 仅收 `out/`、`package.json`、`resources/`；`docs/`、`tools/`、`_toolchain/` 不进包；`release/` 需加入 `.gitignore`（当前 `.gitignore` 只含 `out/`、`dist/`、`build/` 等），构建产物不提交。
- 应用图标与托盘图标同源生成；`build/icon.ico` 至少含 256×256 一帧（Windows 安装器要求），由 `scripts/make-icons.ps1` 写出（PNG→ICO 的简单容器封装或 System.Drawing 多尺寸）；不可使用 ATK/官方产品图作应用图标。
- `node-hid` 原生模块必须解包到 `app.asar.unpacked`（`asarUnpack`）；spike 时检查 `release/win-unpacked/resources/app.asar.unpacked/node_modules/node-hid/prebuilds/HID-win32-x64/node-napi-v4.node` 存在，并实际启动应用验证 `hid:discover` 仍为 6 设备/23 接口。
- **portable 备选目标**：`win.target` 可另加 `portable`（单 exe 绿色版，免安装）作为 NSIS 之外的兜底；便携版不写卸载项，自启动/托盘行为需在实现时单独注明（建议自启动仅在安装版开放，或便携版仅在设置页允许并明确其后端为 `setLoginItemSettings`）。本阶段主推 NSIS 安装包。
- **文件关联**：KM Hub 不是文件查看器，**不需要**注册 `.json`/配置档案等文件关联；导入/导出走应用内文件对话框，安装器不注册文件关联可减少注册表副作用。
- **卸载**：NSIS 卸载程序/快捷方式/开始菜单项；`deleteAppDataOnUninstall: false` 保留 `%APPDATA%\KM Hub`（配置、备份、授权、缓存），卸载说明提示用户可手动清理；自启动注册表项必须在关闭开关/退出时和卸载时移除（打包 spike 验收：卸载后 `HKCU\...\Run` 无 KM Hub 残留）。
- **无 MSVC 的影响**：当前无编译型原生模块（electron 45.7.0 预编译 + node-hid 3.4.0 N-API prebuild 已就位）；**不要**运行 `electron-builder install-app-deps`（会尝试 node-gyp/源码重编并因缺少 MSVC 失败）；若将来引入需编译模块再评估 VS Build Tools，目前不阻塞打包。
- **预计产物与体积**：`release/win-unpacked/`（解包运行目录，含 Electron 运行时，约 250–300MB）与 `release/KM-Hub-Setup-0.1.0.exe`（NSIS 压缩后预计约 90–130MB，未签名；以 spike 实测为准）；首构建另需下载 NSIS/winCodeSign 工具集（实测镜像与 GitHub Release 均可达）。`release/` 不提交。
- **建议脚本**：`package.json` 增加 `"dist": "electron-vite build && electron-builder --win nsis --x64"`、`"dist:dir": "electron-builder --dir"`（spike 用）；`electron-builder.yml` 与 `build/icon.ico`、`resources/tray-icon.png` 一并入库；`release/` 加入 `.gitignore`。

### 4.3 镜像与离线方案（依据 electron-builder 官方《Offline / Air-Gapped Builds》与实测）

- 官方文档：https://www.electron.build/docs/tutorials/offline-air-gapped-builds/ （本次已抓取）。
- 两类构建期下载：① Electron 发行 zip（@electron/get，缓存 `%LOCALAPPDATA%\electron\Cache\<sha256(url目录)>/electron-v45.7.0-win32-x64.zip`）；② 工具集（NSIS、winCodeSign、7-Zip 等，版本 26.15+ 布局 `$ELECTRON_BUILDER_CACHE/<toolset>@<version>/<archive>`，默认 `%LOCALAPPDATA%\electron-builder\Cache`；`ELECTRON_BUILDER_CACHE` 可改目录；`ELECTRON_BUILDER_BINARIES_MIRROR` 重定向工具集、`ELECTRON_MIRROR` 重定向 Electron 下载）。
- 本机实测：`ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/` 下 `nsis-3.0.4.1/nsis-3.0.4.1.7z` 与 `winCodeSign-2.6.0/winCodeSign-2.6.0.7z` 均 200；GitHub Release 直链亦 200（1.59s），可作为镜像失败回退。
- 推荐：先联网跑一次 `electron-builder --win nsis --x64`（或 `--dir`）预热 `%LOCALAPPDATA%\electron-builder\Cache` 与 Electron 缓存；随后把 `%LOCALAPPDATA%\electron-builder\Cache` 备份到 `_toolchain/electron-builder-cache/`（本地、gitignore），并记录构建所需的镜像环境变量；离线重建时 `ELECTRON_BUILDER_CACHE=<备份>` + `electronDist`（或 `ELECTRON_MIRROR` 指向已缓存 URL 前缀），即可不依赖网络。**具体 toolset 版本目录名以首次联网构建后的缓存为准**（本次未安装 electron-builder，未拿到实际目录名）。

### 4.4 pnpm 布局与打包风险（必须 spike 验证）

- 现状：`unified-device-control/node_modules` 为 pnpm 符号链接布局（`node_modules/node-hid -> .pnpm/node-hid@3.4.0/...`、`node_modules/electron -> .pnpm/electron@45.7.0/...`），`pnpm-workspace.yaml` 未设 `nodeLinker: hoisted`。electron-builder 收集依赖时对符号链接/`node_modules/.pnpm` 的处理存在版本差异；若打包后 `node-hid` 缺失或启动报 `Cannot find module 'node-hid'`，按以下顺序处理：
  1. 先确认 `release/win-unpacked/resources/app.asar.unpacked` 内含 `node-hid`（及其 prebuilds）；
  2. 在 `pnpm-workspace.yaml` 增加 hoisted 配置（pnpm 11 键名需以 `pnpm config get` 实测确认；参考写法 `nodeLinker: hoisted`、`shamefullyHoist: true`），重新安装后复验 `pnpm test`/`build`；
  3. 仍不行则打包专用 staging：拷贝 `out/`、`package.json`、`pnpm-lock.yaml` 到 `_toolchain/packaging/stage/`，以 `npm`/hoisted pnpm 安装生产依赖后打包（仓库开发布局不变，staging 在 gitignore 内）。
- 打包后必须实测（在干净用户环境或新目录）：安装→启动→设备发现（6 设备/23 接口）→ RS7 回报率读取（真实设备）→ 托盘/关闭最小化→ 自启动注册表项→ 卸载清理；记录未签名/杀软/SmartScreen 提示。

### 4.5 验收标准

- `release/KM-Hub-Setup-0.1.0.exe` 生成；安装/启动/卸载成功；快捷方式与托盘图标正常；`asarUnpack` 原生模块可用；`hid:discover` 等门禁在安装版通过；离线重建（断网 + 预热缓存）可行；`release/` 不入库。

## 5. GitHub 资源中心

### 5.1 可达性与协议选择（实测）

- `api.github.com` **不可达**（000）→ 方案不使用 GitHub REST API、不需要登录/Token。
- `raw.githubusercontent.com` 可达（实际文件 200，1.46s）；`cdn.jsdelivr.net` 可达（200，1.60s）→ 主源 raw，回退 jsdelivr；`github.com` 页面可达（200）仅用于外部打开。
- 公开仓库 `git@github.com:MrLongK/unified-device-control.git`（`main`）；资源放仓库内 `resources/`，随公开仓库分发；不包含合同/内部计划/日志/截图/抓包（沿用 `.git/info/exclude` 的私有边界）。

### 5.2 资源清单与仓库结构（建议）

```text
resources/
  index.json                 # 资源索引（唯一入口）
  devices/catalog.json       # 设备资料/型号展示信息（只读展示，不授予写入）
  adapters/<id>/<version>.json  # 适配器声明式 manifest（见 §6）
  release/latest.json        # 主程序版本信息（version/notes/url/sha256/size）
  docs/…                     # 可选的项目资料（只放公开资料）
```

`index.json`（Zod strict，示例）：

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-20T00:00:00.000Z",
  "channel": "stable",
  "entries": [
    { "kind": "devices", "id": "catalog", "version": "2026-12-20", "path": "devices/catalog.json", "sha256": "<64hex>", "size": 12345 },
    { "kind": "adapter", "id": "atk.example", "version": "1.0.0", "path": "adapters/atk.example/1.0.0.json", "sha256": "<64hex>", "size": 2345, "minAppVersion": "0.1.0" },
    { "kind": "release", "id": "app", "version": "0.2.0", "path": "release/latest.json", "sha256": "<64hex>", "size": 456 }
  ]
}
```

安全规则：`path` 必须匹配 `^[a-z0-9][a-z0-9/_.-]{0,127}$` 且不含 `..`；`sha256` 64 位小写 hex；`size` 上限（索引 256KB，普通资源 2MB，release 元数据 64KB）；**索引与文件同源**，哈希只保证“文件与索引一致”，不防索引本身被篡改（见 §5.5 残余风险）。

### 5.3 客户端设计（主进程）

新增 `electron/main/resources/{client,cache,service}.ts`：

- **传输**：仅 `https://raw.githubusercontent.com/MrLongK/unified-device-control/main/`（备 `https://cdn.jsdelivr.net/gh/MrLongK/unified-device-control@main/`）；`net.fetch`/`https` 均可，超时 8s，重定向最多 3 次且每次校验主机仍在白名单；User-Agent `KM Hub/<version>`；不发送任何用户数据；`api.github.com` 不使用。
- **缓存**：`userData/resources/cache/<kind>/<id>/<sha256>/<path>`；`userData/resources/state.json` 记录 `{ indexSha256, etag, checkedAt, applied: {kind/id/version/sha256}, lastError }`；下载写 `.tmp` → 校验 `size` + `sha256` → 原子 rename；保留上一版（`previous` 指针/目录）用于回滚；无引用旧版本按容量上限（如 50MB）清理。
- **离线**：网络失败/超时 → 读取缓存状态与文件，标记 `offline`；不阻塞启动/界面；恢复网络后下次检查继续；校验失败的文件不采用并保留旧版。
- **检查时机**：启动后延迟约 8s 首次检查；之后每 6 小时；设置页手动“检查更新”；仅在联网可用时尝试；不并发（进行中忽略重复触发）。
- **消费**：① 设备资料（`devices/catalog`）：仅用于展示名称/说明等只读信息（**不改变身份规则、不授予能力、不改变写入门禁**；若与本地证据冲突以本地为准）；② 适配器索引：在“适配器”页列出可安装 manifest（仍需用户确认授权，见 §6）；③ release：见 §8。
- **IPC/事件**：`resources:status`（最近检查、在线状态、缓存版本、错误）、`resources:check`（手动触发）、`resources:changed` 事件；Renderer 不直接访问网络（ESLint 约束不变）。
- **UI**（简洁）：设置 → “资源与更新”卡片：状态一行（已是最新/更新可用/离线使用缓存/检查失败）+ 最近检查时间 + “检查更新”；不写实现说明。

### 5.4 测试与验收

- 单测（注入 fetch 实现与临时目录）：索引校验、路径穿越拒绝、sha256 不符拒绝、大小超限拒绝、主机白名单/重定向拒绝、缓存命中与离线回退、损坏缓存回退、原子写、清理旧版、ETag/未变化不重下。
- 真机：`resources:check` 在已有 `resources/index.json` 提交后实际抓取（raw 200）并写入缓存；断网（或注入失败）后读取仍可用；篡改文件后拒绝并保留旧版；抓包/日志确认只访问白名单主机。
- 验收：无 GitHub 登录/Token；离线可用；更新失败不破坏现有缓存；无用户数据上传。

### 5.5 残余风险（明示）

- 首次信任：索引来自仓库 `main` 分支，无内置公钥；仓库/账号被攻破时攻击者可改索引与文件（哈希自洽）。缓解：所有远程适配器必须用户确认 + 权限清单展示；写入门禁仍由本地已验证能力决定；主程序更新需用户确认并展示 sha256；后续可引入 Ed25519 离线签名（公钥内置）作为 P2。
- 不把资源用于“自动启用写入/自动安装适配器”；永不下载并执行远程代码。

## 6. 适配器导入与授权（最小安全设计）

### 6.1 现状

- 真实设备协议为内置代码：`electron/main/adapters/atk/{rs7-keyboard-*,compx-mouse-*}`；`KeyboardControlService`（`control/keyboard-control.ts`，`VERIFIED_KEYBOARD_MODELS` 第 21 行）仅开放 `atk.aero-rs7-rgb` 的回报率；`profile/capabilities.ts`（`VERIFIED_CAPABILITIES` 第 13 行）决定进入档案的能力；`identity/evidence.ts` 的 `PROTOCOL_EVIDENCE` 决定 `writeAllowed`；`identity/rules.ts` 决定型号匹配；`hub/registry.ts` 决定原厂 Hub 条目。
- 无适配器注册表、无导入/授权/撤销、无权限模型；`CompxMouseAdapter` 仅用于 CLI 探测（`s6:mouse-probe`/`s6-mouse-verify`），未进入应用控制路径。

### 6.2 安全原则（不可放宽）

1. **声明式优先**：v1 适配器包 = 纯 JSON manifest，不含可执行文件/脚本；主进程**绝不**加载/执行导入的 JS/原生代码（`require`/`import`/`eval`/`vm` 一律不用）。
2. **驱动白名单**：manifest 只能引用内置 driver id（如 `atk.rs7-rgb.keyboard`、`atk.compx.mouse`）；驱动与协议实现只来自随应用构建的代码。
3. **写入不由适配器授予**：manifest 中的 `capabilities[].verified` 不被信任（schema 禁止声明 `verified: true`，或强制忽略）；设备可写性仍由本地 `PROTOCOL_EVIDENCE` + 已验证能力注册表决定；导入适配器只能扩展“识别/展示/待验证能力声明”，不能打开写入。
4. **不因网页解析成功而信任**：网页 Hub 分析生成适配器（§8.4）在 v1 **不做**；无法可靠接入时仅提供原厂 Hub 入口。
5. **最小权限与可撤销**：授权记录绑定 `adapterId + version + manifestSha256 + permissions`；哈希或权限变化 → 自动停用并要求重新确认；用户可随时撤销。

### 6.3 数据与流程

**manifest v1（Zod strict，≤64KB）**：

```json
{
  "schemaVersion": 1,
  "id": "atk.example-adapter",
  "name": "Example ATK Adapter",
  "version": "1.0.0",
  "author": "community",
  "sourceUrl": "https://github.com/...",
  "minAppVersion": "0.1.0",
  "driver": { "kind": "builtin", "id": "atk.rs7-rgb.keyboard" },
  "devices": [{ "vendorId": 14139, "productId": 5000, "productNameIncludes": "atk example", "kind": "keyboard" }],
  "capabilities": [{ "id": "keyboard.polling_rate", "access": "read-write", "label": "回报率" }],
  "permissions": ["hid.read", "hid.write"]
}
```

- 校验：`id`/`version` 格式；`driver.id` ∈ 内置驱动表；`capabilities[].id` ∈ 该驱动声明能力；`permissions` 仅允许 `hid.read`/`hid.write` 且不得超出驱动能力（如驱动无写能力则拒绝 `hid.write`）；`devices` 的 VID/PID 合法；与内置规则冲突时内置优先；不得声明 `verified`。
- **导入**：用户选择 JSON 文件（`dialog.showOpenDialog`，≤64KB）或从资源索引选择 → 校验 → 计算 `manifestSha256` → 返回**预览**：来源/作者、适用设备、支持功能、权限范围、是否与资源索引哈希一致、风险提示（“第三方适配器；写入仍受本地验证限制”）；**预览不入库、不启用**。
- **确认**：`adapter:confirm(id, sha256)` 重新校验后写入授权记录：`userData/adapters/authorizations.json` `{schemaVersion, records:[{adapterId, version, sha256, permissions, grantedAt}]}` 与 `imported/<sha256>.json`；记录事件日志 `userData/adapters/adapter-events.log`（无原始 HID 报文）。
- **启用**：`AdapterRegistry`（新，`electron/main/adapters/registry.ts`）聚合内置适配器 + 已授权导入 manifest；身份解析（`identity/resolver`）对未命中内置规则的设备可给出 `identified`（`confidence: 'low'`，note 标注“第三方适配器”），能力列表来自 manifest 但 `verified` 由本地证据决定（未验证能力 `verified=false`，UI 不提供写入）。
- **更新/变更**：资源中心下发的同名 manifest 新版本/新哈希 → 自动下载到缓存但**不自动授权**；哈希或权限集合变化 → 旧授权失效，需重新确认；`adapter:revoke(id)` 删除授权并停用（保留导入记录供审计或一并清理）。
- **撤销 UI**：设置 → “适配器”页（或设备库内）：已授权列表（名称/版本/来源/设备/能力/权限/状态）+ 撤销按钮；导入入口（选择文件 / 从资源中心安装）；导入确认 Dialog 展示上述预览；遵守简洁文案规范（不写架构解释）。

### 6.4 与现有门禁的收敛（重构项）

- 将 `VERIFIED_KEYBOARD_MODELS`、`VERIFIED_CAPABILITIES`、`PROTOCOL_EVIDENCE`、`MODEL_RULES` 与 Hub 注册表的型号/连接信息收敛到“内置适配器描述 + 证据/验证注册表”：单一事实源，避免导入 manifest 与硬编码名单互相矛盾；仍保持每个能力独立验证（`verified` 只由本地证据/实测结果产生）。
- 兼容：现有 RS7 回报率与 C1 配置行为不能回退；`profile:smoke`、`keyboard:ui-smoke`、`ui:routes-smoke` 继续通过。
- 新增测试：manifest schema 拒绝项（超大、缺字段、非法 driver、越权 capability/permission、声明 verified、路径/URL 异常）；授权状态机（导入未确认不可用、确认后可用、哈希变化需重确认、权限变化需重确认、撤销后失效、重启持久）；身份解析与内置规则冲突；IPC 往返；UI smoke（适配器页）。

### 6.5 验收标准

- 导入→预览→确认→启用→撤销全流程可用且持久；未确认/已撤销 manifest 绝不生效；manifest 不含可执行代码；写入能力仍只对本地已验证设备/能力开放；同名多版本不混淆（按 id+sha256）。

## 7. 多语言（i18n）

### 7.1 范围与现状

- 目标语言：简体中文 `zh-Hans`（默认）、繁体中文 `zh-Hant`、英语 `en`、日语 `ja`；`AppSettingsStore.language` 已定义并持久化（`app-settings.json`），设置页当前“语言：简体中文”为静态徽标。
- 渲染层：20 个文件、约 475 段中文字符串（页面标题/标签/按钮/状态/空态/弹窗/Tooltip/图表标签）；主进程：45 个文件含中文（含大量注释与证据文本；用户可见消息集中在 `profile/*`、`control/keyboard-control.ts`、`identity/*`、`hub/*`、`capability/*`、`ipc.ts`、`catalog/*`、`platform/*`、`automation/*`）。

### 7.2 推荐实现（零依赖、类型安全）

- `src/renderer/src/i18n/{index.tsx,dictionaries/{zh-Hans,zh-Hant,en,ja}.ts}`：
  - `zh-Hans` 为键源（`const zhHans = { 'nav.devices': '设备', ... } as const`；`type MessageKey = keyof typeof zhHans`）；其它语言 `satisfies Record<MessageKey, string>`（编译期保证键完整）；`t(key, vars?)` 支持 `{count}` 插值；缺失/未翻译回退 `zh-Hans` → key。
  - `I18nProvider`：读取 `window.deviceAPI.getSettings()` 的 `language`，订阅 `settings:changed`；`useI18n()` 返回 `{language, t, formatDate, formatNumber}`；`document.documentElement.lang` 同步；切语言即刷（无重载）。
  - 日期/数字：`Intl.DateTimeFormat(locale)` / `Intl.NumberFormat(locale)` 替换硬编码 `toLocaleString('zh-CN')`（`diagnostics`/`profiles` 等）与 `formatNumber`（DPI 千分位在 en 下仍用 `1,600`；ja 同）。
- **键分组**（约 260–320 个）：`app.*`（窗口标题/品牌）、`nav.*`、`common.*`（取消/确定/返回/刷新/重试/关闭/加载中…）、`status.*`（已连接/休眠/未连接/已识别/未识别/待选择型号/兼容/未确认/可内嵌/浏览器打开/已应用/等待同步/同步中/同步失败/仅本机/已验证/未验证/只读/写入已验证）。
- **主进程消息**（分两阶段，避免半中半英）：
  - 阶段 A（随 i18n 一起做）：渲染层对已返回值使用本地化文案；`ErrorCode`（`DEVICE_NOT_FOUND`/`DEVICE_AMBIGUOUS`/`DEVICE_NOT_VERIFIED`/`INTERFACE_BUSY`/`PROTOCOL_TIMEOUT`/`WRITE_REJECTED`/`READBACK_MISMATCH`）在渲染层映射；`ProfileService.messageFor` 的固定消息改为返回稳定 `messageKey`（如 `profile.applied`/`profile.saved-pending`/`profile.mismatch-restored`/`profile.write-failed`/`profile.unsupported`/…）并在 `ProfileActionResult` 增加 `messageKey` 字段（保留 `message` 作为 zh-Hans 回退，兼容旧测试/调用）；`KeyboardControlService` 的拒绝/错误增加/补齐 `errorCode`。
  - 阶段 B：`identity` 的 `note`/证据、`hub` 运行状态 `message`、`capability` 说明、`catalog` 返回消息等改为 code 或键；诊断/证据类文本（`identity` 证据行、`evidence` sources、S6 证据）属技术数据，可保留原文（不翻译），在文档与 QA 清单中标注“诊断页证据原文不翻译”。
  - 托盘菜单：主进程保留 3 个词的小字典（显示 KM Hub/设置/退出 × 4 语言），随 `app-settings.language` 变化重建菜单。
- **术语表**（统一，避免机器直译）：配置档案 = Profile / 設定檔 / プロファイル；回报率 = Polling Rate / 回報率 / ポーリングレート；写入并回读 = Write & Verify / 寫入並回讀 / 書き込みと読み戻し；配置中心 = Profiles / 設定檔 / プロファイル；设备库 = Device Library / 裝置庫 / デバイスライブラリ；诊断 = Diagnostics / 診斷 / 診断；适配器 = Adapter / 轉接器 / アダプター；开机启动 = Launch at startup / 開機啟動 / スタートアップ。设备型号/品牌名不翻译。

### 7.3 落地顺序与验收

1. 先搭字典骨架 + 壳层/导航/Settings/Devices/Detail/Profiles（覆盖大多数用户路径）→ 2. 其余页面（Library/Hub/Diagnostics/演示页）→ 3. 主进程 messageKey 阶段 A → 4. 托盘与日期格式 → 5. QA 审查。
- 单测/门禁：键完整性（四语言键集合相等、无空值、无占位符错配）；`grep` 检查渲染层页面 JSX 中遗留中文硬编码（允许注释与品牌名）；`ui:routes-smoke` 支持 `--lang` 或分别用 4 语言加载 9 页检查关键标题；4 语言各截关键页 1440×900（en/ja 重点检查溢出/截断）；`keyboard:ui-smoke` 用中文默认并抽查英文。
- 验收：设置切换 4 语言即时生效并持久化；所有可见操作/状态/错误文案为目标语言；无中英混杂（除品牌/型号/单位）；日期数字本地化；诊断证据原文例外已标注；布局无溢出。

## 8. 更新系统

| 项 | 策略（遵守需求 §10） | 实现 |
| --- | --- | --- |
| 适配器更新 | 自动检查、自动下载、自动安装（声明式 manifest 才自动；权限/哈希变化需重新确认） | 资源中心 `adapters` 条目 → 下载缓存校验 sha256 → 比对已授权 record：权限相同→更新 version/sha256 并保留旧版回滚指针；权限变化→停用并要求确认；失败保留旧版；记录 `adapter-updates.log`/state |
| 主程序更新 | 自动检查；**下载需用户确认；安装需用户确认**；与适配器分开 | `release/latest.json`（`version`, `notes`, `url`(GitHub Releases/raw), `sha256`, `size`, `minAppVersion`）→ 比较 semver 提示“更新可用”→ 用户点“下载”→ 下载到 `userData/updates/`、校验 size+sha256 → 提示“打开安装包”（`shell.openPath`，用户自行完成安装器步骤）→ 记录版本；不静默安装；不引入 electron-updater 静默通道（无签名证书） |
| 不自动上传/同步 | 用户配置仅本机；资源中心只下载、不上传 | 代码边界 + 文档 |
| 离线 | 检查失败/离线不打扰；缓存与旧安装包保留 | 状态“离线/检查失败”，下次恢复联网再查 |

验收：模拟更新流（本地 HTTP fixture 或测试注入）：主程序检查到新版本→未确认不下载→确认下载→sha256 不符拒绝→确认安装（弹安装包/记录）；适配器权限不变自动更新成功、权限变化要求重确认；旧版本可回滚；离线无异常。

## 9. 剩余真机能力（条件项，不阻塞平台/打包交付）

| 项 | 当前状态 | 下一步 / 停止条件 |
| --- | --- | --- |
| 鼠标 ATK 烈空 Z1（经 8K 接收器） | `s6:mouse-probe`：`online=false`；配置块/CID/版本/接收器版本超时；`writeAllowed=false` | 鼠标唤醒/在线后：`s6:mouse-probe` 读配置块 → E3 对照 → `--s6-mouse-verify=<hz> --confirm-write` 写→回读→重开→恢复 → `PROTOCOL_EVIDENCE` 升级、`VERIFIED_CAPABILITIES` 登记、配置档案与自动切换自动可用；离线时不做写入 |
| 键盘灯光写入 | GET 已验证（effect=4/speed=127/RGB=255,0,0/brightness=100）；effect 名称映射、speed/brightness 量纲未确认 | 先在本地只读取证（厂商 bundle 中 i18n/灯效名映射，或用户对照界面确认名称）；量纲确认后才做 E4；之前保持只读展示 |
| 断电重连保留（onboard_saved） | 未验证 | 用户配合拔插/断电一次；确认设置是否保留；未验证前不宣称 onboard_saved |
| 4000/8000 档逐档 | 未写入验证 | 逐个 `--s6-keyboard-verify=<hz> --confirm-write` 并在恢复后核对；每档独立记录，不互相推定 |
| 其它型号 / 多品牌 | 仅 ATK（RS7、Z1 接收器、Horizon 只读） | 每新增型号：证据 → 协议模块/测试向量 → E3/E4 → 独立登记；不得因同品牌通过推定兼容 |
| 网页 Hub 分析生成适配器（§8.4） | 未实现 | v1 暂缓（风险高：网页抓取、生成代码、安全隔离）；保留原厂 Hub 回退入口；需单独安全设计后再立项 |
| 宏、云同步 | 不作为当前需求 | 不实现（宏架构可预留但不开放入口；配置不上传） |

## 10. 剩余模块优先级与验收标准

### 10.1 波次二（立即；负责人协调共享文件接线）

| 项 | 内容 | 验收 |
| --- | --- | --- |
| D1 接线 | catalog store/service → IPC（`catalog:*`）/preload/contracts → 设备页分组/拖拽/重命名/搜索/定位 → 侧栏/标题栏/详情自定义名 → 设置页搜索开关；`catalog.json` 持久化 | `pnpm test`、`ui:routes-smoke`、`keyboard:ui-smoke`、新增 catalog UI smoke；重启后分组/名称/顺序/折叠保持；搜索仅匹配名称/分组/品牌/型号并定位 |
| 平台基础接线 | `platform/*` + `automation/*` → `index.ts`：单实例、Tray、close-to-tray、`--hidden`、自启动同步、settings IPC/事件、`app-settings.json`；设置页真实开关；自动化配置与关联 UI；`applyProfile` 接 `ProfileService` + 手动通知 + 冷却 | 见 §2.3、§3.4；重启持久；关闭最小化后台监测继续；自启动注册表实测后清理 |
| 自动切换过滤 | 自身窗口/桌面 shell 分类 + 单测（§3.3-1） | Alt-Tab 到 KM Hub 不切换、不写设备；explorer 文件夹窗口仍算应用 |
| 文档与 QA | `docs/PLATFORM-AUTOMATION.md`；`docs/TEST-CHECKLIST.md`、`docs/QA-REPORT.md`；STATUS/README/COMPATIBILITY 更新；全门禁（typecheck/lint/test/build/smoke/ui:routes-smoke/keyboard:ui-smoke/profile:smoke/hid:discover） | 文档与代码一致；未验证项如实标注 |

### 10.2 P1（最终成品必需）

| 顺序 | 模块 | 内容 | 验收 |
| --- | --- | --- | --- |
| 1 | 打包 spike + 安装包 | electron-builder 安装与 `electron-builder --dir` / NSIS 构建；pnpm/原生模块/asarUnpack 验证；图标生成；离线缓存预热；安装/启动/卸载 | §4.5；`hid:discover` 在安装版通过；release 不入库 |
| 2 | 多语言 | 4 语言字典、设置切换、主进程 messageKey 阶段 A、托盘/日期本地化 | §7.3 |
| 3 | 适配器导入与授权 | manifest schema、registry 收敛、授权存储/状态机、导入预览/确认/撤销、设置页适配器区、测试 | §6.5 |
| 4 | GitHub 资源中心 + 更新 | `resources/` 仓库内容、客户端/缓存/离线/校验、适配器索引、主程序更新检查/确认下载/打开安装包、设置页“资源与更新” | §5.4、§8 验收 |
| 5 | 最终成品验收 | 安装版全功能回归；QA 清单逐项；干净环境/新用户配置安装；文档与状态定稿；提交推送 | QA 报告全通过或明确列出未通过/未验证项 |

### 10.3 P2（条件/后续）

- 鼠标 Z1/E3-E4、键盘灯光写入、断电重连、其它档位与型号（取决于设备在线与用户配合，见 §9）。
- 网页 Hub 分析生成适配器、适配器沙箱执行第三方代码（需独立安全设计）。
- 配置签名（Ed25519）用于资源索引与更新包（当前 TOFU 的长期缓解）。

## 11. 风险与未确认项

| 风险/未确认 | 影响 | 缓解 / 下一步 |
| --- | --- | --- |
| pnpm 符号链接 + electron-builder 依赖收集（未验证） | 打包后缺 `node-hid` 或启动失败 | 先做 `--dir` spike；`asarUnpack`；失败则 hoisted/staging（§4.4） |
| 无代码签名证书 | SmartScreen 警告、更新不可信外观 | 文档明示未签名；更新必须用户确认 + sha256 展示；后续可购证书/签名（不需现在决定） |
| 托盘图标实际外观未确认 | Win11 默认折叠到溢出区，用户可能找不到 | 首次启动/设置页提示（Tooltip）；验收时请用户在溢出区确认；不强制修改系统设置 |
| 自启动写注册表未实测 | 入口路径/`--hidden` 行为不符预期 | 实现后按 §2.2-4 实测并清理；打包版复验 |
| 自动切换误触发：KM Hub 自身/桌面 shell 未过滤 | Alt-Tab 到应用设置会写设备并触发重枚举 | 波次二必须加 `classifyForeground`（§3.3-1）及测试 |
| 自动切换失败重试写设备 | 设备反复重枚举、体验差 | 每设备失败冷却 + 同值不写（已有）+ 日志；返回 false 时引擎回退，下次轮询在冷却后重试 |
| PowerShell 被策略禁用/慢 | 自动切换不可用或延迟 | 失败返回 null 不崩溃；状态提示“自动切换不可用/未生效”；轮询仅在开启时；可选常驻循环 |
| UWP/提权应用无 exe 路径 | 关联仅按进程名匹配，可能误匹配同名进程 | 文档标注限制；默认优先路径匹配（已有）；必要时用户改按名称匹配 |
| GitHub raw 被网络阻断/改道 | 资源中心检查失败 | 缓存 + 离线回退 + jsdelivr 备源；不依赖 api.github.com |
| 无签名索引的 TOFU | 仓库被攻破时可下发恶意 manifest/更新 | 适配器必须用户确认且不能授予写入；主程序更新需确认 + 哈希；后续 Ed25519 |
| i18n 翻译量/术语不一致/溢出 | 英文/日文界面截断、术语混乱 | 术语表 + 四语言键完整性测试 + 4 语言截图复核 + QA 审查 |
| 适配器不执行代码 → 新设备支持有限 | 用户误以为导入即可控制新设备 | UI/文档明确“第三方适配器；写入仍受本地验证限制”；不虚构能力；新设备需协议验证 |
| 回归风险：改共享文件（`index.ts`/`ipc.ts`/`contracts.ts`/`preload`）并发冲突 | 波次二接线时冲突/回归 | 仅在负责人协调窗口改共享文件；每批跑全门禁 + smoke；保留 `profile:smoke` 等真实设备回归 |
| 未确认：鼠标唤醒、断电保留、4000/8000 档、灯光量纲 | 不能宣称相应能力 | 保持只读/未验证标注；等待用户配合与设备在线后再做 E3/E4 |

## 12. 实测产物与命令索引（本地）

- `_toolchain/research/foreground-probe.ps1`：单次前台窗口检测 + 20 次采样 + 有窗口进程枚举。
- `_toolchain/research/fg-loop.ps1`、`fg-node-spawn.cjs`：常驻 PowerShell 循环（700ms）+ Node `spawn` 读取；用于验证 UTF-8 与每 tick 成本。
- `_toolchain/research/make-tray-png.ps1`、`tray-test.png`：32×32 托盘图标生成。
- `_toolchain/research/tray-probe.cjs`：Electron 45.7.0 实测 Tray/`nativeImage`/`getLoginItemSettings`/`requestSingleInstanceLock`/`getPath`。
- 参考：`docs/C1-PROFILES.md`（已完成的配置档案）、`docs/s6-evidence/keyboard-hid-lighting-protocol.md` §7（RS7 E3/E4）、`docs/COMPATIBILITY.md`、`docs/STATUS.md`。
- 官方文档：https://www.electron.build/docs/tutorials/offline-air-gapped-builds/ （离线缓存布局、`ELECTRON_BUILDER_CACHE`、`ELECTRON_BUILDER_BINARIES_MIRROR`、`ELECTRON_MIRROR`、工具集 `$ELECTRON_BUILDER_CACHE/<toolset>@<version>/<archive>`）。

## 13. 建议实施顺序（给负责人的排期建议）

1. **波次二**（当日）：D1 与平台/自动化接线（含自身/桌面过滤与设置 IPC/UI）→ 全门禁 + 真机托盘/自启动/自动切换验证 → 文档与 QA 清单。
2. **打包 spike**（优先，尽早暴露 pnpm/原生模块风险）：`--dir` → 启动/设备发现 → NSIS → 安装/卸载/自启动复验 → 缓存预热与离线重建。
3. **i18n**：字典骨架 → 页面全量 → 主进程 messageKey A → 四语言截图与测试。
4. **适配器授权 + 资源中心/更新**：先仓库 `resources/` 与客户端缓存/校验，再接适配器索引与主程序更新确认流。
5. **最终成品**：安装版全量回归 + QA 清单 + 干净环境验收 + 文档定稿 + 提交推送；真机鼠标/灯光等作为条件项单独记录。

---

**调研结论**：托盘/自启动、前台检测、electron-builder、GitHub 资源中心（raw 路径）、声明式适配器授权、i18n 均**可行**；关键必须提前修正的是**自动切换对 KM Hub 自身窗口与桌面 shell 的过滤**（否则误写设备）与**打包前 pnpm/asarUnpack 验证**。`api.github.com` 不可用、无签名、无内置公钥等限制已列入风险，方案中不以这些为前提。
