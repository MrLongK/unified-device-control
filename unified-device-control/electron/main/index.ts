import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
import type { KeyboardKeymap, KeyboardKeymapChangeResult, KeyboardMagneticChangeResult, KeyboardMagneticState } from '../shared/contracts'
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
import { AdapterRegistry } from './adapter-platform/registry'
import { createDefaultAdapters, detectHidKind } from './adapter-platform/adapters'
import { VirtualDeviceProvider } from './adapter-platform/virtual/provider'
import { AdapterPlatformService } from './adapter-platform/unified-service'
import { loadAdapterCatalogFromDir } from './adapter-platform/catalog'
import { fallbackCatalogBundle, fallbackVirtualProfiles } from './adapter-platform/fallback'
import { CatalogReleaseService } from './adapter-platform/catalog-release'
import type { TrustedKey } from './adapter-platform/catalog-release'
import type { RealDeviceCandidate, RealRateBridge } from './adapter-platform/types'
import { applyVirtualAction } from './adapter-platform/virtual-actions'
import { runHubResearch, renderHubResearchMarkdown } from './adapter-platform/research/hub-research'
import type { CatalogBundle, HubResearchTarget, VirtualProfiles } from '../shared/adapter-platform'
import {
  adapterCapabilityReadResultSchema,
  adapterCapabilityWriteResultSchema,
  adapterPlatformSnapshotSchema,
} from '../shared/adapter-platform'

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
const isKeymapE4Mode = process.argv.includes('--keymap-e4')
const isMagneticE4Mode = process.argv.includes('--magnetic-e4')
/** 仅调试门禁：--e4-no-force 时不向 KeyboardControlService 传 force，验证 E4 常量门禁已开。 */
const isE4NoForce = process.argv.includes('--e4-no-force')
const isAdapterPlatformSmokeMode = process.argv.includes('--adapter-platform-smoke')
const isAdapterLabUiSmokeMode = process.argv.includes('--adapter-lab-ui-smoke')
const isHubResearchMode = process.argv.includes('--hub-research')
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
  isKeymapE4Mode ||
  isMagneticE4Mode ||
  isHubProbeMode ||
  isHubOpenSmokeMode ||
  isAdapterPlatformSmokeMode ||
  isAdapterLabUiSmokeMode ||
  isHubResearchMode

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
let activeKeyboard: KeyboardControlService | null = null
let keymapReapplyInFlight = false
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

/**
 * 重连/启动自动恢复 active 按键配置（task-12 第二阶段）：
 * - 仅对 getKeyboardFeatureSupport().keymapWrite === true（E4 写入门禁开）的设备尝试；
 * - 无 active set 时 reapplyActiveKeymap 返回 null → 静默跳过；未验证/不支持型号返回 {ok:false} → 短日志，不抛；
 * - 与回报率写入/自动切换共用 KeyboardControlService.exclusive 队列（串行，不重叠）；
 * - 不阻塞启动：逐设备 try/catch，异常只写短日志。
 */
async function reapplyKeymapsForDevices(deviceKeys: readonly string[] | null, trigger: 'startup' | 'reconnect'): Promise<void> {
  const keyboard = activeKeyboard
  if (!keyboard || keymapReapplyInFlight) return
  keymapReapplyInFlight = true
  try {
    let keys: readonly string[]
    if (deviceKeys !== null) {
      keys = deviceKeys
    } else {
      try {
        keys = activeHid?.getSnapshot()?.devices.map((item) => item.deviceKey) ?? []
      } catch {
        keys = []
      }
    }
    for (const deviceKey of keys) {
      try {
        const support = await keyboard.getKeyboardFeatureSupport(deviceKey)
        if (!support.keymapRead || !support.keymapWrite) continue
        const startedAt = Date.now()
        const result = await keyboard.reapplyActiveKeymap(deviceKey)
        if (result === null) continue // 无 active 按键配置：不写设备、不刷日志
        process.stdout.write('KEYMAP_AUTO_REAPPLY=' + JSON.stringify({
          trigger,
          deviceKey,
          ok: result.ok,
          status: result.status,
          code: result.code ?? null,
          message: result.message,
          restored: result.restored ?? null,
          elapsedMs: Date.now() - startedAt,
        }) + '\n')
      } catch (error) {
        process.stdout.write('KEYMAP_AUTO_REAPPLY_ERROR=' + JSON.stringify({ trigger, deviceKey, message: error instanceof Error ? error.message : String(error) }) + '\n')
      }
    }
  } catch (error) {
    process.stdout.write('KEYMAP_AUTO_REAPPLY_ERROR=' + JSON.stringify({ trigger, message: error instanceof Error ? error.message : String(error) }) + '\n')
  } finally {
    keymapReapplyInFlight = false
  }
}

function readArg(name: string): string | undefined {
  const prefix = `--${name}=`
  const arg = process.argv.find((item) => item.startsWith(prefix))
  return arg?.slice(prefix.length)
}

const CAPTURE_SIZES = [
  { width: 960, height: 640 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const

const CAPTURE_THEMES = ['light', 'dark'] as const

/** 组装运行时：S3 Mock 能力服务 + S4 真实 HID 只读监视（含设备锁登记）。 */
interface CreateRuntimeOptions {
  /** 适配器导入的文件选择：默认系统对话框；UI smoke 可注入固定示例文件。 */
  adapterFilePicker?: () => Promise<string | null>
  /** 资料库目录覆盖（缺省 app.getAppPath()/resources/adapter-catalog；测试可注入夹具目录）。 */
  adapterCatalogDir?: string
  /** 目录更新源覆盖（缺省 --catalog-release-url / 环境变量 KMHUB_CATALOG_RELEASE_URL）。 */
  catalogReleaseUrl?: string
  /** 目录更新信任公钥（缺省 --catalog-trusted-keys / 环境变量 KMHUB_CATALOG_TRUSTED_KEYS）。 */
  catalogTrustedKeys?: TrustedKey[]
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
  /** 跨品牌适配平台：统一服务（真实+虚拟）、虚拟 Provider、签名目录更新。 */
  adapterPlatform: {
    service: AdapterPlatformService
    catalogRelease: CatalogReleaseService
    virtual: VirtualDeviceProvider
  }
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
      if (event.reason === 'added') {
        if (profileService) void profileService.syncOnReconnect(event.deviceKeys)
        // 重连自动恢复 active 按键配置：与回报率补同步共用 exclusive 队列，失败只记短日志
        void reapplyKeymapsForDevices(event.deviceKeys, 'reconnect')
      }
    },
    4000,
    () => locks.states(),
  )
  const identity = new IdentityService(hid, new IdentitySelectionStore(join(app.getPath('userData'), 'identity-selections.json')))
  // 仅 E4 CLI harness（--keymap-e4 / --magnetic-e4）启用 force；正常模式与 IPC handler 永不传 force。
  const keyboard = new KeyboardControlService(identity, undefined, undefined, (isKeymapE4Mode || isMagneticE4Mode) && !isE4NoForce ? { force: true } : undefined)
  activeKeyboard = keyboard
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

  /* ---------------- 跨品牌适配平台（旁路新增；不改变既有真实设备/证明链路） ---------------- */
  // 资料库与虚拟档案随应用打包在 resources/adapter-catalog；加载失败时回退内置兜底并记录日志（不阻断启动）。
  const adapterCatalogDir = options.adapterCatalogDir ?? join(app.getAppPath(), 'resources', 'adapter-catalog')
  let loadedCatalog: { catalog: CatalogBundle; virtualProfiles: VirtualProfiles }
  try {
    loadedCatalog = loadAdapterCatalogFromDir(adapterCatalogDir)
  } catch (error) {
    process.stdout.write(`ADAPTER_CATALOG_LOAD_ERROR=${JSON.stringify(describeError(error))}\n`)
    loadedCatalog = { catalog: fallbackCatalogBundle(), virtualProfiles: fallbackVirtualProfiles() }
  }
  const adapterRegistry = new AdapterRegistry(createDefaultAdapters())
  const virtualProvider = new VirtualDeviceProvider({ profiles: loadedCatalog.virtualProfiles })
  const realRateBridge: RealRateBridge = {
    read: async (deviceKey) => {
      const result = await keyboard.readReportRate(deviceKey)
      return { value: result.value }
    },
    write: async (input) => {
      const result = await keyboard.writeReportRate({
        deviceKey: input.deviceKey,
        capabilityId: input.capabilityId,
        value: input.value,
      })
      return {
        status: result.status,
        requestedValue: result.requestedValue,
        ...(result.beforeValue !== undefined ? { beforeValue: result.beforeValue } : {}),
        ...(result.readbackValue !== undefined ? { readbackValue: result.readbackValue } : {}),
        ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        message: result.message,
        ...(result.verifiedAt ? { verifiedAt: result.verifiedAt } : {}),
      }
    },
  }
  // 真实设备候选：只来自本机 HID 枚举 + 身份解析（虚拟设备永不进入此路径）。
  const realDeviceCandidates = async (): Promise<RealDeviceCandidate[]> => {
    const identities = await identity.map()
    const snapshot = hid.getSnapshot()
    const byKey = new Map((snapshot?.devices ?? []).map((device) => [device.deviceKey, device]))
    return identities.map((resolved) => {
      const device = byKey.get(resolved.deviceKey)
      const modelId =
        resolved.modelId ??
        (resolved.status === 'identified' && resolved.candidates.length === 1 ? resolved.candidates[0]?.modelId ?? null : null)
      const model = modelId ? loadedCatalog.catalog.models.find((item) => item.modelId === modelId) ?? null : null
      const usages = (device?.interfaces ?? []).map((item) => ({ usagePage: item.usagePage, usage: item.usage }))
      const kind = model ? model.kind : detectHidKind({ usages })
      return {
        deviceKey: resolved.deviceKey,
        modelId,
        ...(device?.vendorId !== undefined ? { vendorId: device.vendorId } : {}),
        ...(device?.productId !== undefined ? { productId: device.productId } : {}),
        ...(device?.product !== undefined ? { product: device.product } : {}),
        ...(device?.manufacturer !== undefined ? { manufacturer: device.manufacturer } : {}),
        ...(device?.interfaceCount !== undefined ? { interfaceCount: device.interfaceCount } : {}),
        usages,
        kind,
      }
    })
  }
  const adapterPlatformService = new AdapterPlatformService({
    catalog: loadedCatalog.catalog,
    virtualProfiles: loadedCatalog.virtualProfiles,
    registry: adapterRegistry,
    virtual: virtualProvider,
    realDevices: realDeviceCandidates,
    realRateBridge,
  })
  const catalogReleaseUrl = options.catalogReleaseUrl ?? readArg('catalog-release-url') ?? process.env.KMHUB_CATALOG_RELEASE_URL ?? ''
  const catalogTrustedKeys = options.catalogTrustedKeys ?? parseTrustedKeys(readArg('catalog-trusted-keys') ?? process.env.KMHUB_CATALOG_TRUSTED_KEYS)
  const catalogRelease = new CatalogReleaseService({
    stateDir: join(app.getPath('userData'), 'adapter-catalog'),
    bundledCatalog: loadedCatalog.catalog,
    fetchImpl: async (url) => {
      const response = await createHttpFetch()(url, { timeoutMs: 8000, maxBytes: 2 * 1024 * 1024 })
      if (response.ok) return { ok: true, status: response.status, body: new TextDecoder().decode(response.body) }
      return { ok: false, status: response.status ?? 0, error: response.error }
    },
    releaseUrl: catalogReleaseUrl,
    appVersion: app.getVersion(),
    trustedKeys: catalogTrustedKeys,
  })
  return {
    service,
    hid,
    locks,
    identity,
    hub,
    showcase,
    keyboard,
    profiles,
    catalog,
    settings,
    resourceHub,
    adapterPlatform: { service: adapterPlatformService, catalogRelease, virtual: virtualProvider },
  }
}

