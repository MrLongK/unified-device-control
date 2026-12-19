import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  CatalogDevice,
  CatalogGroup,
  CatalogGroupIcon,
  CatalogSearchSettings,
  CatalogSnapshot,
} from '../../shared/contracts'

export const CATALOG_SCHEMA_VERSION = 1 as const
/** 「未分组」区域的保留折叠键（不落库为真实分组）。 */
export const UNGROUPED_ID = '__ungrouped__'
export const CATALOG_GROUP_NAME_MAX = 16
export const CATALOG_DEVICE_NAME_MAX = 24
export const CATALOG_MAX_GROUPS = 30

export const CATALOG_ICONS: CatalogGroupIcon[] = [
  'folder',
  'star',
  'gamepad',
  'briefcase',
  'home',
  'mouse',
  'keyboard',
  'headphones',
  'zap',
  'layers',
]

export const CATALOG_COLORS = ['#ff5a1f', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#64748b'] as const
export const DEFAULT_GROUP_ICON: CatalogGroupIcon = 'folder'
export const DEFAULT_GROUP_COLOR = '#64748b'

export const DEFAULT_SEARCH_SETTINGS: CatalogSearchSettings = { autoExpand: true, autoOpen: false }

export class CatalogError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CatalogError'
  }
}

function emptySnapshot(now: string): CatalogSnapshot {
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    groups: [],
    devices: [],
    ungroupedCollapsed: null,
    search: { ...DEFAULT_SEARCH_SETTINGS },
    updatedAt: now,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const normalized = value.trim().toLowerCase()
  return /^#[0-9a-f]{6}$/.test(normalized) ? normalized : fallback
}

function normalizeSnapshot(input: unknown, now: string): CatalogSnapshot {
  if (!isRecord(input)) return emptySnapshot(now)
  const groups: CatalogGroup[] = []
  const groupIds = new Set<string>()
  if (Array.isArray(input.groups)) {
    for (const raw of input.groups) {
      if (!isRecord(raw)) continue
      if (typeof raw.id !== 'string' || raw.id.length === 0 || groupIds.has(raw.id)) continue
      const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, CATALOG_GROUP_NAME_MAX) : ''
      if (name.length === 0) continue
      const icon = CATALOG_ICONS.includes(raw.icon as CatalogGroupIcon) ? (raw.icon as CatalogGroupIcon) : DEFAULT_GROUP_ICON
      const collapsed = raw.collapsed === true || raw.collapsed === false ? raw.collapsed : null
      groupIds.add(raw.id)
      groups.push({
        id: raw.id,
        name,
        icon,
        color: normalizeColor(raw.color, DEFAULT_GROUP_COLOR),
        collapsed,
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      })
    }
  }
  const devices: CatalogDevice[] = []
  const seenModels = new Set<string>()
  if (Array.isArray(input.devices)) {
    for (const raw of input.devices) {
      if (!isRecord(raw) || typeof raw.modelId !== 'string' || raw.modelId.length === 0) continue
      if (seenModels.has(raw.modelId)) continue
      seenModels.add(raw.modelId)
      const customName = typeof raw.customName === 'string' && raw.customName.trim().length > 0 ? raw.customName.trim().slice(0, CATALOG_DEVICE_NAME_MAX) : null
      const groupId = typeof raw.groupId === 'string' && groupIds.has(raw.groupId) ? raw.groupId : null
      const order = typeof raw.order === 'number' && Number.isFinite(raw.order) ? Math.max(0, Math.trunc(raw.order)) : devices.length
      devices.push({
        modelId: raw.modelId,
        deviceKey: typeof raw.deviceKey === 'string' && raw.deviceKey.length > 0 ? raw.deviceKey : null,
        customName,
        groupId,
        order,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      })
    }
  }
  const searchRaw = isRecord(input.search) ? input.search : {}
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    groups,
    devices,
    ungroupedCollapsed: input.ungroupedCollapsed === true || input.ungroupedCollapsed === false ? input.ungroupedCollapsed : null,
    search: {
      autoExpand: typeof searchRaw.autoExpand === 'boolean' ? searchRaw.autoExpand : DEFAULT_SEARCH_SETTINGS.autoExpand,
      autoOpen: typeof searchRaw.autoOpen === 'boolean' ? searchRaw.autoOpen : DEFAULT_SEARCH_SETTINGS.autoOpen,
    },
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : now,
  }
}

/**
 * D1 设备目录存储：自定义设备名称、分组（图标/颜色/顺序/折叠）、设备归属与排序、搜索行为偏好。
 * 只保存用户管理数据，不保存设备原始报文；设备身份仍由 HID 发现/身份规则决定（modelId 为稳定关联键）。
 */
