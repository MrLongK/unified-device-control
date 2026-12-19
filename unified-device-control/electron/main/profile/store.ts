import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProfileBackupEntry, ProfileBackupSettings, ProfileSyncState } from '../../shared/contracts'
import { validateCapabilityValue, type VerifiedCapabilityDef } from './capabilities'

export const PROFILE_SCHEMA_VERSION = 1 as const
export const PROFILE_NAME_MAX = 24
export const DEFAULT_BACKUP_SETTINGS: ProfileBackupSettings = {
  onChange: true,
  periodic: true,
  intervalMinutes: 30,
  retain: 7,
}

export class ProfileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProfileError'
  }
}

export interface ProfileValueRecord {
  capabilityId: string
  value: number | boolean
  sync: ProfileSyncState
  updatedAt: string
  appliedAt?: string
  error?: string
}

export interface DeviceProfileRecord {
  id: string
  name: string
  deviceKey: string
  modelId: string
  isDefault: boolean
  values: Record<string, ProfileValueRecord>
  createdAt: string
  updatedAt: string
}

export interface ProfileState {
  schemaVersion: typeof PROFILE_SCHEMA_VERSION
  profiles: DeviceProfileRecord[]
  activeByDevice: Record<string, string>
  backup: ProfileBackupSettings
  updatedAt: string
}

export interface BackupRecord {
  schemaVersion: typeof PROFILE_SCHEMA_VERSION
  createdAt: string
  reason: ProfileBackupEntry['reason']
  profiles: DeviceProfileRecord[]
  activeByDevice: Record<string, string>
}

export interface ImportedProfile {
  name: string
  values: Record<string, number | boolean>
}

function emptyState(now: string): ProfileState {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    profiles: [],
    activeByDevice: {},
    backup: { ...DEFAULT_BACKUP_SETTINGS },
    updatedAt: now,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeBackupSettings(input: unknown): ProfileBackupSettings {
  if (!isRecord(input)) return { ...DEFAULT_BACKUP_SETTINGS }
  const interval = typeof input.intervalMinutes === 'number' && Number.isFinite(input.intervalMinutes)
    ? Math.min(1440, Math.max(1, Math.trunc(input.intervalMinutes)))
    : DEFAULT_BACKUP_SETTINGS.intervalMinutes
  const retain = typeof input.retain === 'number' && Number.isFinite(input.retain)
    ? Math.min(50, Math.max(1, Math.trunc(input.retain)))
    : DEFAULT_BACKUP_SETTINGS.retain
  return {
    onChange: typeof input.onChange === 'boolean' ? input.onChange : DEFAULT_BACKUP_SETTINGS.onChange,
    periodic: typeof input.periodic === 'boolean' ? input.periodic : DEFAULT_BACKUP_SETTINGS.periodic,
    intervalMinutes: interval,
    retain,
  }
}

function normalizeState(input: unknown, now: string): ProfileState {
  if (!isRecord(input)) return emptyState(now)
  const profiles: DeviceProfileRecord[] = []
  if (Array.isArray(input.profiles)) {
    for (const item of input.profiles) {
      if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') continue
      if (typeof item.deviceKey !== 'string' || typeof item.modelId !== 'string') continue
      const values: Record<string, ProfileValueRecord> = {}
      if (isRecord(item.values)) {
        for (const [capabilityId, value] of Object.entries(item.values)) {
          if (!isRecord(value)) continue
          if (typeof value.value !== 'number' && typeof value.value !== 'boolean') continue
          values[capabilityId] = {
            capabilityId,
            value: value.value,
            sync: value.sync === 'applied' || value.sync === 'failed' || value.sync === 'local-only' ? value.sync : 'pending',
            updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : now,
            ...(typeof value.appliedAt === 'string' ? { appliedAt: value.appliedAt } : {}),
            ...(typeof value.error === 'string' ? { error: value.error } : {}),
          }
        }
      }
      profiles.push({
        id: item.id,
        name: item.name,
        deviceKey: item.deviceKey,
        modelId: item.modelId,
        isDefault: item.isDefault === true,
        values,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : now,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : now,
      })
    }
  }
  const activeByDevice: Record<string, string> = {}
  if (isRecord(input.activeByDevice)) {
    for (const [key, value] of Object.entries(input.activeByDevice)) {
      if (typeof value === 'string') activeByDevice[key] = value
    }
  }
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    profiles,
    activeByDevice,
    backup: normalizeBackupSettings(input.backup),
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : now,
  }
}

