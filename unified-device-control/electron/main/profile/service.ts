import type {
  CapabilityId,
  ProfileActionResult,
  ProfileBackupSettings,
  ProfileDevice,
  ProfileExportInput,
  ProfileSetValueInput,
  ProfileStatus,
  ProfileView,
  ProfilesSnapshot,
  WriteAndVerifyResult,
} from '../../shared/contracts'
import type { KeyboardControlService } from '../control/keyboard-control'
import type { IdentityService } from '../identity/service'
import {
  findProfileDevice,
  profileDeviceDefs,
  validateCapabilityValue,
  type ProfileDeviceDef,
} from './capabilities'
import { ProfileError, type DeviceProfileRecord, type ProfileStore } from './store'

interface ProfileValueLike { capabilityId: string; value: number | boolean; sync: string }

export interface ProfileServiceDeps {
  store: ProfileStore
  identity: Pick<IdentityService, 'map'>
  keyboard: Pick<KeyboardControlService, 'readReportRate' | 'writeReportRate'>
  emit?: (deviceKey: string) => void
}

function isUnsynced(record: ProfileValueLike): boolean {
  return record.sync === 'pending' || record.sync === 'failed'
}

/**
 * C1 配置档案服务：
 * - 每设备独立档案（默认配置 + 用户配置），本地 JSON 持久化；
 * - 修改值后自动保存并自动尝试写入已验证能力，写入结果以回读为准；
 * - 设备断开时保存为待同步，重连后自动尝试写入；
 * - 自动/定期备份（默认保留 7 份）、恢复、导入导出。
 */
export class ProfileService {
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly store: ProfileStore
  private readonly identity: Pick<IdentityService, 'map'>
  private readonly keyboard: Pick<KeyboardControlService, 'readReportRate' | 'writeReportRate'>
  private readonly emit: (deviceKey: string) => void

  constructor(deps: ProfileServiceDeps) {
    this.store = deps.store
    this.identity = deps.identity
    this.keyboard = deps.keyboard
    this.emit = deps.emit ?? (() => undefined)
  }

  private async connectedModelKeys(): Promise<Map<string, string>> {
    const map = new Map<string, string>()
    try {
      const identities = await this.identity.map()
      for (const identity of identities) {
        const modelId =
          identity.modelId ??
          (identity.status === 'identified' && identity.candidates.length === 1
            ? identity.candidates[0]?.modelId
            : undefined)
        if (modelId && !map.has(modelId)) map.set(modelId, identity.deviceKey)
      }
    } catch {
      // 身份枚举失败按未连接处理
    }
    return map
  }

  /**
   * 本机「应展示/应建默认档案」的型号：当前真实连接，或本地已有持久化档案。
   * 全新电脑/未连接任何已验证型号时不凭空播种开发机型号（否则配置档案页会出现从未连接过的 RS7）；
   * 已有档案在设备断开后仍保留可见，不删除任何用户配置或历史资料。
   */
  private visibleDefs(connected: ReadonlyMap<string, string>): ProfileDeviceDef[] {
    return profileDeviceDefs().filter(
      (def) => connected.has(def.modelId) || this.store.profilesFor(def.deviceKey).length > 0,
    )
  }

  private ensureDefaultsFor(defs: readonly ProfileDeviceDef[]): void {
    for (const def of defs) this.store.ensureDefault(def.deviceKey, def.modelId)
  }

  private statusFor(profile: DeviceProfileRecord, activeId: string): ProfileStatus {
    if (profile.id !== activeId) return 'local-only'
    const values = Object.values(profile.values)
    if (values.length === 0) return 'local-only'
    if (values.some((value) => value.sync === 'failed')) return 'failed'
    if (values.some((value) => isUnsynced(value))) return 'pending'
    return 'applied'
  }

