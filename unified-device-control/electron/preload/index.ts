import { contextBridge, ipcRenderer } from 'electron'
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
  IdentityResult,
  KeyboardLightingState,
  MockScenario,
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
      const parsed = hubViewStateSchema.safeParse(payload)
      if (parsed.success) listener(parsed.data)
    }
    ipcRenderer.on(IpcChannel.hubStateChangedEvent, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.hubStateChangedEvent, handler)
    }
  },
  onHidChanged: (listener: (event: HidChangedEvent) => void): (() => void) => {
    const handler = (_event: unknown, payload: unknown): void => {
      const parsed = hidChangedEventSchema.safeParse(payload)
      if (parsed.success) listener(parsed.data)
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
      const parsed = deviceChangedEventSchema.safeParse(payload)
      if (parsed.success) listener(parsed.data)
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
      const parsed = catalogChangedEventSchema.safeParse(payload)
      if (parsed.success) listener(parsed.data)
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
      const parsed = profileChangedEventSchema.safeParse(payload)
      if (parsed.success) listener(parsed.data)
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
      const parsed = settingsChangedEventSchema.safeParse(payload)
      if (parsed.success) listener(parsed.data)
    }
    ipcRenderer.on(IpcChannel.settingsChangedEvent, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.settingsChangedEvent, handler)
    }
  },
  pickExecutable: (): Promise<PickedExecutable | null> =>
    ipcRenderer.invoke(IpcChannel.automationPickExecutable) as Promise<PickedExecutable | null>,
  mock: {
    setScenario: (scenario: MockScenario): Promise<void> =>
      ipcRenderer.invoke(IpcChannel.mockSetScenario, scenario) as Promise<void>,
    getScenario: (): Promise<MockScenario> => ipcRenderer.invoke(IpcChannel.mockGetScenario) as Promise<MockScenario>,
    setDeviceConnected: (deviceKey: string, connected: boolean): Promise<void> =>
      ipcRenderer.invoke(IpcChannel.mockSetConnected, { deviceKey, connected }) as Promise<void>,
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
