import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, Menu, Tray, dialog, nativeImage, shell, type NativeImage, type MenuItemConstructorOptions } from 'electron'
import { registerIpcHandlers, broadcastDeviceEvent, broadcastHidChanged, broadcastHubState, broadcastProfileChanged, broadcastCatalogChanged, broadcastSettingsChanged, broadcastResourcesChanged } from './ipc'
import { buildHidDiagnosticsSnapshot } from './diagnostics'
import { CapabilityService } from './capability/service'
import { DeviceRegistry, MOCK_DEVICES } from './mock/registry'
import { MockTransport } from './mock/transport'
import { HidWatcher } from './hid/watch'
import { enumerateHidRecords } from './hid/records'
import { InterfaceLockManager } from './device/locks'
import { IdentitySelectionStore } from './identity/selection-store'
import { IdentityService } from './identity/service'
import { CompxMouseAdapter } from './adapters/atk/compx-mouse-adapter'
import { CompxMouseHidTransport } from './adapters/atk/compx-mouse-transport'
import { COMPX_REPORT_RATE_OPTIONS, reportRateToCode } from './adapters/atk/compx-mouse-protocol'
import { Rs7KeyboardAdapter } from './adapters/atk/rs7-keyboard-adapter'
import { Rs7KeyboardHidTransport } from './adapters/atk/rs7-keyboard-transport'
import {
  buildGetLightingReport,
  buildGetReportRateReport,
  bytesToHex as rs7BytesToHex,
  parseLightingReport,
  parseReportRateReport,
  reportRateToCode as rs7ReportRateToCode,
  RS7_REPORT_RATES,
} from './adapters/atk/rs7-keyboard-protocol'
import { runHubProbe } from './hub/probe'
import { HubController } from './hub/controller'
import { HUB_ENTRIES } from './hub/registry'
import { HubAssetService } from './hub/asset-service'
import { DevicePresenceStore } from './hub/presence-store'
import { HubShowcaseService } from './hub/showcase'
import { KeyboardControlService } from './control/keyboard-control'
import { ProfileService } from './profile/service'
import { ProfileStore } from './profile/store'
import { CatalogService } from './catalog/service'
import { CatalogStore } from './catalog/store'
import { MODEL_RULES } from './identity/rules'
import { AppSettingsStore } from './platform/app-settings-store'
import { AutoStartController } from './platform/auto-start'
import { createForegroundDetector } from './platform/foreground'
import { createElectronTrayAdapter, TrayController } from './platform/tray'
import { AutomationRuntime } from './automation/runtime'
import { ResourceCache } from './resources/cache'
import { ResourceClient, createHttpFetch } from './resources/client'
import { ResourceHubService } from './resources/hub'
import { Updater, createUpdaterFetch } from './updates/updater'
import { AdapterAuthorizationStore } from './adapter-registry/authorization'

const isEnumerateMode = process.argv.includes('--hid-enumerate')
const isSmokeMode = process.argv.includes('--smoke')
const isCaptureMode = process.argv.includes('--capture')
const isDiscoverMode = process.argv.includes('--hid-discover')
const isIdentityMode = process.argv.includes('--identity-map')
const isS6MouseProbeMode = process.argv.includes('--s6-mouse-probe')
const s6MouseVerifyArg = process.argv.find((item) => item.startsWith('--s6-mouse-verify='))
const isS6MouseVerifyMode = s6MouseVerifyArg !== undefined
const isS6KeyboardProbeMode = process.argv.includes('--s6-keyboard-probe')
const s6KeyboardVerifyArg = process.argv.find((item) => item.startsWith('--s6-keyboard-verify='))
const isS6KeyboardVerifyMode = s6KeyboardVerifyArg !== undefined
const isKeyboardUiSmokeMode = process.argv.includes('--keyboard-ui-smoke')
const isUiRoutesSmokeMode = process.argv.includes('--ui-routes-smoke')
const isProfileSmokeMode = process.argv.includes('--profile-smoke')
const isCatalogUiSmokeMode = process.argv.includes('--catalog-ui-smoke')
const isCatalogPersistCheckMode = process.argv.includes('--catalog-persist-check')
const isResourcesUiSmokeMode = process.argv.includes('--resources-ui-smoke')
const isResourcesSmokeVerifyMode = process.argv.includes('--resources-smoke-verify')
const isResourcesCheckMode = process.argv.includes('--resources-check')
const dataDirArg = process.argv.find((item) => item.startsWith('--data-dir='))?.slice('--data-dir='.length)
const isConfirmWrite = process.argv.includes('--confirm-write')
const isHubProbeMode = process.argv.includes('--hub-probe')
const isHubOpenSmokeMode = process.argv.includes('--hub-open-smoke')
const isHiddenLaunch = process.argv.includes('--hidden')
/** 所有 CLI/自检模式：不参与单实例锁、不创建托盘、不启动自动切换。 */
const isCliMode =
  isEnumerateMode ||
  isSmokeMode ||
  isCaptureMode ||
  isDiscoverMode ||
  isIdentityMode ||
  isS6MouseProbeMode ||
  isS6MouseVerifyMode ||
  isS6KeyboardProbeMode ||
  isS6KeyboardVerifyMode ||
  isKeyboardUiSmokeMode ||
  isUiRoutesSmokeMode ||
  isProfileSmokeMode ||
  isCatalogUiSmokeMode ||
  isCatalogPersistCheckMode ||
  isResourcesUiSmokeMode ||
  isResourcesSmokeVerifyMode ||
  isResourcesCheckMode ||
  isHubProbeMode ||
  isHubOpenSmokeMode

// --data-dir 在单实例锁之前生效：不同数据目录的实例互不干扰，测试不污染真实 userData
if (dataDirArg) {
  try {
    mkdirSync(dataDirArg, { recursive: true })
    app.setPath('userData', dataDirArg)
  } catch {
    // 无效 --data-dir 时回退默认 userData
  }
}

let activeHid: HidWatcher | null = null
let activeProfiles: ProfileService | null = null
let activeWindow: BrowserWindow | null = null
let activeSettings: AppSettingsStore | null = null
let trayController: TrayController | null = null
let automationRuntime: AutomationRuntime | null = null
let resourceFirstCheckTimer: ReturnType<typeof setTimeout> | null = null
let resourcePeriodicTimer: ReturnType<typeof setInterval> | null = null

/** 资源/更新检查节奏：启动后延迟 8s 首次检查（不阻塞启动），之后每 6h 一次；均 unref，不阻止退出。 */
const RESOURCE_CHECK_FIRST_DELAY_MS = 8000
const RESOURCE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

function stopResourceTimers(): void {
  if (resourceFirstCheckTimer !== null) {
    clearTimeout(resourceFirstCheckTimer)
    resourceFirstCheckTimer = null
  }
  if (resourcePeriodicTimer !== null) {
    clearInterval(resourcePeriodicTimer)
    resourcePeriodicTimer = null
  }
}
let isQuitting = false
let gotSingleInstanceLock = true

/** 正常模式启动最早处取单实例锁；CLI/自检模式不等锁。 */
if (!isCliMode) {
  gotSingleInstanceLock = app.requestSingleInstanceLock()
  if (!gotSingleInstanceLock) app.quit()
}

function showMainWindow(): void {
  if (activeWindow && !activeWindow.isDestroyed()) {
    if (activeWindow.isMinimized()) activeWindow.restore()
    activeWindow.show()
    activeWindow.focus()
    return
  }
  createWindow({ show: true })
}

/** 档案变化：广播给界面并让自动切换重建索引（可能触发桌面默认/关联变更）。 */
function handleProfileChanged(deviceKey: string): void {
  broadcastProfileChanged(deviceKey)
  if (automationRuntime) void automationRuntime.onProfilesChanged()
}

function readArg(name: string): string | undefined {
  const prefix = `--${name}=`
  const arg = process.argv.find((item) => item.startsWith(prefix))
  return arg?.slice(prefix.length)
}

const CAPTURE_SIZES = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const

const CAPTURE_THEMES = ['light', 'dark'] as const

/** 组装运行时：S3 Mock 能力服务 + S4 真实 HID 只读监视（含设备锁登记）。 */
interface CreateRuntimeOptions {
  /** 适配器导入的文件选择：默认系统对话框；UI smoke 可注入固定示例文件。 */
  adapterFilePicker?: () => Promise<string | null>
}

/** 默认适配器文件选择：系统对话框，默认 documents，仅 json 文件（大小上限由 ResourceHubService 校验）。 */
async function pickAdapterManifestFile(): Promise<string | null> {
  const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
  const options = {
    title: '选择适配器文件',
    defaultPath: app.getPath('documents'),
    filters: [{ name: '适配器 manifest', extensions: ['json'] }],
    properties: ['openFile' as const],
  }
  const chosen = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
  return chosen.canceled || chosen.filePaths.length === 0 ? null : (chosen.filePaths[0] ?? null)
}

