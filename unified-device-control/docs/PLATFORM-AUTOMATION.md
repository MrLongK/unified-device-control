# 平台基础与前台自动切换（波次一：独立模块 + 单测）

> 日期：2026-12-19 · 任务：W1/P1-C2 波次一（仅新建独立模块与单测，不改共享接线文件）
> 状态：**模块与单测完成；尚未接入主进程/界面（波次二由 lead 接线）**。

## 1. 交付范围

| 文件 | 职责 |
| --- | --- |
| `electron/main/platform/app-settings-store.ts` | 平台设置本地存储：`autoStart` / `closeToTray` / `language` / `automation`；原子写入、损坏回退、订阅通知 |
| `electron/main/platform/foreground.ts` | Windows 前台窗口检测：user32 `GetForegroundWindow` + 进程解析（PowerShell 常量脚本 + `-EncodedCommand`），纯解析可单测 |
| `electron/main/automation/profile-automation.ts` | 自动切换纯状态机：应用关联匹配、桌面默认、退出策略（desktop/keep/restore）、手动覆盖、多设备、失败回退重试 |
| `electron/main/automation/controller.ts` | 运行控制器：轮询前台 → 状态机决策 → 应用配置回调；手动切换通知；失败回退重试 |
| `electron/main/platform/auto-start.ts` | 开机自启动封装：`buildLoginItemSettings` + `AutoStartController`（注入 Electron app 或伪实现，不直接 import electron） |
| `tests/foreground.test.ts` | 前台解析/归一化/参数/检测器（假 runner）8 项 |
| `tests/profile-automation.test.ts` | 归一化与匹配、状态机各项规则 13 项 |
| `tests/automation-controller.test.ts` | 控制器轮询/应用/失败重试/手动/定时器 5 项 |
| `tests/app-settings-store.test.ts` | 设置默认值/更新/持久化/订阅/损坏回退 7 项 |
| `tests/auto-start.test.ts` | 登录项参数/成功/失败/回读不一致/平台限制 6 项 |

新增 5 个模块 + 5 个测试文件，共 39 项单测；未修改任何共享接线文件（`index.ts`、`ipc.ts`、`preload`、`contracts.ts`、renderer）。

## 2. 前台窗口检测（`platform/foreground.ts`）

### 2.1 实现

- 通过 `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand <base64(UTF-16LE 常量脚本)>` 调用；脚本为固定常量，**不拼接任何用户输入**，不经过 shell 解释，无命令注入面。
- 脚本做三件事：`user32.GetForegroundWindow()` → `GetWindowThreadProcessId()` 取 PID → `Get-Process -Id <pid>` 取 `ProcessName`/`Path`；同时取窗口标题与类名（标题仅用于展示，不参与匹配）。
- 输出：`[Console]::OutputEncoding=UTF8` 后单行 JSON；无前台窗口输出 `null`。
- `parseForegroundJson` 容忍 BOM、空行与噪声行（取最后一行 JSON）；`normalizeForegroundApp` 清洗字段、限制长度（进程名 128 / 路径 1024 / 标题 512）、移除 NUL；缺 `processName` 视为无效。
- `ForegroundDetector.detect()`：非 Windows 返回 `null`（不调用 PowerShell）；脚本失败/超时（默认 3s）返回 `null` 并回调 `onError`；**失败不抛出**。

### 2.2 本机实测（2026-12-19）

```text
$ powershell -NoProfile -NonInteractive ... -EncodedCommand <...>
{"pid":30828,"processName":"msedge","executablePath":"C:\\Program Files (x86)\\\\Microsoft\\\\Edge\\\\Application\\\\msedge.exe","windowTitle":"...","className":"Chrome_WidgetWin_1"}
```

| 项 | 实测 |
| --- | --- |
| 单次耗时 | 约 0.24s（连续 3 次：0.24 / 0.25 / 0.24s）；经模块 `createForegroundDetector().detect()` 实测 269ms |
| 中文标题 | 保留正常（UTF-8 输出） |
| 路径权限 | 当前用户进程可取完整 `Path`；受保护/提权进程可能为空 → 此时可执行文件路径为 `null`，匹配退回进程名 |
| KM Hub 自身在前台 | 检出 `processName: "electron"`、标题 `KM Hub · KeyMouse Hub`（开发模式）；未关联应用 → 桌面默认配置 |
| stderr 噪声 | 设 `$ProgressPreference='SilentlyContinue'` 后约 13 字节（无 CLIXML 进展流） |

### 2.3 已知限制