  private buildDeviceView(def: ProfileDeviceDef, connected: boolean): ProfileDevice {
    const active = this.store.activeProfileFor(def.deviceKey) ?? this.store.ensureDefault(def.deviceKey, def.modelId)
    const profiles = this.store.profilesFor(def.deviceKey).map<ProfileView>((profile) => {
      const values = def.capabilities
        .map((cap) => profile.values[cap.id as string])
        .filter((value): value is NonNullable<typeof value> => value !== undefined)
        .map((value) => ({
          capabilityId: value.capabilityId as CapabilityId,
          value: value.value,
          sync: value.sync,
          updatedAt: value.updatedAt,
          ...(value.appliedAt ? { appliedAt: value.appliedAt } : {}),
          ...(value.error ? { error: value.error } : {}),
        }))
      return {
        id: profile.id,
        name: profile.name,
        isDefault: profile.isDefault,
        isActive: profile.id === active.id,
        values,
        status: this.statusFor(profile, active.id),
        updatedAt: profile.updatedAt,
      }
    })
    const capability = def.capabilities[0]
    if (!capability) throw new ProfileError('该型号没有可用的已验证能力')
    return {
      deviceKey: def.deviceKey,
      modelId: def.modelId,
      displayName: def.displayName,
      brand: def.brand,
      kind: def.kind,
      connected,
      capability: {
        id: capability.id,
        label: capability.label,
        options: capability.options ?? [],
        unit: capability.unit,
      },
      activeProfileId: active.id,
      profiles,
    }
  }

  /** 空白的当前配置在设备连接时回填设备当前值（作为配置基线），避免默认配置显示为空。 */
  private async baselineMissing(
    connected: ReadonlyMap<string, string>,
    defs: readonly ProfileDeviceDef[],
  ): Promise<void> {
    for (const def of defs) {
      const connectedKey = connected.get(def.modelId)
      if (!connectedKey) continue
      const active = this.store.activeProfileFor(def.deviceKey)
      if (!active || Object.keys(active.values).length > 0) continue
      const capability = def.capabilities[0]
      if (!capability || capability.id !== 'keyboard.polling_rate') continue
      try {
        const current = await this.keyboard.readReportRate(connectedKey)
        if (typeof current.value !== 'number' || !validateCapabilityValue(capability, current.value)) continue
        this.store.setValue(def.deviceKey, capability.id, current.value)
        this.store.settleValue(def.deviceKey, active.id, capability.id, 'applied')
        this.emit(def.deviceKey)
      } catch {
        // 读取失败不阻断快照；下次连接/刷新时再回填
      }
    }
  }

  async snapshot(): Promise<ProfilesSnapshot> {
    const connected = await this.connectedModelKeys()
    const defs = this.visibleDefs(connected)
    this.ensureDefaultsFor(defs)
    await this.baselineMissing(connected, defs)
    return {
      devices: defs.map((def) => this.buildDeviceView(def, connected.has(def.modelId))),
      backupSettings: this.store.backupSettings(),
      backups: this.store.listBackups(),
    }
  }

  private backupOnChange(): void {
    if (this.store.backupSettings().onChange) this.store.createBackup('change')
  }

  private messageFor(result: WriteAndVerifyResult | null, connected: boolean): { ok: boolean; message: string } {
    if (!connected) return { ok: true, message: '已保存，等待设备连接' }
    if (!result) return { ok: true, message: '已保存' }
    if (result.status === 'verified') return { ok: true, message: '已应用到设备' }
    if (result.status === 'mismatch') return { ok: false, message: '回读不一致，已恢复原值' }
    if (result.status === 'rejected') {
      return {
        ok: false,
        message: result.errorCode === 'DEVICE_NOT_VERIFIED' ? '能力未验证，无法写入' : '无法写入',
      }
    }
    return { ok: false, message: '同步失败，请重试' }
  }