function createRuntime(options: CreateRuntimeOptions = {}): {
  service: CapabilityService
  hid: HidWatcher
  locks: InterfaceLockManager
  identity: IdentityService
  hub: HubController
  showcase: HubShowcaseService
  keyboard: KeyboardControlService
  profiles: ProfileService
  catalog: CatalogService
  settings: AppSettingsStore
  resourceHub: ResourceHubService
} {
  const transport = new MockTransport(
    MOCK_DEVICES.map((device) => ({ deviceKey: device.deviceKey, values: device.initialValues })),
  )
  const registry = new DeviceRegistry()
  const locks = new InterfaceLockManager()
  const service = new CapabilityService(registry, transport, broadcastDeviceEvent)
  let profileService: ProfileService | null = null
  const hid = new HidWatcher(
    () => enumerateHidRecords(),
    (event) => {
      broadcastHidChanged(event)
      if (event.reason === 'added' && profileService) void profileService.syncOnReconnect(event.deviceKeys)
    },
    4000,
    () => locks.states(),
  )
  const identity = new IdentityService(hid, new IdentitySelectionStore(join(app.getPath('userData'), 'identity-selections.json')))
  const keyboard = new KeyboardControlService(identity)
  const profiles = new ProfileService({
    store: new ProfileStore(app.getPath('userData')),
    identity,
    keyboard,
    emit: handleProfileChanged,
  })
  profileService = profiles
  const settings = new AppSettingsStore(app.getPath('userData'))
  const catalog = new CatalogService(new CatalogStore(app.getPath('userData')), broadcastCatalogChanged)
  const hub = new HubController()
  hub.onStateChange(broadcastHubState)
  const showcase = new HubShowcaseService({
    hubs: HUB_ENTRIES,
    rules: MODEL_RULES,
    identity,
    hid,
    assets: new HubAssetService(),
    presence: new DevicePresenceStore(join(app.getPath('userData'), 'device-presence.json')),
  })
  // 资源中心 / 更新 / 适配器授权：缓存与授权数据均在 userData 下；检查只读，下载/打开/确认/撤销均须显式 IPC 调用。
  const resourceCache = new ResourceCache({ baseDir: join(app.getPath('userData'), 'resource-cache') })
  const resourceClient = new ResourceClient({
    fetchImpl: createHttpFetch(),
    cache: resourceCache,
    stateDir: app.getPath('userData'),
  })
  const updater = new Updater({ fetchImpl: createUpdaterFetch(), updatesDir: join(app.getPath('userData'), 'updates') })
  const adapterAuth = new AdapterAuthorizationStore(app.getPath('userData'))
  const resourceHub = new ResourceHubService({
    client: resourceClient,
    updater,
    auth: adapterAuth,
    appVersion: app.getVersion(),
    openAdapterFile: options.adapterFilePicker ?? pickAdapterManifestFile,
    openInstallerPath: (installerPath) => shell.openPath(installerPath),
    readCachedManifest: (id, version) => {
      const cached = resourceCache.get(id, version)
      return cached ? cached.bytes.toString('utf8') : null
    },
    writeCachedManifest: (id, version, text, contentSha256) =>
      resourceCache.put(id, version, Buffer.from(text, 'utf8'), contentSha256).ok,
    emit: broadcastResourcesChanged,
  })
  return { service, hid, locks, identity, hub, showcase, keyboard, profiles, catalog, settings, resourceHub }
}

function createWindow(options: { show?: boolean; width?: number; height?: number } = {}): BrowserWindow {
  const window = new BrowserWindow({
    width: options.width ?? 1280,
    height: options.height ?? 800,
    minWidth: 960,
    minHeight: 640,
    show: options.show ?? false,
    frame: false,
    backgroundColor: '#00000000',
    title: 'KM Hub — KeyMouse Hub',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  activeWindow = window

  if (options.show ?? false) {
    window.once('ready-to-show', () => window.show())
  }

  // 关闭窗口 → 隐藏到托盘（closeToTray 默认 true）；真正退出走托盘“退出”/before-quit。
  // closeToTray=false：不隐藏，标记退出并让窗口关闭（window-all-closed 清理并 app.quit），避免无窗口后台常驻。
  window.on('close', (event) => {
    if (isQuitting) return
    if (trayController?.created && activeSettings?.get().closeToTray) {
      event.preventDefault()
      window.hide()
      return
    }
    isQuitting = true
  })
  // 最小化 → 收起到托盘（minimizeToTray 默认 true）。
  // Electron 的 minimize 事件不带可取消的 event（无法 preventDefault）：先最小化再隐藏；
  // 托盘“显示”时 showMainWindow 会 restore + show + focus。
  window.on('minimize', () => {
    if (trayController?.created && activeSettings?.get().minimizeToTray) {
      window.hide()
    }
  })
  window.on('closed', () => {
    if (activeWindow === window) activeWindow = null
  })

  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServerUrl) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

async function runSmokeMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false })
  const loaded = new Promise<void>((resolve) => {
    window.webContents.once('did-finish-load', () => resolve())
  })
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 20000))
  await Promise.race([loaded, timeout])
  process.stdout.write(
    `SMOKE_OK=${JSON.stringify({ url: window.webContents.getURL(), crashed: window.webContents.isCrashed() })}\n`,
  )
  app.quit()
}

async function runIdentityMode(): Promise<void> {
  const hid = new HidWatcher(() => enumerateHidRecords(), () => undefined)
  const selections = new IdentitySelectionStore(join(app.getPath('userData'), 'identity-selections.json'))
  const service = new IdentityService(hid, selections)
  const results = await service.map()
  process.stdout.write(`IDENTITY_MAP=${JSON.stringify(results, null, 2)}\n`)
  app.quit()
}

async function runDiscoverMode(): Promise<void> {
  const watcher = new HidWatcher(() => enumerateHidRecords(), () => undefined)
  const snapshot = await watcher.scanNow()
  process.stdout.write(`HID_DISCOVERY=${JSON.stringify(snapshot, null, 2)}\n`)
  app.quit()
}

async function runEnumerateMode(): Promise<void> {
  const snapshot = await buildHidDiagnosticsSnapshot()
  process.stdout.write(`HID_ENUMERATION_SNAPSHOT=${JSON.stringify(snapshot, null, 2)}\n`)
  app.quit()
}

function describeError(error: unknown): { name: string; code?: string; message: string } {
  if (error instanceof Error) {
    const code = (error as Error & { code?: unknown }).code
    return { name: error.name, ...(typeof code === 'string' ? { code } : {}), message: error.message }
  }
  return { name: 'Error', message: String(error) }
}

async function probeStep<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: ReturnType<typeof describeError> }> {
  try {
    return { ok: true, data: await fn() }
  } catch (error) {
    return { ok: false, error: describeError(error) }
  }
}

/**
 * S6 鼠标只读探测：只发送 Get* 查询命令（与 HUB 自身周期查询同族），不发送 SetEEPROM/SetCurrentConfig。
 * 全程只跑在 Main CLI 模式，不改变 IPC/安全边界。
 */
