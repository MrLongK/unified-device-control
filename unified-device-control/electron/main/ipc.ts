import { BrowserWindow, ipcMain } from 'electron'
import { appInfoSchema, IpcChannel, windowControlActionSchema } from '../shared/contracts'
import { buildHidDiagnosticsSnapshot } from './diagnostics'

/** 注册窄化 IPC：只有固定频道，参数与返回值都经 Zod 校验。 */
export function registerIpcHandlers(): void {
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
}
