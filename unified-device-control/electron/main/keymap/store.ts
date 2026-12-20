/**
 * 本地多套按键配置（`userData/keymaps.json`）与层基线（`userData/keymap-baseline.json`）。
 * - 纯 Node 文件存储（不依赖 Electron），原子写（tmp+rename）、损坏文件改名回退；
 * - sets 按 modelId 分组：`{ activeSetId, sets: [{id,name,layer,keys,createdAt,updatedAt}] }`，
 *   keys 为该层 6×16=96 格 `[keyClass,keyId]` 快照（row-major）；上限 20 套、名称 trim 后 1–24 字且不可重名；
 * - baseline 仅保存层 1–3 首次读取时的矩阵基线（层 0 的默认由内置出厂矩阵提供）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type { Rs7KeyAction } from '../adapters/atk/rs7-keymap-protocol'

export const KEYMAP_SET_NAME_MAX = 24
export const KEYMAP_SET_MAX_COUNT = 20
export const KEYMAP_BASELINE_LAYERS = [1, 2, 3] as const

export type KeymapSetErrorCode = 'SET_NOT_FOUND' | 'SET_NAME_INVALID' | 'SET_NAME_DUPLICATE' | 'SET_LIMIT' | 'STORE_FAILED' | 'KEYMAP_INVALID'

export class KeymapSetError extends Error {
  readonly code: KeymapSetErrorCode

  constructor(code: KeymapSetErrorCode, message: string) {
    super(message)
    this.name = 'KeymapSetError'
    this.code = code
  }
}

export interface KeymapSet {
  id: string
  name: string
  layer: number
  keys: Rs7KeyAction[]
  createdAt: string
  updatedAt: string
}

export interface KeymapSetSummary {
  id: string
  name: string
  layer: number
  keyCount: number
  updatedAt: string
}

interface KeymapSetModelState {
  activeSetId: string | null
  sets: KeymapSet[]
}

interface KeymapSetsFile {
  schemaVersion: 1
  models: Record<string, KeymapSetModelState>
}

interface KeymapBaselineFile {
  schemaVersion: 1
  models: Record<string, { layers: Record<string, Rs7KeyAction[]> }>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isKeyAction(value: unknown): value is Rs7KeyAction {
  if (!isRecord(value)) return false
  return (
    typeof value.keyClass === 'number' &&
    Number.isInteger(value.keyClass) &&
    value.keyClass >= 0 &&
    value.keyClass <= 255 &&
    typeof value.keyId === 'number' &&
    Number.isInteger(value.keyId) &&
    value.keyId >= 0 &&
    value.keyId <= 255
  )
}

function cloneKeys(keys: readonly Rs7KeyAction[]): Rs7KeyAction[] {
  return keys.map((key) => ({ keyClass: key.keyClass, keyId: key.keyId }))
}

function isKeyList(value: unknown, length: number): value is Rs7KeyAction[] {
  return Array.isArray(value) && value.length === length && value.every(isKeyAction)
}

function nowIso(): string {
  return new Date().toISOString()
}

function readJsonFile(filePath: string): unknown {
  if (!existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as unknown
  } catch {
    try {
      renameSync(filePath, `${filePath}.corrupt-${Date.now()}`)
    } catch {
      // 保留损坏文件不影响启动
    }
    return null
  }
}

function writeJsonAtomic(filePath: string, value: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(tmp, filePath)
}

function normalizeSet(raw: unknown): KeymapSet | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || raw.id.length === 0) return null
  if (typeof raw.name !== 'string') return null
  if (typeof raw.layer !== 'number' || !Number.isInteger(raw.layer) || raw.layer < 0 || raw.layer > 3) return null
  if (!isKeyList(raw.keys, 96)) return null
  return {
    id: raw.id,
    name: raw.name,
    layer: raw.layer,
    keys: cloneKeys(raw.keys),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso(),
  }
}

function normalizeModelState(raw: unknown): KeymapSetModelState {
  if (!isRecord(raw)) return { activeSetId: null, sets: [] }
  const sets: KeymapSet[] = []
  if (Array.isArray(raw.sets)) {
    for (const item of raw.sets) {
      const set = normalizeSet(item)
      if (set && !sets.some((existing) => existing.id === set.id)) sets.push(set)
    }
  }
  const activeSetId = typeof raw.activeSetId === 'string' && sets.some((set) => set.id === raw.activeSetId) ? raw.activeSetId : null
  return { activeSetId, sets }
}

function normalizeSetsFile(raw: unknown): KeymapSetsFile {
  const models: Record<string, KeymapSetModelState> = {}
  if (isRecord(raw) && isRecord(raw.models)) {
    for (const [modelId, state] of Object.entries(raw.models)) models[modelId] = normalizeModelState(state)
  }
  return { schemaVersion: 1, models }
}

/** 多套按键配置存储（按 modelId 分组；不含原始报文，仅 keyAction 列表）。 */
export class KeymapSetStore {
  private loaded: KeymapSetsFile | null = null