async function runS6MouseProbeMode(): Promise<void> {
  let transport: CompxMouseHidTransport | null = null
  try {
    transport = await CompxMouseHidTransport.openDefault()
    const adapter = new CompxMouseAdapter(transport)
    const result = {
      readOnly: true,
      wirelessOnline: await probeStep(() => adapter.readWirelessOnline()),
      dongleVersion: await probeStep(() => adapter.readDongleVersion()),
      mouseCidMid: await probeStep(() => adapter.readMouseCidMid()),
      mouseVersion: await probeStep(() => adapter.readMouseVersion()),
      configBlock: await probeStep(() => adapter.readConfigBlock()),
    }
    process.stdout.write(`S6_MOUSE_PROBE=${JSON.stringify(result, null, 2)}\n`)
  } catch (error) {
    process.stdout.write(`S6_MOUSE_PROBE_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    process.exitCode = 2
  } finally {
    await transport?.close()
  }
  app.quit()
}

/**
 * S6 受控写入/回读/重连续验证（显式 --s6-mouse-verify=<hz> --confirm-write 才允许）：
 * 仅修改 EEPROM 地址 0 的 reportRate 字段并保留其余字段；验证后恢复原值。
 */
async function runS6MouseVerifyMode(): Promise<void> {
  const targetRaw = s6MouseVerifyArg?.slice('--s6-mouse-verify='.length) ?? ''
  const target = Number(targetRaw)
  if (!isConfirmWrite) {
    process.stdout.write('S6_MOUSE_VERIFY_REFUSED=需要显式追加 --confirm-write\n')
    process.exitCode = 2
    app.quit()
    return
  }
  try {
    reportRateToCode(target)
  } catch (error) {
    process.stdout.write(`S6_MOUSE_VERIFY_REFUSED=${JSON.stringify({ allowed: COMPX_REPORT_RATE_OPTIONS, error: describeError(error) })}\n`)
    process.exitCode = 2
    app.quit()
    return
  }
  let transport: CompxMouseHidTransport | null = null
  try {
    transport = await CompxMouseHidTransport.openDefault()
    const adapter = new CompxMouseAdapter(transport)
    const initial = await probeStep(() => adapter.readConfigBlock())
    if (!initial.ok) {
      process.stdout.write(`S6_MOUSE_VERIFY=NOT_READY\n${JSON.stringify({ initial }, null, 2)}\n`)
      process.exitCode = 1
      return
    }
    const before = initial.data
    const write = await probeStep(() => adapter.writePollingRate(target))
    await new Promise((resolve) => setTimeout(resolve, 150))
    const afterWrite = await probeStep(() => adapter.readConfigBlock())
    await transport.close()
    await transport.open()
    const afterReconnect = await probeStep(() => adapter.readConfigBlock())
    let restore: { ok: boolean; [key: string]: unknown } | undefined
    if (afterWrite.ok && afterWrite.data.reportRate === target) {
      const restoreWrite = await probeStep(() => adapter.writePollingRate(before.reportRate))
      await new Promise((resolve) => setTimeout(resolve, 150))
      const afterRestore = await probeStep(() => adapter.readConfigBlock())
      restore = { ok: restoreWrite.ok && afterRestore.ok, restoreWrite, afterRestore }
    }
    const verified =
      write.ok &&
      afterWrite.ok &&
      afterWrite.data.reportRate === target &&
      afterReconnect.ok &&
      afterReconnect.data.reportRate === target &&
      (restore === undefined || restore.ok === true)
    const result = {
      device: 'ATK 烈空 Z1 / ATK Mouse 8K Dongle (VID 0x373B / PID 0x101B)',
      target,
      before,
      targetCode: reportRateToCode(target),
      write,
      afterWrite,
      afterReconnect,
      restore,
      verified,
    }
    process.stdout.write(`S6_MOUSE_VERIFY=${JSON.stringify(result, null, 2)}\n`)
    if (!verified) process.exitCode = 1
  } catch (error) {
    process.stdout.write(`S6_MOUSE_VERIFY_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    process.exitCode = 2
  } finally {
    await transport?.close()
  }
  app.quit()
}

/** S6-R1 键盘只读探测：仅发送 GET 报告（回报率、主灯光），不发送任何 SET。 */
async function runS6KeyboardProbeMode(): Promise<void> {
  let transport: Rs7KeyboardHidTransport | null = null
  let exitCode = 0
  try {
    transport = await Rs7KeyboardHidTransport.openDefault()
    const active = transport
    const result = {
      readOnly: true,
      device: 'ATK RS7 RGB (VID 0x373B / PID 0x1044)',
      reportRate: await probeStep(async () => {
        const raw = await active.exchange(buildGetReportRateReport(), 'report-rate', 1500)
        return { raw: rs7BytesToHex(raw), hz: parseReportRateReport(raw) }
      }),
      lighting: await probeStep(async () => {
        const raw = await active.exchange(buildGetLightingReport(), 'lighting', 1500)
        return { raw: rs7BytesToHex(raw), ...parseLightingReport(raw) }
      }),
      adapterReportRate: await probeStep(() => new Rs7KeyboardAdapter(active).readReportRate()),
    }
    process.stdout.write(`S6_KEYBOARD_PROBE=${JSON.stringify(result, null, 2)}\n`)
  } catch (error) {
    process.stdout.write(`S6_KEYBOARD_PROBE_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    exitCode = 2
  } finally {
    await transport?.close()
  }
  app.exit(exitCode)
}

/**
 * S6-R1 受控写入验证（显式 --s6-keyboard-verify=<hz> --confirm-write 才允许）：
 * 读取当前回报率 → 写入目标 → 回读 → 关闭并重开接口后重读 → 恢复原值 → 再回读。
 * 设备设置后可能重枚举，读取失败时等待接口重新出现（最多 8s）。
 */
async function runS6KeyboardVerifyMode(): Promise<void> {
  const targetRaw = s6KeyboardVerifyArg?.slice('--s6-keyboard-verify='.length) ?? ''
  const target = Number(targetRaw)
  let exitCode = 0
  if (!isConfirmWrite) {
    process.stdout.write('S6_KEYBOARD_VERIFY_REFUSED=需要显式追加 --confirm-write\n')
    app.exit(2)
    return
  }
  try {
    rs7ReportRateToCode(target)
  } catch (error) {
    process.stdout.write(`S6_KEYBOARD_VERIFY_REFUSED=${JSON.stringify({ allowed: RS7_REPORT_RATES, error: describeError(error) })}\n`)
    app.exit(2)
    return
  }
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  let transport: Rs7KeyboardHidTransport | null = null
  const readRate = (): Promise<{ ok: true; data: number } | { ok: false; error: ReturnType<typeof describeError> }> =>
    probeStep(() => {
      if (!transport) throw new Error('RS7 传输未初始化')
      return new Rs7KeyboardAdapter(transport).readReportRate()
    })
  const writeRate = (hz: number): Promise<{ ok: true; data: void } | { ok: false; error: ReturnType<typeof describeError> }> =>
    probeStep(async () => {
      if (!transport) throw new Error('RS7 传输未初始化')
      await new Rs7KeyboardAdapter(transport).writeReportRate(hz)
    })
  const reconnect = async (): Promise<void> => {
    const prior = transport
    transport = null
    await prior?.close()
    transport = await Rs7KeyboardHidTransport.openDefault()
  }
  type RateRead = { ok: true; data: number } | { ok: false; error: ReturnType<typeof describeError> }
  // 设备写入后会重枚举：在 maxWaitMs 内反复重开协议接口并回读，直到成功或超时
  const settleRead = async (maxWaitMs = 15000): Promise<RateRead> => {
    const deadline = Date.now() + maxWaitMs
    let last: RateRead = await readRate()
    while (!last.ok && Date.now() < deadline) {
      await pause(400)
      try {
        await reconnect()
      } catch (error) {
        last = { ok: false, error: describeError(error) }
        await pause(400)
        continue
      }
      last = await readRate()
    }
    return last
  }
  try {
    transport = await Rs7KeyboardHidTransport.openDefault()
    const initial = await settleRead(2000)
    if (!initial.ok) {
      process.stdout.write(`S6_KEYBOARD_VERIFY=NOT_READY\n${JSON.stringify({ initial }, null, 2)}\n`)
      exitCode = 1
    } else {
      const before = initial.data
      const write = await writeRate(target)
      await pause(400)
      const afterWrite = await settleRead(12000)

      let afterReconnect: RateRead
      try {
        await reconnect()
        afterReconnect = await settleRead(8000)
      } catch (error) {
        afterReconnect = { ok: false, error: describeError(error) }
      }

      let restore: { ok: boolean; write: unknown; afterRestore: unknown } | undefined
      if (write.ok) {
        try {
          if (!transport) await reconnect()
        } catch {
          // 接口未恢复时仍尝试写入，让错误如实记录
        }
        const restoreWrite = await writeRate(before)
        await pause(400)
        const afterRestore = await settleRead(15000)
        restore = {
          ok: restoreWrite.ok && afterRestore.ok && afterRestore.data === before,
          write: restoreWrite,
          afterRestore,
        }
      }

      const verified =
        write.ok &&
        afterWrite.ok &&
        afterWrite.data === target &&
        afterReconnect.ok &&
        afterReconnect.data === target &&
        restore !== undefined &&
        restore.ok === true
      const result = {
        device: 'ATK RS7 RGB (VID 0x373B / PID 0x1044)',
        target,
        targetCode: rs7ReportRateToCode(target),
        before,
        write,
        afterWrite,
        afterReconnect,
        restore,
        verified,
      }
      process.stdout.write(`S6_KEYBOARD_VERIFY=${JSON.stringify(result, null, 2)}\n`)
      if (!verified) exitCode = 1
    }
  } catch (error) {
    process.stdout.write(`S6_KEYBOARD_VERIFY_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    exitCode = 2
  } finally {
    await transport?.close()
  }
  app.exit(exitCode)
}

/**
 * S6-R1 界面回归 smoke：在真实运行窗口中加载设备详情页（显示隐藏窗口），
 * 经 preload → IPC → KeyboardControlService → RS7 协议接口读到当前回报率，
 * 并检查界面文本、档位按钮与状态提示。只读（GET），不触发写入。
 */
async function runKeyboardUiSmokeMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, width: 1440, height: 900 })
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  try {
    await window.loadFile(join(__dirname, '../renderer/index.html'), {
      query: { route: 'device', theme: 'dark' },
    })
    await pause(600)
    const readState = (): Promise<{
      hasSection: boolean
      hasRate: boolean
      hasStatus: boolean
      statusText: string
      rateText: string
      hasLighting: boolean
      lightingText: string
      buttons: Array<{ label: string; disabled: boolean; pressed: boolean }>
      sectionText: string
    }> =>
      window.webContents.executeJavaScript(
        `(() => {
          const findCard = (title) => {
            const heading = Array.from(document.querySelectorAll('h3')).find((el) => (el.textContent || '').trim() === title)
            return heading ? heading.parentElement?.parentElement?.parentElement ?? null : null
          }
          const card = findCard('回报率')
          const lightingCard = findCard('灯光（原始值）')
          const status = document.querySelector('[role="status"]')
          const buttons = Array.from(document.querySelectorAll('button')).filter((b) => /Hz$/.test(b.textContent || '')).map((b) => ({
            label: (b.textContent || '').trim(),
            disabled: b.disabled,
            pressed: b.getAttribute('aria-pressed') === 'true',
          }))
          const rateText = (document.body.textContent || '').match(/\\d+ Hz/)?.[0] || ''
          return {
            hasSection: !!card,
            hasRate: /\\d+ Hz/.test(document.body.textContent || ''),
            hasStatus: !!status,
            statusText: status ? (status.textContent || '').trim() : '',
            rateText,
            hasLighting: !!lightingCard,
            lightingText: lightingCard ? (lightingCard.textContent || '').slice(0, 400) : '',
            buttons,
            sectionText: card ? (card.textContent || '').slice(0, 400) : '',
          }
        })()`,
        true,
      )
    let state = await readState()
    const deadline = Date.now() + 12000
    while (
      Date.now() < deadline &&
      (!state.hasSection ||
        (state.statusText !== '读取成功' && state.statusText !== '未连接') ||
        !state.hasLighting ||
        !state.lightingText.includes('读取成功'))
    ) {
      await pause(300)
      state = await readState()
    }
    const buttons = state.buttons
    const hasFourRates = ['1000 Hz', '2000 Hz', '4000 Hz', '8000 Hz'].every((label) =>
      buttons.some((b) => b.label === label),
    )
    const lightingOk =
      state.hasLighting &&
      state.lightingText.includes('读取成功') &&
      state.lightingText.includes('模式（原始值）') &&
      state.lightingText.includes('127') &&
      state.lightingText.includes('255, 0, 0') &&
      state.lightingText.includes('亮度（原始值）') &&
      state.lightingText.includes('只读')
    const ok =
      state.hasSection &&
      state.hasRate &&
      hasFourRates &&
      state.statusText.includes('读取成功') &&
      buttons.some((b) => b.pressed) &&
      lightingOk
    process.stdout.write(
      `KEYBOARD_UI_SMOKE=${JSON.stringify({ ok, ...state }, null, 2)}\n`,
    )
    if (!ok) process.exitCode = 1
  } catch (error) {
    process.stdout.write(`KEYBOARD_UI_SMOKE_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    process.exitCode = 2
  } finally {
    runtime.hid.stop()
    if (!window.isDestroyed()) window.destroy()
  }
  app.quit()
}


/**
 * 全页面回归 smoke：逐页在真实渲染进程中加载并检查标题；收集控制台错误。
 * 仅用于验证界面可用性，不触发任何设备写入。
 */
async function runUiRoutesSmokeMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, width: 1440, height: 900 })
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const consoleErrors: string[] = []
  window.webContents.on('console-message', (details) => {
    if (details.level === 'error') consoleErrors.push(details.message)
  })
  const expectations: Array<[string, string]> = [
    ['devices', '我的设备'],
    ['device', '设备详情'],
    ['library', '设备库'],
    ['hub', '原厂 Hub'],
    ['settings', '外观'],
    ['diagnostics', '设备扫描'],
    ['mouse', '鼠标控制'],
    ['keyboard', '磁轴键盘'],
    ['profiles', '配置中心'],
  ]
  const results: Array<{ route: string; ok: boolean; text: string; error?: string }> = []
  let exitCode = 0
  try {
    for (const [route, expected] of expectations) {
      await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route, theme: 'dark' } })
      await pause(1100)
      let text = ''
      try {
        text = String(await window.webContents.executeJavaScript('document.body.innerText', true))
      } catch {
        text = ''
      }
      const ok = text.includes(expected)
      results.push({
        route,
        ok,
        text: text.replace(/\s+/g, ' ').slice(0, 100),
        ...(ok ? {} : { error: `缺少“${expected}”` }),
      })
    }
  } catch (error) {
    exitCode = 2
    consoleErrors.push(describeError(error).message)
  } finally {
    runtime.hid.stop()
    if (!window.isDestroyed()) window.destroy()
  }
  const ok = results.every((item) => item.ok) && consoleErrors.length === 0 && results.length === expectations.length
  process.stdout.write(`UI_ROUTES_SMOKE=${JSON.stringify({ ok, results, consoleErrors }, null, 2)}\n`)
  if (!ok && exitCode === 0) exitCode = 1
  app.exit(exitCode)
}

/**
 * C1 配置档案回归 smoke：真实设备上验证「自动保存 → 自动写入 → 回读」，并恢复原值。
 * 仅操作已验证能力（RS7 回报率）：设为另一档位，再设回原值；全程由配置服务自动执行。
 */
async function runProfileSmokeMode(): Promise<void> {
  const runtime = createRuntime()
  const deviceKey = 'hid:373b:1044:atk-rs7-rgb'
  let exitCode = 0
  try {
    const initial = await runtime.profiles.snapshot()
    const device = initial.devices.find((item) => item.deviceKey === deviceKey)
    if (!device || !device.connected) {
      process.stdout.write('PROFILE_SMOKE=NOT_CONNECTED\n')
      app.exit(1)
      return
    }
    const current = await runtime.keyboard.readReportRate(deviceKey)
    const before = typeof current.value === 'number' ? current.value : 1000
    const target = before === 2000 ? 1000 : 2000
    const retain = initial.backupSettings.retain
    const setForward = await runtime.profiles.setValue({
      deviceKey,
      capabilityId: 'keyboard.polling_rate',
      value: target,
    })
    const forwardDevice = setForward.snapshot.devices.find((item) => item.deviceKey === deviceKey)
    const forwardValue = forwardDevice?.profiles
      .find((profile) => profile.isActive)
      ?.values.find((value) => value.capabilityId === 'keyboard.polling_rate')
    const setBack = await runtime.profiles.setValue({
      deviceKey,
      capabilityId: 'keyboard.polling_rate',
      value: before,
    })
    const snapshot = setBack.snapshot
    const finalDevice = snapshot.devices.find((item) => item.deviceKey === deviceKey)
    const active = finalDevice?.profiles.find((profile) => profile.isActive)
    const valueRecord = active?.values.find((value) => value.capabilityId === 'keyboard.polling_rate')
    const readback = await runtime.keyboard.readReportRate(deviceKey)
    const ok =
      setForward.ok &&
      setForward.result?.status === 'verified' &&
      setForward.result.readbackValue === target &&
      forwardValue?.value === target &&
      forwardValue?.sync === 'applied' &&
      setBack.ok &&
      setBack.result?.status === 'verified' &&
      setBack.result.readbackValue === before &&
      active?.status === 'applied' &&
      valueRecord?.value === before &&
      valueRecord?.sync === 'applied' &&
      typeof readback.value === 'number' &&
      readback.value === before &&
      snapshot.backups.length >= 2 &&
      snapshot.backupSettings.retain === retain
    process.stdout.write(`PROFILE_SMOKE=${JSON.stringify({
      ok,
      deviceKey,
      before,
      target,
      setForward: { ok: setForward.ok, message: setForward.message, result: setForward.result },
      setBack: { ok: setBack.ok, message: setBack.message, result: setBack.result },
      forwardValue: forwardValue ? { value: forwardValue.value, sync: forwardValue.sync } : null,
      activeStatus: active?.status ?? null,
      valueRecord: valueRecord ? { value: valueRecord.value, sync: valueRecord.sync } : null,
      deviceReadback: readback.value,
      backups: snapshot.backups.length,
      backupSettings: snapshot.backupSettings,
    }, null, 2)}\n`)
    if (!ok) exitCode = 1
  } catch (error) {
    process.stdout.write(`PROFILE_SMOKE_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    exitCode = 2
  }
  runtime.profiles.stop()
  app.exit(exitCode)
}

