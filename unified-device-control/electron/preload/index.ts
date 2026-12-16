import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannel, windowControlActionSchema } from '../shared/contracts'
import type { AppInfo, HidDiagnosticsSnapshot } from '../shared/contracts'

/**
 * 最小化 typed API：只暴露固定方法，不暴露 ipcRenderer、任意 channel 或 Node 对象。
 */
const deviceAPI = {
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke(IpcChannel.appInfo) as Promise<AppInfo>,
  getHidDiagnostics: (): Promise<HidDiagnosticsSnapshot> =>
    ipcRenderer.invoke(IpcChannel.hidSnapshot) as Promise<HidDiagnosticsSnapshot>,
  window: {
    minimize: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannel.windowControl, windowControlActionSchema.enum.minimize) as Promise<void>,
    toggleMaximize: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannel.windowControl, windowControlActionSchema.enum['toggle-maximize']) as Promise<void>,
    close: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannel.windowControl, windowControlActionSchema.enum.close) as Promise<void>,
  },
}

contextBridge.exposeInMainWorld('deviceAPI', deviceAPI)

export type DeviceAPI = typeof deviceAPI
