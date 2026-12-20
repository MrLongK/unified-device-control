import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import {
  adapterApplyInputSchema,
  adapterApplyResultSchema,
  adapterConfirmInputSchema,
  adapterIdInputSchema,
  adapterListViewSchema,
  adapterPreviewResultSchema,
  appInfoSchema,
  appSettingsSchema,
  capabilityValueSchema,
  catalogActionResultSchema,
  catalogChangedEventSchema,
  catalogCollapseInputSchema,
  catalogCreateGroupInputSchema,
  catalogGroupIdInputSchema,
  catalogMoveDeviceInputSchema,
  catalogReorderDevicesInputSchema,
  catalogReorderGroupsInputSchema,
  catalogSearchSettingsInputSchema,
  catalogSetDeviceNameInputSchema,
  catalogSnapshotSchema,
  catalogUpdateGroupInputSchema,
  deviceChangedEventSchema,
  deviceShowcaseSchema,
  getDeviceInputSchema,
  hubCommandInputSchema,
  hubEntrySchema,
  hubViewStateSchema,
  identitySelectInputSchema,
  settingsChangedEventSchema,
  keyboardFeatureSupportSchema,
  keyboardKeymapChangeInputSchema,
  keyboardKeymapChangeResultSchema,
  keyboardKeymapReadInputSchema,
  keyboardKeymapReapplyResultSchema,
  keyboardKeymapSchema,
  keyboardKeymapSetApplyInputSchema,
  keyboardKeymapSetApplyResultSchema,
  keyboardKeymapSetDeleteInputSchema,
  keyboardKeymapSetListSchema,
  keyboardKeymapSetMutationResultSchema,
  keyboardKeymapSetRenameInputSchema,
  keyboardKeymapSetSaveInputSchema,
  keyboardKeymapSetSaveResultSchema,
  keyboardLightingStateSchema,
  keyboardMagneticChangeInputSchema,
  keyboardMagneticChangeResultSchema,
  keyboardMagneticReadInputSchema,
  keyboardMagneticStateSchema,
  IpcChannel,
  mockScenarioSchema,
  profileActionResultSchema,
  profileBackupSettingsInputSchema,
  profileChangedEventSchema,
  profileCreateInputSchema,
  profileDuplicateInputSchema,
  profileExportInputSchema,
  profileProfileInputSchema,
  profileRenameInputSchema,
  profileRestoreInputSchema,
  profileSetValueInputSchema,
  pickedExecutableSchema,
  profilesSnapshotSchema,
  readCapabilityInputSchema,
  resourceChangedEventSchema,
  resourceHubActionSchema,
  resourceHubSnapshotSchema,
  settingsUpdateResultSchema,
  settingsPatchSchema,
  setDeviceConnectedInputSchema,
  updateVersionInputSchema,
  windowControlActionSchema,
  writeAndVerifyResultSchema,
  writeCapabilityInputSchema,
} from '../shared/contracts'
import type {
  AppSettings,
  DeviceChangedEvent,
  HidChangedEvent,
  HubEntry,
  HubViewState,
  SettingsPatch,
  SettingsUpdateIssue,
  SettingsUpdateResult,
} from '../shared/contracts'
import type { CapabilityService } from './capability/service'
import type { KeyboardControlService } from './control/keyboard-control'
import type { CatalogService } from './catalog/service'
import type { ProfileService } from './profile/service'
import type { AppSettingsStore, AppSettings as StoreAppSettings } from './platform/app-settings-store'
import { validateSettingsPatch } from './platform/app-settings-store'
import { ProfileError } from './profile/store'
import type { HidWatcher } from './hid/watch'
import type { IdentityService } from './identity/service'
import type { HubController } from './hub/controller'
import type { HubShowcaseService } from './hub/showcase'
import type { ResourceHubService } from './resources/hub'
import { HUB_ENTRIES } from './hub/registry'
import { buildHidDiagnosticsSnapshot } from './diagnostics'
import {
  adapterCapabilityReadInputSchema,
  adapterCapabilityReadResultSchema,
  adapterCapabilityWriteInputSchema,
  adapterCapabilityWriteResultSchema,
  adapterPlatformSnapshotSchema,
  catalogUpdateInputSchema,
  catalogUpdateStatusSchema,
  virtualActionSchema,
} from '../shared/adapter-platform'
import type { AdapterPlatformService } from './adapter-platform/unified-service'
import type { CatalogReleaseService } from './adapter-platform/catalog-release'
import type { VirtualDeviceProvider } from './adapter-platform/virtual/provider'
import { applyVirtualAction } from './adapter-platform/virtual-actions'