/** 解析目录更新的信任公钥：支持 JSON 字符串或 JSON 文件路径；无效条目忽略（空列表 = 拒绝一切远端目录）。 */
function parseTrustedKeys(raw: string | undefined): TrustedKey[] {
  if (!raw || raw.trim().length === 0) return []
  let text = raw
  try {
    if (existsSync(raw)) text = readFileSync(raw, 'utf8')
  } catch {
    // 非文件路径：按 JSON 字符串处理
  }
  try {
    const parsed = JSON.parse(text) as unknown
    if (!Array.isArray(parsed)) return []
    const keys: TrustedKey[] = []
    for (const entry of parsed) {
      if (entry && typeof entry === 'object') {
        const record = entry as Record<string, unknown>
        if (typeof record.keyId === 'string' && record.keyId.length > 0 && typeof record.publicKeyPem === 'string' && record.publicKeyPem.includes('BEGIN PUBLIC KEY')) {
          keys.push({ keyId: record.keyId, publicKeyPem: record.publicKeyPem })
        }
      }
    }
    return keys
  } catch {
    return []
  }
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
 * S6-R1 界面回归 smoke（独立功能页版）：真实运行窗口中从首页点击 RS7 卡片进入设备详情，
 * 检查功能入口（键盘改键/磁轴设置/回报率/灯光（原始值）），再经入口进入
 * 「回报率」「灯光」独立页面验证档位按钮、只读原始值与状态提示；只读（GET），不触发写入。
 * 无 RS7 连接时输出 connected=false 并判定失败。
 */
async function runKeyboardUiSmokeMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, width: 1440, height: 900 })
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const exec = <T,>(script: string): Promise<T> => window.webContents.executeJavaScript(script, true) as Promise<T>
  const load = async (route: string): Promise<void> => {
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route, theme: 'dark' } })
    await pause(700)
  }
  try {
    const items = await runtime.showcase.list()
    const connected = items.some((item) => item.modelId === 'atk.aero-rs7-rgb' && item.connection === 'connected')

    // 1) 首页 → 点击 RS7 键盘卡片（activeDeviceKey = 该设备），进入设备详情
    await load('devices')
    const cardDeadline = Date.now() + 12000
    let opened = false
    while (Date.now() < cardDeadline && !opened) {
      opened = await exec<boolean>(
        `(() => {
          const card = Array.from(document.querySelectorAll('[data-testid="home-device-card"]')).find((el) => el.getAttribute('data-device-kind') === 'keyboard')
          if (!card) return false
          card.click()
          return true
        })()`,
      )
      if (!opened) await pause(300)
    }
    if (!opened) {
      process.stdout.write(`KEYBOARD_UI_SMOKE=${JSON.stringify({ ok: false, connected, reason: 'RS7 卡片未出现' }, null, 2)}\n`)
      process.exitCode = 1
      return
    }

    const readEntries = () =>
      exec<string[]>(
        `Array.from(document.querySelectorAll('[data-testid="detail-feature-entry"]')).map((el) => (el.textContent || '').trim())`,
      )
    const waitFor = async (read: () => Promise<boolean>, timeoutMs = 12000): Promise<boolean> => {
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        if (await read()) return true
        await pause(250)
      }
      return await read()
    }
    const clickButton = (label: string): Promise<boolean> =>
      exec<boolean>(
        `(() => {
          const button = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === ${JSON.stringify(label)})
          if (!button) return false
          button.click()
          return true
        })()`,
      )

    // 设备详情：只保留概览与功能入口（不再堆叠回报率/灯光/改键控件）
    // 能力门控来自真实 IPC getKeyboardFeatureSupport，入口需等支持探测完成后才出现
    const expectEntries = ['键盘改键', '磁轴设置', '回报率', '灯光（原始值）']
    let detailEntries: string[] = []
    await waitFor(async () => {
      detailEntries = await readEntries()
      return expectEntries.every((label) => detailEntries.some((entry) => entry.includes(label)))
    })
    const entriesOk = expectEntries.every((label) => detailEntries.some((entry) => entry.includes(label)))
    const overviewEntries = [...detailEntries]

    // 信息架构：详情页只保留「设备展示+设备概况」与「设备功能」两张卡（不再有右下独立设备信息卡）
    const readDetailLayout = () =>
      exec<{
        h3: string[]
        overviewText: string
        moreParams: boolean
        columns: { left: { w: number; h: number } | null; right: { w: number; h: number } | null }
      }>(`(() => {
        const overview = document.querySelector('[data-testid="detail-overview"]')
        const more = document.querySelector('[data-testid="detail-more-params"]')
        const h3s = Array.from(document.querySelectorAll('h3'))
        const cardOf = (h3) => (h3 ? h3.parentElement?.parentElement?.parentElement ?? null : null)
        const leftCard = cardOf(h3s[0])
        const rightCard = cardOf(h3s.find((el) => (el.textContent || '').trim() === '设备功能'))
        const rect = (el) => {
          if (!el) return null
          const r = el.getBoundingClientRect()
          return { w: Math.round(r.width), h: Math.round(r.height) }
        }
        return {
          h3: h3s.map((el) => (el.textContent || '').trim()),
          overviewText: overview ? (overview.textContent || '').replace(/\\s+/g, ' ').trim() : '',
          moreParams: !!more,
          columns: { left: rect(leftCard), right: rect(rightCard) },
        }
      })()`)
    const layout = await readDetailLayout()
    // 左卡（设备展示+概况）与右卡（设备功能）必须等宽等高（容差 1px），避免功能少的设备右侧出现“短一截”
    const equalSizeOk =
      layout.columns.left !== null &&
      layout.columns.right !== null &&
      Math.abs(layout.columns.left.w - layout.columns.right.w) <= 1 &&
      Math.abs(layout.columns.left.h - layout.columns.right.h) <= 1
    const layoutOk =
      layout.h3.length === 2 &&
      layout.h3.includes('设备功能') &&
      !layout.h3.includes('设备信息') &&
      layout.moreParams &&
      ['设备概况', '品牌', '设备类型', '连接方式', '分组'].every((label) => layout.overviewText.includes(label)) &&
      equalSizeOk

    // 「更多设备参数」→ 设备信息二级页（完整设备识别 + 连接信息）
    const moreParamsClicked = await exec<boolean>(
      `(() => { const button = document.querySelector('[data-testid="detail-more-params"]'); if (!button) return false; button.click(); return true; })()`,
    )
    const readInfoPage = () =>
      exec<{ title: string; sections: string[]; text: string }>(`(() => {
        const h1 = document.querySelector('h1')
        return {
          title: h1 ? (h1.textContent || '').trim() : '',
          sections: Array.from(document.querySelectorAll('h3')).map((el) => (el.textContent || '').trim()),
          text: (document.body.innerText || '').slice(0, 1400),
        }
      })()`)
    let infoState = await readInfoPage()
    await waitFor(async () => {
      infoState = await readInfoPage()
      return infoState.sections.includes('设备识别') && infoState.sections.includes('连接信息')
    })
    const infoOk =
      moreParamsClicked &&
      infoState.sections.includes('设备识别') &&
      infoState.sections.includes('连接信息') &&
      ['型号 ID', '品牌', '连接方式', '原厂 Hub', '上次发现'].every((label) => infoState.text.includes(label)) &&
      !infoState.sections.includes('设备功能')
    const backFromInfo = await clickButton('返回')
    await waitFor(async () => {
      detailEntries = await readEntries()
      return expectEntries.every((label) => detailEntries.some((entry) => entry.includes(label)))
    })

    // 点击「回报率」入口 → 独立回报率页（保持同一设备上下文）
    const rateEntryClicked = await exec<boolean>(
      `(() => {
        const entry = Array.from(document.querySelectorAll('[data-testid="detail-feature-entry"]')).find((el) => (el.textContent || '').includes('回报率'))
        if (!entry) return false
        entry.click()
        return true
      })()`,
    )
    const readRate = () => exec<{
      hasSection: boolean
      hasRate: boolean
      statusText: string
      rateText: string
      buttons: Array<{ label: string; disabled: boolean; pressed: boolean }>
      sectionText: string
    }>(`(() => {
      const findCard = (title) => {
        const heading = Array.from(document.querySelectorAll('h3')).find((el) => (el.textContent || '').trim() === title)
        return heading ? heading.parentElement?.parentElement?.parentElement ?? null : null
      }
      const card = findCard('回报率')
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
        statusText: status ? (status.textContent || '').trim() : '',
        rateText,
        buttons,
        sectionText: card ? (card.textContent || '').slice(0, 400) : '',
      }
    })()`)
    let rateState = await readRate()
    await waitFor(async () => {
      rateState = await readRate()
      return rateState.hasSection && (rateState.statusText === '读取成功' || rateState.statusText === '未连接')
    })
    const hasFourRates = ['1000 Hz', '2000 Hz', '4000 Hz', '8000 Hz'].every((label) =>
      rateState.buttons.some((b) => b.label === label),
    )
    const rateOk =
      rateEntryClicked &&
      rateState.hasSection &&
      rateState.hasRate &&
      hasFourRates &&
      rateState.statusText.includes('读取成功') &&
      rateState.buttons.some((b) => b.pressed)

    // 返回设备详情 → 点击「灯光（原始值）」入口 → 独立灯光页（只读）
    const backFromRate = await clickButton('返回')
    await waitFor(async () => {
      detailEntries = await readEntries()
      return detailEntries.some((entry) => entry.includes('灯光（原始值）'))
    })
    const lightEntryClicked = await exec<boolean>(
      `(() => {
        const entry = Array.from(document.querySelectorAll('[data-testid="detail-feature-entry"]')).find((el) => (el.textContent || '').includes('灯光（原始值）'))
        if (!entry) return false
        entry.click()
        return true
      })()`,
    )
    const readLighting = () => exec<{
      hasLighting: boolean
      lightingText: string
    }>(`(() => {
      const heading = Array.from(document.querySelectorAll('h3')).find((el) => (el.textContent || '').trim() === '灯光（原始值）')
      const card = heading ? heading.parentElement?.parentElement?.parentElement ?? null : null
      return {
        hasLighting: !!card,
        lightingText: card ? (card.textContent || '').slice(0, 400) : '',
      }
    })()`)
    let lightState = await readLighting()
    await waitFor(async () => {
      lightState = await readLighting()
      return lightState.hasLighting && lightState.lightingText.includes('读取成功')
    })
    const lightingOk =
      backFromRate &&
      lightEntryClicked &&
      lightState.hasLighting &&
      lightState.lightingText.includes('读取成功') &&
      lightState.lightingText.includes('模式（原始值）') &&
      lightState.lightingText.includes('127') &&
      lightState.lightingText.includes('255, 0, 0') &&
      lightState.lightingText.includes('亮度（原始值）') &&
      lightState.lightingText.includes('只读')

    // 4) 鼠标设备（功能入口少：配置中心/设备信息）：左右卡片仍等宽等高，入口居中 + 底部说明
    const mouseKey = 'atk-hub:atk.mouse-liekong-z1'
    const mouseConnected = items.some((item) => item.modelId === 'atk.mouse-liekong-z1' && item.connection === 'connected')
    let mouseLayout: {
      h3: string[]
      entries: string[]
      footer: string
      columns: { left: { w: number; h: number } | null; right: { w: number; h: number } | null }
    } | null = null
    let mouseLayoutOk = true
    if (mouseConnected) {
      await window.loadFile(join(__dirname, '../renderer/index.html'), {
        query: { route: 'device', device: mouseKey, theme: 'dark' },
      })
      await pause(700)
      const readMouseLayout = () =>
        exec<{
          h3: string[]
          entries: string[]
          footer: string
          columns: { left: { w: number; h: number } | null; right: { w: number; h: number } | null }
        }>(`(() => {
          const h3s = Array.from(document.querySelectorAll('h3'))
          const cardOf = (h3) => (h3 ? h3.parentElement?.parentElement?.parentElement ?? null : null)
          const rect = (el) => {
            if (!el) return null
            const r = el.getBoundingClientRect()
            return { w: Math.round(r.width), h: Math.round(r.height) }
          }
          const entries = Array.from(document.querySelectorAll('[data-testid="detail-feature-entry"]'))
          const footer = document.querySelector('[data-testid="detail-verified-only-note"]')
          return {
            h3: h3s.map((el) => (el.textContent || '').trim()),
            entries: entries.map((el) => (el.textContent || '').trim()),
            footer: footer ? (footer.textContent || '').trim() : '',
            columns: {
              left: rect(cardOf(h3s[0])),
              right: rect(cardOf(h3s.find((el) => (el.textContent || '').trim() === '设备功能'))),
            },
          }
        })()`)
      let m = await readMouseLayout()
      await waitFor(async () => {
        m = await readMouseLayout()
        return m.h3.includes('ATK Mouse 8K Dongle') && m.h3.includes('设备功能') && m.entries.length >= 2 && m.footer.length > 0
      })
      mouseLayout = m
      mouseLayoutOk =
        m.h3.length === 2 &&
        m.h3.includes('设备功能') &&
        m.columns.left !== null &&
        m.columns.right !== null &&
        Math.abs(m.columns.left.w - m.columns.right.w) <= 1 &&
        Math.abs(m.columns.left.h - m.columns.right.h) <= 1 &&
        m.entries.some((entry) => entry.includes('配置中心')) &&
        m.entries.some((entry) => entry.includes('设备信息')) &&
        m.footer.includes('仅显示当前设备已验证可用的功能') &&
        !m.h3.includes('设备信息')
    }

    const ok =
      connected && opened && entriesOk && layoutOk && infoOk && backFromInfo && rateOk && lightingOk && mouseLayoutOk
    process.stdout.write(
      `KEYBOARD_UI_SMOKE=${JSON.stringify({
        ok,
        flags: {
          connected,
          opened,
          entriesOk,
          layoutOk,
          equalSizeOk,
          infoOk,
          backFromInfo,
          rateOk,
          lightingOk,
          mouseLayoutOk,
        },
        detailEntries: overviewEntries,
        layout: { h3: layout.h3, overviewText: layout.overviewText, moreParams: layout.moreParams, columns: layout.columns },
        infoPage: { title: infoState.title, sections: infoState.sections, text: infoState.text },
        mouseLayout,
        rateState,
        lightState,
      }, null, 2)}\n`,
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
    ['adapterLab', '适配器测试台'],
    ['device', '设备详情'],
    ['deviceInfo', '设备信息'],
    ['keymap', '键盘改键'],
    ['magnetic', '磁轴设置'],
    ['rate', '回报率'],
    ['lighting', '灯光（原始值）'],
    ['library', '设备库'],
    ['hub', '原厂 Hub'],
    ['settings', '外观'],
    ['diagnostics', '设备扫描'],
    ['profiles', '配置中心'],
    // 演示页默认不出现：正式构建未开启演示模式时访问演示路由回到设备首页
    ['mouse', '我的设备'],
    ['keyboard', '我的设备'],
  ]
  const results: Array<{ route: string; ok: boolean; text: string; error?: string }> = []
  let demoModeResults = { mouse: false, keyboard: false }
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
    // 演示模式：正式构建默认隐藏；用户主动开启后演示页出现（可关闭恢复）
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route: 'devices', theme: 'dark' } })
    await pause(700)
    await window.webContents.executeJavaScript("window.localStorage.setItem('kmhub.demo-mode', '1')", true)
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route: 'mouse', theme: 'dark' } })
    await pause(1000)
    const demoMouseText = String(await window.webContents.executeJavaScript('document.body.innerText', true))
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route: 'keyboard', theme: 'dark' } })
    await pause(1000)
    const demoKeyboardText = String(await window.webContents.executeJavaScript('document.body.innerText', true))
    await window.webContents.executeJavaScript("window.localStorage.removeItem('kmhub.demo-mode')", true)
    demoModeResults = {
      mouse: demoMouseText.includes('鼠标控制'),
      keyboard: demoKeyboardText.includes('磁轴键盘'),
    }
  } catch (error) {
    exitCode = 2
    consoleErrors.push(describeError(error).message)
  } finally {
    runtime.hid.stop()
    if (!window.isDestroyed()) window.destroy()
  }
  const ok =
    results.every((item) => item.ok) &&
    consoleErrors.length === 0 &&
    results.length === expectations.length &&
    demoModeResults.mouse &&
    demoModeResults.keyboard
  process.stdout.write(`UI_ROUTES_SMOKE=${JSON.stringify({ ok, results, demoModeResults, consoleErrors }, null, 2)}\n`)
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