/**
 * D1 目录界面回归 smoke：使用临时 userData（不污染真实目录设置），
 * 在真实渲染进程中验证分组创建/空组默认折叠、自定义名称、移动、搜索定位、折叠切换与设置联动。
 * 仅操作本地目录数据，不触达真实设备写入。
 */

/**
 * D1 目录界面回归 smoke：默认使用临时 userData（不污染真实目录设置）；
 * 传入 --data-dir=<dir> 时使用该目录（便于重启后持久化复核）。
 * 通过真实 IPC 建立分组/自定义名称/移动/顺序/搜索偏好，再重载页面验证渲染与持久化；
 * 折叠、删除、设置开关通过真实 UI 点击验证。仅操作本地目录数据，不触达真实设备写入。
 */
async function runCatalogUiSmokeMode(): Promise<void> {
  const providedDir = process.argv.find((item) => item.startsWith('--data-dir='))?.slice('--data-dir='.length)
  const tempRoot = providedDir ?? join(app.getPath('temp'), `kmhub-catalog-smoke-${Date.now()}`)
  mkdirSync(tempRoot, { recursive: true })
  app.setPath('userData', tempRoot)
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, width: 1440, height: 900 })
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const exec = <T,>(script: string): Promise<T> => window.webContents.executeJavaScript(script, true) as Promise<T>
  const load = async (route: string): Promise<void> => {
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route, theme: 'dark' } })
    await pause(1400)
  }
  const checks: Array<{ id: string; ok: boolean; detail?: string }> = []
  const check = (id: string, ok: boolean, detail?: string): void => {
    checks.push({ id, ok, ...(detail !== undefined ? { detail } : {}) })
  }
  /** 轮询等待页面条件成立（避免固定延时与退出动画/异步 IPC 时序冲突）。 */
  const waitFor = async (predicate: () => Promise<boolean>, timeoutMs = 3000): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await predicate()) return true
      await pause(100)
    }
    return false
  }
  const setSearchInput = (value: string): Promise<boolean> =>
    exec<boolean>(`(() => {
      const input = document.querySelector('input[aria-label="搜索设备或分组"]')
      if (!input) return false
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(input, ${JSON.stringify(value)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`)
  const clickSearchResult = (value: string): Promise<boolean> =>
    exec<boolean>(`(() => {
      const panel = document.querySelector('[data-testid="catalog-search-results"]')
      if (!panel) return false
      const button = Array.from(panel.querySelectorAll('button')).find((b) => (b.textContent || '').includes(${JSON.stringify(value)}))
      if (!button) return false
      button.click()
      return true
    })()`)
  let exitCode = 0
  try {
    await load('devices')
    const initial = await exec<{ ungroupedCards: number; cards: number; searchInput: boolean; title: string }>(`(() => ({
      ungroupedCards: document.querySelectorAll('[data-testid="device-group-ungrouped"] [data-testid="home-device-card"]').length,
      cards: document.querySelectorAll('[data-testid="home-device-card"]').length,
      searchInput: !!document.querySelector('input[aria-label="搜索设备或分组"]'),
      title: (document.querySelector('h1') || {}).textContent || '',
    }))()`)
    check('initial', initial.ungroupedCards === 2 && initial.cards === 2 && initial.searchInput && initial.title === '我的设备', JSON.stringify(initial))

    // 通过真实 IPC 建立目录数据，随后重载页面验证持久化与渲染
    const groups = await exec<{ officeId: string | null; gamingId: string | null }>(`(async () => {
      const office = await window.deviceAPI.createCatalogGroup({ name: '办公', icon: 'briefcase', color: '#3b82f6' })
      const gaming = await window.deviceAPI.createCatalogGroup({ name: '竞技', icon: 'gamepad', color: '#ff5a1f' })
      const find = (snapshot, name) => { const g = snapshot.groups.find((item) => item.name === name); return g ? g.id : null }
      return { officeId: find(office.snapshot, '办公'), gamingId: find(gaming.snapshot, '竞技') }
    })()`)
    if (!groups.officeId || !groups.gamingId) throw new Error('创建分组失败')
    const officeId = groups.officeId
    const gamingId = groups.gamingId
    const setup = await exec<{ ok: boolean; message: string }>(`(async () => {
      const a = await window.deviceAPI.setCatalogDeviceName({ modelId: 'atk.aero-rs7-rgb', deviceKey: 'hid:373b:1044:atk-rs7-rgb', name: '我的 RS7' })
      const b = await window.deviceAPI.moveCatalogDevice({ modelId: 'atk.aero-rs7-rgb', deviceKey: 'hid:373b:1044:atk-rs7-rgb', groupId: '${gamingId}' })
      const c = await window.deviceAPI.reorderCatalogGroups(['${gamingId}', '${officeId}'])
      return { ok: a.ok && b.ok && c.ok, message: [a.message, b.message, c.message].join(' / ') }
    })()`)
    check('setup data', setup.ok, setup.message)

    await load('devices')
    const afterReload = await exec<{
      names: Array<string | null>
      gamingCards: number
      officeCards: number
      officeExpanded: string | null
      ungroupedCards: number
      customCard: boolean
      officialKept: boolean
      headerCustom: boolean
      sidebarCustom: boolean
      sidebarDup: boolean
    }>(`(() => {
      const sections = Array.from(document.querySelectorAll('[data-testid="device-group"]'))
      const gaming = document.querySelector('[data-testid="device-group"][data-group-id="${gamingId}"]')
      const office = document.querySelector('[data-testid="device-group"][data-group-id="${officeId}"]')
      const ungrouped = document.querySelector('[data-testid="device-group-ungrouped"]')
      const customCard = document.querySelector('[data-device-name="我的 RS7"]')
      const officeBtn = office ? office.querySelector('button[aria-expanded]') : null
      const headerText = (document.querySelector('header') || {}).textContent || ''
      const sidebarTitles = Array.from(document.querySelectorAll('aside button')).map((b) => b.getAttribute('title') || '')
      return {
        names: sections.map((el) => el.getAttribute('data-group-name')),
        gamingCards: gaming ? gaming.querySelectorAll('[data-testid="home-device-card"]').length : -1,
        officeCards: office ? office.querySelectorAll('[data-testid="home-device-card"]').length : -1,
        officeExpanded: officeBtn ? officeBtn.getAttribute('aria-expanded') : null,
        ungroupedCards: ungrouped ? ungrouped.querySelectorAll('[data-testid="home-device-card"]').length : -1,
        customCard: !!customCard,
        officialKept: !!customCard && (customCard.textContent || '').includes('ATK RS7'),
        headerCustom: headerText.includes('我的 RS7'),
        sidebarCustom: sidebarTitles.some((item) => item.includes('我的 RS7')),
        sidebarDup: sidebarTitles.some((item) => item.includes('ATK ATK')),
      }
    })()`)
    check('persist groups/name/order/move', 
      JSON.stringify(afterReload.names) === JSON.stringify(['竞技', '办公']) &&
        afterReload.gamingCards === 1 &&
        afterReload.officeCards === 0 &&
        afterReload.officeExpanded === 'false' &&
        afterReload.ungroupedCards === 1,
      JSON.stringify({ names: afterReload.names, gaming: afterReload.gamingCards, office: afterReload.officeCards, officeExpanded: afterReload.officeExpanded, ungrouped: afterReload.ungroupedCards }))
    check('custom name shown', afterReload.customCard && afterReload.officialKept && afterReload.headerCustom && afterReload.sidebarCustom && !afterReload.sidebarDup,
      JSON.stringify({ card: afterReload.customCard, official: afterReload.officialKept, header: afterReload.headerCustom, sidebar: afterReload.sidebarCustom, dup: afterReload.sidebarDup }))

    // 搜索：分组名命中带出组内设备；点击设备结果定位（清空搜索、高亮卡片）
    const typed = await setSearchInput('竞技')
    await pause(450)
    const searchPanel = await exec<{ exists: boolean; text: string }>(`(() => {
      const panel = document.querySelector('[data-testid="catalog-search-results"]')
      return { exists: !!panel, text: panel ? panel.textContent || '' : '' }
    })()`)
    check('search results', typed && searchPanel.exists && searchPanel.text.includes('竞技') && searchPanel.text.includes('我的 RS7') && searchPanel.text.includes('ATK'), searchPanel.text.slice(0, 160))

    const clicked = await clickSearchResult('我的 RS7')
    await pause(450)
    const located = await exec<{ panelGone: boolean; highlighted: boolean; keywordCleared: boolean }>(`(() => {
      const card = document.querySelector('[data-device-name="我的 RS7"]')
      const input = document.querySelector('input[aria-label="搜索设备或分组"]')
      return {
        panelGone: !document.querySelector('[data-testid="catalog-search-results"]'),
        highlighted: !!card && (card.className || '').includes('ring-2'),
        keywordCleared: !input || input.value === '',
      }
    })()`)
    check('locate device', clicked && located.panelGone && located.highlighted && located.keywordCleared, JSON.stringify(located))

    // 折叠（UI 点击）与跨重载持久化
    const clickGroupHeader = (groupId: string): Promise<boolean> =>
      exec<boolean>(`(() => {
        const section = document.querySelector('[data-testid="device-group"][data-group-id="${groupId}"]')
        if (!section) return false
        const button = section.querySelector('button[aria-expanded]')
        if (!button) return false
        button.click()
        return true
      })()`)
    const groupState = (groupId: string): Promise<{ expanded: string | null; cards: number }> =>
      exec<{ expanded: string | null; cards: number }>(`(() => {
        const section = document.querySelector('[data-testid="device-group"][data-group-id="${groupId}"]')
        if (!section) return { expanded: 'missing', cards: -1 }
        const button = section.querySelector('button[aria-expanded]')
        return { expanded: button ? button.getAttribute('aria-expanded') : null, cards: section.querySelectorAll('[data-testid="home-device-card"]').length }
      })()`)
    const beforeToggleState = await groupState(gamingId)
    await clickGroupHeader(gamingId)
    await pause(500)
    const collapsedNow = await groupState(gamingId)
    check('collapse via UI', beforeToggleState.expanded === 'true' && collapsedNow.expanded === 'false' && collapsedNow.cards === 0, JSON.stringify({ before: beforeToggleState, after: collapsedNow }))
    await load('devices')
    const collapsedPersisted = await groupState(gamingId)
    check('collapse persisted', collapsedPersisted.expanded === 'false' && collapsedPersisted.cards === 0, JSON.stringify(collapsedPersisted))
    await clickGroupHeader(gamingId)
    await pause(500)
    const expandedNow = await groupState(gamingId)
    check('expand via UI', expandedNow.expanded === 'true' && expandedNow.cards === 1, JSON.stringify(expandedNow))
    await load('devices')
    const expandedPersisted = await groupState(gamingId)
    check('expand persisted', expandedPersisted.expanded === 'true' && expandedPersisted.cards === 1, JSON.stringify(expandedPersisted))

    // 空分组默认折叠 → 点击展开 → 重载后保持展开
    await clickGroupHeader(officeId)
    await pause(500)
    const officeExpandedNow = await exec<{ expanded: string | null; emptyHint: boolean }>(`(() => {
      const section = document.querySelector('[data-testid="device-group"][data-group-id="${officeId}"]')
      if (!section) return { expanded: 'missing', emptyHint: false }
      const button = section.querySelector('button[aria-expanded]')
      return { expanded: button ? button.getAttribute('aria-expanded') : null, emptyHint: (section.textContent || '').includes('拖入设备到此分组') }
    })()`)
    check('empty group expand', officeExpandedNow.expanded === 'true' && officeExpandedNow.emptyHint, JSON.stringify(officeExpandedNow))
    await load('devices')
    const officeExpandedPersisted = await exec<{ expanded: string | null; emptyHint: boolean }>(`(() => {
      const section = document.querySelector('[data-testid="device-group"][data-group-id="${officeId}"]')
      if (!section) return { expanded: 'missing', emptyHint: false }
      const button = section.querySelector('button[aria-expanded]')
      return { expanded: button ? button.getAttribute('aria-expanded') : null, emptyHint: (section.textContent || '').includes('拖入设备到此分组') }
    })()`)
    check('empty group expand persisted', officeExpandedPersisted.expanded === 'true' && officeExpandedPersisted.emptyHint, JSON.stringify(officeExpandedPersisted))

    // 删除分组（UI 点击 + 确认弹窗）→ 重载后保持消失
    const clickedDelete = await exec<boolean>(`(() => {
      const section = document.querySelector('[data-testid="device-group"][data-group-id="${officeId}"]')
      if (!section) return false
      const button = section.querySelector('button[title="删除分组"]')
      if (!button) return false
      button.click()
      return true
    })()`)
    await pause(400)
    const confirmedDelete = await exec<boolean>(`(() => {
      const dialog = document.querySelector('[role="dialog"]')
      if (!dialog) return false
      const button = Array.from(dialog.querySelectorAll('button')).find((item) => (item.textContent || '').trim() === '删除')
      if (!button) return false
      button.click()
      return true
    })()`)
    await pause(600)
    const officeGone = await exec<boolean>(`!document.querySelector('[data-testid="device-group"][data-group-id="${officeId}"]')`)
    check('delete group via UI', clickedDelete && confirmedDelete && officeGone, JSON.stringify({ clickedDelete, confirmedDelete, officeGone }))
    await load('devices')
    const officeGonePersisted = await exec<boolean>(`!document.querySelector('[data-testid="device-group"][data-group-id="${officeId}"]')`)
    check('delete group persisted', officeGonePersisted)

    // 搜索自动打开设备页：持久化 autoOpen=true → 重载 → 搜索点击 → 进入设备详情
    await exec(`(async () => { const r = await window.deviceAPI.updateCatalogSearch({ autoOpen: true }); return r.ok })()`)
    await pause(300)
    await load('devices')
    await setSearchInput('我的')
    await pause(450)
    await clickSearchResult('我的 RS7')
    const detailOpening = async (): Promise<boolean> => {
      try {
        return await exec<boolean>(`(() => {
          const h1 = document.querySelector('main h1')
          return !!h1 && (h1.textContent || '').trim() === '设备详情' && (document.body.innerText || '').includes('我的 RS7')
        })()`)
      } catch {
        return false
      }
    }
    const autoOpened = await waitFor(detailOpening, 4000)
    if (!autoOpened) await pause(200)
    const opened = await exec<{ text: string; head: string; hubButtons: number; hzButtons: string[] }>(`(() => {
      const text = document.body.innerText
      return {
        text,
        head: text.replace(/\\s+/g, ' ').slice(0, 160),
        hubButtons: Array.from(document.querySelectorAll('button')).filter((b) => (b.textContent || '').includes('打开原厂 Hub')).length,
        hzButtons: Array.from(document.querySelectorAll('button')).filter((b) => /Hz$/.test(b.textContent || '')).map((b) => (b.textContent || '').trim()),
      }
    })()`)
    check('search auto-open detail', opened.text.includes('设备详情') && opened.text.includes('我的 RS7') && opened.text.includes('官方名称') && opened.text.includes('灯光（原始值）'), opened.head)
    check('detail dedupe + verified rates + raw lighting', opened.hubButtons === 1 && JSON.stringify(opened.hzButtons) === JSON.stringify(['1000 Hz', '2000 Hz', '4000 Hz', '8000 Hz']), JSON.stringify({ hubButtons: opened.hubButtons, hzButtons: opened.hzButtons }))

    // 设置：搜索开关反映已保存值；通过 UI 切换 autoExpand → 重载后保持
    await load('settings')
    const switchesBefore = await exec<{ expand: string | null; open: string | null; autoStart: string | null; minimizeToTray: string | null; closeToTray: string | null; automation: string | null }>(`(() => {
      const read = (label) => { const el = document.querySelector('button[role="switch"][aria-label="' + label + '"]'); return el ? el.getAttribute('aria-checked') : null }
      return {
        expand: read('搜索时展开分组'),
        open: read('搜索时打开设备页'),
        autoStart: read('开机启动'),
        minimizeToTray: read('最小化到托盘'),
        closeToTray: read('关闭窗口时最小化到托盘'),
        automation: read('自动切换'),
      }
    })()`)
    check(
      'settings reflect saved',
      switchesBefore.expand === 'true' && switchesBefore.open === 'true',
      JSON.stringify(switchesBefore),
    )
    check(
      'platform switches present',
      switchesBefore.autoStart === 'false' &&
        switchesBefore.minimizeToTray === 'true' &&
        switchesBefore.closeToTray === 'true' &&
        switchesBefore.automation === 'true',
      JSON.stringify(switchesBefore),
    )
    await exec(`(() => { const el = document.querySelector('button[role="switch"][aria-label="搜索时展开分组"]'); if (el) el.click(); return true })()`)
    await pause(600)
    await load('settings')
    const switchesAfter = await exec<{ expand: string | null; open: string | null }>(`(() => {
      const read = (label) => { const el = document.querySelector('button[role="switch"][aria-label="' + label + '"]'); return el ? el.getAttribute('aria-checked') : null }
      return { expand: read('搜索时展开分组'), open: read('搜索时打开设备页') }
    })()`)
    check('settings toggle persisted', switchesAfter.expand === 'false' && switchesAfter.open === 'true', JSON.stringify(switchesAfter))

    // 设备库：显示全部真实 HID（含未识别/未登记）与支持标签；自定义名称生效
    await load('library')
    const library = await exec<{ custom: boolean; unknown: boolean; supportUnconfirmed: boolean; supportRegistered: boolean }>(`(() => {
      const text = document.body.innerText
      return {
        custom: text.includes('我的 RS7'),
        unknown: text.includes('未识别'),
        supportUnconfirmed: text.includes('支持未确认'),
        supportRegistered: text.includes('支持已登记'),
      }
    })()`)
    check('library all devices + support labels', library.custom && library.unknown && library.supportUnconfirmed && library.supportRegistered, JSON.stringify(library))
  } catch (error) {
    exitCode = 2
    checks.push({ id: 'exception', ok: false, detail: describeError(error).message })
  } finally {
    runtime.hid.stop()
    if (!window.isDestroyed()) window.destroy()
    if (!providedDir) {
      try { rmSync(tempRoot, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }
  const ok = checks.length > 0 && checks.every((item) => item.ok)
  process.stdout.write(`CATALOG_UI_SMOKE=${JSON.stringify({ ok, dataDir: providedDir ?? 'temp-auto', checks }, null, 2)}\n`)
  if (!ok && exitCode === 0) exitCode = 1
  app.exit(exitCode)
}

/**
 * D1 重启后持久化只读复核：配合 --data-dir 使用，不修改任何数据；
 * 输出目录快照与首页 DOM 状态，用于验证分组/名称/顺序/折叠/搜索开关在进程重启后保持。
 */
async function runCatalogPersistCheckMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, width: 1440, height: 900 })
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const exec = <T,>(script: string): Promise<T> => window.webContents.executeJavaScript(script, true) as Promise<T>
  let exitCode = 0
  let ok = false
  let detail: unknown = null
  try {
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route: 'devices', theme: 'dark' } })
    await pause(1500)
    const state = await exec<{
      groups: Array<{ name: string; collapsed: boolean | null }>
      names: Array<{ modelId: string; customName: string | null; groupId: string | null; order: number }>
      search: { autoExpand: boolean; autoOpen: boolean }
      domGroups: Array<string | null>
      gamingExpanded: string | null
      gamingCards: number
      customCard: boolean
      ungroupedCards: number
      sidebarDup: boolean
    }>(`(async () => {
      const snapshot = await window.deviceAPI.getCatalogSnapshot()
      const sections = Array.from(document.querySelectorAll('[data-testid="device-group"]'))
      const gaming = sections[0]
      const card = document.querySelector('[data-device-name="我的 RS7"]')
      const sidebarTitles = Array.from(document.querySelectorAll('aside button')).map((b) => b.getAttribute('title') || '')
      return {
        groups: snapshot.groups.map((g) => ({ name: g.name, collapsed: g.collapsed })),
        names: snapshot.devices.map((d) => ({ modelId: d.modelId, customName: d.customName, groupId: d.groupId, order: d.order })),
        search: snapshot.search,
        domGroups: sections.map((s) => s.getAttribute('data-group-name')),
        gamingExpanded: gaming ? (gaming.querySelector('button[aria-expanded]') || {}).getAttribute('aria-expanded') : null,
        gamingCards: gaming ? gaming.querySelectorAll('[data-testid="home-device-card"]').length : -1,
        customCard: !!card,
        ungroupedCards: document.querySelectorAll('[data-testid="device-group-ungrouped"] [data-testid="home-device-card"]').length,
        sidebarDup: sidebarTitles.some((item) => item.includes('ATK ATK')),
      }
    })()`)
    const byModel = (modelId: string) => state.names.find((item) => item.modelId === modelId)
    ok =
      state.groups.length === 1 &&
      state.groups[0]?.name === '竞技' &&
      state.groups[0]?.collapsed === false &&
      JSON.stringify(state.domGroups) === JSON.stringify(['竞技']) &&
      state.gamingExpanded === 'true' &&
      state.gamingCards === 1 &&
      state.customCard &&
      state.ungroupedCards === 1 &&
      byModel('atk.aero-rs7-rgb')?.customName === '我的 RS7' &&
      byModel('atk.aero-rs7-rgb')?.groupId === state.names.find((item) => item.customName === '我的 RS7')?.groupId &&
      state.search.autoExpand === false &&
      state.search.autoOpen === true &&
      !state.sidebarDup
    detail = state
  } catch (error) {
    exitCode = 2
    detail = { error: describeError(error).message }
  } finally {
    runtime.hid.stop()
    if (!window.isDestroyed()) window.destroy()
  }
  process.stdout.write(`CATALOG_PERSIST_CHECK=${JSON.stringify({ ok, detail }, null, 2)}\n`)
  if (!ok && exitCode === 0) exitCode = 1
  app.exit(exitCode)
}