export interface IpcDependencies {
  service: CapabilityService
  hid: HidWatcher
  identity: IdentityService
  hub: HubController
  showcase: HubShowcaseService
  keyboard: KeyboardControlService
  profiles: ProfileService
  catalog: CatalogService
  settings: AppSettingsStore
  resourceHub: ResourceHubService
  /** 跨品牌适配平台（真实+虚拟统一服务 + 虚拟 Provider + 签名目录更新）；缺省时不注册新通道（旧测试/旧 smoke 兼容）。 */
  adapterPlatform?: {
    service: AdapterPlatformService
    catalogRelease: CatalogReleaseService
    virtual: VirtualDeviceProvider
  }
  /** 同步开机自启动登录项；返回失败原因由设置写入返回给界面（CLI/自检模式不提供） */
  applyAutoStart?: (enabled: boolean) => { ok: boolean; error?: string }
  /** 手动应用配置成功后通知自动切换：当前前台不变期间保持手动配置（CLI/自检模式不提供） */
  notifyAutomationManual?: (deviceKey: string, profileId: string) => void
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

/** 设备目录变化广播：界面据此刷新自定义名称/分组/排序/搜索设置。 */
export function broadcastCatalogChanged(): void {
  const payload = catalogChangedEventSchema.parse({ at: new Date().toISOString() })
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.catalogChangedEvent, payload)
  }
}

/** 配置档案变化广播：界面据此刷新档案与同步状态。 */
export function broadcastProfileChanged(deviceKey: string): void {
  const payload = profileChangedEventSchema.parse({ deviceKey, at: new Date().toISOString() })
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.profileChangedEvent, payload)
  }
}

/** 设置存储对象含内部 schemaVersion；对 renderer 只暴露契约字段（strict）。 */
function toPublicSettings(settings: StoreAppSettings): AppSettings {
  const { schemaVersion: _schemaVersion, ...rest } = settings
  return appSettingsSchema.parse(rest)
}

/** 设置变化广播：界面据此刷新开关与自动切换配置。 */
export function broadcastSettingsChanged(settings: StoreAppSettings | AppSettings): void {
  const { schemaVersion: _schemaVersion, ...rest } = settings as StoreAppSettings
  const payload = settingsChangedEventSchema.parse({ settings: appSettingsSchema.parse(rest) })
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.settingsChangedEvent, payload)
  }
}