  /** 写入当前配置里未同步（pending/failed）的值；返回最后一次写入结果。 */
  private async syncActive(
    def: ProfileDeviceDef,
    connectedKey: string,
  ): Promise<{ result: WriteAndVerifyResult | null; attempted: boolean }> {
    const active = this.store.activeProfileFor(def.deviceKey)
    if (!active) return { result: null, attempted: false }
    const pending = Object.values(active.values).filter(isUnsynced)
    let last: WriteAndVerifyResult | null = null
    let attempted = false
    for (const record of pending) {
      const capability = def.capabilities.find((cap) => cap.id === record.capabilityId)
      if (!capability) {
        this.store.settleValue(def.deviceKey, active.id, record.capabilityId, 'failed', '能力未验证')
        continue
      }
      attempted = true
      let result: WriteAndVerifyResult
      try {
        result = await this.keyboard.writeReportRate({
          deviceKey: connectedKey,
          capabilityId: capability.id,
          value: record.value,
        })
      } catch (error) {
        result = {
          deviceKey: connectedKey,
          capabilityId: capability.id,
          status: 'error',
          requestedValue: record.value,
          errorCode: 'WRITE_REJECTED',
          message: error instanceof Error ? error.message : String(error),
        }
      }
      last = result
      if (result.status === 'verified') {
        this.store.settleValue(def.deviceKey, active.id, record.capabilityId, 'applied')
      } else if (result.status === 'mismatch') {
        this.store.settleValue(def.deviceKey, active.id, record.capabilityId, 'failed', '回读不一致')
      } else if (result.status === 'rejected') {
        this.store.settleValue(
          def.deviceKey,
          active.id,
          record.capabilityId,
          'failed',
          result.errorCode === 'DEVICE_NOT_VERIFIED' ? '能力未验证' : '无法写入',
        )
      } else {
        this.store.settleValue(def.deviceKey, active.id, record.capabilityId, 'failed', '写入失败')
      }
    }
    return { result: last, attempted }
  }

  private async guard(_deviceKey: string, task: () => Promise<ProfileActionResult>): Promise<ProfileActionResult> {
    try {
      return await task()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { ok: false, message, snapshot: await this.snapshot(), result: null }
    }
  }

  private async resultAfter(deviceKey: string, ok: boolean, message: string, result: WriteAndVerifyResult | null): Promise<ProfileActionResult> {
    this.emit(deviceKey)
    return { ok, message, snapshot: await this.snapshot(), result }
  }

  setValue(input: ProfileSetValueInput): Promise<ProfileActionResult> {
    return this.guard(input.deviceKey, async () => {
      const def = findProfileDevice(input.deviceKey)
      if (!def) return this.resultAfter(input.deviceKey, false, '该设备暂不支持配置档案', null)
      const capability = def.capabilities.find((cap) => cap.id === input.capabilityId)
      if (!capability) return this.resultAfter(input.deviceKey, false, '该能力尚未通过验证，不能保存', null)
      if (!validateCapabilityValue(capability, input.value)) {
        return this.resultAfter(input.deviceKey, false, '取值不在允许范围', null)
      }
      this.store.ensureDefault(def.deviceKey, def.modelId)
      this.store.setValue(def.deviceKey, input.capabilityId, input.value)
      this.backupOnChange()
      const connectedKey = (await this.connectedModelKeys()).get(def.modelId) ?? null
      let result: WriteAndVerifyResult | null = null
      if (connectedKey) result = (await this.syncActive(def, connectedKey)).result
      const outcome = this.messageFor(result, connectedKey !== null)
      return this.resultAfter(def.deviceKey, outcome.ok, outcome.message, result)
    })
  }

  syncPending(deviceKey: string): Promise<ProfileActionResult> {
    return this.guard(deviceKey, async () => {
      const def = findProfileDevice(deviceKey)
      if (!def) return this.resultAfter(deviceKey, false, '该设备暂不支持配置档案', null)
      this.store.ensureDefault(def.deviceKey, def.modelId)
      const connectedKey = (await this.connectedModelKeys()).get(def.modelId) ?? null
      if (!connectedKey) return this.resultAfter(deviceKey, false, '设备未连接', null)
      const synced = await this.syncActive(def, connectedKey)
      if (!synced.attempted) return this.resultAfter(deviceKey, true, '已是最新', null)
      const outcome = this.messageFor(synced.result, true)
      return this.resultAfter(deviceKey, outcome.ok, outcome.message, synced.result)
    })
  }