async function runHubProbeMode(): Promise<void> {
  const outArg = readArg('hub-probe-out')
  const waitArg = readArg('hub-probe-wait-ms')
  const outDir = outArg ?? join(app.getAppPath(), '..', 'tools', 'hub-probe')
  const waitMs = waitArg !== undefined ? Number(waitArg) : undefined
  try {
    const result = await runHubProbe({
      outDir,
      ...(waitMs !== undefined && Number.isFinite(waitMs) && waitMs >= 0 ? { waitMs } : {}),
    })
    process.stdout.write(`HUB_PROBE_SAVED=${result.summaryPath}\nHUB_PROBE_RESULT=${JSON.stringify(result.compact, null, 2)}\n`)
  } catch (error) {
    process.stdout.write(`HUB_PROBE_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    process.exitCode = 2
  }
  app.quit()
}

/**
 * P2 入口回归 smoke：通过真实 preload → IPC（hub:open / hub:close）验证
 * 官方 Hub 可在隔离 BaseWindow + WebContentsView 中加载、广播 ready/idle 状态并关闭。
 * 不调用 requestDevice、不点击页面；页面若自动 open 设备属官方前端行为。
 */
async function runHubOpenSmokeMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false })
  try {
    const readyDeadline = Date.now() + 15000
    let apiReady = false
    while (Date.now() < readyDeadline) {
      if (window.webContents.isDestroyed()) break
      try {
        apiReady = (await window.webContents.executeJavaScript("typeof window.deviceAPI?.openHub === 'function'", true)) === true
      } catch {
        apiReady = false
      }
      if (apiReady) break
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    if (!apiReady) throw new Error('renderer preload API 未就绪')

    const transitions: string[] = []
    runtime.hub.onStateChange((state) => {
      transitions.push(state.phase)
    })

    await window.webContents.executeJavaScript("window.deviceAPI.openHub('atk-hub')", true)
    const loadDeadline = Date.now() + 30000
    let state = runtime.hub.getState()
    while (Date.now() < loadDeadline && state.phase !== 'ready' && state.phase !== 'fallback') {
      await new Promise((resolve) => setTimeout(resolve, 250))
      state = runtime.hub.getState()
    }
    const ready =
      state.phase === 'ready' &&
      state.embedState === 'verified' &&
      state.hubId === 'atk-hub' &&
      state.url === 'https://hub.atk.pro/'

    let closedPhase: string | null = null
    if (ready) {
      await window.webContents.executeJavaScript("window.deviceAPI.closeHub('atk-hub')", true)
      const closeDeadline = Date.now() + 10000
      while (Date.now() < closeDeadline) {
        const current = runtime.hub.getState()
        if (current.phase === 'idle') {
          closedPhase = current.phase
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    }
    const ok = ready && closedPhase === 'idle'
    process.stdout.write(
      `HUB_OPEN_SMOKE=${JSON.stringify({ ok, hubId: state.hubId, phase: state.phase, embedState: state.embedState, url: state.url, message: state.message, transitions, closedPhase }, null, 2)}\n`,
    )
    if (!ok) process.exitCode = 1
  } catch (error) {
    process.stdout.write(`HUB_OPEN_SMOKE_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    process.exitCode = 2
  } finally {
    runtime.hub.closeAll()
    if (!window.isDestroyed()) window.destroy()
  }
  app.quit()
}

async function runCaptureMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  await runtime.hid.scanNow()
  await runtime.showcase.list().catch(() => undefined)
  const outDir =  readArg('out') ?? join(process.cwd(), 'docs', 'screenshots')
  const onlyPages = readArg('pages')?.split(',').filter(Boolean)
  const onlySizes = readArg('sizes')?.split(',').filter(Boolean)
  mkdirSync(outDir, { recursive: true })
  await buildHidDiagnosticsSnapshot().catch(() => undefined)

  const window = createWindow({ show: false })
  const rendererFile = join(__dirname, '../renderer/index.html')
  const sizes = CAPTURE_SIZES.filter((size) => {
    const key = `${size.width}x${size.height}`
    return !onlySizes || onlySizes.includes(key)
  })
  const pages = [
    'dashboard',
    'device',
    'mouse',
    'keyboard',
    'profiles',
    'library',
    'hub',
    'settings',
    'diagnostics',
  ].filter((page) => !onlyPages || onlyPages.includes(page))

  for (const size of sizes) {
    for (const theme of CAPTURE_THEMES) {
      for (const page of pages) {
        window.setContentSize(size.width, size.height)
        await window.loadFile(rendererFile, {
          query: { capture: '1', theme, route: page, size: `${size.width}x${size.height}` },
        })
        await new Promise((resolve) => setTimeout(resolve, 3000))
        const image = await window.webContents.capturePage()
        const fileName = `${size.width}x${size.height}-${theme}-${page}.png`
        writeFileSync(join(outDir, fileName), image.toPNG())
        process.stdout.write(`CAPTURE ${fileName}\n`)
      }
    }
  }
  app.quit()
}