/** 资源中心/更新/适配器授权状态变化广播：界面据此刷新设置页卡片。 */
export function broadcastResourcesChanged(): void {
  const payload = resourceChangedEventSchema.parse({ at: new Date().toISOString() })
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.resourceHubChangedEvent, payload)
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

  /* ---------------- 改键（keymap）/ 按键配置 sets / 功能支持（task-11） ---------------- */

  ipcMain.handle(IpcChannel.keyboardFeatureSupport, async (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    return keyboardFeatureSupportSchema.parse(await dependencies.keyboard.getKeyboardFeatureSupport(input.deviceKey))
  })

  ipcMain.handle(IpcChannel.keyboardKeymapRead, async (_event, raw: unknown) => {
    const input = keyboardKeymapReadInputSchema.parse(raw)
    return keyboardKeymapSchema.parse(await dependencies.keyboard.readKeymap(input.deviceKey, input.layer))
  })

  ipcMain.handle(IpcChannel.keyboardKeymapChange, async (_event, raw: unknown) => {
    const input = keyboardKeymapChangeInputSchema.parse(raw)
    return keyboardKeymapChangeResultSchema.parse(await dependencies.keyboard.changeKeymap(input))
  })

  ipcMain.handle(IpcChannel.keyboardKeymapSetsList, async (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    return keyboardKeymapSetListSchema.parse(await dependencies.keyboard.listKeymapSets(input.deviceKey))
  })

  ipcMain.handle(IpcChannel.keyboardKeymapSetSave, async (_event, raw: unknown) => {
    const input = keyboardKeymapSetSaveInputSchema.parse(raw)
    return keyboardKeymapSetSaveResultSchema.parse(await dependencies.keyboard.saveKeymapSet(input))
  })

  ipcMain.handle(IpcChannel.keyboardKeymapSetApply, async (_event, raw: unknown) => {
    const input = keyboardKeymapSetApplyInputSchema.parse(raw)
    return keyboardKeymapSetApplyResultSchema.parse(await dependencies.keyboard.applyKeymapSet(input))
  })

  ipcMain.handle(IpcChannel.keyboardKeymapSetRename, async (_event, raw: unknown) => {
    const input = keyboardKeymapSetRenameInputSchema.parse(raw)
    return keyboardKeymapSetMutationResultSchema.parse(await dependencies.keyboard.renameKeymapSet(input))
  })

  ipcMain.handle(IpcChannel.keyboardKeymapSetDelete, async (_event, raw: unknown) => {
    const input = keyboardKeymapSetDeleteInputSchema.parse(raw)
    return keyboardKeymapSetMutationResultSchema.parse(await dependencies.keyboard.deleteKeymapSet(input))
  })

  ipcMain.handle(IpcChannel.keyboardKeymapReapply, async (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    return keyboardKeymapReapplyResultSchema.parse(await dependencies.keyboard.reapplyActiveKeymap(input.deviceKey))
  })

  ipcMain.handle(IpcChannel.keyboardMagneticRead, async (_event, raw: unknown) => {
    const input = keyboardMagneticReadInputSchema.parse(raw)
    return keyboardMagneticStateSchema.parse(await dependencies.keyboard.readMagnetic(input.deviceKey))
  })

  ipcMain.handle(IpcChannel.keyboardMagneticWrite, async (_event, raw: unknown) => {
    const input = keyboardMagneticChangeInputSchema.parse(raw)
    return keyboardMagneticChangeResultSchema.parse(await dependencies.keyboard.changeMagnetic(input))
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

  /* ---------------- C1：配置档案 ---------------- */

  ipcMain.handle(IpcChannel.profileSnapshot, async () =>
    profilesSnapshotSchema.parse(await dependencies.profiles.snapshot()),
  )

  ipcMain.handle(IpcChannel.profileSetValue, async (_event, raw: unknown) => {
    const input = profileSetValueInputSchema.parse(raw)
    return profileActionResultSchema.parse(await dependencies.profiles.setValue(input))
  })

  ipcMain.handle(IpcChannel.profileSync, async (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    return profileActionResultSchema.parse(await dependencies.profiles.syncPending(input.deviceKey))
  })

  ipcMain.handle(IpcChannel.profileCreate, async (_event, raw: unknown) => {
    const input = profileCreateInputSchema.parse(raw)
    return profileActionResultSchema.parse(await dependencies.profiles.create(input.deviceKey, input.name))
  })

  ipcMain.handle(IpcChannel.profileRename, async (_event, raw: unknown) => {
    const input = profileRenameInputSchema.parse(raw)
    return profileActionResultSchema.parse(await dependencies.profiles.rename(input.deviceKey, input.profileId, input.name))
  })

  ipcMain.handle(IpcChannel.profileDuplicate, async (_event, raw: unknown) => {
    const input = profileDuplicateInputSchema.parse(raw)
    return profileActionResultSchema.parse(
      await dependencies.profiles.duplicate(input.deviceKey, input.profileId, input.name),
    )
  })

  ipcMain.handle(IpcChannel.profileDelete, async (_event, raw: unknown) => {
    const input = profileProfileInputSchema.parse(raw)
    return profileActionResultSchema.parse(await dependencies.profiles.remove(input.deviceKey, input.profileId))
  })

  ipcMain.handle(IpcChannel.profileSetDefault, async (_event, raw: unknown) => {
    const input = profileProfileInputSchema.parse(raw)
    return profileActionResultSchema.parse(await dependencies.profiles.setDefault(input.deviceKey, input.profileId))
  })

  ipcMain.handle(IpcChannel.profileActivate, async (_event, raw: unknown) => {
    const input = profileProfileInputSchema.parse(raw)
    const result = await dependencies.profiles.activate(input.deviceKey, input.profileId)
    if (result.ok) dependencies.notifyAutomationManual?.(input.deviceKey, input.profileId)
    return profileActionResultSchema.parse(result)
  })

  ipcMain.handle(IpcChannel.profileRestore, async (_event, raw: unknown) => {
    const input = profileRestoreInputSchema.parse(raw)
    return profileActionResultSchema.parse(await dependencies.profiles.restore(input.backupId))
  })

  ipcMain.handle(IpcChannel.profileBackupSettings, async (_event, raw: unknown) => {
    const patch = profileBackupSettingsInputSchema.parse(raw)
    return profileActionResultSchema.parse(await dependencies.profiles.updateBackupSettings(patch))
  })

  ipcMain.handle(IpcChannel.profileImport, async (_event, raw: unknown) => {
    const input = getDeviceInputSchema.parse(raw)
    const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
    const picked = parent
      ? await dialog.showOpenDialog(parent, {
          title: '导入配置档案',
          defaultPath: app.getPath('documents'),
          properties: ['openFile'],
          filters: [{ name: 'KM Hub 配置', extensions: ['json'] }],
        })
      : await dialog.showOpenDialog({
          title: '导入配置档案',
          defaultPath: app.getPath('documents'),
          properties: ['openFile'],
          filters: [{ name: 'KM Hub 配置', extensions: ['json'] }],
        })
    const filePath = picked.filePaths[0]
    if (picked.canceled || !filePath) {
      return profileActionResultSchema.parse({
        ok: false,
        message: '已取消',
        snapshot: await dependencies.profiles.snapshot(),
        result: null,
      })
    }
    try {
      if (statSync(filePath).size > 256 * 1024) {
        return profileActionResultSchema.parse({
          ok: false,
          message: '配置文件过大（上限 256 KB）',
          snapshot: await dependencies.profiles.snapshot(),
          result: null,
        })
      }
      const text = readFileSync(filePath, 'utf8')
      return profileActionResultSchema.parse(await dependencies.profiles.importProfile(input.deviceKey, text))
    } catch (error) {
      const message = error instanceof ProfileError ? error.message : '无法读取所选文件'
      return profileActionResultSchema.parse({
        ok: false,
        message,
        snapshot: await dependencies.profiles.snapshot(),
        result: null,
      })
    }
  })

  /* ---------------- P1/C2：平台设置与自动切换 ---------------- */

  ipcMain.handle(IpcChannel.settingsGet, () => toPublicSettings(dependencies.settings.get()))

  ipcMain.handle(IpcChannel.settingsUpdate, (_event, raw: unknown): SettingsUpdateResult => {
    const current = (): AppSettings => toPublicSettings(dependencies.settings.get())
    const fail = (message: string, issues: SettingsUpdateIssue[]): SettingsUpdateResult =>
      settingsUpdateResultSchema.parse({ ok: false, message, issues, settings: current() })
    let patch: SettingsPatch
    try {
      patch = settingsPatchSchema.parse(raw)
    } catch (error) {
      const detail = error instanceof Error ? error.message : '参数不合法'
      return fail('设置未保存：参数不合法', [{ path: 'settings', message: detail }])
    }
    const issues = validateSettingsPatch(patch)
    if (issues.length > 0) {
      return fail(issues[0]?.message ?? '设置未保存', issues)
    }
    if (patch.autoStart !== undefined) {
      // 先写系统登录项并回读核对；失败则不改设置（不谎报成功）
      const applied = dependencies.applyAutoStart?.(patch.autoStart) ?? { ok: false, error: '当前模式不可用' }
      if (!applied.ok) {
        const detail = applied.error ?? '开机启动设置失败'
        return fail(`开机启动设置失败：${detail}`, [{ path: 'settings.autoStart', message: detail }])
      }
    }
    try {
      const next = dependencies.settings.update(patch)
      return settingsUpdateResultSchema.parse({ ok: true, message: '已保存', issues: [], settings: toPublicSettings(next) })
    } catch (error) {
      return fail('设置未保存，请重试', [{ path: 'settings', message: error instanceof Error ? error.message : String(error) }])
    }
  })

  ipcMain.handle(IpcChannel.automationPickExecutable, async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
    const picked = parent
      ? await dialog.showOpenDialog(parent, {
          title: '选择程序',
          properties: ['openFile'],
          filters: [{ name: '程序', extensions: ['exe'] }],
        })
      : await dialog.showOpenDialog({
          title: '选择程序',
          properties: ['openFile'],
          filters: [{ name: '程序', extensions: ['exe'] }],
        })
    const filePath = picked.filePaths[0]
    if (picked.canceled || !filePath) return null
    const base = filePath.replace(/\\/g, '/').split('/').pop() ?? filePath
    const stem = base.replace(/\.exe$/i, '')
    if (stem.length === 0) return null
    return pickedExecutableSchema.parse({
      executablePath: filePath.slice(0, 1024),
      processName: stem.slice(0, 128),
      label: stem.slice(0, 48),
    })
  })


  /* ---------------- D1：设备目录（名称/分组/排序/搜索） ---------------- */

  ipcMain.handle(IpcChannel.catalogSnapshot, () =>
    catalogSnapshotSchema.parse(dependencies.catalog.snapshot()),
  )

  ipcMain.handle(IpcChannel.catalogCreateGroup, (_event, raw: unknown) => {
    const input = catalogCreateGroupInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.createGroup(input))
  })

  ipcMain.handle(IpcChannel.catalogUpdateGroup, (_event, raw: unknown) => {
    const input = catalogUpdateGroupInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.updateGroup(input))
  })

  ipcMain.handle(IpcChannel.catalogDeleteGroup, (_event, raw: unknown) => {
    const input = catalogGroupIdInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.deleteGroup(input.id))
  })

  ipcMain.handle(IpcChannel.catalogReorderGroups, (_event, raw: unknown) => {
    const input = catalogReorderGroupsInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.reorderGroups(input.ids))
  })

  ipcMain.handle(IpcChannel.catalogSetGroupCollapsed, (_event, raw: unknown) => {
    const input = catalogCollapseInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.setGroupCollapsed(input))
  })

  ipcMain.handle(IpcChannel.catalogSetDeviceName, (_event, raw: unknown) => {
    const input = catalogSetDeviceNameInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.setDeviceName(input))
  })

  ipcMain.handle(IpcChannel.catalogMoveDevice, (_event, raw: unknown) => {
    const input = catalogMoveDeviceInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.moveDevice(input))
  })

  ipcMain.handle(IpcChannel.catalogReorderDevices, (_event, raw: unknown) => {
    const input = catalogReorderDevicesInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.reorderDevices(input))
  })

  ipcMain.handle(IpcChannel.catalogUpdateSearch, (_event, raw: unknown) => {
    const input = catalogSearchSettingsInputSchema.parse(raw)
    return catalogActionResultSchema.parse(dependencies.catalog.updateSearch(input))
  })

  ipcMain.handle(IpcChannel.profileExport, async (_event, raw: unknown) => {
    const input = profileExportInputSchema.parse(raw)
    let payload: { text: string; fileName: string }
    try {
      payload = dependencies.profiles.exportProfileText(input)
    } catch (error) {
      return profileActionResultSchema.parse({
        ok: false,
        message: error instanceof Error ? error.message : '导出失败',
        snapshot: await dependencies.profiles.snapshot(),
        result: null,
      })
    }
    const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
    const chosen = parent
      ? await dialog.showSaveDialog(parent, {
          title: '导出配置档案',
          defaultPath: join(app.getPath('documents'), payload.fileName),
          filters: [{ name: 'KM Hub 配置', extensions: ['json'] }],
        })
      : await dialog.showSaveDialog({
          title: '导出配置档案',
          defaultPath: join(app.getPath('documents'), payload.fileName),
          filters: [{ name: 'KM Hub 配置', extensions: ['json'] }],
        })
    if (chosen.canceled || !chosen.filePath) {
      return profileActionResultSchema.parse({
        ok: false,
        message: '已取消',
        snapshot: await dependencies.profiles.snapshot(),
        result: null,
      })
    }
    try {
      writeFileSync(chosen.filePath, payload.text, 'utf8')
    } catch {
      return profileActionResultSchema.parse({
        ok: false,
        message: '写入文件失败',
        snapshot: await dependencies.profiles.snapshot(),
        result: null,
      })
    }
    return profileActionResultSchema.parse({
      ok: true,
      message: '已导出配置',
      snapshot: await dependencies.profiles.snapshot(),
      result: null,
    })
  })

  /* ---------------- 资源中心 / 更新 / 适配器授权 ---------------- */

  ipcMain.handle(IpcChannel.resourceHubStatus, async () =>
    resourceHubSnapshotSchema.parse(await dependencies.resourceHub.snapshot()),
  )

  ipcMain.handle(IpcChannel.resourceHubCheck, async () =>
    resourceHubActionSchema.parse(await dependencies.resourceHub.checkAll()),
  )

  ipcMain.handle(IpcChannel.updateStatus, async () =>
    resourceHubSnapshotSchema.parse(await dependencies.resourceHub.snapshot()),
  )

  ipcMain.handle(IpcChannel.updateCheck, async () =>
    resourceHubActionSchema.parse(await dependencies.resourceHub.checkUpdates()),
  )

  ipcMain.handle(IpcChannel.updateDownload, async (_event, raw: unknown) => {
    const { version } = updateVersionInputSchema.parse(raw)
    return resourceHubActionSchema.parse(await dependencies.resourceHub.downloadUpdate(version))
  })

  ipcMain.handle(IpcChannel.updateOpen, async (_event, raw: unknown) => {
    const { version } = updateVersionInputSchema.parse(raw)
    return resourceHubActionSchema.parse(await dependencies.resourceHub.openInstaller(version))
  })

  ipcMain.handle(IpcChannel.adapterList, async () =>
    adapterListViewSchema.parse(await dependencies.resourceHub.listAdapters()),
  )

  ipcMain.handle(IpcChannel.adapterPreviewImport, async () =>
    adapterPreviewResultSchema.parse(await dependencies.resourceHub.previewImport()),
  )

  ipcMain.handle(IpcChannel.adapterConfirmImport, async (_event, raw: unknown) => {
    const input = adapterConfirmInputSchema.parse(raw)
    return resourceHubActionSchema.parse(await dependencies.resourceHub.confirmImport(input))
  })

  ipcMain.handle(IpcChannel.adapterRevoke, async (_event, raw: unknown) => {
    const { adapterId } = adapterIdInputSchema.parse(raw)
    return resourceHubActionSchema.parse(await dependencies.resourceHub.revokeAdapter(adapterId))
  })

  ipcMain.handle(IpcChannel.adapterCheckUpdates, async () =>
    resourceHubActionSchema.parse(await dependencies.resourceHub.checkAdapterUpdates()),
  )

  ipcMain.handle(IpcChannel.adapterApplyUpdate, async (_event, raw: unknown) => {
    const input = adapterApplyInputSchema.parse(raw)
    return adapterApplyResultSchema.parse(await dependencies.resourceHub.applyAdapterUpdate(input))
  })

  /* ---------------- 跨品牌适配平台（新增旁路；不影响旧通道） ---------------- */
  if (dependencies.adapterPlatform) {
    const platform = dependencies.adapterPlatform
    const snapshot = async () => {
      const [base, catalogUpdate] = await Promise.all([platform.service.snapshot(), platform.catalogRelease.status()])
      return adapterPlatformSnapshotSchema.parse({ ...base, catalogUpdate })
    }
    ipcMain.handle(IpcChannel.adapterPlatformSnapshot, async () => snapshot())

    ipcMain.handle(IpcChannel.adapterPlatformRead, async (_event, raw: unknown) => {
      const input = adapterCapabilityReadInputSchema.parse(raw)
      return adapterCapabilityReadResultSchema.parse(await platform.service.read(input))
    })

    ipcMain.handle(IpcChannel.adapterPlatformWrite, async (_event, raw: unknown) => {
      const input = adapterCapabilityWriteInputSchema.parse(raw)
      return adapterCapabilityWriteResultSchema.parse(await platform.service.write(input))
    })

    ipcMain.handle(IpcChannel.adapterPlatformVirtual, async (_event, raw: unknown) => {
      const action = virtualActionSchema.parse(raw)
      applyVirtualAction(platform.virtual, action)
      return snapshot()
    })

    ipcMain.handle(IpcChannel.adapterPlatformCatalogUpdate, async (_event, raw: unknown) => {
      const input = catalogUpdateInputSchema.parse(raw)
      const status =
        input.action === 'check'
          ? await platform.catalogRelease.check()
          : input.action === 'apply'
            ? await platform.catalogRelease.apply()
            : input.action === 'rollback'
              ? await platform.catalogRelease.rollback()
              : await platform.catalogRelease.status()
      return catalogUpdateStatusSchema.parse(status)
    })
  }
}
