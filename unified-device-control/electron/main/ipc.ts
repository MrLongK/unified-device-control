import { BrowserWindow, ipcMain } from 'electron'
import {
  appInfoSchema,
  deviceChangedEventSchema,
  getDeviceInputSchema,
  identitySelectInputSchema,
  IpcChannel,
  mockScenarioSchema,
  readCapabilityInputSchema,
  setDeviceConnectedInputSchema,
  windowControlActionSchema,
  writeCapabilityInputSchema,
} from '../shared/contracts'
import type { DeviceChangedEvent, HidChangedEvent } from '../shared/contracts'
import type { CapabilityService } from './capability/service'
import type { HidWatcher } from './hid/watch'
import type { IdentityService } from './identity/service'
import { buildHidDiagnosticsSnapshot } from './diagnostics'

export interface IpcDependencies {
  service: CapabilityService
  hid: HidWatcher
  identity: IdentityService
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

/** 注册窄化 IPC：只有固定频道，参数与返回值都经 Zod 校验。 */
export function registerIpcHandlers(dependencies: IpcDependencies): void {
  ipcMain.handle(IpcChannel.appInfo, () => {
    return appInfoSchema.parse({
      name: 'unified-device-control',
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
}
