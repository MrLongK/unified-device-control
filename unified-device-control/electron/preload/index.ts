import { contextBridge, ipcRenderer } from 'electron'
import { z } from 'zod'
import {
  catalogChangedEventSchema,
  deviceChangedEventSchema,
  hidChangedEventSchema,
  profileChangedEventSchema,
  settingsChangedEventSchema,
  hubViewStateSchema,
  IpcChannel,
  windowControlActionSchema,
} from '../shared/contracts'
import type {
  AppInfo,
  Capability,
  CapabilityValue,
  DeviceChangedEvent,
  DeviceDetail,
  DeviceSummary,
  HidChangedEvent,
  HidDiagnosticsSnapshot,
  HidDiscoverySnapshot,
  DeviceShowcaseItem,
  HubEntry,
  HubViewState,
  CatalogActionResult,
  CatalogChangedEvent,
  CatalogCollapseInput,
  CatalogCreateGroupInput,
  CatalogMoveDeviceInput,
  CatalogReorderDevicesInput,
  CatalogSearchSettingsInput,
  CatalogSetDeviceNameInput,
  CatalogSnapshot,
  CatalogUpdateGroupInput,
  AdapterApplyInput,
  AdapterApplyResult,
  AdapterConfirmInput,
  AdapterListView,
  AdapterPreviewResult,
  IdentityResult,
  KeyboardFeatureSupport,
  KeyboardKeymap,
  KeyboardKeymapChangeInput,
  KeyboardKeymapChangeResult,
  KeyboardKeymapSetApplyInput,
  KeyboardKeymapSetApplyResult,
  KeyboardKeymapSetDeleteInput,
  KeyboardKeymapSetList,
  KeyboardKeymapSetMutationResult,
  KeyboardKeymapSetRenameInput,
  KeyboardKeymapSetSaveInput,
  KeyboardKeymapSetSaveResult,
  KeyboardLightingState,
  KeyboardMagneticChangeInput,
  KeyboardMagneticChangeResult,
  KeyboardMagneticState,
  MockScenario,
  ResourceChangedEvent,
  ResourceHubAction,
  ResourceHubSnapshot,
  UpdateVersionInput,
  ProfileActionResult,
  ProfileBackupSettings,
  ProfileChangedEvent,
  ProfileSetValueInput,
  ProfilesSnapshot,
  ReadCapabilityInput,
  AppSettings,
  PickedExecutable,
  SettingsChangedEvent,
  SettingsPatch,
  SettingsUpdateResult,
  WriteAndVerifyResult,
  WriteCapabilityInput,
} from '../shared/contracts'
import { parseAtEvent, parseEventPayload } from '../shared/event-parse'
import type {
  AdapterCapabilityReadInput,
  AdapterCapabilityReadResult,
  AdapterCapabilityWriteInput,
  AdapterCapabilityWriteResult,
  AdapterPlatformSnapshot,
  CatalogUpdateInput,
  CatalogUpdateStatus,
  VirtualAction,
} from '../shared/adapter-platform'

// preload 隔离世界禁用 new Function（CSP）；zod 4 的 JIT 会在 safeParse 时抛 EvalError 并吞掉事件。
// 根因修复在 shared/contracts.ts（在创建任何 schema 之前设置 jitless，因为 zod 在 schema 创建时
// 捕获该开关）；这里再断言一次，保证 preload 侧任何解析都处于 jitless 模式。
z.config({ jitless: true })

/**
 * 最小化 typed API：只暴露固定方法，不暴露 ipcRenderer、任意 channel 或 Node 对象。
 */
