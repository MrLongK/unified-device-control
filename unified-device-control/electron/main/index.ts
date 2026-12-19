import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { registerIpcHandlers, broadcastDeviceEvent, broadcastHidChanged, broadcastHubState } from './ipc'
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
import { runHubProbe } from './hub/probe'
import { HubController } from './hub/controller'
import { HUB_ENTRIES } from './hub/registry'
import { HubAssetService } from './hub/asset-service'
import { DevicePresenceStore } from './hub/presence-store'
import { HubShowcaseService } from './hub/showcase'
import { MODEL_RULES } from './identity/rules'

const isEnumerateMode = process.argv.includes('--hid-enumerate')
const isSmokeMode = process.argv.includes('--smoke')
const isCaptureMode = process.argv.includes('--capture')
const isDiscoverMode = process.argv.includes('--hid-discover')
const isIdentityMode = process.argv.includes('--identity-map')
const isS6MouseProbeMode = process.argv.includes('--s6-mouse-probe')
const s6MouseVerifyArg = process.argv.find((item) => item.startsWith('--s6-mouse-verify='))
const isS6MouseVerifyMode = s6MouseVerifyArg !== undefined
const isConfirmWrite = process.argv.includes('--confirm-write')
const isHubProbeMode = process.argv.includes('--hub-probe')
const isHubOpenSmokeMode = process.argv.includes('--hub-open-smoke')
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
function createRuntime(): {
  service: CapabilityService
  hid: HidWatcher
  locks: InterfaceLockManager
  identity: IdentityService
  hub: HubController
  showcase: HubShowcaseService
} {
  const transport = new MockTransport(
    MOCK_DEVICES.map((device) => ({ deviceKey: device.deviceKey, values: device.initialValues })),
  )
  const registry = new DeviceRegistry()
  const locks = new InterfaceLockManager()
  const service = new CapabilityService(registry, transport, broadcastDeviceEvent)
  const hid = new HidWatcher(() => enumerateHidRecords(), broadcastHidChanged, 4000, () => locks.states())
  const identity = new IdentityService(hid, new IdentitySelectionStore(join(app.getPath('userData'), 'identity-selections.json')))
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
  return { service, hid, locks, identity, hub, showcase }
}

function createWindow(options: { show?: boolean; width?: number; height?: number; query?: Record<string, string> } = {}): BrowserWindow {
  const window = new BrowserWindow({
    width: options.width ?? 1280,
    height: options.height ?? 800,
    minWidth: 960,
    minHeight: 640,
    show: options.show ?? false,
    frame: false,
    backgroundColor: '#090b0d',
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
    const url = new URL(devServerUrl)
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) url.searchParams.set(key, value)
    }
    void window.loadURL(url.toString())
  } else if (options.query) {
    void window.loadFile(join(__dirname, '../renderer/index.html'), { query: options.query })
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

async function runSmokeMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, query: { smoke: '1' } })
  runtime.hub.attachHostWindow(window)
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
 * Hub 入口回归 smoke：通过真实 preload → IPC（hub:open / hub:close）验证
 * 官方 Hub 可在主窗口内嵌隔离 WebContentsView 中加载、广播 ready/idle 状态并关闭。
 * 不调用 requestDevice、不点击页面；页面若自动 open 设备属官方前端行为。
 */
async function runHubOpenSmokeMode(): Promise<void> {
  const runtime = createRuntime()
  registerIpcHandlers(runtime)
  const window = createWindow({ show: false, query: { smoke: '1' } })
  runtime.hub.attachHostWindow(window)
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
  runtime.hub.attachHostWindow(window)
  const rendererFile = join(__dirname, '../renderer/index.html')
  const sizes =  CAPTURE_SIZES.filter((size) => {
    const key = `${size.width}x${size.height}`
    return !onlySizes || onlySizes.includes(key)
  })
  const pages = ['hub', 'library', 'settings'].filter((page) => !onlyPages || onlyPages.includes(page))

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
  if (isS6MouseProbeMode) {
    await runS6MouseProbeMode()
    return
  }
  if (isS6MouseVerifyMode) {
    await runS6MouseVerifyMode()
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
  const runtime = createRuntime()
  activeHid = runtime.hid
  registerIpcHandlers(runtime)
  const window = createWindow({ show: true })
  runtime.hub.attachHostWindow(window)
  void runtime.hid.start()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const nextWindow = createWindow({ show: true })
      runtime.hub.attachHostWindow(nextWindow)
    }
  })
})

app.on('window-all-closed', () => {
  activeHid?.stop()
  if (process.platform !== 'darwin' && !isHubProbeMode) app.quit()
})