  activate(deviceKey: string, profileId: string): Promise<ProfileActionResult> {
    return this.guard(deviceKey, async () => {
      const def = findProfileDevice(deviceKey)
      if (!def) return this.resultAfter(deviceKey, false, '该设备暂不支持配置档案', null)
      this.store.ensureDefault(def.deviceKey, def.modelId)
      const target = this.store.setActive(def.deviceKey, profileId)
      this.backupOnChange()
      const connectedKey = (await this.connectedModelKeys()).get(def.modelId) ?? null
      const hasValues = Object.keys(target.values).length > 0
      if (!connectedKey) {
        return this.resultAfter(deviceKey, true, hasValues ? '已切换，等待设备连接' : '已切换', null)
      }
      const synced = await this.syncActive(def, connectedKey)
      if (!synced.attempted) return this.resultAfter(deviceKey, true, '已切换', null)
      const outcome = this.messageFor(synced.result, true)
      return this.resultAfter(deviceKey, outcome.ok, outcome.ok ? '已切换并应用到设备' : outcome.message, synced.result)
    })
  }

  /**
   * 自动切换专用激活（C2 接线）：
   * - 不生成“更改时备份”（避免每次切窗刷掉保留份数）；
   * - 设备未连接：本地切换（值标 pending），返回 true；
   * - 已连接：写入并回读；成功返回 true；失败/回读不一致返回 false，并把活动配置回退到切换前（不触发写入），供控制器冷却后重试；
   * - 设备/配置不存在或异常返回 false（不抛出）。
   */
  async activateForAutomation(deviceKey: string, profileId: string): Promise<boolean> {
    const def = findProfileDevice(deviceKey)
    if (!def) return false
    try {
      this.store.ensureDefault(def.deviceKey, def.modelId)
      const previousId = this.store.activeProfileFor(def.deviceKey)?.id ?? null
      if (previousId === profileId) {
        // 已是活动配置：仅在仍有待同步值且设备在线时尝试写入（重连/上次失败后的重试）
        const connectedKey = (await this.connectedModelKeys()).get(def.modelId) ?? null
        if (!connectedKey) return true
        const active = this.store.activeProfileFor(def.deviceKey)
        if (!active || !Object.values(active.values).some(isUnsynced)) return true
        const synced = await this.syncActive(def, connectedKey)
        this.emit(def.deviceKey)
        return !synced.attempted || synced.result?.status === 'verified'
      }
      this.store.setActive(def.deviceKey, profileId)
      const connectedKey = (await this.connectedModelKeys()).get(def.modelId) ?? null
      if (!connectedKey) {
        this.emit(def.deviceKey)
        return true
      }
      const synced = await this.syncActive(def, connectedKey)
      if (!synced.attempted || synced.result?.status === 'verified') {
        this.emit(def.deviceKey)
        return true
      }
      // 写入失败/回读不一致：活动配置回退到切换前（不写入），保留失败记录供重试
      if (previousId && previousId !== profileId) {
        try {
          this.store.setActive(def.deviceKey, previousId)
        } catch {
          // 回退失败时保持当前状态，返回 false 让控制器重试
        }
      }
      this.emit(def.deviceKey)
      return false
    } catch {
      this.emit(deviceKey)
      return false
    }
  }
  create(deviceKey: string, name: string): Promise<ProfileActionResult> {
    return this.guard(deviceKey, async () => {
      const def = findProfileDevice(deviceKey)
      if (!def) return this.resultAfter(deviceKey, false, '该设备暂不支持配置档案', null)
      this.store.ensureDefault(def.deviceKey, def.modelId)
      const source = this.store.activeProfileFor(def.deviceKey)
      const values: Record<string, number | boolean> = {}
      for (const record of Object.values(source?.values ?? {})) {
        const capability = def.capabilities.find((cap) => cap.id === record.capabilityId)
        if (capability && validateCapabilityValue(capability, record.value)) values[record.capabilityId] = record.value
      }
      if (Object.keys(values).length === 0) {
        const connectedKey = (await this.connectedModelKeys()).get(def.modelId) ?? null
        const first = def.capabilities[0]
        if (connectedKey && first && first.id === 'keyboard.polling_rate') {
          try {
            const current = await this.keyboard.readReportRate(connectedKey)
            if (typeof current.value === 'number') values[first.id] = current.value
          } catch {
            // 读取失败时创建空配置，待激活时再写入
          }
        }
      }
      this.store.create(def.deviceKey, def.modelId, name, values)
      this.backupOnChange()
      return this.resultAfter(deviceKey, true, '已创建配置', null)
    })
  }