export class CatalogStore {
  private readonly filePath: string
  private loaded: CatalogSnapshot | null = null
  private sequence = 0

  constructor(
    private readonly dir: string,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.filePath = join(dir, 'catalog.json')
  }

  private now(): string {
    return this.clock().toISOString()
  }

  private newId(prefix: string): string {
    this.sequence += 1
    return `${prefix}-${this.clock().getTime().toString(36)}-${this.sequence.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  }

  private load(): CatalogSnapshot {
    if (this.loaded) return this.loaded
    const now = this.now()
    if (!existsSync(this.filePath)) {
      this.loaded = emptySnapshot(now)
      return this.loaded
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, 'utf8'))
      this.loaded = normalizeSnapshot(parsed, now)
      return this.loaded
    } catch {
      try {
        renameSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`)
      } catch {
        // 损坏文件不影响启动
      }
      this.loaded = emptySnapshot(now)
      return this.loaded
    }
  }

  private persist(state: CatalogSnapshot): void {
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

  snapshot(): CatalogSnapshot {
    return JSON.parse(JSON.stringify(this.load())) as CatalogSnapshot
  }

  private normalizeGroupName(raw: string, ignoreId?: string): string {
    const name = raw.trim()
    if (name.length === 0) throw new CatalogError('分组名称不能为空')
    if (name.length > CATALOG_GROUP_NAME_MAX) throw new CatalogError(`分组名称不能超过 ${CATALOG_GROUP_NAME_MAX} 个字符`)
    const duplicate = this.load().groups.some(
      (group) => group.id !== ignoreId && group.name.toLowerCase() === name.toLowerCase(),
    )
    if (duplicate) throw new CatalogError('分组名称已存在')
    return name
  }

  private normalizeColorInput(raw: string): string {
    const color = raw.trim().toLowerCase()
    if (!/^#[0-9a-f]{6}$/.test(color)) throw new CatalogError('颜色格式不合法')
    return color
  }

  private normalizeIcon(raw: CatalogGroupIcon): CatalogGroupIcon {
    if (!CATALOG_ICONS.includes(raw)) throw new CatalogError('分组图标不合法')
    return raw
  }

  private ensureRecord(state: CatalogSnapshot, modelId: string, deviceKey: string | null | undefined, now: string): CatalogDevice {
    let record = state.devices.find((device) => device.modelId === modelId)
    if (!record) {
      const nextOrder = state.devices
        .filter((device) => device.groupId === null)
        .reduce((max, device) => Math.max(max, device.order), -1) + 1
      record = { modelId, deviceKey: deviceKey ?? null, customName: null, groupId: null, order: nextOrder, updatedAt: now }
      state.devices.push(record)
    } else if (deviceKey) {
      record.deviceKey = deviceKey
    }
    return record
  }

  private compactOrders(state: CatalogSnapshot): void {
    const assign = (groupId: string | null): void => {
      state.devices
        .filter((device) => (device.groupId ?? null) === groupId)
        .sort((a, b) => a.order - b.order || a.modelId.localeCompare(b.modelId))
        .forEach((device, index) => {
          device.order = index
        })
    }
    for (const group of state.groups) assign(group.id)
    assign(null)
  }

  createGroup(input: { name: string; icon?: CatalogGroupIcon; color?: string }): CatalogGroup {
    const state = this.load()
    if (state.groups.length >= CATALOG_MAX_GROUPS) throw new CatalogError(`分组数量不能超过 ${CATALOG_MAX_GROUPS} 个`)
    const name = this.normalizeGroupName(input.name)
    const now = this.now()
    const group: CatalogGroup = {
      id: this.newId('group'),
      name,
      icon: input.icon ? this.normalizeIcon(input.icon) : DEFAULT_GROUP_ICON,
      color: input.color ? this.normalizeColorInput(input.color) : DEFAULT_GROUP_COLOR,
      collapsed: null,
      createdAt: now,
      updatedAt: now,
    }
    state.groups.push(group)
    this.persist(state)
    return group
  }

  updateGroup(input: { id: string; name?: string; icon?: CatalogGroupIcon; color?: string }): CatalogGroup {
    const state = this.load()
    const group = state.groups.find((item) => item.id === input.id)
    if (!group) throw new CatalogError('分组不存在')
    if (input.name !== undefined) group.name = this.normalizeGroupName(input.name, group.id)
    if (input.icon !== undefined) group.icon = this.normalizeIcon(input.icon)
    if (input.color !== undefined) group.color = this.normalizeColorInput(input.color)
    group.updatedAt = this.now()
    this.persist(state)
    return group
  }

  deleteGroup(id: string): void {
    const state = this.load()
    if (!state.groups.some((group) => group.id === id)) throw new CatalogError('分组不存在')
    state.groups = state.groups.filter((group) => group.id !== id)
    const now = this.now()
    const ungrouped = state.devices.filter((device) => device.groupId === null)
    let nextOrder = ungrouped.reduce((max, device) => Math.max(max, device.order), -1) + 1
    for (const device of state.devices) {
      if (device.groupId === id) {
        device.groupId = null
        device.order = nextOrder
        device.updatedAt = now
        nextOrder += 1
      }
    }
    this.compactOrders(state)
    this.persist(state)
  }

  reorderGroups(ids: string[]): void {
    const state = this.load()
    const byId = new Map(state.groups.map((group) => [group.id, group]))
    const ordered: CatalogGroup[] = []
    const used = new Set<string>()
    for (const id of ids) {
      const group = byId.get(id)
      if (group && !used.has(id)) {
        ordered.push(group)
        used.add(id)
      }
    }
    for (const group of state.groups) {
      if (!used.has(group.id)) ordered.push(group)
    }
    state.groups = ordered
    this.persist(state)
  }

  setGroupCollapsed(id: string, collapsed: boolean | null): void {
    const state = this.load()
    if (id === UNGROUPED_ID) {
      state.ungroupedCollapsed = collapsed
      this.persist(state)
      return
    }
    const group = state.groups.find((item) => item.id === id)
    if (!group) throw new CatalogError('分组不存在')
    group.collapsed = collapsed
    group.updatedAt = this.now()
    this.persist(state)
  }

  setDeviceName(input: { modelId: string; deviceKey?: string | null; name: string }): void {
    const state = this.load()
    const now = this.now()
    const name = input.name.trim()
    if (name.length > CATALOG_DEVICE_NAME_MAX) throw new CatalogError(`设备名称不能超过 ${CATALOG_DEVICE_NAME_MAX} 个字符`)
    const record = this.ensureRecord(state, input.modelId, input.deviceKey, now)
    record.customName = name.length > 0 ? name : null
    record.updatedAt = now
    this.persist(state)
  }

  moveDevice(input: { modelId: string; deviceKey?: string | null; groupId: string | null; beforeModelId?: string | null }): void {
    const state = this.load()
    const now = this.now()
    if (input.groupId !== null && !state.groups.some((group) => group.id === input.groupId)) {
      throw new CatalogError('分组不存在')
    }
    const record = this.ensureRecord(state, input.modelId, input.deviceKey, now)
    record.groupId = input.groupId
    record.updatedAt = now
    const siblings = state.devices
      .filter((device) => device.groupId === input.groupId && device.modelId !== record.modelId)
      .sort((a, b) => a.order - b.order || a.modelId.localeCompare(b.modelId))
    const beforeIndex =
      input.beforeModelId && input.beforeModelId !== record.modelId
        ? siblings.findIndex((device) => device.modelId === input.beforeModelId)
        : -1
    if (beforeIndex >= 0) siblings.splice(beforeIndex, 0, record)
    else siblings.push(record)
    siblings.forEach((device, index) => {
      device.order = index
    })
    this.compactOrders(state)
    this.persist(state)
  }

  reorderDevices(input: { groupId: string | null; orderedModelIds: string[] }): void {
    const state = this.load()
    const now = this.now()
    if (input.groupId !== null && !state.groups.some((group) => group.id === input.groupId)) {
      throw new CatalogError('分组不存在')
    }
    const ordered: CatalogDevice[] = []
    const used = new Set<string>()
    for (const modelId of input.orderedModelIds) {
      if (used.has(modelId)) continue
      const existing = state.devices.find((device) => device.modelId === modelId)
      if (existing) {
        if ((existing.groupId ?? null) === input.groupId) {
          ordered.push(existing)
          used.add(modelId)
        }
      } else {
        const record = this.ensureRecord(state, modelId, null, now)
        record.groupId = input.groupId
        record.updatedAt = now
        ordered.push(record)
        used.add(modelId)
      }
    }
    const rest = state.devices
      .filter((device) => (device.groupId ?? null) === input.groupId && !used.has(device.modelId))
      .sort((a, b) => a.order - b.order || a.modelId.localeCompare(b.modelId))
    const finalList = [...ordered, ...rest]
    finalList.forEach((device, index) => {
      device.order = index
      device.updatedAt = now
    })
    this.compactOrders(state)
    this.persist(state)
  }

  updateSearch(patch: Partial<CatalogSearchSettings>): CatalogSearchSettings {
    const state = this.load()
    state.search = {
      autoExpand: typeof patch.autoExpand === 'boolean' ? patch.autoExpand : state.search.autoExpand,
      autoOpen: typeof patch.autoOpen === 'boolean' ? patch.autoOpen : state.search.autoOpen,
    }
    this.persist(state)
    return { ...state.search }
  }
}