- 每次检测拉起一次 PowerShell（约 0.25s）；轮询间隔默认 1500ms，重叠轮询由控制器跳过。若未来追求更低开销，可在波次三评估常驻 PowerShell 通道或原生模块，接口不变。
- UWP/商店应用、或宿主进程与实际窗口不一致时，`ProcessName` 可能为 `ApplicationFrameHost` 等；关联时以可执行文件路径规则（精确）优先，可规避同名进程误命中。
- 仅 Windows；macOS/Linux 返回 `null`（自动切换不会触发，不会误切）。

## 3. 自动切换状态机（`automation/profile-automation.ts`）

### 3.1 配置模型

```ts
interface AutomationConfig {
  enabled: boolean            // 默认 false：显式开启且设备有配置条目后才生效
  exitBehavior: 'desktop' | 'keep' | 'restore'  // 默认 'desktop'
  devices: Record<deviceKey, {
    desktopProfileId?: string  // 缺省用档案默认配置（isDefault）
    appLinks: Array<{
      id: string
      processName: string        // 归一化：小写、去 .exe、去路径
      executablePath?: string    // 归一化：小写、正斜杠；存在时按完整路径精确匹配
      profileId: string
      label?: string
    }>
  }>
}
```

归一化（`normalizeAutomationConfig`）容忍缺省/非法字段：丢弃非法条目、对重复规则去重、限制每设备最多 64 条关联、补全/去重 id；不抛出。

### 3.2 匹配规则

1. 带 `executablePath` 的关联：要求前台可执行文件完整路径一致（前台路径缺失时退回进程名匹配）；
2. 仅 `processName` 的关联：按归一化进程名匹配；
3. 同类命中按配置顺序取第一条；路径规则优先于仅进程名规则。

### 3.3 决策规则（`observe(foreground)`）

| 场景 | 行为 |
| --- | --- |
| 前台为已关联应用 | 切换到该关联的配置（`app-linked`）；记录“进入应用前”的配置 |
| 前台未匹配（桌面或未关联应用）且当前为应用配置 | 按 `exitBehavior`：`desktop` → 桌面默认（`exit-desktop`）；`keep` → 保持退出应用的配置并进入 hold（后续桌面/未关联应用不再切回）；`restore` → 恢复到进入应用前的配置（`exit-restore`）；清空进入前记录 |
| 已在桌面/非应用状态且不是桌面默认配置（如自定义桌面配置、关闭自动切换前的手动配置） | 切换到桌面默认（`desktop-default`） |
| 同一前台重复观察 / 决策后配置未变 | 不产生切换（`skipped: unchanged`），保证幂等、不重复写设备 |
| 手动切换后、当前前台未变 | 保持手动配置（`skipped: manual-override`）；前台变化后释放覆盖，下一次决策按规则接管 |
| `enabled=false` | 不产生任何切换（`skipped: automation-disabled`）；手动切换仍记录；前台变化时释放关闭期间的手动覆盖 |
| 重新启用（false→true 的 `configure`） | 清空手动覆盖与进入前记录，下一次观察立即按规则评估 |
| 同一配置关联多个应用 | 切换到另一应用但目标配置相同：不重复写设备，仅更新 app 状态 |
| 关联指向已删除配置 / 设备不在档案索引 | 不切换，记录 `profile-missing`；其它设备照常决策 |
| 多设备 | 按 `devices` 中每台设备独立匹配/决策，输出各自 `switches` |
| 后台应用 | 引擎只接收前台观察事件，**不读取后台进程列表**；后台运行的游戏不会被观察、不会抢占配置 |
| 自动应用失败 | 控制器调用 `engine.notifyApplyFailed(switch)` 回退到切换前状态（`fromState`），下一次轮询会重试 |

`observe` 返回 `AutomationDecision { at, foregroundKey, appLinkId, switches[], skipped[] }`；`ProfileSwitch` 含 `deviceKey/profileId/reason/appLinkId?/processName?/fromState`。

`reason` 取值：`app-linked` / `desktop-default` / `exit-desktop` / `exit-keep` / `exit-restore` / `manual`。

### 3.4 手动切换

- `engine.manualSwitch(deviceKey, profileId)`：校验设备已配置且配置存在；记录 `manual[deviceKey] = { profileId, appKey: 当前前台键 }`，活动状态置为 `manual`；当前前台为 null 时绑定 null（下一次有前台观察即释放）。
- 控制器 `notifyManualSwitch(deviceKey, profileId)` 转发到引擎；**手动切换的实际应用仍由界面调用配置接口完成**，控制器不会重复应用。

