import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { registerIpcHandlers, broadcastDeviceEvent, broadcastHidChanged, broadcastHubState, broadcastProfileChanged } from './ipc'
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
import { MODEL_RULES } from './identity/rules'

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
const isConfirmWrite = process.argv.includes('--confirm-write')
const isHubProbeMode = process.argv.includes('--hub-probe')
const isHubOpenSmokeMode = process.argv.includes('--hub-open-smoke')
let activeHid: HidWatcher | null = null
let activeProfiles: ProfileService | null = null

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
  keyboard: KeyboardControlService
  profiles: ProfileService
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
    emit: broadcastProfileChanged,
  })
  profileService = profiles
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
  return { service, hid, locks, identity, hub, showcase, keyboard, profiles }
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
          const lightingCard = findCard('灯光')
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
        (state.statusText !== '读取成功' && state.statusText !== '设备未连接') ||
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
      state.lightingText.includes('模式') &&
      state.lightingText.includes('127') &&
      state.lightingText.includes('255, 0, 0') &&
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
  activeProfiles = runtime.profiles
  registerIpcHandlers(runtime)
  createWindow({ show: true })
  runtime.profiles.startPeriodicBackups()
  void runtime.hid.start().then(() => runtime.profiles.syncAllConnected())
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow({ show: true })
  })
})

app.on('window-all-closed', () => {
  activeHid?.stop()
  activeProfiles?.stop()
  if (process.platform !== 'darwin' && !isHubProbeMode) app.quit()
})
