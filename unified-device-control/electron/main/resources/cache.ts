/**
 * 资源中心本地缓存（纯 Node，不依赖 Electron；baseDir 由主进程注入 userData 路径）。
 *
 * 布局：
 *   <baseDir>/state.json                    元数据（原子写；损坏时改名 .corrupt-* 后回退空状态）
 *   <baseDir>/files/<id>/<version>-<sha12>.bin   内容文件
 *
 * 规则：
 * - put 先校验 size/sha256 再落盘（失败不改旧版本）；
 * - 每个条目保留 current 与一个 previous（rollback 指针）；旧 previous 被替换/清理；
 * - get 每次都校验内容 sha256，损坏/缺文件返回 null；
 * - 容量上限（默认 64MB）：超出时按 LRU 清理 previous/旧条目，始终保留 current；
 * - 无路径穿越（id/version 白名单字符；file 仅由本模块生成）。
 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const RESOURCE_CACHE_SCHEMA_VERSION = 1 as const
export const DEFAULT_CACHE_MAX_BYTES = 64 * 1024 * 1024
export const DEFAULT_CACHE_MAX_ENTRY_BYTES = 2 * 1024 * 1024

const CACHE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/
const CACHE_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/
const SHA256_PATTERN = /^[0-9a-f]{64}$/

export type CacheErrorCode =
  | 'INVALID_ID'
  | 'INVALID_VERSION'
  | 'INVALID_SHA256'
  | 'SIZE_MISMATCH'
  | 'SHA256_MISMATCH'
  | 'TOO_LARGE'
  | 'NO_PREVIOUS'
  | 'CORRUPT'
  | 'IO'

export interface CacheErrorInfo {
  code: CacheErrorCode
  message: string
}

export class ResourceCacheError extends Error {
  readonly code: CacheErrorCode

  constructor(code: CacheErrorCode, message: string) {
    super(message)
    this.name = 'ResourceCacheError'
    this.code = code
  }
}

export interface CacheEntryMeta {
  id: string
  currentVersion: string
  sha256: string
  size: number
  savedAt: string
  previousVersion?: string
  lastAccessAt: string
}

export interface ResourceCachePutSuccess {
  ok: true
  meta: CacheEntryMeta
}

export interface ResourceCacheFailure {
  ok: false
  error: CacheErrorInfo
}

export type ResourceCachePutResult = ResourceCachePutSuccess | ResourceCacheFailure

export interface ResourceCacheGetResult {
  bytes: Buffer
  sha256: string
  version: string
}

export interface ResourceCacheRollbackResult {
  ok: boolean
  version?: string
  previousVersion?: string
  error?: CacheErrorInfo
}

interface VersionRecord {
  version: string
  sha256: string
  size: number
  file: string
  savedAt: string
}

interface StoredEntry {
  id: string
  current: VersionRecord
  previous?: VersionRecord
  lastAccessAt: string
}

interface StoredState {
  schemaVersion: typeof RESOURCE_CACHE_SCHEMA_VERSION
  maxBytes: number
  updatedAt: string
  entries: Record<string, StoredEntry>
}

export interface ResourceCacheOptions {
  baseDir: string
  maxBytes?: number
  maxEntryBytes?: number
  clock?: () => Date
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function atomicWriteJson(filePath: string, value: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmp = filePath + '.tmp-' + randomUUID()
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  try {
    renameSync(tmp, filePath)
  } catch {
    writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8')
    try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
  }
}

function normalizeVersionRecord(raw: unknown, filesDir: string): VersionRecord | null {
  if (!isRecord(raw)) return null
  const { version, sha256, size, file, savedAt } = raw
  if (typeof version !== 'string' || !CACHE_VERSION_PATTERN.test(version)) return null
  if (typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256)) return null
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) return null
  if (typeof file !== 'string' || file.length === 0 || file.includes('..') || file.startsWith('/') || file.includes('\\')) return null
  if (typeof savedAt !== 'string') return null
  // file 必须是 <id>/<name>.bin 形式且在 filesDir 内；调用方保证 id 与目录一致
  if (!file.endsWith('.bin')) return null
  void filesDir
  return { version, sha256, size, file, savedAt }
}

export class ResourceCache {
  readonly baseDir: string
  readonly statePath: string
  readonly filesDir: string
  private readonly maxBytes: number
  private readonly maxEntryBytes: number
  private readonly clock: () => Date
  private state: StoredState | null = null

  constructor(options: ResourceCacheOptions) {
    this.baseDir = options.baseDir
    this.statePath = join(options.baseDir, 'state.json')
    this.filesDir = join(options.baseDir, 'files')
    this.maxBytes = Math.max(1024, options.maxBytes ?? DEFAULT_CACHE_MAX_BYTES)
    this.maxEntryBytes = Math.max(1, options.maxEntryBytes ?? DEFAULT_CACHE_MAX_ENTRY_BYTES)
    this.clock = options.clock ?? (() => new Date())
  }

  private nowIso(): string {
    return this.clock().toISOString()
  }

  private emptyState(): StoredState {
    return { schemaVersion: RESOURCE_CACHE_SCHEMA_VERSION, maxBytes: this.maxBytes, updatedAt: this.nowIso(), entries: {} }
  }

  private load(): StoredState {
    if (this.state) return this.state
    if (!existsSync(this.statePath)) {
      this.state = this.emptyState()
      return this.state
    }
    try {
      const raw: unknown = JSON.parse(readFileSync(this.statePath, 'utf8'))
      if (!isRecord(raw) || raw.schemaVersion !== RESOURCE_CACHE_SCHEMA_VERSION || !isRecord(raw.entries)) {
        throw new Error('unexpected state shape')
      }
      const entries: Record<string, StoredEntry> = {}
      for (const [id, value] of Object.entries(raw.entries)) {
        if (!CACHE_ID_PATTERN.test(id) || !isRecord(value)) continue
        const current = normalizeVersionRecord(value.current, this.filesDir)
        if (!current) continue
        const previous = value.previous === undefined ? null : normalizeVersionRecord(value.previous, this.filesDir)
        if (value.previous !== undefined && previous === null) continue
        entries[id] = {
          id,
          current,
          ...(previous ? { previous } : {}),
          lastAccessAt: typeof value.lastAccessAt === 'string' ? value.lastAccessAt : this.nowIso(),
        }
      }
      this.state = {
        schemaVersion: RESOURCE_CACHE_SCHEMA_VERSION,
        maxBytes: this.maxBytes,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : this.nowIso(),
        entries,
      }
      return this.state
    } catch {
      try { renameSync(this.statePath, this.statePath + '.corrupt-' + Date.now()) } catch { /* ignore */ }
      this.state = this.emptyState()
      return this.state
    }
  }

  private persist(state: StoredState): void {
    state.updatedAt = this.nowIso()
    atomicWriteJson(this.statePath, state)
    this.state = state
  }

  private filePath(record: VersionRecord): string {
    return join(this.filesDir, record.file)
  }

  private deleteFile(record: VersionRecord): void {
    try { rmSync(this.filePath(record), { force: true }) } catch { /* ignore */ }
  }

  private toMeta(entry: StoredEntry): CacheEntryMeta {
    return {
      id: entry.id,
      currentVersion: entry.current.version,
      sha256: entry.current.sha256,
      size: entry.current.size,
      savedAt: entry.current.savedAt,
      ...(entry.previous ? { previousVersion: entry.previous.version } : {}),
      lastAccessAt: entry.lastAccessAt,
    }
  }

  private totalBytes(entries: Record<string, StoredEntry>): number {
    let total = 0
    for (const entry of Object.values(entries)) {
      total += entry.current.size
      if (entry.previous) total += entry.previous.size
    }
    return total
  }

  /** 容量清理：先按 LRU 丢弃 previous 指针（删文件），始终保留 current。 */
  private prune(state: StoredState): void {
    let total = this.totalBytes(state.entries)
    if (total <= state.maxBytes) return
    const candidates = Object.values(state.entries)
      .filter((entry) => entry.previous !== undefined)
      .sort((a, b) => a.lastAccessAt.localeCompare(b.lastAccessAt))
    for (const entry of candidates) {
      if (total <= state.maxBytes) break
      const previous = entry.previous
      if (!previous) continue
      total -= previous.size
      this.deleteFile(previous)
      delete entry.previous
    }
    // 若仍超出：仅当某条目的 current 已不是“最新/最近使用”时才提示；不删除 current（保留可用性）。
  }

  put(id: string, version: string, bytes: Uint8Array, expectedSha256: string, expectedSize?: number): ResourceCachePutResult {
    try {
      if (!CACHE_ID_PATTERN.test(id)) return { ok: false, error: { code: 'INVALID_ID', message: '缓存 id 格式非法: ' + id } }
      if (!CACHE_VERSION_PATTERN.test(version)) return { ok: false, error: { code: 'INVALID_VERSION', message: '缓存版本格式非法: ' + version } }
      if (!SHA256_PATTERN.test(expectedSha256)) return { ok: false, error: { code: 'INVALID_SHA256', message: '期望 sha256 必须是 64 位小写 hex' } }
      if (bytes.byteLength === 0 || bytes.byteLength > this.maxEntryBytes) {
        return { ok: false, error: { code: 'TOO_LARGE', message: '内容大小超出上限（1–' + this.maxEntryBytes + ' 字节）' } }
      }
      if (expectedSize !== undefined && bytes.byteLength !== expectedSize) {
        return { ok: false, error: { code: 'SIZE_MISMATCH', message: '内容大小 ' + bytes.byteLength + ' 与期望 ' + expectedSize + ' 不一致' } }
      }
      const actual = sha256Hex(bytes)
      if (actual !== expectedSha256) {
        return { ok: false, error: { code: 'SHA256_MISMATCH', message: '内容 sha256 与期望不一致' } }
      }
      const state = this.load()
      const now = this.nowIso()
      const old = state.entries[id]
      const rel = id + '/' + version + '-' + expectedSha256.slice(0, 12) + '.bin'
      const target = join(this.filesDir, rel)
      mkdirSync(dirname(target), { recursive: true })
      const tmp = target + '.tmp-' + randomUUID()
      writeFileSync(tmp, bytes)
      try {
        renameSync(tmp, target)
      } catch {
        writeFileSync(target, bytes)
        try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
      }
      if (old && old.current.version === version && old.current.sha256 === expectedSha256) {
        old.lastAccessAt = now
        this.persist(state)
        return { ok: true, meta: this.toMeta(old) }
      }
      const current: VersionRecord = { version, sha256: expectedSha256, size: bytes.byteLength, file: rel, savedAt: now }
      const previous = old?.current
      // 旧 previous 被替换，删除其文件（若与新的 current/previous 不同）。
      if (old?.previous && old.previous.file !== previous?.file && old.previous.file !== rel) {
        this.deleteFile(old.previous)
      }
      state.entries[id] = { id, current, ...(previous ? { previous } : {}), lastAccessAt: now }
      this.prune(state)
      this.persist(state)
      return { ok: true, meta: this.toMeta(state.entries[id]) }
    } catch (error) {
      return { ok: false, error: { code: 'IO', message: error instanceof Error ? error.message : String(error) } }
    }
  }

  /** 读取并校验内容 sha256/size；缺失或损坏返回 null。version 缺省取 current。 */
  get(id: string, version?: string): ResourceCacheGetResult | null {
    if (!CACHE_ID_PATTERN.test(id)) return null
    const state = this.load()
    const entry = state.entries[id]
    if (!entry) return null
    const record = version === undefined
      ? entry.current
      : entry.current.version === version
        ? entry.current
        : entry.previous?.version === version
          ? entry.previous
          : undefined
    if (!record) return null
    try {
      const bytes = readFileSync(this.filePath(record))
      if (bytes.byteLength !== record.size) return null
      if (sha256Hex(bytes) !== record.sha256) return null
      entry.lastAccessAt = this.nowIso()
      this.persist(state)
      return { bytes, sha256: record.sha256, version: record.version }
    } catch {
      return null
    }
  }

  getMeta(id: string): CacheEntryMeta | null {
    if (!CACHE_ID_PATTERN.test(id)) return null
    const entry = this.load().entries[id]
    return entry ? this.toMeta(entry) : null
  }

  currentVersion(id: string): string | null {
    const entry = this.load().entries[id]
    return entry ? entry.current.version : null
  }

  previousVersion(id: string): string | null {
    const entry = this.load().entries[id]
    return entry?.previous ? entry.previous.version : null
  }

  list(): CacheEntryMeta[] {
    return Object.values(this.load().entries).map((entry) => this.toMeta(entry))
  }

  remove(id: string): boolean {
    if (!CACHE_ID_PATTERN.test(id)) return false
    const state = this.load()
    const entry = state.entries[id]
    if (!entry) return false
    this.deleteFile(entry.current)
    if (entry.previous) this.deleteFile(entry.previous)
    delete state.entries[id]
    this.persist(state)
    return true
  }

  /** 回滚：把 previous 换回 current（先校验 previous 内容完整）；无 previous 或内容损坏返回失败。 */
  rollback(id: string): ResourceCacheRollbackResult {
    if (!CACHE_ID_PATTERN.test(id)) return { ok: false, error: { code: 'INVALID_ID', message: '缓存 id 格式非法' } }
    const state = this.load()
    const entry = state.entries[id]
    if (!entry) return { ok: false, error: { code: 'CORRUPT', message: '缓存条目不存在' } }
    if (!entry.previous) return { ok: false, error: { code: 'NO_PREVIOUS', message: '没有可回滚的旧版本' } }
    try {
      const prevBytes = readFileSync(this.filePath(entry.previous))
      if (prevBytes.byteLength !== entry.previous.size || sha256Hex(prevBytes) !== entry.previous.sha256) {
        return { ok: false, error: { code: 'CORRUPT', message: '旧版本内容损坏，无法回滚' } }
      }
    } catch {
      return { ok: false, error: { code: 'CORRUPT', message: '旧版本文件缺失，无法回滚' } }
    }
    const oldCurrent = entry.current
    entry.current = entry.previous
    entry.previous = oldCurrent
    entry.lastAccessAt = this.nowIso()
    this.persist(state)
    return { ok: true, version: entry.current.version, previousVersion: entry.previous.version }
  }

  /** 读取状态（诊断/测试用；返回克隆，不暴露可变内部对象）。 */
  snapshot(): { maxBytes: number; entries: CacheEntryMeta[]; totalBytes: number } {
    const state = this.load()
    return {
      maxBytes: this.maxBytes,
      entries: Object.values(state.entries).map((entry) => this.toMeta(entry)),
      totalBytes: this.totalBytes(state.entries),
    }
  }
}
