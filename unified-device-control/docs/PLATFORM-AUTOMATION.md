# 平台基础与前台自动切换（波次一模块 + 波次二准备 + 接线计划）

> 日期：2026-12-19（23:5x 更新）· 状态：**模块与单测完成；尚未接入共享文件（波次二）**。
> 本次新增/修改只涉及：`electron/main/platform/**`、`electron/main/automation/**`、`tests/`（本模块测试）、`resources/tray-icon.png`、`build/icon.ico`、`scripts/generate-icons.mjs`、本文件。
> 共享文件（contracts / ipc / preload / main index / renderer）均未改动，等 lead 确认 exec-devices 释放后按第 9 节接线。
> 说明：本轮按要求**未提交 git**；工作区已有本地提交 b6b33ae / 45ae30c / b627957（波次一首次提交）以及本次未提交改动，提交由 lead 统一处理。

## 1. 模块与交付物

| 文件 | 职责 | 测试 |
| --- | --- | --- |
| `electron/main/platform/foreground.ts` | 前台检测（PowerShell 一次性检测）；纯函数 `parseForegroundJson` / `normalizeForegroundApp` / `normalizeProcessName` / `normalizeExecutablePath`；**新增** `classifyForeground(app, own)`（self / desktop / app） | `tests/foreground.test.ts`（16 项） |
| `electron/main/automation/profile-automation.ts` | 自动切换纯状态机 `ProfileAutomationEngine`：应用关联匹配、桌面默认、退出策略（desktop/keep/restore）、手动覆盖、多设备、失败回退、幂等；**本次**默认 `enabled` 改为 true（未配置任何设备/关联前不轮询、不切换）；`AutomationDecision.filtered` 供控制器标注分类 | `tests/profile-automation.test.ts`（13 项） |
| `electron/main/automation/controller.ts` | 轮询控制器 `AutomationController`：检测 → **分类（self 跳过 / desktop→null / app 原样）** → 状态机 → 应用配置；失败回退重试；手动切换通知；`handleForeground` 供外部 watcher 复用 | `tests/automation-controller.test.ts`（10 项） |
| `electron/main/automation/config.ts`（新） | 自动切换配置 **默认值 / 严格解析 / 校验**：`getDefaultAutomationConfig`、`parseAutomationConfig`、`validateAutomationConfig`、`AUTOMATION_LIMITS`、`EXIT_BEHAVIOR_LABEL`，波次二 IPC 直接使用 | `tests/automation-config.test.ts`（9 项） |
| `electron/main/platform/app-settings-store.ts` | 应用设置：`language`、`autoStart`、`minimizeToTray`、`closeToTray`、`foregroundPollMs`、`automation`；**新增** `minimizeToTray` / `foregroundPollMs` / `validateSettingsPatch` / `applySettingsPatch`；文件仍为 `userData/app-settings.json` | `tests/app-settings-store.test.ts`（9 项） |
| `electron/main/platform/auto-start.ts` | 开机自启动封装：`buildLoginItemSettings` + `AutoStartController`（注入适配器，Windows 开发/打包差异、macOS 仅打包版、回读核对、错误不抛出） | `tests/auto-start.test.ts`（6 项） |
| `electron/main/platform/tray.ts`（新） | 托盘薄封装 `TrayController`：注入 `TrayAdapter`；菜单（显示 KM Hub / 打开原厂 Hub（可选）/ 退出）；左键/双击显示主窗口；四语言菜单标签；create/destroy 幂等、失败返回 false、回调异常隔离；`createElectronTrayAdapter(deps)` 供主进程装配 | `tests/tray.test.ts`（8 项） |
| `resources/tray-icon.png`（新） | 32×32 自绘托盘图标：橙色圆角底 + 白色闪电（KM Hub 自有图形，不复用 ATK 官方 Logo） | 自绘脚本生成 + System.Drawing 加载验证 |
| `build/icon.ico`（新） | 应用/安装器图标：16/24/32/48/64/128 BMP 帧 + 256 PNG 帧（共 7 帧） | 同上 |
| `scripts/generate-icons.mjs`（新） | 图标生成脚本（纯 Node + zlib，无第三方依赖）；`node scripts/generate-icons.mjs` | 执行成功（见 `7.2） |
| `docs/PLATFORM-AUTOMATION.md` | 本文件（含波次二接线计划 §9） | — |

**未包含**：托盘/关闭最小化/自启动的主进程接线、设置页与配置中心 UI、自动切换 IPC 与写入路径——全部在波次二（`9）。

## 2. 前台检测与自身/桌面过滤（关键防误切）

### 2.1 检测方式（既有实现，保留）

- `ForegroundDetector.detect()`：`execFile('powershell.exe', ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand', base64(UTF-16LE 常量脚本)])`，超时 3000ms。
- 脚本为固定常量（无用户输入拼接、无 shell 解释）；`user32.GetForegroundWindow` + `GetWindowThreadProcessId` + `GetWindowText` + `GetClassName` + `Get-Process -Id`；`[Console]::OutputEncoding = UTF8` 保证中文标题不乱码。
- 返回 `{ pid?, processName, executablePath, windowTitle, className }`；失败/超时/非 Windows 返回 `null`（不抛出）。
- 只读当前前台窗口；**不枚举后台进程**，后台运行的应用不会被观察、不会抢占配置。

### 2.2 实测证据（2026-12-19，本机真实输出）