/**
 * 资源中心/适配器界面 smoke（临时 userData，不触真实设备写入、不触网络）：
 * 打开设置页 → 注入示例 manifest 文件选择 → 预览 Dialog → 确认启用 → 撤销 → 再次启用；
 * 通过真实 IPC 与全新授权存储实例核对“未确认不生效 / 确认后生效 / 撤销失效 / 持久化”。
 */
async function runResourcesUiSmokeMode(): Promise<void> {
  const providedDir = process.argv.find((item) => item.startsWith('--data-dir='))?.slice('--data-dir='.length)
  const tempRoot = providedDir ?? join(app.getPath('temp'), `kmhub-resources-smoke-${Date.now()}`)
  mkdirSync(tempRoot, { recursive: true })
  app.setPath('userData', tempRoot)
  // 示例模板（非可安装适配器；id=atk.example-adapter，不匹配任何真实设备）
  const examplePath = join(__dirname, '../../resources/examples/adapter-manifest.example.json')
  const runtime = createRuntime({ adapterFilePicker: () => Promise.resolve(examplePath) })
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, width: 1440, height: 900 })
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const consoleErrors: string[] = []
  window.webContents.on('console-message', (details) => {
    if (details.level === 'error') consoleErrors.push(details.message + ' @' + String(details.sourceId || '') + ':' + String(details.lineNumber || ''))
  })
  const exec = <T,>(script: string): Promise<T> => window.webContents.executeJavaScript(script, true) as Promise<T>
  const bodyText = (): Promise<string> => exec<string>('document.body.innerText')
  const buttonLabels = (): Promise<string[]> =>
    exec<string[]>('Array.from(document.querySelectorAll(\'button\')).map((b) => (b.textContent || \'\').trim())')
  const clickButton = (label: string): Promise<boolean> =>
    exec<boolean>(
      `(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => ((x.textContent || '').trim() === ${JSON.stringify(label)})); if (!b) return false; b.click(); return true; })()`,
    )
  const waitFor = async (predicate: () => Promise<boolean>, timeoutMs = 6000): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await predicate()) return true
      await pause(150)
    }
    return false
  }
  const listAdapters = (): Promise<{ adapters: Array<{ adapterId: string; status: string; version: string; manifestSha256: string; permissions: string[] }>; updates: unknown[] }> =>
    exec('window.deviceAPI.resourceHub.listAdapters()')
  const shotDir = process.argv.find((item) => item.startsWith('--resources-smoke-out='))?.slice('--resources-smoke-out='.length)
  const shot = async (name: string): Promise<void> => {
    if (!shotDir) return
    mkdirSync(shotDir, { recursive: true })
    const image = await window.webContents.capturePage()
    writeFileSync(join(shotDir, name), image.toPNG())
  }
  const checks: Array<{ id: string; ok: boolean; detail?: string }> = []
  const check = (id: string, ok: boolean, detail?: string): void => {
    checks.push({ id, ok, ...(detail !== undefined ? { detail } : {}) })
  }
  let exitCode = 0
  try {
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route: 'settings', theme: 'dark' } })
    await pause(900)

    // 1) 设置页渲染两张卡片（初始：尚未检查、暂无适配器；不自动下载/打开）
    const initialOk = await waitFor(async () => {
      const text = await bodyText()
      return text.includes('资源与更新') && text.includes('适配器') && text.includes('导入适配器') && text.includes('暂无适配器')
    })
    const initialText = await bodyText()
    check('settings-cards-rendered', initialOk, initialText.replace(/\s+/g, ' ').slice(0, 220))
    // 资源卡不重复显示版本（版本在「关于」）；校验检查更新入口与最近检查/状态初始态
    check(
      'resources-card-fields',
      initialText.includes('最近检查') &&
        initialText.includes('尚未检查') &&
        (initialText.includes('检查更新') || initialText.includes('检查新版本')),
    )
    await shot('resources-settings-initial.png')
    const initialButtons = await buttonLabels()
    check(
      'no-auto-download-or-open',
      !initialButtons.includes('下载更新') && !initialButtons.includes('打开安装包') && !initialButtons.includes('确认打开'),
      initialButtons.join('|'),
    )

    // 2) 导入 → 预览 Dialog（未经确认不生效）
    const clickedImport = await clickButton('导入适配器')
    const previewOk = await waitFor(async () => {
      const text = await bodyText()
      return clickedImport && text.includes('ATK Example Adapter') && text.includes('ATK RS7 RGB') && text.includes('首次导入')
    })
    const previewText = await bodyText()
    check('preview-dialog', previewOk, previewText.replace(/\s+/g, ' ').slice(0, 320))
    check(
      'preview-fields',
      previewText.includes('回报率') && previewText.includes('写入') && previewText.includes('确认并启用') && previewText.includes('内容指纹') && previewText.includes('首次导入'),
    )
    await shot('resources-settings-preview.png')
    const beforeConfirm = await listAdapters()
    const freshBefore = new AdapterAuthorizationStore(tempRoot)
    check('unauthorized-not-effective', beforeConfirm.adapters.length === 0 && freshBefore.listRecords().length === 0 && freshBefore.effectiveManifests().length === 0)

    // 3) 确认并启用 → 生效 + 持久化
    const clickedConfirm = await clickButton('确认并启用')
    const authorizedOk = await waitFor(async () => {
      const list = await listAdapters()
      return clickedConfirm && list.adapters.length === 1 && list.adapters[0]?.status === 'authorized'
    })
    await pause(250)
    const authorizedText = await bodyText()
    const freshAfter = new AdapterAuthorizationStore(tempRoot)
    const freshAuthorized = freshAfter.listRecords()
    check('confirm-authorizes', authorizedOk && authorizedText.includes('已授权') && authorizedText.includes('已启用'), authorizedText.replace(/\s+/g, ' ').slice(0, 220))
    check(
      'authorized-effective-persisted',
      freshAuthorized.length === 1 &&
        freshAuthorized[0]?.status === 'authorized' &&
        freshAuthorized[0]?.version === '1.0.0' &&
        freshAuthorized[0]?.permissions.join(',') === 'display,identity,write' &&
        freshAfter.effectiveManifests().length === 1,
      JSON.stringify(freshAuthorized.map((item) => ({ id: item.adapterId, status: item.status, permissions: item.permissions }))),
    )
    check('list-shows-source-and-permissions', authorizedText.includes('来源：') && authorizedText.includes('识别') && authorizedText.includes('展示') && authorizedText.includes('撤销'))
    await shot('resources-settings-authorized.png')

    // 4) 撤销 → 不生效
    const clickedRevoke = await clickButton('撤销')
    const revokedOk = await waitFor(async () => {
      const list = await listAdapters()
      return clickedRevoke && list.adapters[0]?.status === 'revoked'
    })
    await pause(250)
    const revokedText = await bodyText()
    const freshRevoked = new AdapterAuthorizationStore(tempRoot)
    check('revoke-ineffective', revokedOk && revokedText.includes('已撤销') && revokedText.includes('已撤销'), revokedText.replace(/\s+/g, ' ').slice(0, 180))
    check('revoked-not-effective-persisted', freshRevoked.listRecords()[0]?.status === 'revoked' && freshRevoked.effectiveManifests().length === 0)
    await shot('resources-settings-revoked.png')

    // 5) 再次导入 → 预览提示“已撤销，确认后重新启用” → 重新确认（留给 verify 进程做重启持久化）
    const clickedImportAgain = await clickButton('导入适配器')
    const reimportOk = await waitFor(async () => {
      const text = await bodyText()
      return clickedImportAgain && text.includes('已撤销，确认后重新启用')
    })
    check('reimport-hint', reimportOk)
    const clickedConfirmAgain = await clickButton('确认并启用')
    const reauthorizedOk = await waitFor(async () => {
      const list = await listAdapters()
      return clickedConfirmAgain && list.adapters[0]?.status === 'authorized'
    })
    await pause(250)
    const finalText = await bodyText()
    const freshFinal = new AdapterAuthorizationStore(tempRoot)
    check('reconfirm-authorizes', reauthorizedOk && finalText.includes('已授权'), finalText.replace(/\s+/g, ' ').slice(0, 180))
    check('final-persisted', freshFinal.listRecords()[0]?.status === 'authorized' && freshFinal.effectiveManifests().length === 1)
  } catch (error) {
    exitCode = 2
    consoleErrors.push(error instanceof Error ? error.message : String(error))
  } finally {
    runtime.hid.stop()
    if (!window.isDestroyed()) window.destroy()
  }
  const ok = checks.every((item) => item.ok) && consoleErrors.length === 0 && checks.length > 0
  process.stdout.write(`RESOURCES_UI_SMOKE=${JSON.stringify({ ok, dataDir: tempRoot, checks, consoleErrors }, null, 2)}\n`)
  if (!ok && exitCode === 0) exitCode = 1
  app.exit(exitCode)
}