  constructor(private readonly filePath: string) {}

  static forUserData(dir: string): KeymapSetStore {
    return new KeymapSetStore(join(dir, 'keymaps.json'))
  }

  private load(): KeymapSetsFile {
    if (!this.loaded) this.loaded = normalizeSetsFile(readJsonFile(this.filePath))
    return this.loaded
  }

  private persist(file: KeymapSetsFile): void {
    try {
      writeJsonAtomic(this.filePath, file)
    } catch {
      throw new KeymapSetError('STORE_FAILED', '保存按键配置失败，请检查磁盘空间或权限')
    }
  }

  private modelState(modelId: string): KeymapSetModelState {
    const file = this.load()
    const state = file.models[modelId]
    if (state) return state
    const created: KeymapSetModelState = { activeSetId: null, sets: [] }
    file.models[modelId] = created
    return created
  }

  private validateName(name: string, exceptId?: string, modelId?: string): string {
    const trimmed = name.trim()
    if (trimmed.length === 0) throw new KeymapSetError('SET_NAME_INVALID', '按键配置名称不能为空')
    if (trimmed.length > KEYMAP_SET_NAME_MAX) {
      throw new KeymapSetError('SET_NAME_INVALID', `按键配置名称不能超过 ${KEYMAP_SET_NAME_MAX} 个字符`)
    }
    if (modelId !== undefined) {
      const duplicate = this.modelState(modelId).sets.some((set) => set.id !== exceptId && set.name === trimmed)
      if (duplicate) throw new KeymapSetError('SET_NAME_DUPLICATE', '已存在同名按键配置')
    }
    return trimmed
  }

  list(modelId: string): KeymapSetSummary[] {
    return this.modelState(modelId).sets.map((set) => ({
      id: set.id,
      name: set.name,
      layer: set.layer,
      keyCount: set.keys.length,
      updatedAt: set.updatedAt,
    }))
  }

  activeSetId(modelId: string): string | null {
    return this.modelState(modelId).activeSetId
  }

  get(modelId: string, setId: string): KeymapSet | null {
    const set = this.modelState(modelId).sets.find((item) => item.id === setId)
    return set ? { ...set, keys: cloneKeys(set.keys) } : null
  }

  getActive(modelId: string): KeymapSet | null {
    const activeId = this.activeSetId(modelId)
    return activeId ? this.get(modelId, activeId) : null
  }