| 场景 | 命令/方式 | 结果 |
| --- | --- | --- |
| 普通应用（msedge，中文标题） | 检测脚本（测试固定样本，来自本机实测输出） | `{"pid":30828,"processName":"msedge","executablePath":"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe","windowTitle":"示例页面 - Microsoft Edge","className":"Chrome_WidgetWin_1"}` → `classifyForeground` = `app` |
| KM Hub 自身窗口（开发模式 electron） | `node --experimental-strip-types --input-type=module -e "…createForegroundDetector().detect()…"` | `REAL_APP={"pid":74092,"processName":"electron","executablePath":"E:\\Data\\DSH-Work\\Workspace-KM Hub\\unified-device-control\\node_modules\\.pnpm\\electron@45.7.0\\node_modules\\electron\\dist\\electron.exe","windowTitle":"KM Hub · KeyMouse Hub","className":"Chrome_WidgetWin_1"}` → `CLASSIFY=self`；`ELAPSED_MS=266` |
| 单次耗时 | 同一检测多次执行 | 247–269ms（PowerShell 启动开销为主）；1500ms 轮询约 16%、1000ms 轮询约 25% 墙钟时间在等待 PowerShell，CPU 占用很低 |
| 中文输出 | 不带 `[Console]::OutputEncoding` 时乱码；已设置 | 修复后中文标题完整 |

> 未做：本轮未主动切换用户桌面到“桌面/开始菜单/文件资源管理器”逐一实拍分类；这些规则由单测覆盖（见 `2.4），实机切窗验证放到波次二验收。KM Hub 自身窗口样本是真实前台（应用当时在前台）。

### 2.3 `classifyForeground(app, own)` 规则

```ts
type ForegroundKind = 'self' | 'desktop' | 'app'
interface OwnProcessIdentity { execPath?: string | null; processNames?: readonly string[] }
classifyForeground(app: ForegroundApp | null | undefined, own?: OwnProcessIdentity): ForegroundKind
```

判定顺序（`own` 缺省用 `processNames = ['electron','km hub','kmhub','km-hub']`；接线时传 `{ execPath: process.execPath }` 即可）：

| 顺序 | 条件 | 结果 |
| --- | --- | --- |
| 0 | `app` 为 null/undefined（无前台窗口） | `desktop` |
| 1 | 归一化进程名 ∈ `own.processNames`（默认含 electron / KM Hub）**或** 归一化可执行文件路径 = `own.execPath` | `self` |
| 2 | 进程名 ∈ `SearchHost / ShellExperienceHost / StartMenuExperienceHost / LockApp / TextInputHost` | `desktop` |
| 3 | 进程名 = `explorer` 且窗口类 ∈ `Progman / WorkerW / Shell_TrayWnd / Shell_SecondaryTrayWnd` | `desktop` |
| 4 | 其余（含 `explorer` 的 `CabinetWClass` / `ExploreWClass` / 其它类） | `app` |

归一化：
- 进程名：去首尾空白/引号、取路径 basename、小写、去 `.exe`；`KM Hub.exe` → `km hub`。
- 可执行文件路径：去空白/引号、反斜杠转正斜杠、折叠重复斜杠、小写；`C:\\Apps\\KM Hub.exe` → `c:/apps/km hub.exe`。
- 类名：去空白、小写。
- 既无进程名也无路径的异常对象 → `app`（不当作桌面，避免误切）；有路径无进程名时从路径推导进程名再判定。

**为什么必须有 self 过滤**：用户从游戏 Alt-Tab 到 KM Hub 设置界面时，前台进程是 `electron`（或打包后的 `KM Hub`）。若按“未匹配应用 = 退出应用”处理，会立刻把配置切回桌面默认并写 RS7 回报率（触发设备重枚举），这是不可接受的打断。控制器对 `self` **完全跳过**：不调用状态机、不改变活动配置、不写设备、不重复切换。

### 2.4 控制器对 self / desktop / app 的观察语义（`controller.ts`）

`AutomationControllerOptions` 新增可选 `own`（默认 `{ execPath: process.execPath }`）与 `classify`（默认 `classifyForeground`，用于测试注入）。

| 分类 | 控制器行为 | 返回 decision |
| --- | --- | --- |
| `self` | **不调用** `engine.observe`；保持上一次非自身前台的引擎状态 | `{ filtered:'self', foregroundKey:null, appLinkId:null, switches:[], skipped:[] }`（仍回调 `onDecision`） |
| `desktop` | 映射为 `null` → `engine.observe(null)`；由退出策略决定是否回桌面默认 | 引擎 decision + `filtered:'desktop'`；`foregroundKey:null` |
| `app` | 原样 `engine.observe(app)`（含 explorer 的资源管理器窗口） | 引擎 decision + `filtered:'app'` |
| 检测抛错/超时 | **保持现状**（不当作“无前台/桌面”，避免误切）；回调 `onError`；返回 `null` | `null` |
| 应用失败（`applyProfile` 返回 false 或抛错） | `engine.notifyApplyFailed(switch)` 回退到切换前状态，下次轮询重试；回调 `onError`（抛错时） | decision 仍含该 switch |

典型序列：`game（应用）→ KM Hub（self）→ 桌面（Progman）`：第 1 次切换游戏配置；第 2 次跳过、仍保持游戏配置、无写入；第 3 次才按退出策略回桌面默认。单测已覆盖（`automation-controller.test.ts`）。

`handleForeground(raw)` 与 `pollOnce()` 共用同一分类/状态机/应用逻辑，互斥执行；供未来常驻 PowerShell watcher 直接调用（接口不变）。

## 3. 自动切换状态机（`profile-automation.ts`，既有 + 本次默认值调整）

配置模型（`config.ts` 严格校验同一形状）：

```ts
interface AutomationConfig {
  enabled: boolean                         // 默认 true：开启自动切换；无任何 devices 条目时不轮询、不切换
  exitBehavior: 'desktop' | 'keep' | 'restore'  // 退出应用时：回桌面默认 / 保持当前 / 恢复进入前
  devices: Record<string /* deviceKey */, {
    desktopProfileId?: string              // 桌面默认配置；缺省用档案默认配置（isDefault）
    appLinks: Array<{
      id: string
      processName: string                  // 归一化：小写、去 .exe、去路径
      executablePath?: string              // 归一化：小写、正斜杠；存在时按完整路径精确匹配
      profileId: string
      label?: string
    }>
  }>
}
```

规则要点（已由 13 项单测覆盖）：
- 仅根据**前台**应用决策；只在传入了与某设备关联匹配的前台应用时才切到该配置（`foreground-matched`）；
- 同一前台重复观察幂等（不重复写）；同一配置关联多个应用时切到另一应用不重复写，仅更新 app 状态；
- 未匹配（桌面或未关联应用）：`desktop` → 桌面默认（原因为 `exit-desktop` 或 `desktop-default`）；`keep` → 保持退出应用的配置并进入 hold，后续桌面/未关联应用不再切回；`restore` → 恢复到进入该应用前的配置；`keep` 状态下进入新应用会记录当前配置为进入前状态；
- 手动切换（`manualSwitch` / 控制器 `notifyManualSwitch`）：记录“手动配置 + 当前前台键”，当前前台不变期间不被自动规则覆盖；前台变化后手动覆盖释放并恢复自动接管；
- 关闭自动切换（`enabled=false`）：不产生任何切换；重新启用时清空手动覆盖与进入前记录，下次观察恢复评估；
- 多设备独立；关联指向已删除配置/设备不在档案 → 跳过（`profile-missing`），不影响其它设备；
- 路径规则优先于仅进程名；路径不匹配的同名进程不会误命中（测试）；
- 应用失败回退并重试。

> 默认 `enabled` 由 false 调整为 **true**（自动化优先；未配置任何关联/桌面默认前 `devices` 为空、不轮询不写入；用户可在设置/配置中心关闭）。`normalizeAutomationConfig` 忽略 `__proto__/constructor/prototype` 设备键。

## 4. 自动切换配置 schema（`config.ts`，新）

```ts
import {
  parseAutomationConfig,       // 严格解析 + 规范化
  validateAutomationConfig,    // 只返 issues
  getDefaultAutomationConfig,  // { enabled:true, exitBehavior:'desktop', devices:{} }
  AUTOMATION_LIMITS,
  EXIT_BEHAVIOR_LABEL,
} from '../automation/config'