/** 重启持久化复核（配合 --resources-ui-smoke 的 --data-dir）：新进程确认已授权适配器从磁盘加载并渲染。 */
async function runResourcesSmokeVerifyMode(): Promise<void> {
  const providedDir = process.argv.find((item) => item.startsWith('--data-dir='))?.slice('--data-dir='.length)
  if (!providedDir) {
    process.stdout.write('RESOURCES_SMOKE_VERIFY=NO_DATA_DIR\n')
    app.exit(2)
    return
  }
  mkdirSync(providedDir, { recursive: true })
  app.setPath('userData', providedDir)
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, width: 1440, height: 900 })
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  let exitCode = 0
  try {
    const fresh = new AdapterAuthorizationStore(providedDir)
    const records = fresh.listRecords()
    const effective = fresh.effectiveManifests()
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route: 'settings', theme: 'dark' } })
    const deadline = Date.now() + 6000
    let text = ''
    while (Date.now() < deadline) {
      await pause(200)
      text = String(await window.webContents.executeJavaScript('document.body.innerText', true))
      if (text.includes('ATK Example Adapter') && text.includes('已授权')) break
    }
    const list = (await window.webContents.executeJavaScript('window.deviceAPI.resourceHub.listAdapters()', true)) as {
      adapters: Array<{ adapterId: string; status: string }>
    }
    const ok =
      records.length === 1 &&
      records[0]?.status === 'authorized' &&
      effective.length === 1 &&
      list.adapters.length === 1 &&
      list.adapters[0]?.status === 'authorized' &&
      text.includes('ATK Example Adapter') &&
      text.includes('已授权')
    process.stdout.write(
      `RESOURCES_SMOKE_VERIFY=${JSON.stringify(
        {
          ok,
          dataDir: providedDir,
          diskRecords: records.map((item) => ({ id: item.adapterId, status: item.status, version: item.version, permissions: item.permissions })),
          effective: effective.map((item) => item.id),
          ipcAdapters: list.adapters,
          uiText: text.replace(/\s+/g, ' ').slice(0, 260),
        },
        null,
        2,
      )}\n`,
    )
    if (!ok) exitCode = 1
  } catch (error) {
    exitCode = 2
    process.stdout.write(`RESOURCES_SMOKE_VERIFY_ERROR=${JSON.stringify(describeError(error))}\n`)
  } finally {
    runtime.hid.stop()
    if (!window.isDestroyed()) window.destroy()
  }
  app.exit(exitCode)
}