/**
 * 跨品牌适配平台 headless smoke（无窗口、不写真实设备）：
 * 统一服务（真实只读 + 虚拟读写/故障注入/隔离）+ 目录加载 + 签名目录更新状态。
 * 依赖本机 RS7 仅做只读读取；虚拟设备全程内存态，不写入任何真实 userData/证据/配置。
 */
async function runAdapterPlatformSmokeMode(): Promise<void> {
  const providedDir = process.argv.find((item) => item.startsWith('--data-dir='))?.slice('--data-dir='.length)
  const tempRoot = providedDir ?? join(app.getPath('temp'), `kmhub-adapter-platform-smoke-${Date.now()}`)
  mkdirSync(tempRoot, { recursive: true })
  app.setPath('userData', tempRoot)
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const checks: Array<{ id: string; ok: boolean; detail?: string }> = []
  const check = (id: string, ok: boolean, detail?: string): void => {
    checks.push({ id, ok, ...(detail !== undefined ? { detail } : {}) })
  }
  const platform = runtime.adapterPlatform
  try {
    const status = await platform.catalogRelease.status()
    const rawSnapshot = await platform.service.snapshot()
    const snapshotParsed = adapterPlatformSnapshotSchema.safeParse({ ...rawSnapshot, catalogUpdate: status })
    check('snapshot-schema', snapshotParsed.success, `${rawSnapshot.catalog.catalogVersion} models=${rawSnapshot.catalog.modelCount} protocols=${rawSnapshot.catalog.protocolCount} brands=${rawSnapshot.catalog.brandCount} adapters=${rawSnapshot.adapters.length}`)
    check('catalog-counts', rawSnapshot.catalog.modelCount === 7 && rawSnapshot.catalog.protocolCount === 6 && rawSnapshot.catalog.brandCount === 4 && rawSnapshot.catalog.catalogVersion === '1.0.0')
    check('adapters-registered', rawSnapshot.adapters.length === 6 && rawSnapshot.adapters.some((item) => item.adapterId === 'atk.rs7-rgb.keyboard'))

    const realDevices = rawSnapshot.devices.filter((item) => item.source === 'real')
    const rs7 = realDevices.find((item) => item.deviceKey === 'hid:373b:1044:atk-rs7-rgb')
    const z1 = realDevices.find((item) => item.deviceKey === 'hid:373b:101b:atk-mouse-8k-dongle')
    check('real-rs7-listed', !!rs7 && rs7.adapterId === 'atk.rs7-rgb.keyboard' && rs7.protocolFamily === 'atk.rs7-hid' && rs7.verificationLevel === 'L3', rs7 ? `${rs7.displayName} caps=${rs7.capabilities.length}` : 'not-connected')
    check('real-mouse-listed', !!z1 && z1.adapterId === 'atk.compx.mouse-8k-dongle' && z1.verificationLevel === 'L2', z1 ? `${z1.displayName} caps=${z1.capabilities.length}` : 'not-connected')
    if (rs7) {
      const read = await platform.service.read({ deviceKey: rs7.deviceKey, capabilityId: 'keyboard.polling_rate' })
      const schemaOk = adapterCapabilityReadResultSchema.safeParse(read).success
      check('real-rs7-rate-read', read.ok && typeof read.value === 'number' && read.source === 'real' && read.simulated === false && schemaOk, `value=${String(read.value)} Hz`)
      const gated = await platform.service.write({ deviceKey: rs7.deviceKey, capabilityId: 'keyboard.keymap', value: 1 })
      const parsedGated = adapterCapabilityWriteResultSchema.safeParse(gated).success
      check('real-rs7-structured-write-gated', gated.status === 'rejected' && gated.errorCode === 'UNSUPPORTED_CAPABILITY' && parsedGated)
      const socd = await platform.service.read({ deviceKey: rs7.deviceKey, capabilityId: 'keyboard.socd' })
      check('real-rs7-readonly-not-exposed', socd.ok === false && socd.errorCode === 'UNSUPPORTED_CAPABILITY')
    }
    if (z1) {
      const w = await platform.service.write({ deviceKey: z1.deviceKey, capabilityId: 'mouse.polling_rate', value: 1000 })
      check('real-mouse-unverified-write-gated', w.status === 'rejected' && w.errorCode === 'DEVICE_NOT_VERIFIED', w.errorCode)
    }
    check('catalog-update-untouched', status.state === 'not-configured' && status.signature === 'not-checked', status.state)

    // 虚拟设备：添加 → 读取 → 模拟写入 → 回读验证
    applyVirtualAction(platform.virtual, { action: 'add', profileId: 'virtual.magnetic-75' })
    const view = (await platform.service.snapshot()).virtual.devices[0]
    const virtualKey = view?.deviceKey ?? ''
    check('virtual-magnetic-added', !!view && view.profileId === 'virtual.magnetic-75' && view.connected, virtualKey)
    const vRead = await platform.service.read({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation' })
    check('virtual-read', vRead.ok && vRead.value === 1.5 && vRead.source === 'virtual' && vRead.simulated === true && vRead.level === 'L2')
    const vWrite = await platform.service.write({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation', value: 2 })
    const vWriteSchema = adapterCapabilityWriteResultSchema.safeParse(vWrite).success
    check('virtual-write-simulated', vWrite.ok && vWrite.status === 'verified' && vWrite.readbackValue === 2 && vWrite.simulated === true && vWrite.message.includes('不代表真机验证') && vWriteSchema)
    const vOut = await platform.service.write({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation', value: 9 })
    check('virtual-write-range-gate', vOut.status === 'rejected' && vOut.errorCode === 'WRITE_REJECTED')
    const vReadOnly = await platform.service.write({ deviceKey: virtualKey, capabilityId: 'keyboard.socd', value: true })
    check('virtual-readonly-gate', vReadOnly.status === 'rejected' && vReadOnly.errorCode === 'UNSUPPORTED_CAPABILITY')

    // 故障注入：写被忽略 → 回读不一致并恢复原值（一次性 → 第二次成功）
    applyVirtualAction(platform.virtual, { action: 'set-fault', deviceKey: virtualKey, kind: 'write-ignored', capabilityId: 'keyboard.actuation', remaining: 1 })
    const vMismatch = await platform.service.write({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation', value: 2.5 })
    check('virtual-fault-write-ignored', vMismatch.status === 'mismatch' && vMismatch.restored === true && vMismatch.readbackValue === 2 && vMismatch.errorCode === 'READBACK_MISMATCH')
    const vSecond = await platform.service.write({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation', value: 2.5 })
    check('virtual-fault-one-shot', vSecond.ok && vSecond.status === 'verified' && vSecond.readbackValue === 2.5)

    // 故障注入：读超时 / 写被拒 / 设备断开
    applyVirtualAction(platform.virtual, { action: 'set-fault', deviceKey: virtualKey, kind: 'read-timeout', capabilityId: 'keyboard.actuation', remaining: 1 })
    const vTimeout = await platform.service.read({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation' })
    check('virtual-fault-read-timeout', vTimeout.ok === false && vTimeout.errorCode === 'PROTOCOL_TIMEOUT')
    applyVirtualAction(platform.virtual, { action: 'set-fault', deviceKey: virtualKey, kind: 'write-rejected', capabilityId: 'keyboard.actuation', remaining: 1 })
    const vRejected = await platform.service.write({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation', value: 3 })
    check('virtual-fault-write-rejected', vRejected.status === 'rejected' && vRejected.errorCode === 'WRITE_REJECTED')
    applyVirtualAction(platform.virtual, { action: 'set-fault', deviceKey: virtualKey, kind: 'disconnect', remaining: 1 })
    const vDisc = await platform.service.read({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation' })
    check('virtual-fault-disconnect', vDisc.ok === false && vDisc.errorCode === 'DEVICE_NOT_FOUND')
    applyVirtualAction(platform.virtual, { action: 'set-connected', deviceKey: virtualKey, connected: true })
    const vReconnect = await platform.service.read({ deviceKey: virtualKey, capabilityId: 'keyboard.actuation' })
    check('virtual-reconnect', vReconnect.ok === true && vReconnect.value === 2.5)

    // 隔离：虚拟设备不进入真实 identity/showcase/profiles/目录型号
    const identities = await runtime.identity.map()
    check('virtual-not-in-identity', !identities.some((item) => item.deviceKey.startsWith('virtual:')))
    const shown = await runtime.showcase.list()
    check('virtual-not-in-showcase', !shown.some((item) => (item.deviceKey ?? '').startsWith('virtual:')))
    const profiles = await runtime.profiles.snapshot()
    check('virtual-not-in-profiles', !profiles.devices.some((item) => item.deviceKey.startsWith('virtual:')))
    check('catalog-version-unchanged', rawSnapshot.catalog.catalogVersion === '1.0.0')

    // 日志与重置（dev console 展示的是 provider 日志 snapshot.virtual.logs；service.logsList 为平台内部操作记录）
    const logsBefore = platform.service.logsList()
    const virtualLogsBefore = platform.service.virtualSnapshot().logs
    check('platform-logs', logsBefore.some((entry) => entry.source === 'virtual' && entry.operation === 'write' && entry.ok) && logsBefore.some((entry) => entry.source === 'real' && entry.operation === 'read') && virtualLogsBefore.length > 0, `virtualLogs=${virtualLogsBefore.length}`)
    applyVirtualAction(platform.virtual, { action: 'clear-logs' })
    const virtualLogsAfter = platform.service.virtualSnapshot().logs
    check('platform-logs-cleared', virtualLogsAfter.length === 0, `${virtualLogsAfter.length}`)
    applyVirtualAction(platform.virtual, { action: 'reset' })
    const afterReset = await platform.service.snapshot()
    check('virtual-reset', afterReset.virtual.devices.length === 0)

    // 隔离：虚拟设备不出现在真实持久化（device-presence / profiles）中
    const presencePath = join(tempRoot, 'device-presence.json')
    const profilesPath = join(tempRoot, 'profiles.json')
    const presenceHasVirtual = existsSync(presencePath) && readFileSync(presencePath, 'utf8').includes('virtual:')
    const profilesHasVirtual = existsSync(profilesPath) && readFileSync(profilesPath, 'utf8').includes('virtual:')
    check('no-virtual-in-real-storage', !presenceHasVirtual && !profilesHasVirtual, `presence=${existsSync(presencePath)} profiles=${existsSync(profilesPath)}`)
  } catch (error) {
    checks.push({ id: 'exception', ok: false, detail: JSON.stringify(describeError(error)) })
  }
  const ok = checks.length > 0 && checks.every((item) => item.ok)
  process.stdout.write(`ADAPTER_PLATFORM_SMOKE=${JSON.stringify({ ok, checks, dataDir: tempRoot }, null, 2)}\n`)
  if (!ok) process.exitCode = 1
  runtime.hid.stop()
  app.quit()
}

/**
 * 适配器测试台 UI smoke（真实窗口、临时 userData、无真实设备写入）：
 * 加载 adapterLab 隐藏路由，操作虚拟设备添加/读取/模拟写入/故障注入/日志/重置/目录更新，并检查统一设备列表。
 */
async function runAdapterLabUiSmokeMode(): Promise<void> {
  const providedDir = process.argv.find((item) => item.startsWith('--data-dir='))?.slice('--data-dir='.length)
  const tempRoot = providedDir ?? join(app.getPath('temp'), `kmhub-adapter-lab-smoke-${Date.now()}`)
  mkdirSync(tempRoot, { recursive: true })
  app.setPath('userData', tempRoot)
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, width: 1440, height: 900 })
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const exec = <T,>(script: string): Promise<T> => window.webContents.executeJavaScript(script, true) as Promise<T>
  const checks: Array<{ id: string; ok: boolean; detail?: string }> = []
  const check = (id: string, ok: boolean, detail?: string): void => {
    checks.push({ id, ok, ...(detail !== undefined ? { detail } : {}) })
  }
  const consoleErrors: string[] = []
  window.webContents.on('console-message', (details) => {
    if (details.level === 'error') consoleErrors.push(details.message)
  })
  const waitFor = async (predicate: () => Promise<boolean>, timeoutMs = 12000): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await predicate()) return true
      await pause(200)
    }
    return await predicate()
  }
  const bodyText = (): Promise<string> => exec<string>('document.body.innerText')
  const rowResult = (capId: string): Promise<string> =>
    exec<string>(
      `(() => { const row = document.querySelector('[data-testid="lab-capability-row"][data-capability-id="${capId}"]'); const el = row ? row.querySelector('[data-testid="lab-capability-result"]') : null; return el ? (el.textContent || '').trim() : '' })()`,
    )
  const setTarget = (capId: string, value: string): Promise<boolean> =>
    exec<boolean>(
      `(() => { const row = document.querySelector('[data-testid="lab-capability-row"][data-capability-id="${capId}"]'); const input = row ? row.querySelector('[data-testid="lab-target"]') : null; if (!input) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); return true })()`,
    )
  const clickTid = (tid: string): Promise<boolean> =>
    exec<boolean>(
      `(() => { const el = document.querySelector('[data-testid="${tid}"]'); if (!el) return false; el.click(); return true })()`,
    )
  try {
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route: 'adapterLab', theme: 'dark' } })
    await pause(800)
    const loaded = await waitFor(async () => (await exec<boolean>("!!document.querySelector('[data-testid=\"lab-unified-list\"]')")) || (await bodyText()).includes('load-error'))
    const text = await bodyText()
    check('page-title', text.includes('适配器测试台'), text.slice(0, 60))
    check('unified-list-loaded', loaded && (await exec<boolean>("!!document.querySelector('[data-testid=\"lab-unified-list\"]')")))
    const realRows = await exec<number>("document.querySelectorAll('[data-testid=\"lab-unified-device\"][data-source=\"real\"]').length")
    check('real-device-rows', realRows >= 0, `real=${realRows}`)
    const unifiedText = await exec<string>("(document.querySelector('[data-testid=\"lab-unified-list\"]')?.textContent || '')")
    if (realRows > 0) check('real-device-adapter-info', unifiedText.includes('atk.rs7-rgb.keyboard') || unifiedText.includes('atk.compx.mouse-8k-dongle'), unifiedText.slice(0, 120))
    check('catalog-summary', text.includes('1.0.0') && text.includes('6') && text.includes('7'))

    // 选择虚拟磁轴档案并添加
    check('profile-button', await clickTid('lab-profile-virtual.magnetic-75'))
    await pause(250)
    check('add-virtual', await clickTid('lab-add-virtual'))
    const virtualAppeared = await waitFor(async () => (await exec<number>("document.querySelectorAll('[data-testid=\"lab-virtual-device\"]').length")) >= 1)
    check('virtual-row-added', virtualAppeared)
    check('unified-virtual-row', await exec<boolean>("!!document.querySelector('[data-testid=\"lab-unified-device\"][data-source=\"virtual\"]')"))
    const virtualRowMeta = await exec<{ key: string; profile: string; connected: string } | null>(
      `(() => { const el = document.querySelector('[data-testid="lab-virtual-device"]'); return el ? { key: el.getAttribute('data-device-key') || '', profile: el.getAttribute('data-profile-id') || '', connected: el.getAttribute('data-connected') || '' } : null })()`,
    )
    check('virtual-row-meta', !!virtualRowMeta && virtualRowMeta.profile === 'virtual.magnetic-75' && virtualRowMeta.connected === 'true', JSON.stringify(virtualRowMeta))
    const virtualKey = virtualRowMeta?.key ?? ''
    const capRows = await exec<number>("document.querySelectorAll('[data-testid=\"lab-capability-row\"]').length")
    check('capability-rows', capRows >= 5, `rows=${capRows}`)

    // 读取 actuation
    check('click-read', await exec<boolean>("(() => { const row = document.querySelector('[data-testid=\"lab-capability-row\"][data-capability-id=\"keyboard.actuation\"]'); const b = row ? row.querySelector('[data-testid=\"lab-read\"]') : null; if (!b) return false; b.click(); return true })()"))
    await waitFor(async () => (await rowResult('keyboard.actuation')).length > 0)
    const readText = await rowResult('keyboard.actuation')
    check('read-result', readText.includes('读取成功') && readText.includes('1.5'), readText.slice(0, 80))

    // 写入 2（模拟成功）
    check('set-target-2', await setTarget('keyboard.actuation', '2'))
    await pause(200)
    check('click-write', await exec<boolean>("(() => { const row = document.querySelector('[data-testid=\"lab-capability-row\"][data-capability-id=\"keyboard.actuation\"]'); const b = row ? row.querySelector('[data-testid=\"lab-write\"]') : null; if (!b || b.disabled) return false; b.click(); return true })()"))
    await waitFor(async () => (await rowResult('keyboard.actuation')).includes('写入'))
    const writeText = await rowResult('keyboard.actuation')
    check('write-simulated-result', writeText.includes('模拟写入成功') || writeText.includes('写入成功'), writeText.slice(0, 80))
    const ipcAfterWrite = await exec<{ value?: number | boolean | string; simulated?: boolean }>(
      `window.deviceAPI.adapterPlatform.read({ deviceKey: ${JSON.stringify(virtualKey)}, capabilityId: 'keyboard.actuation' })`,
    )
    check('write-readback-via-ipc', ipcAfterWrite.value === 2 && ipcAfterWrite.simulated === true, JSON.stringify(ipcAfterWrite))

    // 注入 write-ignored（作用于全部能力）→ 写入不一致
    await clickTid('lab-fault-write-ignored')
    await pause(200)
    check('inject-fault', await clickTid('lab-inject-fault'))
    await pause(400)
    check('fault-visible', (await bodyText()).includes('write-ignored'))
    check('set-target-2.5', await setTarget('keyboard.actuation', '2.5'))
    await pause(250)
    check('click-write-again', await exec<boolean>("(() => { const row = document.querySelector('[data-testid=\"lab-capability-row\"][data-capability-id=\"keyboard.actuation\"]'); const b = row ? row.querySelector('[data-testid=\"lab-write\"]') : null; if (!b || b.disabled) return false; b.click(); return true })()"))
    await waitFor(async () => (await rowResult('keyboard.actuation')).includes('回读不一致'))
    const mismatchText = await rowResult('keyboard.actuation')
    check('write-mismatch-result', mismatchText.includes('回读不一致'), mismatchText.slice(0, 80))
    const ipcAfterMismatch = await exec<{ value?: number | boolean | string }>(
      `window.deviceAPI.adapterPlatform.read({ deviceKey: ${JSON.stringify(virtualKey)}, capabilityId: 'keyboard.actuation' })`,
    )
    check('mismatch-restored-value', ipcAfterMismatch.value === 2, JSON.stringify(ipcAfterMismatch))

    // 日志 / 清空 / 重置
    const logRows = await exec<number>("document.querySelectorAll('[data-testid=\"lab-logs\"] [data-testid=\"lab-log-entry\"]').length")
    check('log-entries', logRows > 0, `logs=${logRows}`)
    check('click-clear-logs', await clickTid('lab-clear-logs'))
    const logsCleared = await waitFor(async () => (await exec<number>("document.querySelectorAll('[data-testid=\"lab-logs\"] [data-testid=\"lab-log-entry\"]').length")) === 0)
    check('logs-cleared', logsCleared)
    check('catalog-update-panel', (await bodyText()).includes('状态：'), (await bodyText()).slice(0, 0))
    check('click-reset', await clickTid('lab-reset'))
    const resetDone = await waitFor(async () => (await exec<number>("document.querySelectorAll('[data-testid=\"lab-virtual-device\"]').length")) === 0)
    check('reset-clears-virtual', resetDone)

    // 诊断页入口：适配器测试台卡片可进入
    await window.loadFile(join(__dirname, '../renderer/index.html'), { query: { route: 'diagnostics', theme: 'dark' } })
    await pause(900)
    const diagText = await bodyText()
    check('diagnostics-lab-entry', diagText.includes('适配器测试台') && (await exec<boolean>("!!document.querySelector('[data-testid=\"lab-open\"]')")))
    check('diagnostics-scan-intact', diagText.includes('设备扫描'))

    check('console-errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  } catch (error) {
    checks.push({ id: 'exception', ok: false, detail: JSON.stringify(describeError(error)) })
  }
  const ok = checks.length > 0 && checks.every((item) => item.ok)
  process.stdout.write(`ADAPTER_LAB_UI_SMOKE=${JSON.stringify({ ok, checks, consoleErrors, dataDir: tempRoot }, null, 2)}\n`)
  if (!ok) process.exitCode = 1
  runtime.hid.stop()
  if (!window.isDestroyed()) window.destroy()
  app.quit()
}

/**
 * Hub Research CLI：只抓公开 https 资源做静态分析，不执行远程 JS/WASM、不触设备、不写 userData。
 * 用法：--hub-research --brand=ATK --model="ATK RS7 RGB" --hub-url=https://hub.atk.pro/ [--product-url=...] [--hub-research-out=<dir>]
 */
async function runHubResearchMode(): Promise<void> {
  const productUrl = readArg('product-url')
  const target: HubResearchTarget = {
    brand: readArg('brand') ?? 'ATK',
    modelName: readArg('model') ?? 'ATK RS7 RGB',
    hubUrl: readArg('hub-url') ?? 'https://hub.atk.pro/',
    ...(productUrl ? { productUrl } : {}),
    downloadUrls: [],
  }
  const outDir = readArg('hub-research-out') ?? join(process.cwd(), 'docs', 'hub-research')
  mkdirSync(outDir, { recursive: true })
  const httpFetch = createHttpFetch()
  const allowedHosts = new Set<string>(['raw.githubusercontent.com', 'cdn.jsdelivr.net', 'github.com', 'bpcdn.atkgear.com'])
  for (const url of [target.hubUrl, ...(target.productUrl ? [target.productUrl] : [])]) {
    try {
      allowedHosts.add(new URL(url).hostname.toLowerCase())
    } catch {
      // 非法 URL 由 runHubResearch 校验并抛错
    }
  }
  let fetchCount = 0
  let totalBytes = 0
  try {
    const report = await runHubResearch({
      target,
      fetchImpl: async (url) => {
        fetchCount += 1
        const response = await httpFetch(url, { timeoutMs: 8000, maxBytes: 1_500_000 })
        if (response.ok) {
          const bytes = response.body.byteLength
          totalBytes += bytes
          return {
            ok: true,
            status: response.status,
            ...(response.contentType ? { contentType: response.contentType } : {}),
            body: new TextDecoder().decode(response.body),
          }
        }
        return { ok: false, status: response.status ?? 0, error: response.error }
      },
      allowedHosts: [...allowedHosts],
      maxScripts: 12,
    })
    const slug = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'target'
    const baseName = `hub-research-${slug(target.brand)}-${slug(target.modelName)}-${Date.now()}`
    const jsonPath = join(outDir, `${baseName}.json`)
    const mdPath = join(outDir, `${baseName}.md`)
    writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
    writeFileSync(mdPath, renderHubResearchMarkdown(report), 'utf8')
    process.stdout.write(
      `HUB_RESEARCH=${JSON.stringify(
        {
          ok: true,
          target: { brand: target.brand, model: target.modelName, hubUrl: target.hubUrl },
          grade: report.evidence.grade,
          mechanisms: report.findings.mechanisms,
          filterCount: report.findings.webhidFilters.length,
          modelHintCount: report.findings.modelHints.length,
          paramHintCount: report.findings.paramHints.length,
          endpointCount: report.findings.endpoints.length,
          scriptCount: report.findings.scriptCount,
          wasmCount: report.findings.wasmCount,
          artifactCount: report.artifacts.length,
          fetchCount,
          totalBytes,
          unknowns: report.evidence.unknowns,
          outJson: jsonPath,
          outMd: mdPath,
        },
        null,
        2,
      )}\n`,
    )
  } catch (error) {
    process.stdout.write(`HUB_RESEARCH_ERROR=${JSON.stringify(describeError(error), null, 2)}\n`)
    process.exitCode = 2
  }
  app.quit()
}

async function runCaptureMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  await runtime.hid.scanNow()
  await runtime.showcase.list().catch(() => undefined)
  // 可选：截图前添加虚拟设备（仅内存态，用于测试台/统一设备列表截图证据）
  for (const profileId of (readArg('virtual-profile') ?? '').split(',').filter(Boolean)) {
    try {
      applyVirtualAction(runtime.adapterPlatform.virtual, { action: 'add', profileId })
    } catch (error) {
      process.stdout.write(`CAPTURE_VIRTUAL_ERROR=${JSON.stringify(describeError(error))}\n`)
    }
  }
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
  // 设备功能页需明确当前设备（首项默认可能为鼠标）；截图时按 RS7 展示键盘功能页；可用 --device=<showcaseKey> 覆盖
  const deviceBoundPages = new Set(['device', 'deviceInfo', 'keymap', 'magnetic', 'rate', 'lighting'])
  const rs7ShowcaseKey = readArg('device') ?? 'atk-hub:atk.aero-rs7-rgb'
  const pages = [
    'dashboard',
    'adapterLab',
    'device',
    'deviceInfo',
    'keymap',
    'magnetic',
    'rate',
    'lighting',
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
          query: {
            capture: '1',
            theme,
            route: page,
            size: `${size.width}x${size.height}`,
            ...(deviceBoundPages.has(page) ? { device: rs7ShowcaseKey } : {}),
          },
        })
        // 等待资源/能力探测完成（HID 只读读取与官方资源缓存为异步）
        await new Promise((resolve) => setTimeout(resolve, 4000))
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

/* ---------------- 键盘 E4：app 层写入验证 CLI（--keymap-e4 / --magnetic-e4；仅 --confirm-write 才写设备） ---------------- */

const E4_KEYMAP_DEVICE_KEY = 'hid:373b:1044:atk-rs7-rgb'
const E4_KEYCODE_F11 = { keyClass: 0, keyId: 0x44 } as const
const E4_KEYCODE_F12 = { keyClass: 0, keyId: 0x45 } as const

interface E4KeyValue { keyClass: number; keyId: number }
interface E4KeyDiff { row: number; col: number; initial: E4KeyValue; current: E4KeyValue }
interface E4Step { step: string; ok: boolean; [key: string]: unknown }

type E4KeyLike = { row: number; col: number; keyClass: number; keyId: number }

function e4KeyAt(keys: readonly E4KeyLike[] | undefined, row: number, col: number): E4KeyValue | null {
  const hit = (keys ?? []).find((key) => key.row === row && key.col === col)
  return hit ? { keyClass: hit.keyClass, keyId: hit.keyId } : null
}

function e4KeyDiff(initialKeys: readonly E4KeyLike[], currentKeys: readonly E4KeyLike[]): E4KeyDiff[] {
  const diffs: E4KeyDiff[] = []
  const current = new Map<string, E4KeyLike>()
  for (const key of currentKeys) current.set(String(key.row) + ':' + String(key.col), key)
  for (const key of initialKeys) {
    const other = current.get(String(key.row) + ':' + String(key.col))
    if (!other || other.keyClass !== key.keyClass || other.keyId !== key.keyId) {
      diffs.push({
        row: key.row,
        col: key.col,
        initial: { keyClass: key.keyClass, keyId: key.keyId },
        current: other ? { keyClass: other.keyClass, keyId: other.keyId } : { keyClass: -1, keyId: -1 },
      })
    }
  }
  return diffs
}

function e4ErrorOf(error: unknown): { message: string; code?: string } {
  return {
    message: error instanceof Error ? error.message : String(error),
    ...(error !== null && typeof error === 'object' && 'code' in error
      ? (() => {
          const raw = (error as { code?: unknown }).code
          return typeof raw === 'string' || typeof raw === 'number' ? { code: String(raw) } : {}
        })()
      : {}),
  }
}

/** 用初始快照把层 0 逐键写回（仅写差异键；失败时返回仍未恢复的差异）。 */
async function e4RestoreLayer0(
  keyboard: KeyboardControlService,
  deviceKey: string,
  initialKeys: readonly E4KeyLike[],
  record: (step: string, ok: boolean, detail: Record<string, unknown>) => void,
  fallbackDiffs: E4KeyDiff[],
): Promise<{ restored: boolean; remaining: E4KeyDiff[] }> {
  try {
    const current = await keyboard.readKeymap(deviceKey, 0)
    let diffs = e4KeyDiff(initialKeys, current.keys)
    for (const diff of diffs) {
      try {
        const res: KeyboardKeymapChangeResult = await keyboard.changeKeymap({
          deviceKey,
          layer: 0,
          operation: 'set',
          target: { row: diff.row, col: diff.col },
          action: { keyClass: diff.initial.keyClass, keyId: diff.initial.keyId },
        })
        record('restore-set', res.ok && res.status === 'verified', {
          cell: { row: diff.row, col: diff.col },
          target: diff.initial,
          status: res.status,
          code: res.code ?? null,
          message: res.message,
          restored: res.restored ?? null,
        })
      } catch (error) {
        record('restore-set', false, { cell: { row: diff.row, col: diff.col }, ...e4ErrorOf(error) })
      }
    }
    const after = await keyboard.readKeymap(deviceKey, 0)
    diffs = e4KeyDiff(initialKeys, after.keys)
    return { restored: diffs.length === 0, remaining: diffs }
  } catch (error) {
    record('restore-layer0', false, e4ErrorOf(error))
    return { restored: false, remaining: fallbackDiffs }
  }
}

/**
 * app 层改键 E4（RS7，仅层 0、仅 F12/F11；其余键只允许被恢复回初始值）：
 * 快照层 0 → set F12→F11(0x44) → 回读 → reset-key F12（默认 0x45）→ 回读 →
 * saveKeymapSet('e4-test') → 改 F12→0x44 → applyKeymapSet（应写回保存快照 0x45）→ 回读 →
 * 删除 e4-test → 最终整层与初始快照 diff=[]；任一步失败/有残留差异 → 以初始快照逐键恢复并回读确认。
 * 无 --confirm-write 时只读快照（不发送任何 SET）。
 */
async function runKeymapE4Mode(): Promise<void> {
  const startedAt = Date.now()
  const outDir = join(app.getAppPath(), '..', 'tools', 'atk-verify', 'out')
  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const runtime = createRuntime()
  const keyboard = runtime.keyboard
  const deviceKey = E4_KEYMAP_DEVICE_KEY
  const steps: E4Step[] = []
  const record = (step: string, ok: boolean, detail: Record<string, unknown>): void => {
    steps.push({ step, ok, ...detail })
  }
  const writeMode = isConfirmWrite
  let failed = false
  let initial: KeyboardKeymap | null = null
  let initialF11: E4KeyValue | null = null
  let initialF12: E4KeyValue | null = null
  let initialFile: string | null = null
  let e4SetId: string | null = null
  let finalDiff: E4KeyDiff[] = []
  let restored: boolean | null = null
  let exitCode = 1

  const runStep = async (step: string, fn: () => Promise<{ ok: boolean; detail: Record<string, unknown> }>): Promise<boolean> => {
    if (failed) return false
    try {
      const outcome = await fn()
      record(step, outcome.ok, outcome.detail)
      if (!outcome.ok) failed = true
      return outcome.ok
    } catch (error) {
      record(step, false, e4ErrorOf(error))
      failed = true
      return false
    }
  }

  // 1) 只读：层 0 快照（不写设备；任何模式都先做）
  try {
    initial = await keyboard.readKeymap(deviceKey, 0)
    initialF11 = e4KeyAt(initial.keys, 0, 13)
    initialF12 = e4KeyAt(initial.keys, 0, 14)
    initialFile = join(outDir, 'keymap-e4-before-' + stamp + '.json')
    writeFileSync(initialFile, JSON.stringify({ capturedAt: new Date().toISOString(), deviceKey, layer: 0, layerCount: initial.layerCount, keys: initial.keys }, null, 2), 'utf8')
    record('snapshot-layer0', true, { layerCount: initial.layerCount, keyCount: initial.keys.length, f11: initialF11, f12: initialF12, file: initialFile })
    if (initialF12 === null || initialF11 === null) {
      record('snapshot-keys', false, { message: '初始快照缺少 F11/F12 键位；中止 E4（不写设备）' })
      failed = true
    }
  } catch (error) {
    record('snapshot-layer0', false, e4ErrorOf(error))
    failed = true
  }

  if (!writeMode) {
    // 只读干跑：不发送任何 SET
    const dryRun = {
      ok: !failed,
      dryRun: true,
      deviceKey,
      layer: 0,
      deviceF11: initialF11,
      deviceF12: initialF12,
      steps,
      finalDiff: [],
      elapsedMs: Date.now() - startedAt,
      message: '未传 --confirm-write：仅只读快照，未发送任何写入；加 --confirm-write 执行 app 层 E4 写入验证',
    }
    process.stdout.write('KEYMAP_E4_RESULT=' + JSON.stringify(dryRun) + '\n')
    runtime.hid.stop()
    app.exit(failed ? 2 : 0)
    return
  }

  if (initial && initialF11 && initialF12 && !failed) {
    // 2) set F12 → F11 键码 0x44（F11 原始键码不变）
    await runStep('set-f12-to-f11', async () => {
      const res = await keyboard.changeKeymap({ deviceKey, layer: 0, operation: 'set', target: { row: 0, col: 14 }, action: { ...E4_KEYCODE_F11 } })
      const rbF12 = e4KeyAt(res.readback?.[0]?.keys, 0, 14)
      const rbF11 = e4KeyAt(res.readback?.[0]?.keys, 0, 13)
      const ok = res.ok && res.status === 'verified' && rbF12 !== null && rbF12.keyClass === 0 && rbF12.keyId === 0x44 && rbF11 !== null && rbF11.keyClass === initialF11.keyClass && rbF11.keyId === initialF11.keyId
      return {
        ok,
        detail: {
          status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null,
          before: { f11: e4KeyAt(res.before?.[0]?.keys, 0, 13), f12: e4KeyAt(res.before?.[0]?.keys, 0, 14) },
          readback: { f11: rbF11, f12: rbF12 },
          expect: { f12: E4_KEYCODE_F11 },
        },
      }
    })
    // 3) reset-key F12 → 内置默认 0x45（F12）；F11 仍应为初始值
    await runStep('reset-key-f12', async () => {
      const res = await keyboard.changeKeymap({ deviceKey, layer: 0, operation: 'reset-key', target: { row: 0, col: 14 } })
      const rbF12 = e4KeyAt(res.readback?.[0]?.keys, 0, 14)
      const rbF11 = e4KeyAt(res.readback?.[0]?.keys, 0, 13)
      const ok = res.ok && res.status === 'verified' && rbF12 !== null && rbF12.keyClass === 0 && rbF12.keyId === E4_KEYCODE_F12.keyId && rbF11 !== null && rbF11.keyId === initialF11.keyId
      return {
        ok,
        detail: {
          status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null,
          before: { f11: e4KeyAt(res.before?.[0]?.keys, 0, 13), f12: e4KeyAt(res.before?.[0]?.keys, 0, 14) },
          readback: { f11: rbF11, f12: rbF12 },
          expect: { f12: E4_KEYCODE_F12 },
        },
      }
    })
    // 4) 保存当前层快照为按键配置 e4-test（先清理同名旧 set，保证可重复运行）
    if (!failed) {
      try {
        const listBefore = await keyboard.listKeymapSets(deviceKey)
        const stale = listBefore.sets.find((item) => item.name === 'e4-test')
        if (stale) {
          const del = await keyboard.deleteKeymapSet({ deviceKey, setId: stale.id })
          record('cleanup-stale-set', del.ok, { setId: stale.id, message: del.message, activeSetId: del.sets.activeSetId })
        }
      } catch (error) {
        record('cleanup-stale-set', false, e4ErrorOf(error))
      }
    }
    await runStep('save-set-e4-test', async () => {
      const saved = await keyboard.saveKeymapSet({ deviceKey, name: 'e4-test', layer: 0 })
      e4SetId = saved.set?.id ?? null
      return {
        ok: saved.ok && e4SetId !== null,
        detail: { status: saved.ok ? 'saved' : 'failed', code: saved.code ?? null, message: saved.message, setId: e4SetId, activeSetId: saved.sets.activeSetId, set: saved.set ?? null },
      }
    })
    // 5) 保存后再改 F12 → 0x44（制造与已保存快照的差异，供 applyKeymapSet 写回验证）
    await runStep('change-after-save', async () => {
      const res = await keyboard.changeKeymap({ deviceKey, layer: 0, operation: 'set', target: { row: 0, col: 14 }, action: { ...E4_KEYCODE_F11 } })
      const rbF12 = e4KeyAt(res.readback?.[0]?.keys, 0, 14)
      const ok = res.ok && res.status === 'verified' && rbF12 !== null && rbF12.keyClass === 0 && rbF12.keyId === 0x44
      return { ok, detail: { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null, readback: { f12: rbF12 }, expect: { f12: E4_KEYCODE_F11 } } }
    })
    // 6) applyKeymapSet(e4-test)：应把保存时的快照（F12=0x45）写回设备并回读一致
    await runStep('apply-set-e4-test', async () => {
      if (!e4SetId) return { ok: false, detail: { message: '缺少 e4-test setId（保存步骤失败）' } }
      const res = await keyboard.applyKeymapSet({ deviceKey, setId: e4SetId })
      const rbF12 = e4KeyAt(res.readback?.[0]?.keys, 0, 14)
      const ok = res.ok && res.status === 'verified' && rbF12 !== null && rbF12.keyClass === 0 && rbF12.keyId === E4_KEYCODE_F12.keyId
      return { ok, detail: { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null, readback: { f12: rbF12 }, activeSetId: res.sets.activeSetId, expect: { f12: E4_KEYCODE_F12 } } }
    })
  }

  // 7) 清理 e4-test（无论前面成败；删除会清 activeSetId）
  if (e4SetId !== null) {
    try {
      const del = await keyboard.deleteKeymapSet({ deviceKey, setId: e4SetId })
      record('cleanup-e4-set', del.ok, { setId: e4SetId, message: del.message, activeSetId: del.sets.activeSetId })
    } catch (error) {
      record('cleanup-e4-set', false, { setId: e4SetId, ...e4ErrorOf(error) })
    }
  }

  // 8) 最终整层回读 + 与初始快照比较；失败/有差异 → 逐键恢复并回读确认
  if (initial) {
    try {
      const finalRead = await keyboard.readKeymap(deviceKey, 0)
      finalDiff = e4KeyDiff(initial.keys, finalRead.keys)
      record('final-layer-identical', finalDiff.length === 0, { diffCount: finalDiff.length, diff: finalDiff, readAt: finalRead.readAt })
    } catch (error) {
      record('final-layer-read', false, e4ErrorOf(error))
      failed = true
    }
    if (failed || finalDiff.length > 0) {
      const rec = await e4RestoreLayer0(keyboard, deviceKey, initial.keys, record, finalDiff)
      restored = rec.restored
      finalDiff = rec.remaining
      record('restore-confirmed', rec.restored, { remainingDiffCount: rec.remaining.length, remainingDiff: rec.remaining })
    }
  }

  exitCode = !failed && initial !== null && finalDiff.length === 0 ? 0 : 1
  const result = {
    ok: exitCode === 0,
    dryRun: false,
    deviceKey,
    layer: 0,
    initial: { f11: initialF11, f12: initialF12 },
    steps,
    finalDiff,
    restored,
    initialFile,
    elapsedMs: Date.now() - startedAt,
    at: new Date().toISOString(),
  }
  const resultFile = join(outDir, 'keymap-e4-result-' + stamp + '.json')
  writeFileSync(resultFile, JSON.stringify(result, null, 2), 'utf8')
  process.stdout.write('KEYMAP_E4_RESULT=' + JSON.stringify(result) + '\n')
  process.stdout.write('KEYMAP_E4_FILE=' + resultFile + '\n')
  runtime.hid.stop()
  app.exit(exitCode)
}

interface MagnetKeyValue { point: number; pressRt: number; releaseRt: number; rtOn: boolean }
interface MagnetDiffItem { kind: 'travel' | 'rt' | 'deadband'; row?: number; col?: number; initial: unknown; current: unknown }

function magnetNumEq(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-9
}

/** 磁轴全量差异：96 键的 travel/RT + 全局 deadband（高级动作槽不写、不比较）。 */
function magneticDiff(initial: KeyboardMagneticState, final: KeyboardMagneticState): MagnetDiffItem[] {
  const diffs: MagnetDiffItem[] = []
  const map = new Map<string, MagnetKeyValue>()
  for (const key of final.keys) map.set(String(key.row) + ':' + String(key.col), { point: key.point, pressRt: key.pressRt, releaseRt: key.releaseRt, rtOn: key.rtOn })
  for (const key of initial.keys) {
    const other = map.get(String(key.row) + ':' + String(key.col))
    if (!other) {
      diffs.push({ kind: 'travel', row: key.row, col: key.col, initial: key.point, current: null })
      continue
    }
    if (!magnetNumEq(other.point, key.point)) diffs.push({ kind: 'travel', row: key.row, col: key.col, initial: key.point, current: other.point })
    if (!magnetNumEq(other.pressRt, key.pressRt) || !magnetNumEq(other.releaseRt, key.releaseRt) || other.rtOn !== key.rtOn) {
      diffs.push({ kind: 'rt', row: key.row, col: key.col, initial: { on: key.rtOn, press: key.pressRt, release: key.releaseRt }, current: { on: other.rtOn, press: other.pressRt, release: other.releaseRt } })
    }
  }
  if (!magnetNumEq(initial.deadband.top, final.deadband.top) || !magnetNumEq(initial.deadband.bottom, final.deadband.bottom)) {
    diffs.push({ kind: 'deadband', initial: initial.deadband, current: final.deadband })
  }
  return diffs
}

/** 失败/残留差异时：仅用初始快照把 F12 的 travel/RT 与 deadband 写回，再只读核对（不触碰其它键）。 */
async function restoreMagneticInitial(
  keyboard: KeyboardControlService,
  deviceKey: string,
  initial: KeyboardMagneticState,
  record: (step: string, ok: boolean, detail: Record<string, unknown>) => void,
  fallbackDiffs: MagnetDiffItem[],
): Promise<{ restored: boolean; remaining: MagnetDiffItem[] }> {
  try {
    const f12 = initial.keys.find((key) => key.row === 0 && key.col === 14)
    if (f12) {
      try {
        const res = await keyboard.changeMagnetic({ deviceKey, operation: 'travel-key', target: { row: 0, col: 14 }, travel: f12.point })
        record('restore-travel-key', res.ok && res.status === 'verified', { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null })
      } catch (error) { record('restore-travel-key', false, e4ErrorOf(error)) }
      try {
        const res = await keyboard.changeMagnetic({ deviceKey, operation: 'rt-key', target: { row: 0, col: 14 }, rt: { on: f12.rtOn, press: f12.pressRt, release: f12.releaseRt } })
        record('restore-rt-key', res.ok && res.status === 'verified', { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null })
      } catch (error) { record('restore-rt-key', false, e4ErrorOf(error)) }
    }
    try {
      const res = await keyboard.changeMagnetic({ deviceKey, operation: 'deadband', deadband: { top: initial.deadband.top, bottom: initial.deadband.bottom } })
      record('restore-deadband', res.ok && res.status === 'verified', { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null })
    } catch (error) { record('restore-deadband', false, e4ErrorOf(error)) }
    const after = await keyboard.readMagnetic(deviceKey)
    const diffs = magneticDiff(initial, after)
    return { restored: diffs.length === 0, remaining: diffs }
  } catch (error) {
    record('restore-magnetic', false, e4ErrorOf(error))
    return { restored: false, remaining: fallbackDiffs }
  }
}

/**
 * app 层磁轴 E4（RS7；只改 F12 与全局 deadband）：
 * 快照全量（travel/RT/deadband）→ travel F12 → 2.00mm（raw 200）→ 回读 → 恢复初始值 → 回读 →
 * RT F12 → 0.60/0.60（raw 60/60）→ 回读 → 恢复初始值 → 回读 → deadband → 0.20/0.20（raw 20/20）→ 回读 → 恢复初始值 → 回读 →
 * 最终全量 diff=[]；任一步失败/有差异 → 以初始快照（=首次读取保存的基线）写回 F12 travel/RT + deadband 并回读确认。
 * 无 --confirm-write 时只读全量快照（不发送任何 SET）。
 */
async function runMagneticE4Mode(): Promise<void> {
  const startedAt = Date.now()
  const outDir = join(app.getAppPath(), '..', 'tools', 'atk-verify', 'out')
  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const runtime = createRuntime()
  const keyboard = runtime.keyboard
  const deviceKey = E4_KEYMAP_DEVICE_KEY
  const target = { row: 0, col: 14 }
  const steps: E4Step[] = []
  const record = (step: string, ok: boolean, detail: Record<string, unknown>): void => {
    steps.push({ step, ok, ...detail })
  }
  const writeMode = isConfirmWrite
  let failed = false
  let initial: KeyboardMagneticState | null = null
  let initialF12: MagnetKeyValue | null = null
  let initialDeadband: { top: number; bottom: number } | null = null
  let initialFile: string | null = null
  let finalDiff: MagnetDiffItem[] = []
  let restored: boolean | null = null
  let exitCode = 1
  const runStep = async (step: string, fn: () => Promise<{ ok: boolean; detail: Record<string, unknown> }>): Promise<boolean> => {
    if (failed) return false
    try {
      const outcome = await fn()
      record(step, outcome.ok, outcome.detail)
      if (!outcome.ok) failed = true
      return outcome.ok
    } catch (error) {
      record(step, false, e4ErrorOf(error))
      failed = true
      return false
    }
  }

  // 1) 只读全量快照（不写设备）
  try {
    initial = await keyboard.readMagnetic(deviceKey)
    const f12 = initial.keys.find((key) => key.row === 0 && key.col === 14) ?? null
    if (!f12) throw new Error('初始磁轴快照缺少 F12 键位')
    initialF12 = { point: f12.point, pressRt: f12.pressRt, releaseRt: f12.releaseRt, rtOn: f12.rtOn }
    initialDeadband = { top: initial.deadband.top, bottom: initial.deadband.bottom }
    initialFile = join(outDir, 'magnetic-e4-before-' + stamp + '.json')
    writeFileSync(initialFile, JSON.stringify({ capturedAt: new Date().toISOString(), deviceKey, f12: initialF12, deadband: initialDeadband, baseline: initial.baseline ?? null, ranges: initial.ranges, keys: initial.keys }, null, 2), 'utf8')
    record('snapshot-magnetic', true, { f12: initialF12, deadband: initialDeadband, baselinePresent: initial.baseline !== undefined, ranges: initial.ranges, keyCount: initial.keys.length, advancedSlots: initial.advancedSlots.length, file: initialFile })
  } catch (error) {
    record('snapshot-magnetic', false, e4ErrorOf(error))
    failed = true
  }

  if (!writeMode || failed || !initial || !initialF12 || !initialDeadband) {
    const dryRun = {
      ok: !failed,
      dryRun: !writeMode,
      deviceKey,
      f12: initialF12,
      deadband: initialDeadband,
      steps,
      finalDiff: [],
      elapsedMs: Date.now() - startedAt,
      message: writeMode ? '磁轴快照失败，未发送任何写入' : '未传 --confirm-write：仅只读快照，未发送任何写入；加 --confirm-write 执行磁轴 E4 写入验证',
    }
    process.stdout.write('MAGNETIC_E4_RESULT=' + JSON.stringify(dryRun) + '\n')
    runtime.hid.stop()
    app.exit(failed ? 2 : 0)
    return
  }

  const initialPoint = initialF12.point
  const initialRt = { on: initialF12.rtOn, press: initialF12.pressRt, release: initialF12.releaseRt }
  const initialDb = initialDeadband
  const travelTarget = 2.0
  const rtTarget = { on: initialF12.rtOn, press: 0.6, release: 0.6 }
  const deadbandTarget = { top: 0.2, bottom: 0.2 }
  const readbackOf = (res: KeyboardMagneticChangeResult): Record<string, unknown> => ({
    f12Travel: res.readback?.travels[14] ?? null,
    f12Rt: res.readback?.rts[14] ?? null,
    deadband: res.readback?.deadband ?? null,
  })
  const rtMatches = (actual: { on: boolean; press: number; release: number } | undefined, expected: { on: boolean; press: number; release: number }): boolean =>
    actual !== undefined && actual.on === expected.on && magnetNumEq(actual.press, expected.press) && magnetNumEq(actual.release, expected.release)
  const dbMatches = (actual: { top: number; bottom: number } | undefined, expected: { top: number; bottom: number }): boolean =>
    actual !== undefined && magnetNumEq(actual.top, expected.top) && magnetNumEq(actual.bottom, expected.bottom)

  // 2) travel F12 → 2.00mm（raw 200）；仅写 F12
  await runStep('travel-f12-to-2.00', async () => {
    const res = await keyboard.changeMagnetic({ deviceKey, operation: 'travel-key', target: { ...target }, travel: travelTarget })
    const rb = res.readback?.travels[14]
    return { ok: res.ok && res.status === 'verified' && rb !== undefined && magnetNumEq(rb, travelTarget), detail: { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null, before: { f12Travel: res.before?.travels[14] ?? null }, readback: readbackOf(res), expect: { f12Travel: travelTarget } } }
  })
  // 3) 恢复 travel F12 → 初始值
  await runStep('restore-travel-f12', async () => {
    const res = await keyboard.changeMagnetic({ deviceKey, operation: 'travel-key', target: { ...target }, travel: initialPoint })
    const rb = res.readback?.travels[14]
    return { ok: res.ok && res.status === 'verified' && rb !== undefined && magnetNumEq(rb, initialPoint), detail: { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null, readback: readbackOf(res), expect: { f12Travel: initialPoint } } }
  })
  // 4) RT F12 → 0.60/0.60（raw 60/60）；on 保持初始
  await runStep('rt-f12-to-0.60', async () => {
    const res = await keyboard.changeMagnetic({ deviceKey, operation: 'rt-key', target: { ...target }, rt: { ...rtTarget } })
    return { ok: res.ok && res.status === 'verified' && rtMatches(res.readback?.rts[14], rtTarget), detail: { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null, before: { f12Rt: res.before?.rts[14] ?? null }, readback: readbackOf(res), expect: { f12Rt: rtTarget } } }
  })
  // 5) 恢复 RT F12 → 初始值
  await runStep('restore-rt-f12', async () => {
    const res = await keyboard.changeMagnetic({ deviceKey, operation: 'rt-key', target: { ...target }, rt: { ...initialRt } })
    return { ok: res.ok && res.status === 'verified' && rtMatches(res.readback?.rts[14], initialRt), detail: { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null, readback: readbackOf(res), expect: { f12Rt: initialRt } } }
  })
  // 6) deadband → 0.20/0.20（raw 20/20；全局）
  await runStep('deadband-to-0.20', async () => {
    const res = await keyboard.changeMagnetic({ deviceKey, operation: 'deadband', deadband: { ...deadbandTarget } })
    return { ok: res.ok && res.status === 'verified' && dbMatches(res.readback?.deadband, deadbandTarget), detail: { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null, before: { deadband: res.before?.deadband ?? null }, readback: readbackOf(res), expect: { deadband: deadbandTarget } } }
  })
  // 7) 恢复 deadband → 初始值
  await runStep('restore-deadband', async () => {
    const res = await keyboard.changeMagnetic({ deviceKey, operation: 'deadband', deadband: { ...initialDb } })
    return { ok: res.ok && res.status === 'verified' && dbMatches(res.readback?.deadband, initialDb), detail: { status: res.status, code: res.code ?? null, message: res.message, restored: res.restored ?? null, readback: readbackOf(res), expect: { deadband: initialDb } } }
  })

  // 8) 最终全量回读 + 与初始快照比较；失败/有差异 → 写回初始值并回读确认
  try {
    const finalRead = await keyboard.readMagnetic(deviceKey)
    finalDiff = magneticDiff(initial, finalRead)
    record('final-magnetic-identical', finalDiff.length === 0, { diffCount: finalDiff.length, diff: finalDiff, readAt: finalRead.readAt })
  } catch (error) {
    record('final-magnetic-read', false, e4ErrorOf(error))
    failed = true
  }
  if (failed || finalDiff.length > 0) {
    const rec = await restoreMagneticInitial(keyboard, deviceKey, initial, record, finalDiff)
    restored = rec.restored
    finalDiff = rec.remaining
    record('restore-confirmed', rec.restored, { remainingDiffCount: rec.remaining.length, remainingDiff: rec.remaining })
  }

  exitCode = !failed && finalDiff.length === 0 ? 0 : 1
  const result = {
    ok: exitCode === 0,
    dryRun: false,
    deviceKey,
    initial: { f12: initialF12, deadband: initialDeadband },
    steps,
    finalDiff,
    restored,
    initialFile,
    elapsedMs: Date.now() - startedAt,
    at: new Date().toISOString(),
  }
  const resultFile = join(outDir, 'magnetic-e4-result-' + stamp + '.json')
  writeFileSync(resultFile, JSON.stringify(result, null, 2), 'utf8')
  process.stdout.write('MAGNETIC_E4_RESULT=' + JSON.stringify(result) + '\n')
  process.stdout.write('MAGNETIC_E4_FILE=' + resultFile + '\n')
  runtime.hid.stop()
  app.exit(exitCode)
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
  if (isKeymapE4Mode) {
    await runKeymapE4Mode()
    return
  }
  if (isMagneticE4Mode) {
    await runMagneticE4Mode()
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
  if (isAdapterPlatformSmokeMode) {
    await runAdapterPlatformSmokeMode()
    return
  }
  if (isAdapterLabUiSmokeMode) {
    await runAdapterLabUiSmokeMode()
    return
  }
  if (isHubResearchMode) {
    await runHubResearchMode()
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
  void runtime.hid.start().then(async () => {
    try {
      await runtime.profiles.syncAllConnected()
    } catch (error) {
      process.stdout.write('PROFILE_RECONNECT_ERROR=' + JSON.stringify({ message: error instanceof Error ? error.message : String(error) }) + '\n')
    }
    // 启动自动恢复：已连接且 keymapWrite 门禁开 + 有 active 按键配置时写回（不阻塞启动；无 active/不支持 → 跳过）
    await reapplyKeymapsForDevices(null, 'startup')
  })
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