## 4. 设置存储（`platform/app-settings-store.ts`）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `autoStart` | `false` | 开机自启动（需求 §12.3 默认关闭） |
| `closeToTray` | `true` | 关闭窗口时最小化到托盘（需求 §12.4 默认开启） |
| `language` | `'zh-Hans'` | `zh-Hans` / `zh-Hant` / `en` / `ja`（校验后保存） |
| `automation` | `{ enabled: false, exitBehavior: 'desktop', devices: {} }` | 自动切换配置（归一化后保存） |

- 文件：`userData/app-settings.json`（`schemaVersion: 1`）；临时文件 + rename 原子写入；损坏文件改名为 `.corrupt-<ts>` 后回退默认值，不阻断启动。
- `get()` 返回克隆（外部修改不影响内部）；`update(patch)` / `setAutomation(config)` / `reset()`；`subscribe(listener)` 返回取消函数，监听器异常相互隔离。
- 只保存本地偏好；不包含原始 HID 报文或凭据，不上传。

## 5. 开机自启动（`platform/auto-start.ts`）

- `buildLoginItemSettings(enabled, context)`：
  - Windows 打包版：`{ openAtLogin, path: process.execPath }`；
  - Windows 开发版：`{ openAtLogin, path: process.execPath, args: [appPath, ...extraArgs] }`（使 electron 以应用目录启动）；
  - macOS：`{ openAtLogin }`；Linux 不支持（`apply` 返回 `ok:false`，不调用系统 API）。
- `AutoStartController.apply(enabled)`：调用 `setLoginItemSettings` 后 **回读** `getLoginItemSettings` 核对；不一致或异常返回 `ok:false` + 原因，不抛出、不谎报成功。macOS 开发模式拒绝写入登录项（防止把 Electron 注册为登录项）。
- 不直接 import electron：波次二用 `new AutoStartController(app, { platform: process.platform, execPath: process.execPath, appPath: app.getAppPath(), isPackaged: app.isPackaged })`；单测注入 `FakeLoginApi`，**测试不触碰真实注册表/登录项**。
- 是否真正写入系统登录项由波次二决定：建议仅在 `settings.autoStart === true` 或用户切换该开关时调用 `apply`；默认关闭时不写任何系统项。

## 6. 波次二接线指南（供 lead / 集成使用）

> 以下为建议方案，未在波次一修改共享文件；实际接线由 lead 安排。

### 6.1 运行时装配（`electron/main/index.ts`）

```ts
const appSettings = new AppSettingsStore(app.getPath('userData'))
const foreground = createForegroundDetector({ onError: () => undefined })
const autoStart = new AutoStartController(app, {
  platform: process.platform, execPath: process.execPath, appPath: app.getAppPath(), isPackaged: app.isPackaged,
})

const toAutomationProfiles = (snapshot: ProfilesSnapshot): AutomationProfiles =>
  Object.fromEntries(snapshot.devices.map((device) => [device.deviceKey, {
    defaultProfileId: device.profiles.find((p) => p.isDefault)?.id ?? device.activeProfileId,
    profileIds: device.profiles.map((p) => p.id),
  }]))

const engine = new ProfileAutomationEngine({
  config: appSettings.get().automation,
  profiles: toAutomationProfiles(await profiles.snapshot()),
})
const controller = new AutomationController({
  engine,
  detectForeground: () => foreground.detect(),
  applyProfile: async (sw) => {
    // 建议为 ProfileService.activate 增加“来源=automation”选项以避免每次切换都生成备份；
    // 波次二可直接复用 activate（会按“更改时备份”设置生成备份）。
    const result = await profiles.activate(sw.deviceKey, sw.profileId)
    return result.ok
  },
  onError: () => undefined,
})
// 仅在启用自动切换且存在设备条目时启动；配置/档案变化后 engine.configure(...) 再同步启动状态
```

注意事项：
1. 初始化 `profiles` 索引需在 `ProfileService.snapshot()` 可用之后（会回填默认配置基线）；也可在首次 `profile:changed` 后 `engine.configure(...)` 刷新。
2. **自动切换写入应避免备份噪声**：`ProfileService.activate` 目前会触发 `backupOnChange`；建议波次二给 `activate` 增加 `options?: { backup?: boolean }` 或内部方法（不在波次一范围），或在配置中把“更改时备份”留给用户修改。
3. 用户手动切换配置成功后（`profile:activate` / 设置值？——仅切换配置），调用 `controller.notifyManualSwitch(deviceKey, profileId)`；若自动切换未启用则不调用也无妨。
4. 设置 `profile:changed` 或 `profile:list` 更新后，重建 `toAutomationProfiles` 并 `engine.configure(appSettings.get().automation, index)`。
5. 关闭/重载设置时 `controller.stop()`；`app.on('window-all-closed')` 或 `before-quit` 停止。
6. 应用/游戏退出时由前台变化触发退出策略；**不**需要进程退出监听。