/** 真实联调：用默认公开仓库 raw 地址执行一次资源检查（只读；不下载/不打开；写临时或 --data-dir 指定的 userData）。 */
async function runResourcesCheckMode(): Promise<void> {
  const providedDir = process.argv.find((item) => item.startsWith('--data-dir='))?.slice('--data-dir='.length)
  const tempRoot = providedDir ?? join(app.getPath('temp'), `kmhub-resources-check-${Date.now()}`)
  mkdirSync(tempRoot, { recursive: true })
  app.setPath('userData', tempRoot)
  const runtime = createRuntime()
  const action = await runtime.resourceHub.checkAll()
  const updates = await runtime.resourceHub.checkUpdates()
  process.stdout.write(
    `RESOURCES_CHECK=${JSON.stringify(
      {
        ok: action.ok,
        message: action.message,
        snapshot: action.snapshot,
        updateCheck: { ok: updates.ok, message: updates.message, status: updates.snapshot.updates.status },
        dataDir: tempRoot,
      },
      null,
      2,
    )}\n`,
  )
  runtime.hid.stop()
  app.exit(action.ok ? 0 : 1)
}

void app.whenReady().then(async () => {
  if (dataDirArg) {
    try {
      mkdirSync(dataDirArg, { recursive: true })
      app.setPath('userData', dataDirArg)
    } catch {
      // 无效 --data-dir 时回退默认 userData
    }
  }
  if (isEnumerateMode) {
    await runEnumerateMode()
    return
  }
  if (isDiscoverMode) {
    await runDiscoverMode()
    return
  }
  if (isIdentityMode) {
    await runIdentityMode()
    return
  }
  if (isS6MouseProbeMode) {
    await runS6MouseProbeMode()
    return
  }
  if (isS6MouseVerifyMode) {
    await runS6MouseVerifyMode()
    return
  }
  if (isS6KeyboardProbeMode) {
    await runS6KeyboardProbeMode()
    return
  }
  if (isS6KeyboardVerifyMode) {
    await runS6KeyboardVerifyMode()
    return
  }
  if (isKeyboardUiSmokeMode) {
    await runKeyboardUiSmokeMode()
    return
  }
  if (isUiRoutesSmokeMode) {
    await runUiRoutesSmokeMode()
    return
  }
  if (isProfileSmokeMode) {
    await runProfileSmokeMode()
    return
  }
  if (isCatalogUiSmokeMode) {
    await runCatalogUiSmokeMode()
    return
  }
  if (isCatalogPersistCheckMode) {
    await runCatalogPersistCheckMode()
    return
  }
  if (isResourcesUiSmokeMode) {
    await runResourcesUiSmokeMode()
    return
  }
  if (isResourcesSmokeVerifyMode) {
    await runResourcesSmokeVerifyMode()
    return
  }
  if (isResourcesCheckMode) {
    await runResourcesCheckMode()
    return
  }
  if (isHubProbeMode) {
    await runHubProbeMode()
    return
  }
  if (isHubOpenSmokeMode) {
    await runHubOpenSmokeMode()
    return
  }
  if (isCaptureMode) {
    await runCaptureMode()
    return
  }
  if (isSmokeMode) {
    await runSmokeMode()
    return
  }
  if (!gotSingleInstanceLock) return
  const runtime = createRuntime()
  activeHid = runtime.hid
  activeProfiles = runtime.profiles
  activeSettings = runtime.settings
  const settings = runtime.settings.get()

  // 开机自启动：默认关闭；仅当设置为开启时幂等同步一次（不写 false 的登录项）
  const autoStart = new AutoStartController(app, {
    platform: process.platform,
    execPath: process.execPath,
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    extraArgs: ['--hidden'],
  })
  const applyAutoStart = (enabled: boolean): { ok: boolean; error?: string } => {
    const result = autoStart.apply(enabled)
    const log = JSON.stringify({ enabled, ok: result.ok, openAtLogin: result.openAtLogin, error: result.error ?? null })
    process.stdout.write(`AUTOSTART_APPLY=${log}\n`)
    return result.ok ? { ok: true } : { ok: false, error: result.error ?? '开机启动设置失败' }
  }
  if (settings.autoStart) {
    const sync = autoStart.apply(true)
    process.stdout.write(`AUTOSTART_SYNC=${JSON.stringify({ ok: sync.ok, openAtLogin: sync.openAtLogin, error: sync.error ?? null })}\n`)
  }

  // 托盘：图标不可用/创建失败时降级（closeToTray/minimizeToTray 自动失效）
  const iconPath = app.isPackaged ? join(process.resourcesPath, 'tray-icon.png') : join(app.getAppPath(), 'resources', 'tray-icon.png')
  const tray = new TrayController({
    iconPath,
    language: settings.language,
    tooltip: 'KM Hub',
    onShow: showMainWindow,
    onQuit: () => {
      isQuitting = true
      app.quit()
    },
    adapter: createElectronTrayAdapter({
      Tray: class extends Tray {
        constructor(image: unknown) {
          super(image as NativeImage)
        }
      },
      Menu: {
        buildFromTemplate: (template: unknown[]) => Menu.buildFromTemplate(template as MenuItemConstructorOptions[]),
      },
      nativeImage,
    }),
    onError: (error) => {
      process.stdout.write(`TRAY_ERROR=${JSON.stringify({ message: error instanceof Error ? error.message : String(error) })}\n`)
    },
  })
  const trayReady = tray.create()
  trayController = tray
  process.stdout.write(`TRAY_CREATED=${JSON.stringify({ created: trayReady, iconPath, language: settings.language })}\n`)

  // 前台自动切换：仅当 automation.enabled 且存在设备条目时启动轮询
  const foregroundDetector = createForegroundDetector({
    onError: (error) => {
      process.stdout.write(`AUTOMATION_DETECT_ERROR=${JSON.stringify({ message: error instanceof Error ? error.message : String(error) })}\n`)
    },
  })
  const automation = new AutomationRuntime({
    profiles: runtime.profiles,
    detectForeground: () => foregroundDetector.detect(),
    own: { execPath: process.execPath },
    onError: (error) => {
      process.stdout.write(`AUTOMATION_ERROR=${JSON.stringify({ message: error instanceof Error ? error.message : String(error) })}\n`)
    },
    onDecision: (decision) => {
      process.stdout.write(`AUTOMATION_DECISION=${JSON.stringify({
        filtered: decision.filtered ?? null,
        foregroundKey: decision.foregroundKey,
        appLinkId: decision.appLinkId,
        switches: decision.switches.map((item) => ({ deviceKey: item.deviceKey, profileId: item.profileId, reason: item.reason })),
        skipped: decision.skipped,
      })}\n`)
    },
  })
  automationRuntime = automation

  registerIpcHandlers({
    ...runtime,
    applyAutoStart,
    notifyAutomationManual: (deviceKey: string, profileId: string) => {
      automation.manualSwitch(deviceKey, profileId)
    },
  })

  // 设置变化：广播给界面、更新托盘语言、重配自动切换（启停/间隔/关联）
  runtime.settings.subscribe((next) => {
    broadcastSettingsChanged(next)
    tray.updateLanguage(next.language)
    if (automationRuntime) void automationRuntime.reconfigure(next)
  })

  createWindow({ show: !isHiddenLaunch })
  runtime.profiles.startPeriodicBackups()
  // 资源索引/适配器更新/主程序更新：启动后延迟 8s 只读检查一次，之后每 6h 一次；不下载、不打开、不授权。
  resourceFirstCheckTimer = setTimeout(() => {
    resourceFirstCheckTimer = null
    void runtime.resourceHub.checkAll()
  }, RESOURCE_CHECK_FIRST_DELAY_MS)
  resourceFirstCheckTimer.unref?.()
  resourcePeriodicTimer = setInterval(() => {
    void runtime.resourceHub.checkAll()
  }, RESOURCE_CHECK_INTERVAL_MS)
  resourcePeriodicTimer.unref?.()
  void runtime.hid.start().then(() => runtime.profiles.syncAllConnected())
  void automation.initialize(settings).catch((error: unknown) => {
    process.stdout.write(`AUTOMATION_INIT_ERROR=${JSON.stringify({ message: error instanceof Error ? error.message : String(error) })}\n`)
  })
  app.on('second-instance', () => showMainWindow())
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow({ show: true })
    else showMainWindow()
  })
  process.stdout.write(`APP_READY=${JSON.stringify({ hidden: isHiddenLaunch, automationEnabled: settings.automation.enabled, automationDevices: Object.keys(settings.automation.devices).length, pollMs: settings.foregroundPollMs })}\n`)
})

app.on('window-all-closed', () => {
  // 托盘存在且非真正退出：窗口隐藏后保持后台运行（HID 监测/自动切换/备份继续）
  if (trayController?.created && !isQuitting) return
  stopResourceTimers()
  automationRuntime?.stop()
  activeHid?.stop()
  activeProfiles?.stop()
  trayController?.destroy()
  trayController = null
  if (process.platform !== 'darwin' && !isHubProbeMode) app.quit()
})

app.on('before-quit', () => {
  isQuitting = true
  stopResourceTimers()
  automationRuntime?.stop()
  activeHid?.stop()
  activeProfiles?.stop()
  trayController?.destroy()
  trayController = null
})