const parsed = parseAutomationConfig(rawAutomation)
// ok:true  -> { ok:true, config: AutomationConfig, warnings: string[] }
// 失败     -> { ok:false, config:null, issues: [{ path:'automation.devices.<key>.appLinks[0].processName', message:'不能为空' }] }
```

严格规则（用于 IPC 写入，防止“部分更新”误清空关联；读盘仍走宽容的 `normalizeAutomationConfig`）：

| 字段 | 规则 |
| --- | --- |
| 顶层 | 仅允许 `enabled` / `exitBehavior` / `devices`；**三者必填**；未知字段报错 |
| `enabled` | boolean |
| `exitBehavior` | `desktop` / `keep` / `restore` |
| `devices` | 对象；≤64 台；键仅允许 `[A-Za-z0-9:._#-]` 1–160 字符；禁止原型污染键；每项对象，仅允许 `desktopProfileId` / `appLinks` |
| `desktopProfileId` | 可选；字符串 trim 后 1–80；`[A-Za-z0-9._-]` |
| `appLinks` | 可选数组；≤64 条；每条仅允许 `id/processName/executablePath/profileId/label` |
| `processName` | 必填；trim 非空；≤128；无控制字符；归一化后非空 |
| `profileId` | 必填；1–80；`[A-Za-z0-9._-]` |
| `executablePath` | 可选；≤1024；无控制字符；空白视为未提供；归一化后写入（小写正斜杠） |
| `label` | 可选；trim 后 ≤48；无控制字符；空白视为未提供 |
| `id` | 可选；1–64；`[A-Za-z0-9._-]`；缺省由规范化生成（`link-N`） |
| 重复关联 | 同设备内 processName/executablePath/profileId 相同 → 合并，`warnings: ['存在重复的关联应用，已合并']` |

返回的 `config` 已归一化（进程名/路径小写、id 补全/去重）。`AUTOMATION_LIMITS` 与校验规则共用同一组常量。

## 5. 应用设置（`app-settings-store.ts`）

文件：`userData/app-settings.json`（原子写 tmp+rename；损坏改名 `.corrupt-<ts>` 回退默认；订阅通知；`get()` 返回克隆）。字段：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `language` | `zh-Hans` | `zh-Hans / zh-Hant / en / ja` |
| `autoStart` | `false` | 开机自启动（需求 `12.3 默认关闭） |
| `minimizeToTray` | `true` | 最小化窗口时收起到托盘（新增） |
| `closeToTray` | `true` | 关闭窗口时最小化到托盘（需求 `12.4） |
| `foregroundPollMs` | `1000` | 前台轮询间隔，500–5000 整数（新增；越界运行时钳制） |
| `automation` | 见 `4 默认 | 自动切换配置（默认 enabled=true、devices={}） |

- 读盘宽容：缺省/非法字段回退默认；`foregroundPollMs` 非数字回退 1000、越界钳制。
- **写入严格校验**：`validateSettingsPatch(input) → { path, message }[]`（空数组=合法）：只允许上述 6 个字段 + `automation`；布尔严格；`language` 枚举；`foregroundPollMs` 整数 500–5000；`automation` 走 `parseAutomationConfig` 并给错误路径加 `settings.` 前缀（如 `settings.automation.devices.<key>.appLinks[0].processName`）。
- `applySettingsPatch(base, patch)`：合并（不修改 base）；`update(patch)` 运行时宽容、内部调用它。
- 波次二 IPC 可直接用 `validateSettingsPatch`（或在 contracts 用等价 Zod strict 后再调 `update`；至少保证非法 automation 不落盘）。

## 6. 开机自启动（`auto-start.ts`，既有）

- `buildLoginItemSettings(enabled, context)`：Windows 打包版 `{ openAtLogin, path: execPath, args: extraArgs? }`；Windows 开发版 `{ openAtLogin, path: execPath, args: [appPath, ...extraArgs] }`；macOS 打包版 `{ openAtLogin }`。
- `AutoStartController(api, context)`：`read()` / `apply(enabled)` / `sync(enabled)`；`setLoginItemSettings` 后**回读** `getLoginItemSettings()` 核对，不一致/异常返回 `ok:false` + error（不抛出、不谎报）；Linux 返回不支持；macOS 开发模式拒绝写入登录项。
- 波次二装配：`new AutoStartController(app, { platform: process.platform, execPath: process.execPath, appPath: app.getAppPath(), isPackaged: app.isPackaged, extraArgs: ['--hidden'] })`。**默认关闭时不调用 set**；仅在开启或用户切换开关时写入；失败回写提示且不把设置改成成功。
- 真实注册表写入/删除、`--hidden` 开机启动、卸载清理**尚未实测**（波次二验收：`reg query HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run` 出现/消失 KM Hub 项，测试后清理）。

## 7. 托盘与图标（`tray.ts`，新）

### 7.1 API

```ts
new TrayController({
  iconPath,                        // 开发 join(app.getAppPath(),'resources','tray-icon.png')；打包 join(process.resourcesPath,'tray-icon.png')
  language?: 'zh-Hans'|'zh-Hant'|'en'|'ja',
  tooltip?: 'KM Hub',
  onShow,                          // 显示/恢复/聚焦主窗口
  onOpenHub?,                      // 可选：菜单“打开原厂 Hub”
  onQuit,                          // 退出（调用方置 quitting=true 后 app.quit）
  adapter: createElectronTrayAdapter({ Tray, Menu, nativeImage }),
  onError?,
})
controller.create(): boolean       // 幂等；失败返回 false 不抛出
controller.destroy(): void         // 幂等；销毁后旧菜单/托盘事件不再触发
controller.updateLanguage(lang)    // 重建菜单（改语言时调用）
controller.created / currentLanguage / menuTemplate()
```

- 菜单：`显示 KM Hub` / `打开原厂 Hub`（传了 `onOpenHub` 才有）/ 分隔线 / `退出`；左键点击与双击托盘图标 → `onShow`。
- 四语言标签：zh-Hans（显示 KM Hub / 打开原厂 Hub / 退出）、zh-Hant（顯示 KM Hub / 開啟原廠 Hub / 結束）、en（Show KM Hub / Open Original Hub / Quit）、ja（KM Hub を表示 / メーカー Hub を開く / 終了）。
- 失败语义：创建托盘失败返回 false 并回调 `onError`；**接线方必须降级**（托盘不可用时关闭“关闭最小化到托盘”，否则窗口隐藏后无法恢复）。菜单构建失败不销毁托盘；回调异常被捕获并交 `onError`。
- 不直接 import electron（测试零 Electron 依赖）；`createElectronTrayAdapter` 只接收 `Tray/Menu/nativeImage` 结构对象。

### 7.2 图标（自绘，不复用厂商 Logo）

- 图形：橙色圆角底（`#ff7a3d → #e8430c` 垂直渐变）+ 白色闪电（与标题栏 Zap 标记一致）；4×4 超采样抗锯齿。
- 生成：`node scripts/generate-icons.mjs`（纯 Node + zlib，无依赖）：
  - `resources/tray-icon.png`：32×32 RGBA PNG，**700 B**，sha256 `f4dfc195949e1419dfdd5f4993f07ca529820d1d0f0c99c90523077dc1ed221b`
  - `build/icon.ico`：7 帧（16/24/32/48/64/128 BMP 帧 + 256 PNG 帧），**106,883 B**，sha256 `c036e8c63444e3dbd34fed09908300aa362127deea4c4eb6eae09be627c74c72`
- 验证：Node 解析 PNG IHDR=32×32/bitDepth 8/RGBA 并解压预览（闪电形状可见）；ICO 目录 7 帧、BMP 帧 magic `28000000`、256 帧 magic `89504e47…`；PowerShell `System.Drawing.Bitmap.FromFile` 加载 PNG=32×32（中心像素白色），`System.Drawing.Icon` 加载 ICO=32×32。
- **Git 注意**：仓库 `.gitignore` 含 `build/`，`build/icon.ico` 默认被忽略，需 lead 在提交时 `git add -f`，或把规则改为 `build/*` + `!build/icon.ico`（`.gitignore` 不在本代理 write scope，未改）。`resources/` 未被忽略。

## 8. 验证（本次实际运行）

| 命令 | 结果 |
| --- | --- |
| `pnpm vitest run tests/foreground.test.ts tests/automation-controller.test.ts tests/app-settings-store.test.ts tests/profile-automation.test.ts tests/automation-config.test.ts tests/tray.test.ts tests/auto-start.test.ts` | **71/71 通过（7 文件）**：foreground 16、controller 10、settings 9、profile-automation 13、config 9、tray 8、auto-start 6 |
| 目标模块 eslint（platform/automation + 上述测试） | 0 error |
| `node scripts/generate-icons.mjs` | 成功；产物尺寸/hash 见 `7.2 |
| 真实前台检测 + 分类 | 见 `2.2：KM Hub 窗口 → `CLASSIFY=self`，266ms |
| 全仓 `pnpm typecheck` / `pnpm lint` / `pnpm test` | **当前被他人未完成改动阻断**：`electron/main/index.ts`（exec-devices 正在编辑，报 `'}' expected`，1059 行）；`rs7-keyboard-adapter.ts` / `keyboard-control.ts` 有未提交改动导致 `RS7_REPORT_RATES` 未使用（非本模块文件，未触碰）。本模块范围无类型/静态错误。 |

## 9. 接线计划（波次二，共享文件释放后执行）

> 以下为逐文件改动点；届时应把新增/修改文件、验证结果同步到 `STATUS.md` / `README.md` / `C1-PROFILES.md`。UI 遵守《UI 简洁性与文案规范》：只放开关/下拉/列表/短标签，不写长说明；失败提示一行短句。

### 9.1 `electron/shared/contracts.ts`（唯一通道/契约源）

1. 新增 automation 类型/校验（与 `automation/config.ts` 形状一致，Zod strict；主进程仍可再用 `parseAutomationConfig` 复核）：
   - `appLinkSchema { id?: string; processName: string; executablePath?: string; profileId: string; label?: string }`
   - `automationDeviceSchema { desktopProfileId?: string; appLinks: appLinkSchema[] }`
   - `automationConfigSchema { enabled: boolean; exitBehavior: z.enum(['desktop','keep','restore']); devices: z.record(z.string(), automationDeviceSchema) }`（strict；长度上限与 config.ts 一致，或仅类型校验后由主进程 `parseAutomationConfig` 做严格校验并返回 issues）
   - `appSettingsSchema { language, autoStart, minimizeToTray, closeToTray, foregroundPollMs, automation }`（返回给 renderer 的完整状态；不含 schemaVersion 亦可）
   - `settingsPatchSchema`：strict，字段均可选；`language` 枚举；`foregroundPollMs` int 500–5000；`automation` = automationConfigSchema（**完整对象**，避免部分更新误清空；若允许部分更新则 ipc 必须 merge 后再校验）。
   - `settingsUpdateResultSchema { ok: boolean; issues?: { path: string; message: string }[]; settings?: AppSettings }`（失败时带 issues；成功时带最新 settings）
   - `foregroundAppSchema { processName: string; executablePath: string | null; windowTitle: string | null }`（“取当前前台应用”返回；不返回 pid/className 也不用广播）。
   - `settingsChangedEventSchema { settings: AppSettings }`。
2. `IpcChannel` 增加：
   - `settingsGet: 'settings:get'`、`settingsUpdate: 'settings:update'`、`settingsChangedEvent: 'events:settings-changed'`、
   - `automationCaptureForeground: 'automation:capture-foreground'`；
   - 可选（若显示运行/来源状态）：`automationState: 'automation:state'`、`automationStateChangedEvent: 'events:automation-state-changed'`（payload 仅含 `{ enabled, running, foregroundKind: 'app'|'desktop'|'self'|null, active: Record<deviceKey, { profileId, source }> }`，不含原始窗口标题/路径）。

### 9.2 `electron/main/ipc.ts`

- `IpcDependencies` 增加 `settings: AppSettingsStore`、`automation: { getForeground: () => Promise<ForegroundApp | null>; getState?: () => AutomationStatus }`（由 index 注入，避免 ipc 直接持有检测器/控制器）。
- 新增 handlers：
  - `settings:get` → `dependencies.settings.get()`。
  - `settings:update`：
    1. `const patch = settingsPatchSchema.parse(raw)`；
    2. `validateSettingsPatch(patch)` 仍非空 → 返回 `{ ok:false, issues }`（不落盘）；
    3. 若 `patch.autoStart !== undefined`：先调用注入的 `applyAutoStart(patch.autoStart)`（`AutoStartController.apply`）；失败 → 返回 `{ ok:false, issues:[{ path:'settings.autoStart', message:'开机启动设置失败' }] }`，**不改设置**；
    4. `const next = dependencies.settings.update(patch)`；返回 `{ ok:true, settings: next }`；
    5. 备注：index 侧订阅 `AppSettingsStore.subscribe` 后统一处理：`tray.updateLanguage`、`controller` 启停/重配置、`settingsChanged` 广播（推荐，避免 ipc 与 index 双处维护）。
  - `automation:capture-foreground` → `const app = await deps.automation.getForeground(); if (!app) return null; const kind = classifyForeground(app, { execPath: process.execPath }); if (kind !== 'app') return null; return { processName: normalizeProcessName(app.processName), executablePath: app.executablePath, windowTitle: app.windowTitle }`（self/desktop 返回 null，避免把 KM Hub/桌面当应用关联）。
  - 可选 `automation:state` → 返回运行/活动摘要（不含前台原始信息）。
- 所有入参 Zod strict；回参 Zod parse。

### 9.3 `electron/preload/index.ts`

- 类型导入 `AppSettings`、`SettingsUpdateResult`、`ForegroundApp`（或 capture 结果类型）。
- 暴露：
  - `getSettings(): Promise<AppSettings>`
  - `updateSettings(patch: SettingsPatch): Promise<SettingsUpdateResult>`
  - `onSettingsChanged(listener): () => void`（用 `settingsChangedEventSchema.safeParse`）
  - `captureForegroundApp(): Promise<ForegroundApp | null>`
  - 可选 `getAutomationState()` / `onAutomationStateChanged`。
- 仍不暴露 ipcRenderer/任意 channel。

### 9.4 `electron/main/index.ts`（核心接线）

**单实例**（仅正常 GUI 模式，不能影响 CLI 模式）：
```ts
const isCliMode = isEnumerateMode || isSmokeMode || isCaptureMode || isDiscoverMode || isIdentityMode || isS6MouseProbeMode || isS6MouseVerifyMode || isS6KeyboardProbeMode || isS6KeyboardVerifyMode || isKeyboardUiSmokeMode || isUiRoutesSmokeMode || isProfileSmokeMode || isHubProbeMode || isHubOpenSmokeMode
if (!isCliMode) {
  if (!app.requestSingleInstanceLock()) { app.quit(); return }
  app.on('second-instance', () => showMainWindow())
}
```

**启动参数**：`const isHiddenLaunch = process.argv.includes('--hidden')`。

**运行时新增依赖**（正常模式组装，CLI 模式不建托盘/不轮询）：
- `settingsStore = new AppSettingsStore(app.getPath('userData'))`
- `foregroundDetector = createForegroundDetector({ onError: (e) => log })`
- `autoStart = new AutoStartController(app, { platform: process.platform, execPath: process.execPath, appPath: app.getAppPath(), isPackaged: app.isPackaged, extraArgs: ['--hidden'] })`
- 托盘：`const trayAdapter = createElectronTrayAdapter({ Tray, Menu, nativeImage })`；`trayCtl = new TrayController({ iconPath: app.isPackaged ? join(process.resourcesPath,'tray-icon.png') : join(app.getAppPath(),'resources','tray-icon.png'), language: settings.language, onShow: showMainWindow, onOpenHub: () => { void hub.open(findEntry('atk-hub')).catch(() => showMainWindow()) }, onQuit: () => { quitting = true; app.quit() }, adapter: trayAdapter, onError: log })`；`const trayReady = trayCtl.create()`。
- 创建窗口：`createWindow({ show: !isHiddenLaunch })`（`createWindow` 已有 `ready-to-show` 时 `show`）。
- `showMainWindow()`：窗口不存在则 `createWindow({show:true})`；否则 `if (win.isMinimized()) win.restore(); win.show(); win.focus()`。
- 窗口事件（闭包读取 `settingsStore.get()`）：
  - `window.on('close', e => { if (!quitting && trayReady && settingsStore.get().closeToTray) { e.preventDefault(); window.hide() } })`
  - `window.on('minimize', e => { if (trayReady && settingsStore.get().minimizeToTray) { e.preventDefault(); window.hide() } })`（若实机 `preventDefault` 对 minimize 无效，退化为 `window.hide()`；波次二在 Win11 实测确认）
  - `window.on('closed')` 时置空引用。
- `app.on('before-quit', () => { quitting = true; controller?.stop(); trayCtl?.destroy(); runtime.hid.stop(); runtime.profiles.stop() })`；
- `window-all-closed`：若 `quitting` 或 `!trayReady` → `app.quit()`（服务停止移入 before-quit）；否则保持托盘后台运行（隐藏窗口不会触发 window-all-closed，此分支主要覆盖 closeToTray=false 的关闭）。
- **自启动同步**：启动完成时若 `settings.autoStart` 为 true → `autoStart.apply(true)`（幂等；失败仅记录/可在设置页重试；**不要**在 false 时调用 set 去写注册表）。提供 `applyAutoStart(enabled) → { ok, error? }` 给 ipc 注入；仅切换开关时调用。
- **自动切换**：
  - `const buildAutomationIndex = async (): Promise<AutomationProfiles> => { const snap = await runtime.profiles.snapshot(); return Object.fromEntries(snap.devices.map(d => [d.deviceKey, { defaultProfileId: d.profiles.find(p => p.isDefault)?.id ?? d.activeProfileId, profileIds: d.profiles.map(p => p.id) }])) }`
  - `const settings = settingsStore.get()`；`engine = new ProfileAutomationEngine({ config: settings.automation, profiles: await buildAutomationIndex() })`；`controller = new AutomationController({ engine, detectForeground: () => foregroundDetector.detect(), intervalMs: settings.foregroundPollMs, own: { execPath: process.execPath }, applyProfile: applyAutomationProfile, onError: log })`
  - `applyAutomationProfile(sw)`：每设备冷却（`Map<deviceKey, number>`，失败后 10s 内不再实际写入，直接返回 `false` 让引擎回退并在冷却后重试）；否则调用 `runtime.profiles.activateForAutomation(sw.deviceKey, sw.profileId)`，失败记冷却时间戳并返回 false；成功返回 true。
  - 启停条件：`runningCondition = settings.automation.enabled && Object.keys(settings.automation.devices).length > 0`；不满足时 `controller.stop()`，满足时 `controller.start()`（`intervalMs` 用 `settings.foregroundPollMs`；间隔变更时 stop → 重建/更新 → start）。
  - 订阅 `settingsStore.subscribe((next) => { broadcastSettings(next); trayCtl.updateLanguage(next.language); /* 更新 automation/interval/启停 */ })`。
  - 订阅档案变化（`broadcastProfileChanged` 的注入回调处或 `ProfileService` emit）：重建 `buildAutomationIndex()` → `engine.configure(settings.automation, index)` → 若 running，`void controller.pollOnce()` 以应用桌面默认/变更。
  - 手动切换：在 `profile:activate` handler 成功后调用注入的 `notifyAutomationManual(deviceKey, profileId)`（→ `controller?.notifyManualSwitch`，仅 running/enabled 时调用即可）。**手动切换由 `ProfileService.activate` 执行写入；不要再次应用 `manualSwitch` 返回的 action，否则重复写。**
  - 退出：`controller.stop()`（before-quit）。
  - 检测失败/超时：控制器保持现状并返回 null，仅日志。
- **CLI 模式**：保持不等锁、不建托盘、不启动自动切换；现有各 smoke 不受影响（`--profile-smoke` 等继续直接 createRuntime）。

### 9.5 `electron/main/profile/service.ts`（自动切换写入路径）

- 新增 `activateForAutomation(deviceKey, profileId): Promise<boolean>`（或 `activate(deviceKey, profileId, { backup?: boolean })`）：
  - 校验设备/配置存在；`store.setActive`（值标 pending）；**不生成“更改时备份”**（避免每次切窗刷掉保留份数）；
  - 设备未连接：仅本地切换，返回 `true`（值保持 pending，重连 `syncOnReconnect` 自动写入；不要因未连接让控制器反复失败）；
  - 已连接：执行 `syncActive`（复用 `writeReportRate` → 回读/失败恢复）；写入成功返回 true；失败返回 false（引擎回退，冷却后重试）；
  - 现有 `activate()`（手动）保持行为（含备份、返回 ProfileActionResult）不变。
- 注意：RS7 写入后会短暂重枚举，`KeyboardControlService` 已有回读重试；自动切换连续快速切窗时靠控制器幂等 + 冷却避免写入风暴。

### 9.6 `src/renderer/src/pages/settings.tsx`

- 从 `window.deviceAPI.getSettings()` 读取；`onSettingsChanged` 刷新。
- “外观”：主题保持 localStorage 现状；语言可保留“简体中文”标签（i18n 后续；改了语言仅托盘/设置值生效，界面文案暂不切换——或暂不提供语言选择）。
- “启动与行为”真实开关（`ParameterRow` + `Switch`）：
  - `开机启动` → `updateSettings({ autoStart })`；失败/重试：短句提示（如“设置未保存，请重试”或 `issues[0].message`），开关回到实际值（不假装成功）。
  - `最小化到托盘` → `minimizeToTray`
  - `关闭窗口最小化到托盘` → `closeToTray`
- “前台自动切换”区（简洁）：
  - `自动切换` Switch → `{ automation: { ...automation, enabled } }`
  - `退出应用时` Segmented：恢复桌面默认 / 保持当前配置 / 恢复进入前配置 → `exitBehavior`
  - `检测间隔` Segmented（0.5 秒 / 1 秒 / 2 秒 / 5 秒）→ `foregroundPollMs`（500/1000/2000/5000）
- 不写长说明；失败用一行 danger 短句；每个开关提交中禁用防连点。

### 9.7 `src/renderer/src/pages/profiles.tsx`（配置中心自动切换区）

- 从 `getSettings()` 读取 `automation`；保存统一走 `updateSettings({ automation: nextFullConfig })`（**完整对象**：`{ enabled, exitBehavior, devices }`）；失败显示 `issues[0].message` 一行（如“进程名不能为空”）。
- 顶部或每设备区块放：
  - 每设备 `桌面默认`：`Select` 选项 = “档案默认”（不写 `desktopProfileId`）+ 该设备档案名；变更即保存并创建/更新 `devices[deviceKey]` 条目。
  - `关联应用` 列表：每行 `label || processName`（次要信息 `profileName`）+ 删除按钮（`IconButton` 垃圾桶）；空则“暂无关联”。
  - `添加应用` 按钮 → Dialog：`应用名称`（可选）、`进程名`（必填，如 msedge）、`可执行文件路径`（可选，如 C:\\...\\msedge.exe）、`使用配置`（Select 档案）；按钮“取当前应用” → `captureForegroundApp()` 预填 processName / executablePath / label（取 windowTitle 截断 24 或 processName）；返回 null 时短提示“当前没有可关联的应用”。
  - 添加：`id: 'link-' + Date.now().toString(36)`；若 `processName` 为空用 exe basename 去掉 .exe 自动填充（或提示必填）；写入 `devices[deviceKey].appLinks`。
- 总开关/退出策略可放配置中心顶部“自动切换”小卡片（与设置页同步同一份 automation）：Switch + Segmented（3 项）。两处都可改，改后读回刷新避免状态漂移。
- 设备详情回报率卡片可选显示状态标签：`自动 / 手动 / 桌面`（来自 `automation:state`；若不接状态事件可先不做）。

### 9.8 其他文件

- `package.json`：可加 `"icons:generate": "node scripts/generate-icons.mjs"`；可加 `automation:smoke`（波次二按需）。
- `.gitignore`：处理 `build/icon.ico`（force-add 或改规则）；预留 `release/`；`build/` 其余产物不入库。
- `electron-builder.yml`（后续打包阶段）：`buildResources: build`、`win.icon: build/icon.ico`、`extraResources: resources/tray-icon.png → tray-icon.png`、`files` 含 `resources/**`。
- 文档：`docs/STATUS.md` / `README.md` / `docs/C1-PROFILES.md` 增加 P1/C2 结果（简洁开关、菜单、自启、自动切换、限制）；`docs/COMPATIBILITY.md` 可补“自动切换仅对已验证能力（RS7 回报率）生效”。

### 9.9 波次二验证清单（真机）

1. 单测/门禁：`pnpm typecheck`、`pnpm lint`、`pnpm test`（新增设置/托盘/自动切换测试）、`pnpm build`、`pnpm smoke`、`pnpm ui:routes-smoke`（9 页 + 0 控制台错误）、`pnpm keyboard:ui-smoke`。
2. 设置持久化：切换开关/语言/间隔/退出策略 → 重启后保持；`app-settings.json` 内容核对；损坏文件回退。
3. 设置页真实开关：开机启动 → `reg query HKCU\\...\\Run` 出现 KM Hub 项（开发：`electron.exe <appPath> --hidden`）；关闭 → 项消失；测试后清理；`getLoginItemSettings().openAtLogin` 与 UI 一致；失败场景（如模拟 adapter 抛错）不显示成功。
4. 托盘/关闭：启动后托盘出现；点 X → 窗口隐藏、进程与设备监测/自动切换继续；左键/菜单“显示 KM Hub”恢复；菜单“退出”进程退出；`closeToTray=false` 时点 X 退出；`minimizeToTray` 实测（Win11）——若 minimize 事件不可 preventDefault，改为隐藏并记录；Win11 托盘可能在溢出区（系统设置决定，提示用户可拖出）。
5. 单实例：启动第二个实例 → 不产生新进程/窗口，只唤起已有窗口。
6. `--hidden`：`electron . --hidden` 启动不显示主窗口、托盘存在、后台服务运行；点击托盘恢复。
7. 自动切换真机（RS7 已连接）：配置中心添加 Edge/游戏关联 + 指定配置；切到关联应用 → 活动配置变为对应档案并写入回报率（日志/回读核对）；切到另一个未关联应用/桌面 → 按退出策略；手动应用配置 → 当前前台不变时保持，切窗后恢复自动；**Alt-Tab 到 KM Hub → 不切换、无 SET 写入**；关闭自动切换 → 停止 PowerShell 轮询、无切换；重启后关联/桌面默认/策略保持。
8. 写入稳定性：记录 RS7 回报率写入次数/重枚举；切换失败冷却 10s；自动切换不生成备份（检查 `profile-backups` 数量）；自动切换与手动切换、C1 自动保存互不冲突。
9. 回归：`hid:discover` 只读 6 设备/23 接口；`identity:map` 全只读状态；`profile:smoke` 仍通过（注意它写回报率 2000→1000）；平台无关的既有测试全过。

## 10. 风险与限制

1. **检测开销**：每次 PowerShell 约 0.25s；1000ms 轮询约 25% 墙钟在等进程启动（CPU 低）。若实机发现抖动/功耗，可改常驻 PowerShell 循环（每 700ms 一行 JSON，实测 ~15–25ms/tick）或原生模块，接口 `detectForeground` 不变。
2. **分类边界**：UWP/商店应用可能以 `ApplicationFrameHost` 出现（exe 路径不可用 → 仅进程名匹配）；提权进程 `Path` 可能为空；`explorer` 文件资源管理器窗口算 `app`（打开资源管理器可能触发退出策略，这是按规则的行为）；`LockApp`/`TextInputHost` 归桌面。桌面/开始菜单/资源管理器分类本轮仅单测覆盖，波次二真机切窗验收。
3. **写入副作用**：自动切换写入 RS7 回报率会触发重枚举（10–20s 不稳）；需要冷却与幂等，避免快速切窗导致写入风暴；`desktop` 与当前配置相同不写；未连接只切本地、不失败；仅 RS7 回报率进入档案（未验证能力不写）。
4. **手动/自动边界**：手动切换只在当前前台不变期间保持；前台一变（含切到未关联应用）即恢复自动。UI 用短标签体现“当前/自动/手动”（可选）；不向用户解释实现。
5. **托盘**：Win11 托盘图标可能默认在溢出区；托盘创建失败必须降级禁用 close-to-tray；图标为程序化自绘（无厂商素材），外观未由人眼评审（已用像素预览/加载校验，仍建议 lead 目视确认）。
6. **自启动**：真实注册表写入/删除/开机行为未实测；开发模式注册 `electron.exe <appPath> --hidden` 仅用于验证，最终以安装包为准；项目目录移动会使旧注册表项失效（需重新开关）；卸载清理在打包阶段验证。
7. **build/ 忽略**：`build/icon.ico` 被 `.gitignore` 忽略（见 `7.2），提交前需处理；`release/` 后续也需忽略。
8. **i18n**：`language` 已持久化、托盘菜单已四语言，但界面文案 i18n 未实现（当前界面固定简体中文）；设置页语言暂显示“简体中文”，勿做成可选择却无效的假开关。
9. **未做**：按窗口标题匹配关联（引擎仅 exe 路径/进程名）；后台进程枚举（按需求不做）；UWP/提权进程路径；多开同一 exe 区分；自动切换状态广播/设备详情来源标签（可选）。
10. **仓库状态**：本轮未提交；全仓 typecheck/lint/test 被他人未完成的共享文件改动（index.ts 语法错误等）阻断，集成前需先收口。