const deviceAPI = {
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke(IpcChannel.appInfo) as Promise<AppInfo>,
  getHidDiagnostics: (): Promise<HidDiagnosticsSnapshot> =>
    ipcRenderer.invoke(IpcChannel.hidSnapshot) as Promise<HidDiagnosticsSnapshot>,
  listDevices: (): Promise<DeviceSummary[]> => ipcRenderer.invoke(IpcChannel.devicesList) as Promise<DeviceSummary[]>,
  getIdentityMap: (): Promise<IdentityResult[]> => ipcRenderer.invoke(IpcChannel.identityMap) as Promise<IdentityResult[]>,
  selectIdentity: (deviceKey: string, modelId: string): Promise<IdentityResult> =>
    ipcRenderer.invoke(IpcChannel.identitySelect, { deviceKey, modelId }) as Promise<IdentityResult>,
  getHidDiscovery: (): Promise<HidDiscoverySnapshot> =>
    ipcRenderer.invoke(IpcChannel.hidDiscovery) as Promise<HidDiscoverySnapshot>,
  refreshHidDiscovery: (): Promise<HidDiscoverySnapshot> =>
    ipcRenderer.invoke(IpcChannel.hidRefresh) as Promise<HidDiscoverySnapshot>,
  listHubs: (): Promise<HubEntry[]> => ipcRenderer.invoke(IpcChannel.hubEntries) as Promise<HubEntry[]>,
  getHubShowcase: (): Promise<DeviceShowcaseItem[]> =>
    ipcRenderer.invoke(IpcChannel.hubShowcase) as Promise<DeviceShowcaseItem[]>,
  getHubState: (): Promise<HubViewState> => ipcRenderer.invoke(IpcChannel.hubState) as Promise<HubViewState>,
  openHub: (hubId: string): Promise<HubViewState> =>
    ipcRenderer.invoke(IpcChannel.hubOpen, { hubId }) as Promise<HubViewState>,
  openHubExternal: (hubId: string): Promise<HubViewState> =>
    ipcRenderer.invoke(IpcChannel.hubOpenExternal, { hubId }) as Promise<HubViewState>,
  closeHub: (hubId: string): Promise<HubViewState> =>
    ipcRenderer.invoke(IpcChannel.hubClose, { hubId }) as Promise<HubViewState>,
  onHubStateChanged: (listener: (state: HubViewState) => void): (() => void) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = parseEventPayload(hubViewStateSchema, payload)
      if (parsed) listener(parsed)
    }
    ipcRenderer.on(IpcChannel.hubStateChangedEvent, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.hubStateChangedEvent, handler)
    }
  },
  onHidChanged: (listener: (event: HidChangedEvent) => void): (() => void) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = parseEventPayload(hidChangedEventSchema, payload)
      if (parsed) listener(parsed)
    }
    ipcRenderer.on(IpcChannel.hidChangedEvent, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.hidChangedEvent, handler)
    }
  },
  getDevice: (deviceKey: string): Promise<DeviceDetail> =>
    ipcRenderer.invoke(IpcChannel.deviceGet, { deviceKey }) as Promise<DeviceDetail>,
  listCapabilities: (deviceKey: string): Promise<Capability[]> =>
    ipcRenderer.invoke(IpcChannel.capabilitiesList, { deviceKey }) as Promise<Capability[]>,
  readCapability: (input: ReadCapabilityInput): Promise<CapabilityValue> =>
    ipcRenderer.invoke(IpcChannel.capabilityRead, input) as Promise<CapabilityValue>,
  writeCapability: (input: WriteCapabilityInput): Promise<WriteAndVerifyResult> =>
    ipcRenderer.invoke(IpcChannel.capabilityWrite, input) as Promise<WriteAndVerifyResult>,
  onDeviceChanged: (listener: (event: DeviceChangedEvent) => void): (() => void) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = parseEventPayload(deviceChangedEventSchema, payload)
      if (parsed) listener(parsed)
    }
    ipcRenderer.on(IpcChannel.deviceChangedEvent, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.deviceChangedEvent, handler)
    }
  },
  readKeyboardReportRate: (deviceKey: string): Promise<CapabilityValue> =>
    ipcRenderer.invoke(IpcChannel.keyboardRateRead, { deviceKey }) as Promise<CapabilityValue>,
  writeKeyboardReportRate: (input: WriteCapabilityInput): Promise<WriteAndVerifyResult> =>
    ipcRenderer.invoke(IpcChannel.keyboardRateWrite, input) as Promise<WriteAndVerifyResult>,
  readKeyboardLighting: (deviceKey: string): Promise<KeyboardLightingState> =>
    ipcRenderer.invoke(IpcChannel.keyboardLightingRead, { deviceKey }) as Promise<KeyboardLightingState>,
  readKeyboardKeymap: (deviceKey: string, layer?: number): Promise<KeyboardKeymap> =>
    ipcRenderer.invoke(IpcChannel.keyboardKeymapRead, { deviceKey, ...(layer !== undefined ? { layer } : {}) }) as Promise<KeyboardKeymap>,
  changeKeyboardKeymap: (input: KeyboardKeymapChangeInput): Promise<KeyboardKeymapChangeResult> =>
    ipcRenderer.invoke(IpcChannel.keyboardKeymapChange, input) as Promise<KeyboardKeymapChangeResult>,
  listKeyboardKeymapSets: (deviceKey: string): Promise<KeyboardKeymapSetList> =>
    ipcRenderer.invoke(IpcChannel.keyboardKeymapSetsList, { deviceKey }) as Promise<KeyboardKeymapSetList>,
  saveKeyboardKeymapSet: (input: KeyboardKeymapSetSaveInput): Promise<KeyboardKeymapSetSaveResult> =>
    ipcRenderer.invoke(IpcChannel.keyboardKeymapSetSave, input) as Promise<KeyboardKeymapSetSaveResult>,
  applyKeyboardKeymapSet: (input: KeyboardKeymapSetApplyInput): Promise<KeyboardKeymapSetApplyResult> =>
    ipcRenderer.invoke(IpcChannel.keyboardKeymapSetApply, input) as Promise<KeyboardKeymapSetApplyResult>,
  renameKeyboardKeymapSet: (input: KeyboardKeymapSetRenameInput): Promise<KeyboardKeymapSetMutationResult> =>
    ipcRenderer.invoke(IpcChannel.keyboardKeymapSetRename, input) as Promise<KeyboardKeymapSetMutationResult>,
  deleteKeyboardKeymapSet: (input: KeyboardKeymapSetDeleteInput): Promise<KeyboardKeymapSetMutationResult> =>
    ipcRenderer.invoke(IpcChannel.keyboardKeymapSetDelete, input) as Promise<KeyboardKeymapSetMutationResult>,
  reapplyKeyboardKeymap: (deviceKey: string): Promise<KeyboardKeymapSetApplyResult | null> =>
    ipcRenderer.invoke(IpcChannel.keyboardKeymapReapply, { deviceKey }) as Promise<KeyboardKeymapSetApplyResult | null>,
  getKeyboardFeatureSupport: (deviceKey: string): Promise<KeyboardFeatureSupport> =>
    ipcRenderer.invoke(IpcChannel.keyboardFeatureSupport, { deviceKey }) as Promise<KeyboardFeatureSupport>,
  readKeyboardMagnetic: (deviceKey: string): Promise<KeyboardMagneticState> =>
    ipcRenderer.invoke(IpcChannel.keyboardMagneticRead, { deviceKey }) as Promise<KeyboardMagneticState>,
  changeKeyboardMagnetic: (input: KeyboardMagneticChangeInput): Promise<KeyboardMagneticChangeResult> =>
    ipcRenderer.invoke(IpcChannel.keyboardMagneticWrite, input) as Promise<KeyboardMagneticChangeResult>,
  getCatalogSnapshot: (): Promise<CatalogSnapshot> =>
    ipcRenderer.invoke(IpcChannel.catalogSnapshot) as Promise<CatalogSnapshot>,
  createCatalogGroup: (input: CatalogCreateGroupInput): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogCreateGroup, input) as Promise<CatalogActionResult>,
  updateCatalogGroup: (input: CatalogUpdateGroupInput): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogUpdateGroup, input) as Promise<CatalogActionResult>,
  deleteCatalogGroup: (id: string): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogDeleteGroup, { id }) as Promise<CatalogActionResult>,
  reorderCatalogGroups: (ids: string[]): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogReorderGroups, { ids }) as Promise<CatalogActionResult>,
  setCatalogGroupCollapsed: (input: CatalogCollapseInput): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogSetGroupCollapsed, input) as Promise<CatalogActionResult>,
  setCatalogDeviceName: (input: CatalogSetDeviceNameInput): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogSetDeviceName, input) as Promise<CatalogActionResult>,
  moveCatalogDevice: (input: CatalogMoveDeviceInput): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogMoveDevice, input) as Promise<CatalogActionResult>,
  reorderCatalogDevices: (input: CatalogReorderDevicesInput): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogReorderDevices, input) as Promise<CatalogActionResult>,
  updateCatalogSearch: (patch: CatalogSearchSettingsInput): Promise<CatalogActionResult> =>
    ipcRenderer.invoke(IpcChannel.catalogUpdateSearch, patch) as Promise<CatalogActionResult>,
  onCatalogChanged: (listener: (event: CatalogChangedEvent) => void): (() => void) => {
    const handler = (_event: unknown, payload: unknown): void => {
      // 仅含 at 的简单事件：解析异常时回退最小结构，界面仍可刷新
      const parsed = parseEventPayload(catalogChangedEventSchema, payload) ?? parseAtEvent(payload)
      if (parsed) listener(parsed)
    }
    ipcRenderer.on(IpcChannel.catalogChangedEvent, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.catalogChangedEvent, handler)
    }
  },
  getProfilesSnapshot: (): Promise<ProfilesSnapshot> =>
    ipcRenderer.invoke(IpcChannel.profileSnapshot) as Promise<ProfilesSnapshot>,
  setProfileValue: (input: ProfileSetValueInput): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileSetValue, input) as Promise<ProfileActionResult>,
  syncProfile: (deviceKey: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileSync, { deviceKey }) as Promise<ProfileActionResult>,
  createProfile: (deviceKey: string, name: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileCreate, { deviceKey, name }) as Promise<ProfileActionResult>,
  renameProfile: (deviceKey: string, profileId: string, name: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileRename, { deviceKey, profileId, name }) as Promise<ProfileActionResult>,
  duplicateProfile: (deviceKey: string, profileId: string, name?: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileDuplicate, { deviceKey, profileId, ...(name ? { name } : {}) }) as Promise<ProfileActionResult>,
  deleteProfile: (deviceKey: string, profileId: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileDelete, { deviceKey, profileId }) as Promise<ProfileActionResult>,
  setDefaultProfile: (deviceKey: string, profileId: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileSetDefault, { deviceKey, profileId }) as Promise<ProfileActionResult>,
  activateProfile: (deviceKey: string, profileId: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileActivate, { deviceKey, profileId }) as Promise<ProfileActionResult>,
  importProfile: (deviceKey: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileImport, { deviceKey }) as Promise<ProfileActionResult>,
  exportProfile: (deviceKey: string, profileId?: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileExport, { deviceKey, ...(profileId ? { profileId } : {}) }) as Promise<ProfileActionResult>,
  restoreProfileBackup: (backupId: string): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileRestore, { backupId }) as Promise<ProfileActionResult>,
  updateProfileBackupSettings: (patch: Partial<ProfileBackupSettings>): Promise<ProfileActionResult> =>
    ipcRenderer.invoke(IpcChannel.profileBackupSettings, patch) as Promise<ProfileActionResult>,
  onProfileChanged: (listener: (event: ProfileChangedEvent) => void): (() => void) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = parseEventPayload(profileChangedEventSchema, payload)
      if (parsed) listener(parsed)
    }
    ipcRenderer.on(IpcChannel.profileChangedEvent, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.profileChangedEvent, handler)
    }
  },
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke(IpcChannel.settingsGet) as Promise<AppSettings>,
  updateSettings: (patch: SettingsPatch): Promise<SettingsUpdateResult> =>
    ipcRenderer.invoke(IpcChannel.settingsUpdate, patch) as Promise<SettingsUpdateResult>,
  onSettingsChanged: (listener: (event: SettingsChangedEvent) => void): (() => void) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = parseEventPayload(settingsChangedEventSchema, payload)
      if (parsed) listener(parsed)
    }
    ipcRenderer.on(IpcChannel.settingsChangedEvent, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.settingsChangedEvent, handler)
    }
  },
  pickExecutable: (): Promise<PickedExecutable | null> =>
    ipcRenderer.invoke(IpcChannel.automationPickExecutable) as Promise<PickedExecutable | null>,
  resourceHub: {
    getStatus: (): Promise<ResourceHubSnapshot> =>
      ipcRenderer.invoke(IpcChannel.resourceHubStatus) as Promise<ResourceHubSnapshot>,
    check: (): Promise<ResourceHubAction> =>
      ipcRenderer.invoke(IpcChannel.resourceHubCheck) as Promise<ResourceHubAction>,
    getUpdateStatus: (): Promise<ResourceHubSnapshot> =>
      ipcRenderer.invoke(IpcChannel.updateStatus) as Promise<ResourceHubSnapshot>,
    checkUpdates: (): Promise<ResourceHubAction> =>
      ipcRenderer.invoke(IpcChannel.updateCheck) as Promise<ResourceHubAction>,
    downloadUpdate: (input: UpdateVersionInput): Promise<ResourceHubAction> =>
      ipcRenderer.invoke(IpcChannel.updateDownload, input) as Promise<ResourceHubAction>,
    openInstaller: (input: UpdateVersionInput): Promise<ResourceHubAction> =>
      ipcRenderer.invoke(IpcChannel.updateOpen, input) as Promise<ResourceHubAction>,
    listAdapters: (): Promise<AdapterListView> =>
      ipcRenderer.invoke(IpcChannel.adapterList) as Promise<AdapterListView>,
    previewImport: (): Promise<AdapterPreviewResult> =>
      ipcRenderer.invoke(IpcChannel.adapterPreviewImport) as Promise<AdapterPreviewResult>,
    confirmImport: (input: AdapterConfirmInput): Promise<ResourceHubAction> =>
      ipcRenderer.invoke(IpcChannel.adapterConfirmImport, input) as Promise<ResourceHubAction>,
    revokeAdapter: (adapterId: string): Promise<ResourceHubAction> =>
      ipcRenderer.invoke(IpcChannel.adapterRevoke, { adapterId }) as Promise<ResourceHubAction>,
    checkAdapterUpdates: (): Promise<ResourceHubAction> =>
      ipcRenderer.invoke(IpcChannel.adapterCheckUpdates) as Promise<ResourceHubAction>,
    applyAdapterUpdate: (input: AdapterApplyInput): Promise<AdapterApplyResult> =>
      ipcRenderer.invoke(IpcChannel.adapterApplyUpdate, input) as Promise<AdapterApplyResult>,
    onChanged: (listener: (event: ResourceChangedEvent) => void): (() => void) => {
      // 仅含 at 的简单事件：最小结构校验 + 异常不逃逸（payload 由主进程构造）
      const handler = (_event: unknown, payload: unknown): void => {
        const parsed = parseAtEvent(payload)
        if (parsed) listener(parsed)
      }
      ipcRenderer.on(IpcChannel.resourceHubChangedEvent, handler)
      return () => {
        ipcRenderer.removeListener(IpcChannel.resourceHubChangedEvent, handler)
      }
    },
  },
  mock: {
    setScenario: (scenario: MockScenario): Promise<void> =>
      ipcRenderer.invoke(IpcChannel.mockSetScenario, scenario) as Promise<void>,
    getScenario: (): Promise<MockScenario> => ipcRenderer.invoke(IpcChannel.mockGetScenario) as Promise<MockScenario>,
    setDeviceConnected: (deviceKey: string, connected: boolean): Promise<void> =>
      ipcRenderer.invoke(IpcChannel.mockSetConnected, { deviceKey, connected }) as Promise<void>,
  },
  adapterPlatform: {
    /** 统一设备快照：真实设备 + 虚拟设备 + 目录/适配器/通信日志（虚拟数据仅内存态）。 */
    snapshot: (): Promise<AdapterPlatformSnapshot> =>
      ipcRenderer.invoke(IpcChannel.adapterPlatformSnapshot) as Promise<AdapterPlatformSnapshot>,
    read: (input: AdapterCapabilityReadInput): Promise<AdapterCapabilityReadResult> =>
      ipcRenderer.invoke(IpcChannel.adapterPlatformRead, input) as Promise<AdapterCapabilityReadResult>,
    write: (input: AdapterCapabilityWriteInput): Promise<AdapterCapabilityWriteResult> =>
      ipcRenderer.invoke(IpcChannel.adapterPlatformWrite, input) as Promise<AdapterCapabilityWriteResult>,
    virtual: (input: VirtualAction): Promise<AdapterPlatformSnapshot> =>
      ipcRenderer.invoke(IpcChannel.adapterPlatformVirtual, input) as Promise<AdapterPlatformSnapshot>,
    catalogUpdate: (input: CatalogUpdateInput): Promise<CatalogUpdateStatus> =>
      ipcRenderer.invoke(IpcChannel.adapterPlatformCatalogUpdate, input) as Promise<CatalogUpdateStatus>,
  },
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