function cloneState(state: ProfileState): ProfileState {
  return JSON.parse(JSON.stringify(state)) as ProfileState
}

/** 本地配置档案存储：JSON 文件（userData）+ 备份目录；不保存任何原始 HID 报文。 */
export class ProfileStore {
  private readonly filePath: string
  private readonly backupDir: string
  private loaded: ProfileState | null = null
  private sequence = 0

  constructor(
    private readonly dir: string,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.filePath = join(dir, 'profiles.json')
    this.backupDir = join(dir, 'profile-backups')
  }

  private now(): string {
    return this.clock().toISOString()
  }

  private newId(prefix: string): string {
    this.sequence += 1
    return `${prefix}-${this.clock().getTime().toString(36)}-${this.sequence.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  }

  private load(): ProfileState {
    if (this.loaded) return this.loaded
    const now = this.now()
    if (!existsSync(this.filePath)) {
      this.loaded = emptyState(now)
      return this.loaded
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, 'utf8'))
      this.loaded = normalizeState(parsed, now)
      return this.loaded
    } catch {
      try {
        renameSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`)
      } catch {
        // 保留损坏文件不影响启动
      }
      this.loaded = emptyState(now)
      return this.loaded
    }
  }

  private persist(state: ProfileState): void {
    state.updatedAt = this.now()
    mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.filePath}.tmp`
    writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
    try {
      renameSync(tmp, this.filePath)
    } catch {
      writeFileSync(this.filePath, JSON.stringify(state, null, 2), 'utf8')
      try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
    }
    this.loaded = state
  }

  state(): ProfileState {
    return cloneState(this.load())
  }

  profilesFor(deviceKey: string): DeviceProfileRecord[] {
    return this.load().profiles.filter((profile) => profile.deviceKey === deviceKey)
  }

  find(deviceKey: string, profileId: string): DeviceProfileRecord | undefined {
    return this.load().profiles.find((profile) => profile.deviceKey === deviceKey && profile.id === profileId)
  }

  activeProfileFor(deviceKey: string): DeviceProfileRecord | undefined {
    const state = this.load()
    const activeId = state.activeByDevice[deviceKey]
    const list = state.profiles.filter((profile) => profile.deviceKey === deviceKey)
    return list.find((profile) => profile.id === activeId) ?? list.find((profile) => profile.isDefault) ?? list[0]
  }

  /** 为尚无档案的设备创建默认配置（空值；已连接时由服务回填当前设备值）。 */
  ensureDefault(deviceKey: string, modelId: string): DeviceProfileRecord {
    const existing = this.profilesFor(deviceKey)
    if (existing.length > 0) {
      const state = this.load()
      let changed = false
      if (!existing.some((profile) => profile.isDefault)) {
        const first = existing[0]
        if (first) { first.isDefault = true; changed = true }
      }
      if (!state.activeByDevice[deviceKey] || !existing.some((p) => p.id === state.activeByDevice[deviceKey])) {
        const fallback = existing.find((p) => p.isDefault) ?? existing[0]
        if (fallback) { state.activeByDevice[deviceKey] = fallback.id; changed = true }
      }
      if (changed) this.persist(state)
      return this.activeProfileFor(deviceKey) as DeviceProfileRecord
    }
    const state = this.load()
    const now = this.now()
    const record: DeviceProfileRecord = {
      id: this.newId('profile'),
      name: '默认配置',
      deviceKey,
      modelId,
      isDefault: true,
      values: {},
      createdAt: now,
      updatedAt: now,
    }
    state.profiles.push(record)
    state.activeByDevice[deviceKey] = record.id
    this.persist(state)
    return record
  }

  private uniqueName(deviceKey: string, base: string, ignoreId?: string): string {
    const taken = new Set(
      this.profilesFor(deviceKey)
        .filter((profile) => profile.id !== ignoreId)
        .map((profile) => profile.name),
    )
    if (!taken.has(base)) return base
    for (let index = 2; index < 100; index += 1) {
      const candidate = `${base} ${index}`
      if (!taken.has(candidate)) return candidate
    }
    return `${base} ${Date.now().toString(36)}`
  }

  private normalizeName(name: string): string {
    const trimmed = name.trim()
    if (trimmed.length === 0) throw new ProfileError('配置名称不能为空')
    if (trimmed.length > PROFILE_NAME_MAX) throw new ProfileError(`配置名称不能超过 ${PROFILE_NAME_MAX} 个字符`)
    return trimmed
  }

  create(deviceKey: string, modelId: string, rawName: string, values: Record<string, number | boolean>): DeviceProfileRecord {
    const name = this.uniqueName(deviceKey, this.normalizeName(rawName))
    const state = this.load()
    const now = this.now()
    const record: DeviceProfileRecord = {
      id: this.newId('profile'),
      name,
      deviceKey,
      modelId,
      isDefault: false,
      values: {},
      createdAt: now,
      updatedAt: now,
    }
    for (const [capabilityId, value] of Object.entries(values)) {
      record.values[capabilityId] = { capabilityId, value, sync: 'pending', updatedAt: now }
    }
    state.profiles.push(record)
    this.persist(state)
    return record
  }

  rename(deviceKey: string, profileId: string, rawName: string): DeviceProfileRecord {
    const state = this.load()
    const target = state.profiles.find((profile) => profile.deviceKey === deviceKey && profile.id === profileId)
    if (!target) throw new ProfileError('配置不存在')
    const name = this.uniqueName(deviceKey, this.normalizeName(rawName), target.id)
    if (name === target.name) return target
    target.name = name
    target.updatedAt = this.now()
    this.persist(state)
    return target
  }

  duplicate(deviceKey: string, profileId: string, rawName?: string): DeviceProfileRecord {
    const state = this.load()
    const source = state.profiles.find((profile) => profile.deviceKey === deviceKey && profile.id === profileId)
    if (!source) throw new ProfileError('配置不存在')
    const base = rawName ? this.normalizeName(rawName) : `${source.name} 副本`
    const name = this.uniqueName(deviceKey, base.slice(0, PROFILE_NAME_MAX))
    const now = this.now()
    const values: Record<string, ProfileValueRecord> = {}
    for (const [capabilityId, record] of Object.entries(source.values)) {
      values[capabilityId] = { capabilityId, value: record.value, sync: 'pending', updatedAt: now }
    }
    const copy: DeviceProfileRecord = {
      id: this.newId('profile'),
      name,
      deviceKey,
      modelId: source.modelId,
      isDefault: false,
      values,
      createdAt: now,
      updatedAt: now,
    }
    state.profiles.push(copy)
    this.persist(state)
    return copy
  }

  remove(deviceKey: string, profileId: string): void {
    const state = this.load()
    const list = state.profiles.filter((profile) => profile.deviceKey === deviceKey)
    if (list.length <= 1) throw new ProfileError('至少保留一个配置')
    const target = list.find((profile) => profile.id === profileId)
    if (!target) throw new ProfileError('配置不存在')
    state.profiles = state.profiles.filter((profile) => profile.id !== profileId)
    const remaining = state.profiles.filter((profile) => profile.deviceKey === deviceKey)
    if (target.isDefault) {
      const next = remaining[0]
      if (next) next.isDefault = true
    }
    if (state.activeByDevice[deviceKey] === profileId) {
      const next = remaining.find((profile) => profile.isDefault) ?? remaining[0]
      if (next) state.activeByDevice[deviceKey] = next.id
    }
    this.persist(state)
  }

  setActive(deviceKey: string, profileId: string): DeviceProfileRecord {
    const state = this.load()
    const target = state.profiles.find((profile) => profile.deviceKey === deviceKey && profile.id === profileId)
    if (!target) throw new ProfileError('配置不存在')
    state.activeByDevice[deviceKey] = profileId
    for (const record of Object.values(target.values)) {
      record.sync = 'pending'
      delete record.error
    }
    target.updatedAt = this.now()
    this.persist(state)
    return target
  }

  setDefault(deviceKey: string, profileId: string): DeviceProfileRecord {
    const state = this.load()
    const target = state.profiles.find((profile) => profile.deviceKey === deviceKey && profile.id === profileId)
    if (!target) throw new ProfileError('配置不存在')
    for (const profile of state.profiles) {
      if (profile.deviceKey === deviceKey) profile.isDefault = profile.id === profileId
    }
    target.updatedAt = this.now()
    this.persist(state)
    return target
  }

  setValue(deviceKey: string, capabilityId: string, value: number | boolean): DeviceProfileRecord {
    const state = this.load()
    const active = this.activeProfileFor(deviceKey)
    if (!active) throw new ProfileError('尚无配置档案')
    const stored = state.profiles.find((profile) => profile.id === active.id)
    if (!stored) throw new ProfileError('配置不存在')
    const now = this.now()
    const previous = stored.values[capabilityId]
    stored.values[capabilityId] = {
      capabilityId,
      value,
      sync: 'pending',
      updatedAt: now,
      ...(previous?.appliedAt ? { appliedAt: previous.appliedAt } : {}),
    }
    stored.updatedAt = now
    this.persist(state)
    return stored
  }

  settleValue(
    deviceKey: string,
    profileId: string,
    capabilityId: string,
    sync: 'applied' | 'failed',
    error?: string,
  ): void {
    const state = this.load()
    const target = state.profiles.find((profile) => profile.deviceKey === deviceKey && profile.id === profileId)
    const record = target?.values[capabilityId]
    if (!target || !record) return
    record.sync = sync
    record.updatedAt = this.now()
    if (sync === 'applied') {
      record.appliedAt = this.now()
      delete record.error
    } else if (error) {
      record.error = error
    }
    target.updatedAt = this.now()
    this.persist(state)
  }

  markAllPending(): void {
    const state = this.load()
    if (state.profiles.length === 0) return
    for (const profile of state.profiles) {
      for (const record of Object.values(profile.values)) {
        record.sync = 'pending'
        delete record.error
      }
    }
    this.persist(state)
  }

  updateBackupSettings(patch: Partial<ProfileBackupSettings>): ProfileBackupSettings {
    const state = this.load()
    const next = normalizeBackupSettings({ ...state.backup, ...patch })
    state.backup = next
    this.persist(state)
    return next
  }

  backupSettings(): ProfileBackupSettings {
    return { ...this.load().backup }
  }

  createBackup(reason: ProfileBackupEntry['reason']): ProfileBackupEntry | null {
    const state = this.load()
    if (state.profiles.length === 0) return null
    const at = this.now()
    mkdirSync(this.backupDir, { recursive: true })
    const stamp = at.replace(/[:.]/g, '-')
    let id = `backup-${stamp}-${reason}.json`
    if (existsSync(join(this.backupDir, id))) id = `backup-${stamp}-${reason}-${this.newId('b')}.json`
    const record: BackupRecord = {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      createdAt: at,
      reason,
      profiles: JSON.parse(JSON.stringify(state.profiles)) as DeviceProfileRecord[],
      activeByDevice: { ...state.activeByDevice },
    }
    writeFileSync(join(this.backupDir, id), JSON.stringify(record, null, 2), 'utf8')
    this.pruneBackups(state.backup.retain)
    return { id, at, reason, profileCount: record.profiles.length }
  }

  private readBackupEntries(): Array<{ entry: ProfileBackupEntry; createdAt: string }> {
    if (!existsSync(this.backupDir)) return []
    const entries: Array<{ entry: ProfileBackupEntry; createdAt: string }> = []
    for (const name of readdirSync(this.backupDir)) {
      if (!name.startsWith('backup-') || !name.endsWith('.json')) continue
      try {
        const raw: unknown = JSON.parse(readFileSync(join(this.backupDir, name), 'utf8'))
        if (!isRecord(raw) || raw.schemaVersion !== PROFILE_SCHEMA_VERSION) continue
        if (typeof raw.createdAt !== 'string' || !Array.isArray(raw.profiles)) continue
        const reason = raw.reason === 'periodic' || raw.reason === 'manual' || raw.reason === 'restore' ? raw.reason : 'change'
        entries.push({
          entry: { id: name, at: raw.createdAt, reason, profileCount: raw.profiles.length },
          createdAt: raw.createdAt,
        })
      } catch {
        // 忽略不可读的备份文件
      }
    }
    entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return entries
  }

  listBackups(): ProfileBackupEntry[] {
    return this.readBackupEntries().map((item) => item.entry)
  }

  private pruneBackups(retain: number): void {
    const all = this.readBackupEntries()
    const keep = Math.max(1, Math.min(50, Math.trunc(retain)))
    for (const item of all.slice(keep)) {
      try { rmSync(join(this.backupDir, item.entry.id), { force: true }) } catch { /* ignore */ }
    }
  }

  /** 校验并读取备份到内存；不存在/损坏/版本不兼容时抛出，不修改任何状态或备份文件。 */
  readBackup(backupId: string): { profiles: DeviceProfileRecord[]; activeByDevice: Record<string, string> } {
    const path = join(this.backupDir, backupId)
    if (!existsSync(path)) throw new ProfileError('备份不存在')
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      throw new ProfileError('备份文件损坏，无法恢复')
    }
    if (!isRecord(raw) || raw.schemaVersion !== PROFILE_SCHEMA_VERSION || !Array.isArray(raw.profiles)) {
      throw new ProfileError('备份版本不兼容，无法恢复')
    }
    const normalized = normalizeState({
      ...raw,
      schemaVersion: PROFILE_SCHEMA_VERSION,
    }, this.now())
    return {
      profiles: normalized.profiles,
      activeByDevice: normalized.activeByDevice,
    }
  }

  /** 应用已读入内存的备份快照（不触碰备份文件，也不触发裁剪）。 */
  applyBackup(payload: { profiles: DeviceProfileRecord[]; activeByDevice: Record<string, string> }): void {
    const state = this.load()
    state.profiles = JSON.parse(JSON.stringify(payload.profiles)) as DeviceProfileRecord[]
    state.activeByDevice = { ...payload.activeByDevice }
    this.persist(state)
  }

  restoreBackup(backupId: string): void {
    const payload = this.readBackup(backupId)
    this.applyBackup(payload)
    this.markAllPending()
  }

  /** 仅备份/恢复测试与诊断使用：最近一次备份前的当前状态是否已变化。 */
  latestBackupAt(): string | null {
    return this.listBackups()[0]?.at ?? null
  }

  exportText(deviceKey: string, profileId: string | undefined, device: { modelId: string; brand: string }): string {
    const active = this.activeProfileFor(deviceKey)
    const profile = profileId ? this.find(deviceKey, profileId) : active
    if (!profile) throw new ProfileError('配置不存在')
    const values: Record<string, number | boolean> = {}
    for (const record of Object.values(profile.values)) values[record.capabilityId] = record.value
    return JSON.stringify({
      format: 'kmhub-profile',
      schemaVersion: PROFILE_SCHEMA_VERSION,
      exportedAt: this.now(),
      device: { modelId: device.modelId, brand: device.brand },
      profile: { name: profile.name, values },
    }, null, 2)
  }

  importText(
    modelId: string,
    text: string,
    capabilities: VerifiedCapabilityDef[],
  ): ImportedProfile {
    if (new TextEncoder().encode(text).length > 256 * 1024) {
      throw new ProfileError('配置文件过大（上限 256 KB）')
    }
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw new ProfileError('文件不是有效的配置 JSON')
    }
    if (!isRecord(raw) || raw.format !== 'kmhub-profile') throw new ProfileError('文件不是 KM Hub 配置档案')
    if (raw.schemaVersion !== PROFILE_SCHEMA_VERSION) throw new ProfileError('配置版本不兼容')
    const device = raw.device
    if (!isRecord(device) || typeof device.modelId !== 'string') throw new ProfileError('配置缺少设备型号信息')
    if (device.modelId !== modelId) throw new ProfileError('设备型号不匹配，未导入')
    const profileRaw = raw.profile
    if (!isRecord(profileRaw) || !isRecord(profileRaw.values)) throw new ProfileError('配置内容缺失')
    const entries = Object.entries(profileRaw.values)
    if (entries.length > 50) throw new ProfileError('配置字段过多（上限 50 项）')
    const allowed = new Map(capabilities.map((cap) => [cap.id as string, cap]))
    const values: Record<string, number | boolean> = {}
    for (const [capabilityId, value] of entries) {
      const def = allowed.get(capabilityId)
      if (!def) throw new ProfileError(`配置包含未验证的能力：${capabilityId}`)
      if (typeof value !== 'number' && typeof value !== 'boolean') throw new ProfileError('配置内容不合法')
      if (!validateCapabilityValue(def, value)) throw new ProfileError(`配置内容不合法：${capabilityId} 的取值不在允许范围`)
      values[capabilityId] = value
    }
    const name = typeof profileRaw.name === 'string' && profileRaw.name.trim().length > 0 ? profileRaw.name : '导入的配置'
    return { name, values }
  }
}
