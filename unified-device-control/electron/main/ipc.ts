import { BrowserWindow, ipcMain } from 'electron'
import {
  appInfoSchema,
  capabilityValueSchema,
  deviceChangedEventSchema,
  deviceShowcaseSchema,
  getDeviceInputSchema,
  hubCommandInputSchema,
  hubEntrySchema,
  hubViewStateSchema,
  identitySelectInputSchema,
  keyboardLightingStateSchema,
  IpcChannel,
  mockScenarioSchema,
  readCapabilityInputSchema,
  setDeviceConnectedInputSchema,
  windowControlActionSchema,
  writeAndVerifyResultSchema,
  writeCapabilityInputSchema,
} from '../shared/contracts'
import type { DeviceChangedEvent, HidChangedEvent, HubEntry, HubViewState } from '../shared/contracts'
import type { CapabilityService } from './capability/service'
import type { KeyboardControlService } from './control/keyboard-control'
import type { HidWatcher } from './hid/watch'
import type { IdentityService } from './identity/service'
import type { HubController } from './hub/controller'
import type { HubShowcaseService } from './hub/showcase'
import { HUB_ENTRIES } from './hub/registry'
import { buildHidDiagnosticsSnapshot } from './diagnostics'

export interface IpcDependencies {
  service: CapabilityService
  hid: HidWatcher
  identity: IdentityService
  hub: HubController
  showcase: HubShowcaseService
  keyboard: KeyboardControlService
}

/** 设备事件广播：携带 Zod 校验后的载荷发往所有窗口。 */
export function broadcastDeviceEvent(event: DeviceChangedEvent): void {
  const payload = deviceChangedEventSchema.parse(event)
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.deviceChangedEvent, payload)
  }
}

/** HID 插拔事件广播（只读发现结果）。 */
export function broadcastHidChanged(event: HidChangedEvent): void {
  const payload = event
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.hidChangedEvent, payload)
  }
}

/** 原厂 Hub 运行状态广播（独立 BaseWindow 的状态变化同步到应用窗口）。 */
export function broadcastHubState(state: HubViewState): void {
  const payload = hubViewStateSchema.parse(state)
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.hubStateChangedEvent, payload)
  }
}

function findRegisteredHub(hubId: string): HubEntry {
  const entry = HUB_ENTRIES.find((item) => item.id === hubId)
  if (!entry) throw new Error(`未登记的官方 Hub：${hubId}`)
  return entry
}

/** 注册窄化 IPC：只有固定频道，参数与返回值都经 Zod 校验。 */
export function registerIpcHandlers(dependencies: IpcDependencies): void {
  ipcMain.handle(IpcChannel.appInfo, () => {
    return appInfoSchema.parse({
      name: 'KM Hub',
      version: '0.1.0',
      electron: process.versions.electron ?? 'unknown',
    })
  })

  ipcMain.handle(IpcChannel.hidSnapshot, () => buildHidDiagnosticsSnapshot())

  ipcMain.handle(IpcChannel.windowControl, (event, raw: unknown) => {
    const action = windowControlActionSchema.parse(raw)
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return
    switch (action) {
      case 'minimize':
        window.minimize()
        break
      case 'toggle-maximize':
        if (window.isMaximized()) window.unmaximize()
        else window.maximize()
        break
      case 'close':
        window.close()
        break
    }
  })

  ipcMain.handle(IpcChannel.devicesList, () => dependencies.service.listDevices())

  ipcMain.handle(IpcChannel.deviceGet, (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    return dependencies.service.getDevice(input.deviceKey)
  })

  ipcMain.handle(IpcChannel.capabilitiesList, (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    return dependencies.service.listCapabilities(input.deviceKey)
  })

  ipcMain.handle(IpcChannel.capabilityRead, (_event, raw: unknown) => {
    const input = readCapabilityInputSchema.parse(raw)
    return dependencies.service.read(input)
  })

  ipcMain.handle(IpcChannel.capabilityWrite, (_event, raw: unknown) => {
    const input = writeCapabilityInputSchema.parse(raw)
    return dependencies.service.write(input)
  })

  ipcMain.handle(IpcChannel.keyboardRateRead, async (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    return capabilityValueSchema.parse(await dependencies.keyboard.readReportRate(input.deviceKey))
  })

  ipcMain.handle(IpcChannel.keyboardLightingRead, async (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    return keyboardLightingStateSchema.parse(await dependencies.keyboard.readLighting(input.deviceKey))
  })

  ipcMain.handle(IpcChannel.keyboardRateWrite, async (_event, raw: unknown) => {
    const input = writeCapabilityInputSchema.parse(raw)
    if (input.capabilityId !== 'keyboard.polling_rate') {
      throw new Error('keyboard:rate-write 只接受 keyboard.polling_rate')
    }
    return writeAndVerifyResultSchema.parse(await dependencies.keyboard.writeReportRate(input))
  })

  ipcMain.handle(IpcChannel.mockSetScenario, (_event, raw: unknown) => {
    dependencies.service.setScenario(mockScenarioSchema.parse(raw))
  })

  ipcMain.handle(IpcChannel.mockGetScenario, () => dependencies.service.getScenario())

  ipcMain.handle(IpcChannel.mockSetConnected, (_event, raw: unknown) => {
    const input = setDeviceConnectedInputSchema.parse(raw)
    dependencies.service.setConnected(input.deviceKey, input.connected)
  })

  ipcMain.handle(IpcChannel.hidDiscovery, async () => dependencies.hid.scanNow())

  ipcMain.handle(IpcChannel.hidRefresh, async () => dependencies.hid.scanNow())

  ipcMain.handle(IpcChannel.identityMap, async () => dependencies.identity.map())

  ipcMain.handle(IpcChannel.identitySelect, (_event, raw: unknown) => {
    const input = identitySelectInputSchema.parse(raw)
    const result = dependencies.identity.select(input)
    if (!result) throw new Error('设备不存在或已移除')
    return result
  })

  ipcMain.handle(IpcChannel.hubEntries, () => HUB_ENTRIES.map((entry) => hubEntrySchema.parse(entry)))

  ipcMain.handle(IpcChannel.hubShowcase, async () =>
    deviceShowcaseSchema.parse(await dependencies.showcase.list()),
  )

  ipcMain.handle(IpcChannel.hubState, () => hubViewStateSchema.parse(dependencies.hub.getState()))

  ipcMain.handle(IpcChannel.hubOpen, async (_event, raw: unknown) => {
    const { hubId } = hubCommandInputSchema.parse(raw)
    await dependencies.hub.open(findRegisteredHub(hubId))
    return hubViewStateSchema.parse(dependencies.hub.getState())
  })

  ipcMain.handle(IpcChannel.hubOpenExternal, async (_event, raw: unknown) => {
    const { hubId } = hubCommandInputSchema.parse(raw)
    await dependencies.hub.openInBrowser(findRegisteredHub(hubId))
    return hubViewStateSchema.parse(dependencies.hub.getState())
  })

  ipcMain.handle(IpcChannel.hubClose, (_event, raw: unknown) => {
    const { hubId } = hubCommandInputSchema.parse(raw)
    findRegisteredHub(hubId)
    dependencies.hub.close(hubId)
    return hubViewStateSchema.parse(dependencies.hub.getState())
  })
}