  rename(deviceKey: string, profileId: string, name: string): Promise<ProfileActionResult> {
    return this.guard(deviceKey, async () => {
      const def = findProfileDevice(deviceKey)
      if (!def) return this.resultAfter(deviceKey, false, '该设备暂不支持配置档案', null)
      this.store.rename(def.deviceKey, profileId, name)
      this.backupOnChange()
      return this.resultAfter(deviceKey, true, '已重命名', null)
    })
  }

  duplicate(deviceKey: string, profileId: string, name?: string): Promise<ProfileActionResult> {
    return this.guard(deviceKey, async () => {
      const def = findProfileDevice(deviceKey)
      if (!def) return this.resultAfter(deviceKey, false, '该设备暂不支持配置档案', null)
      this.store.duplicate(def.deviceKey, profileId, name)
      this.backupOnChange()
      return this.resultAfter(deviceKey, true, '已复制配置', null)
    })
  }

  remove(deviceKey: string, profileId: string): Promise<ProfileActionResult> {
    return this.guard(deviceKey, async () => {
      const def = findProfileDevice(deviceKey)
      if (!def) return this.resultAfter(deviceKey, false, '该设备暂不支持配置档案', null)
      this.store.remove(def.deviceKey, profileId)
      this.backupOnChange()
      return this.resultAfter(deviceKey, true, '已删除配置', null)
    })
  }

  setDefault(deviceKey: string, profileId: string): Promise<ProfileActionResult> {
    return this.guard(deviceKey, async () => {
      const def = findProfileDevice(deviceKey)
      if (!def) return this.resultAfter(deviceKey, false, '该设备暂不支持配置档案', null)
      this.store.setDefault(def.deviceKey, profileId)
      this.backupOnChange()
      return this.resultAfter(deviceKey, true, '已设为默认', null)
    })
  }

  importProfile(deviceKey: string, text: string): Promise<ProfileActionResult> {
    return this.guard(deviceKey, async () => {
      const def = findProfileDevice(deviceKey)
      if (!def) return this.resultAfter(deviceKey, false, '该设备暂不支持配置档案', null)
      this.store.ensureDefault(def.deviceKey, def.modelId)
      const imported = this.store.importText(def.modelId, text, def.capabilities)
      this.store.create(def.deviceKey, def.modelId, imported.name, imported.values)
      this.backupOnChange()
      return this.resultAfter(deviceKey, true, '已导入配置', null)
    })
  }

