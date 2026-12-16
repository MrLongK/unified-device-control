import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { registerIpcHandlers, broadcastDeviceEvent, broadcastHidChanged } from './ipc'
import { buildHidDiagnosticsSnapshot } from './diagnostics'
import { CapabilityService } from './capability/service'
import { DeviceRegistry, MOCK_DEVICES } from './mock/registry'
import { MockTransport } from './mock/transport'
import { HidWatcher } from './hid/watch'
import { enumerateHidRecords } from './hid/records'
import { InterfaceLockManager } from './device/locks'
import { IdentitySelectionStore } from './identity/selection-store'
import { IdentityService } from './identity/service'

const isEnumerateMode = process.argv.includes('--hid-enumerate')
const isSmokeMode = process.argv.includes('--smoke')
const isCaptureMode = process.argv.includes('--capture')
const isDiscoverMode = process.argv.includes('--hid-discover')
const isIdentityMode = process.argv.includes('--identity-map')
let activeHid: HidWatcher | null = null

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
function createRuntime(): { service: CapabilityService; hid: HidWatcher; locks: InterfaceLockManager; identity: IdentityService } {
  const transport = new MockTransport(
    MOCK_DEVICES.map((device) => ({ deviceKey: device.deviceKey, values: device.initialValues })),
  )
  const registry = new DeviceRegistry()
  const locks = new InterfaceLockManager()
  const service = new CapabilityService(registry, transport, broadcastDeviceEvent)
  const hid = new HidWatcher(() => enumerateHidRecords(), broadcastHidChanged, 4000, () => locks.states())
  const identity = new IdentityService(hid, new IdentitySelectionStore(join(app.getPath('userData'), 'identity-selections.json')))
  return { service, hid, locks, identity }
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

  if (options.show ?? false) {
    window.once('ready-to-show', () => window.show())
  }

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

async function runCaptureMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  await runtime.hid.scanNow()
  const outDir = readArg('out') ?? join(process.cwd(), 'docs', 'screenshots')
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
    'mouse',
    'keyboard',
    'profiles',
    'library',
    'hub',
    'settings',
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

void app.whenReady().then(async () => {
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
  if (isCaptureMode) {
    await runCaptureMode()
    return
  }
  if (isSmokeMode) {
    await runSmokeMode()
    return
  }
  const runtime = createRuntime()
  activeHid = runtime.hid
  registerIpcHandlers(runtime)
  createWindow({ show: true })
  void runtime.hid.start()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow({ show: true })
  })
})

app.on('window-all-closed', () => {
  activeHid?.stop()
  if (process.platform !== 'darwin') app.quit()
})