### 6.2 设置界面（波次二）

- 设置页“启动与行为”：`autoStart` 接 `AutoStartController.apply`；`closeToTray` 接窗口关闭行为；自动切换开关与退出策略（桌面默认 / 保持 / 恢复到之前）。
- 应用关联管理：为每台有已验证能力的设备提供“添加关联”（选择正在运行的应用或输入进程名/可执行路径 + 目标配置 + 可选显示名）；更新 `automation.devices[deviceKey].appLinks` 并写回 `AppSettingsStore.setAutomation`。
- 设备详情/配置中心：手动切换后调用 `notifyManualSwitch`；显示“自动/手动”状态可用 `engine.state()`。
- 目前没有“运行中应用列表”采集接口（后台应用不被枚举是设计约束）；添加关联可让用户从已安装程序选择 exe 或用“取当前前台应用”按钮（调用检测器）辅助填写。

### 6.3 IPC/契约（波次二）

- 新增 `settings:get` / `settings:update`（Zod strict：`autoStart`/`closeToTray`/`language`/`automation`）与 `automation:state`（可选，返回 `engine.state()`）；preload 暴露对应方法；`settings:changed` 广播。
- 不向渲染层暴露原始前台窗口标题/路径（仅返回是否关联、当前决策摘要），保护隐私。

## 7. 验证（2026-12-19）

| 项 | 结果 |
| --- | --- |
| 新增单测 | **39/39 通过**：foreground 8、profile-automation 13、automation-controller 5、app-settings-store 7、auto-start 6（`vitest run` 上述 5 个文件） |
| 前台检测实测 | 模块 `createForegroundDetector().detect()` 在 PowerShell 下检出当前前台（`msedge` / `KM Hub` 两种样本），耗时 269ms；固定脚本参数经单测校验可解码为 UTF-16LE 源 |
| 类型/静态检查（本模块范围） | `tsc --noEmit` 与 `eslint` 对本任务新增模块/测试无报错 |
| 共享门禁 | 全仓 `pnpm typecheck` / `pnpm test` 当时仍受 `tests/catalog-store.test.ts`（D1 波次进行中）失败影响；`pnpm lint` 仅本模块 `prefer-promise-reject-errors` 一处（已修复）；未修改其它 agent 文件 |

复跑命令：

```bash
cd unified-device-control
pnpm vitest run tests/foreground.test.ts tests/profile-automation.test.ts tests/automation-controller.test.ts tests/app-settings-store.test.ts tests/auto-start.test.ts
# 实测前台检测（需要 Windows PowerShell、本机桌面）：
node --experimental-strip-types --input-type=module -e "import { createForegroundDetector } from './electron/main/platform/foreground.ts'; console.log(await createForegroundDetector().detect())"
```

## 8. 风险与限制

1. PowerShell 每次约 0.25s：轮询间隔 1500ms 对 CPU/延迟影响可接受；若后续加高频（<500ms）应改为常驻通道。
2. 未接线前用户无感知：设置、自动切换界面与写入路径均由波次二完成；本波次不改现有运行行为。
3. `ProfileService.activate` 自动备份噪声、切换瞬间重枚举处理等需波次二联调；`applyProfile` 返回 false/抛错时控制器会重试，但重试频率受轮询间隔限制（1.5s）。
4. 关联规则只能基于进程名/可执行文件路径；不支持按窗口标题、命令行参数或多开账号区分。
5. 桌面默认 = `desktopProfileId` 或档案默认配置；若用户没有为设备建立档案（无已验证能力）则不会出现在 `ProfilesSnapshot.devices`，自动化对该设备不生效。
6. 开机自启动在开发模式下会注册 `electron.exe <appPath>`；打包版发布前需核对安装路径与签名，且默认关闭。
7. Linux 不支持开机自启动与前台检测（返回 null/ok=false）；本项目当前目标为 Windows。
8. 未实现“按活动窗口标题匹配游戏/应用”，也未实现应用图标/显示名采集（界面可让用户自填 label）。