  exportProfileText(input: ProfileExportInput): { text: string; fileName: string } {
    const def = findProfileDevice(input.deviceKey)
    if (!def) throw new ProfileError('该设备暂不支持配置档案')
    const profile = input.profileId ? this.store.find(def.deviceKey, input.profileId) : this.store.activeProfileFor(def.deviceKey)
    if (!profile) throw new ProfileError('配置不存在')
    const text = this.store.exportText(def.deviceKey, profile.id, { modelId: def.modelId, brand: def.brand })
    const safe = profile.name.replace(/[\\/:*?"<>|]/g, '_')
    return { text, fileName: `${def.brand}-${safe}.json` }
  }

  restore(backupId: string): Promise<ProfileActionResult> {
    return this.guard('restore', async () => {
      // 先校验并把目标备份读入内存：不存在/损坏时立即失败，不创建新备份、不删除任何既有备份
      const payload = this.store.readBackup(backupId)
      // 恢复前为当前状态留一份备份；即使保留份数裁剪掉目标文件，内存中的目标内容仍可恢复
      this.store.createBackup('manual')
      this.store.applyBackup(payload)
      this.store.markAllPending()
      const connected = await this.connectedModelKeys()
      this.ensureDefaultsFor(this.visibleDefs(connected))
      let ok = true
      let message = '已恢复备份，等待设备连接'
      let lastResult: WriteAndVerifyResult | null = null
      let syncedAny = false
      for (const def of profileDeviceDefs()) {
        const connectedKey = connected.get(def.modelId)
        if (!connectedKey) continue
        const synced = await this.syncActive(def, connectedKey)
        if (!synced.attempted) continue
        syncedAny = true
        lastResult = synced.result
        const outcome = this.messageFor(synced.result, true)
        if (!outcome.ok) { ok = false; message = outcome.message }
        this.emit(def.deviceKey)
      }
      if (syncedAny && ok) message = '已恢复备份并应用到设备'
      return this.resultAfter('restore', ok, message, lastResult)
    })
  }

  updateBackupSettings(patch: Partial<ProfileBackupSettings>): Promise<ProfileActionResult> {
    return this.guard('backup-settings', async () => {
      this.store.updateBackupSettings(patch)
      this.schedulePeriodic()
      return this.resultAfter('backup-settings', true, '已保存备份设置', null)
    })
  }

  /** 设备重新连接（added 事件）时自动尝试写入待同步配置。 */
  async syncOnReconnect(deviceKeys: string[]): Promise<void> {
    if (deviceKeys.length === 0) return
    try {
      const identities = await this.identity.map()
      for (const identity of identities) {
        if (!deviceKeys.includes(identity.deviceKey)) continue
        const modelId =
          identity.modelId ??
          (identity.status === 'identified' && identity.candidates.length === 1
            ? identity.candidates[0]?.modelId
            : undefined)
        const def = modelId ? profileDeviceDefs().find((item) => item.modelId === modelId) : undefined
        if (!def) continue
        this.store.ensureDefault(def.deviceKey, def.modelId)
        const active = this.store.activeProfileFor(def.deviceKey)
        if (!active || !Object.values(active.values).some(isUnsynced)) continue
        await this.syncActive(def, identity.deviceKey)
        this.emit(def.deviceKey)
      }
    } catch {
      // 自动同步失败不打断设备发现/界面；状态保留为 failed 供手动重试
    }
  }

  /** 启动后对已连接设备尝试同步待处理配置（首次扫描不产生 added 事件）。 */
  async syncAllConnected(): Promise<void> {
    try {
      const connected = await this.connectedModelKeys()
      for (const def of profileDeviceDefs()) {
        const connectedKey = connected.get(def.modelId)
        if (!connectedKey) continue
        this.store.ensureDefault(def.deviceKey, def.modelId)
        const active = this.store.activeProfileFor(def.deviceKey)
        if (!active || !Object.values(active.values).some(isUnsynced)) continue
        await this.syncActive(def, connectedKey)
        this.emit(def.deviceKey)
      }
    } catch {
      // 同上：自动同步失败不阻断启动
    }
  }

  startPeriodicBackups(): void {
    this.schedulePeriodic()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private schedulePeriodic(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    const settings = this.store.backupSettings()
    if (!settings.periodic) return
    const interval = Math.min(1440, Math.max(1, settings.intervalMinutes)) * 60_000
    this.timer = setInterval(() => this.periodicTick(), interval)
    this.timer.unref?.()
  }

  /** 定期备份：仅当配置在上次备份后有变化时生成一份。 */
  periodicTick(): void {
    try {
      const settings = this.store.backupSettings()
      if (!settings.periodic) return
      const state = this.store.state()
      if (state.profiles.length === 0) return
      const latest = this.store.listBackups()[0]
      if (!latest || latest.at < state.updatedAt) {
        const backup = this.store.createBackup('periodic')
        if (backup) this.emit(backup.profileCount > 0 ? 'backup' : 'backup')
      }
    } catch {
      // 定期备份失败不打断主流程
    }
  }
}