  save(modelId: string, input: { name: string; layer: number; keys: Rs7KeyAction[] }): { set: KeymapSetSummary; sets: KeymapSetSummary[]; activeSetId: string | null } {
    const file = this.load()
    const state = this.modelState(modelId)
    if (state.sets.length >= KEYMAP_SET_MAX_COUNT) {
      throw new KeymapSetError('SET_LIMIT', `按键配置数量已达上限（${KEYMAP_SET_MAX_COUNT} 套）`)
    }
    if (!isKeyList(input.keys, 96)) throw new KeymapSetError('KEYMAP_INVALID', '按键矩阵必须包含 96 个键位')
    if (!Number.isInteger(input.layer) || input.layer < 0 || input.layer > 3) {
      throw new KeymapSetError('KEYMAP_INVALID', '按键层必须是 0–3 的整数')
    }
    const name = this.validateName(input.name, undefined, modelId)
    const at = nowIso()
    const set: KeymapSet = {
      id: `set-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
      name,
      layer: input.layer,
      keys: cloneKeys(input.keys),
      createdAt: at,
      updatedAt: at,
    }
    state.sets.push(set)
    this.persist(file)
    return { set: { id: set.id, name, layer: set.layer, keyCount: set.keys.length, updatedAt: at }, sets: this.list(modelId), activeSetId: state.activeSetId }
  }

  rename(modelId: string, setId: string, name: string): { set: KeymapSetSummary; sets: KeymapSetSummary[]; activeSetId: string | null } {
    const file = this.load()
    const state = this.modelState(modelId)
    const set = state.sets.find((item) => item.id === setId)
    if (!set) throw new KeymapSetError('SET_NOT_FOUND', '按键配置不存在')
    const nextName = this.validateName(name, setId, modelId)
    if (nextName === set.name) {
      return { set: { id: set.id, name: set.name, layer: set.layer, keyCount: set.keys.length, updatedAt: set.updatedAt }, sets: this.list(modelId), activeSetId: state.activeSetId }
    }
    set.name = nextName
    set.updatedAt = nowIso()
    this.persist(file)
    return { set: { id: set.id, name: set.name, layer: set.layer, keyCount: set.keys.length, updatedAt: set.updatedAt }, sets: this.list(modelId), activeSetId: state.activeSetId }
  }

  remove(modelId: string, setId: string): { sets: KeymapSetSummary[]; activeSetId: string | null } {
    const file = this.load()
    const state = this.modelState(modelId)
    const index = state.sets.findIndex((item) => item.id === setId)
    if (index < 0) throw new KeymapSetError('SET_NOT_FOUND', '按键配置不存在')
    state.sets.splice(index, 1)
    if (state.activeSetId === setId) state.activeSetId = null
    this.persist(file)
    return { sets: this.list(modelId), activeSetId: state.activeSetId }
  }

  setActive(modelId: string, setId: string | null): string | null {
    const file = this.load()
    const state = this.modelState(modelId)
    if (setId !== null && !state.sets.some((item) => item.id === setId)) {
      throw new KeymapSetError('SET_NOT_FOUND', '按键配置不存在')
    }
    if (state.activeSetId === setId) return state.activeSetId
    state.activeSetId = setId
    this.persist(file)
    return state.activeSetId
  }
}

/** 层 1–3 基线存储：首次读取该层时采集；reset-key/reset-all 只用本层基线，绝不把层 0 默认写入其它层。 */
export class KeymapBaselineStore {
  private loaded: KeymapBaselineFile | null = null

  constructor(private readonly filePath: string) {}

  static forUserData(dir: string): KeymapBaselineStore {
    return new KeymapBaselineStore(join(dir, 'keymap-baseline.json'))
  }

  private load(): KeymapBaselineFile {
    if (this.loaded) return this.loaded
    const raw = readJsonFile(this.filePath)
    const models: KeymapBaselineFile['models'] = {}
    if (isRecord(raw) && isRecord(raw.models)) {
      for (const [modelId, state] of Object.entries(raw.models)) {
        if (!isRecord(state) || !isRecord(state.layers)) continue
        const layers: Record<string, Rs7KeyAction[]> = {}
        for (const [layer, keys] of Object.entries(state.layers)) {
          if (isKeyList(keys, 96)) layers[layer] = cloneKeys(keys)
        }
        models[modelId] = { layers }
      }
    }
    this.loaded = { schemaVersion: 1, models }
    return this.loaded
  }

  private persist(file: KeymapBaselineFile): void {
    try {
      writeJsonAtomic(this.filePath, file)
    } catch {
      throw new KeymapSetError('STORE_FAILED', '保存层基线失败，请检查磁盘空间或权限')
    }
  }

  /** 读取某层基线（不存在返回 null）。 */
  getLayer(modelId: string, layer: number): Rs7KeyAction[] | null {
    if (layer === 0) return null
    const keys = this.load().models[modelId]?.layers[String(layer)]
    return keys ? cloneKeys(keys) : null
  }

  /** 首次读取某层时保存基线；已存在则原样返回（不覆盖），created 表示是否本次新建。 */
  ensureLayer(modelId: string, layer: number, keys: Rs7KeyAction[]): { keys: Rs7KeyAction[]; created: boolean } {
    if (layer === 0) throw new KeymapSetError('KEYMAP_INVALID', '层 0 的默认由内置出厂矩阵提供，不需要基线')
    if (!isKeyList(keys, 96)) throw new KeymapSetError('KEYMAP_INVALID', '层基线必须包含 96 个键位')
    const file = this.load()
    const model = file.models[modelId] ?? { layers: {} }
    const existing = model.layers[String(layer)]
    if (existing) return { keys: cloneKeys(existing), created: false }
    model.layers[String(layer)] = cloneKeys(keys)
    file.models[modelId] = model
    this.persist(file)
    return { keys: cloneKeys(keys), created: true }
  }
}

export interface MagneticBaselineKey {
  row: number
  col: number
  point: number
  pressRt: number
  releaseRt: number
  rtOn: boolean
}

export interface MagneticBaselineState {
  keys: MagneticBaselineKey[]
  deadband: { top: number; bottom: number }
}

interface MagneticBaselineFile {
  schemaVersion: 1
  models: Record<string, MagneticBaselineState>
}

function isMagneticKeyList(value: unknown): value is MagneticBaselineKey[] {
  if (!Array.isArray(value) || value.length !== 96) return false
  return value.every((item) => {
    if (!isRecord(item)) return false
    return (
      typeof item.row === 'number' &&
      Number.isInteger(item.row) &&
      item.row >= 0 &&
      item.row <= 5 &&
      typeof item.col === 'number' &&
      Number.isInteger(item.col) &&
      item.col >= 0 &&
      item.col <= 15 &&
      typeof item.point === 'number' &&
      Number.isFinite(item.point) &&
      typeof item.pressRt === 'number' &&
      Number.isFinite(item.pressRt) &&
      typeof item.releaseRt === 'number' &&
      Number.isFinite(item.releaseRt) &&
      typeof item.rtOn === 'boolean'
    )
  })
}

function normalizeMagneticBaseline(raw: unknown): MagneticBaselineState | null {
  if (!isRecord(raw)) return null
  if (!isMagneticKeyList(raw.keys)) return null
  if (!isRecord(raw.deadband)) return null
  const { top, bottom } = raw.deadband
  if (typeof top !== 'number' || !Number.isFinite(top) || typeof bottom !== 'number' || !Number.isFinite(bottom)) return null
  return { keys: cloneMagneticKeys(raw.keys), deadband: { top, bottom } }
}

function cloneMagneticKeys(keys: readonly MagneticBaselineKey[]): MagneticBaselineKey[] {
  return keys.map((key) => ({ row: key.row, col: key.col, point: key.point, pressRt: key.pressRt, releaseRt: key.releaseRt, rtOn: key.rtOn }))
}

/**
 * 磁轴基线（`userData/magnetic-baseline.json`）：首次读取时保存的 travel/RT/deadband 快照；
 * 用于“恢复基线”（不覆盖首次快照；特殊键位的既有值随基线一起恢复）。
 */
export class MagneticBaselineStore {
  private loaded: MagneticBaselineFile | null = null

  constructor(private readonly filePath: string) {}

  static forUserData(dir: string): MagneticBaselineStore {
    return new MagneticBaselineStore(join(dir, 'magnetic-baseline.json'))
  }

  private load(): MagneticBaselineFile {
    if (this.loaded) return this.loaded
    const raw = readJsonFile(this.filePath)
    const models: Record<string, MagneticBaselineState> = {}
    if (isRecord(raw) && isRecord(raw.models)) {
      for (const [modelId, state] of Object.entries(raw.models)) {
        const normalized = normalizeMagneticBaseline(state)
        if (normalized) models[modelId] = normalized
      }
    }
    this.loaded = { schemaVersion: 1, models }
    return this.loaded
  }

  get(modelId: string): MagneticBaselineState | null {
    const state = this.load().models[modelId]
    return state ? { keys: cloneMagneticKeys(state.keys), deadband: { ...state.deadband } } : null
  }

  /** 首次读取保存基线；已存在则原样返回（不覆盖）。 */
  ensure(modelId: string, baseline: MagneticBaselineState): { baseline: MagneticBaselineState; created: boolean } {
    if (!isMagneticKeyList(baseline.keys)) throw new KeymapSetError('KEYMAP_INVALID', '磁轴基线必须包含 96 个键位')
    const file = this.load()
    const existing = file.models[modelId]
    if (existing) return { baseline: { keys: cloneMagneticKeys(existing.keys), deadband: { ...existing.deadband } }, created: false }
    const saved: MagneticBaselineState = { keys: cloneMagneticKeys(baseline.keys), deadband: { ...baseline.deadband } }
    file.models[modelId] = saved
    try {
      writeJsonAtomic(this.filePath, file)
    } catch {
      throw new KeymapSetError('STORE_FAILED', '保存磁轴基线失败，请检查磁盘空间或权限')
    }
    return { baseline: { keys: cloneMagneticKeys(saved.keys), deadband: { ...saved.deadband } }, created: true }
  }
}
