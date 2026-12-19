/**
 * 资源中心客户端（纯 Node，可注入 fetch/cache/clock；不依赖 Electron，便于单测）。
 *
 * 职责：
 * - fetchIndex：下载并校验 resources/index.json（超时 8s、≤2MB、schema 严格）；成功则缓存索引，
 *   失败/离线时回退到上次成功索引（cached/offline 标记），从不向调用方抛出；
 * - checkAdapterUpdates：按 index.adapters 与已安装版本比较（semver），报告可用更新与权限变化；
 * - downloadAdapter：下载 → size/sha256 校验 → 写入本地缓存（失败不改旧版本）；
 * - applyAdapterUpdate：权限无变化时更新并保留旧版本回滚；权限变化返回 requires-confirmation，不自动启用；
 * - rollbackAdapter：回滚到缓存中的旧版本；
 * - 状态记录（client-state.json）与索引缓存（index-cache.json，均为原子写；损坏回退）。
 *
 * 安全边界：只访问 https + 白名单主机（同 manifest.ts）；索引与文件同源，sha256 只保证与索引一致
 * （TOFU 残余风险见 docs/RESOURCES-UPDATES.md）；不下载/执行任何适配器代码（仅声明式 JSON）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  ADAPTER_PERMISSIONS,
  type AdapterPermission,
} from '../adapter-registry/constants'
import { ResourceCache, sha256Hex } from './cache'
import {
  DEFAULT_INDEX_PATH,
  DEFAULT_RESOURCE_BASE_URL,
  MAX_INDEX_BYTES,
  isAllowedAssetUrl,
  isSafeRelativePath,
  validateResourceIndexText,
  type ResourceAdapterEntry,
  type ResourceIndex,
} from './manifest'

export interface FetchSuccess {
  ok: true
  status: number
  body: Uint8Array
  contentType?: string
}

export interface FetchFailure {
  ok: false
  status?: number
  error: string
  /** 网络层失败/离线（测试可注入）；HTTP 非 2xx 视为非离线失败。 */
  offline?: boolean
}

export type FetchResult = FetchSuccess | FetchFailure

export type ResourceFetch = (
  url: string,
  options: { timeoutMs: number; maxBytes: number },
) => Promise<FetchResult>

export const RESOURCE_FETCH_TIMEOUT_DEFAULT_MS = 8000
const TIMEOUT_GRACE_MS = 250

/** 默认抓取实现：全局 fetch（Node 24/Electron Main 可用），禁用重定向，超时中止，大小上限。 */
export function createHttpFetch(): ResourceFetch {
  return async (url, options) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs)
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
        headers: { 'user-agent': 'KM Hub/0.1.0' },
      })
      if (!response.ok) {
        return { ok: false, status: response.status, error: 'HTTP ' + response.status }
      }
      const declared = response.headers.get('content-length')
      if (declared !== null && Number(declared) > options.maxBytes) {
        return { ok: false, status: response.status, error: '响应声明的长度超过上限' }
      }
      const buffer = Buffer.from(await response.arrayBuffer())
      if (buffer.byteLength > options.maxBytes) {
        return { ok: false, status: response.status, error: '响应超过大小上限' }
      }
      const contentType = response.headers.get('content-type')
      return {
        ok: true,
        status: response.status,
        body: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
        ...(contentType !== null ? { contentType } : {}),
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), offline: true }
    } finally {
      clearTimeout(timer)
    }
  }
}

export interface InstalledAdapter {
  id: string
  version: string
  sha256?: string
  requiredPermissions?: AdapterPermission[]
}

export interface AdapterUpdateAvailable {
  id: string
  fromVersion: string
  toVersion: string
  entry: ResourceAdapterEntry
  permissionChanged: boolean
  addedPermissions: AdapterPermission[]
  removedPermissions: AdapterPermission[]
}

export interface ResourceIndexFetchResult {
  ok: boolean
  index: ResourceIndex | null
  offline: boolean
  cached: boolean
  checkedAt: string
  sha256?: string
  cachedAt?: string
  error?: string
}

export interface AdapterUpdateCheckResult {
  ok: boolean
  offline: boolean
  cached: boolean
  checkedAt: string
  updates: AdapterUpdateAvailable[]
  error?: string
}

export interface AdapterDownloadResult {
  ok: boolean
  offline: boolean
  error?: string
  entry?: ResourceAdapterEntry
  sha256?: string
  size?: number
}

export type AdapterApplyStatus =
  | 'applied'
  | 'up-to-date'
  | 'requires-confirmation'
  | 'unauthorized'
  | 'failed'

export interface AdapterApplyResult {
  status: AdapterApplyStatus
  id: string
  version: string
  previousVersion?: string
  rollbackAvailable?: boolean
  permissionChanged?: boolean
  addedPermissions?: AdapterPermission[]
  removedPermissions?: AdapterPermission[]
  error?: string
  offline?: boolean
}

export interface AdapterApplyOptions {
  /** 已安装/已授权版本的权限（接线方传授权记录的 permissions）；缺省时尝试从缓存旧 manifest 推导。 */
  installedPermissions?: AdapterPermission[]
  /** 用户已确认权限变化时传 true（或传新权限集合），仅用于已明确确认后的重试。 */
  confirmedPermissions?: boolean
}

export interface AdapterRollbackResult {
  ok: boolean
  id: string
  version?: string
  previousVersion?: string
  error?: string
}

export interface ResourceClientState {
  schemaVersion: 1
  lastIndexCheckAt?: string
  lastIndexOk?: boolean
  lastIndexOffline?: boolean
  lastIndexSha256?: string
  lastIndexError?: string
  lastAdapterCheckAt?: string
  lastAdapterUpdates: Array<{ id: string; fromVersion: string; toVersion: string; at: string }>
  lastApplied: Array<{ id: string; version: string; previousVersion?: string; at: string }>
  lastRollbacks: Array<{ id: string; version?: string; at: string }>
}

interface IndexCacheFile {
  schemaVersion: 1
  sha256: string
  fetchedAt: string
  raw: string
}

export interface ResourceClientOptions {
  fetchImpl: ResourceFetch
  cache: ResourceCache
  baseUrl?: string
  indexPath?: string
  /** 状态与索引缓存目录；缺省为 cache.baseDir（主进程传 userData 路径）。 */
  stateDir?: string
  timeoutMs?: number
  clock?: () => Date
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function atomicWriteJson(filePath: string, value: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmp = filePath + '.tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  try {
    renameSync(tmp, filePath)
  } catch {
    writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8')
    try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
  }
}

function normalizePermissions(raw: unknown): AdapterPermission[] {
  if (!Array.isArray(raw)) return []
  const result: AdapterPermission[] = []
  for (const item of raw) {
    if (typeof item === 'string' && (ADAPTER_PERMISSIONS as readonly string[]).includes(item)) {
      const permission = item as AdapterPermission
      if (!result.includes(permission)) result.push(permission)
    }
  }
  return result.sort()
}

function compareVersions(a: string, b: string): number {
  const parse = (value: string): number[] => value.split('.').map((part) => Number(part))
  const left = parse(a)
  const right = parse(b)
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

function emptyState(): ResourceClientState {
  return { schemaVersion: 1, lastAdapterUpdates: [], lastApplied: [], lastRollbacks: [] }
}

export class ResourceClient {
  private readonly fetchImpl: ResourceFetch
  private readonly cache: ResourceCache
  private readonly baseUrl: string
  private readonly indexPath: string
  private readonly stateDir: string
  private readonly statePath: string
  private readonly indexCachePath: string
  private readonly timeoutMs: number
  private readonly clock: () => Date

  constructor(options: ResourceClientOptions) {
    this.fetchImpl = options.fetchImpl
    this.cache = options.cache
    this.baseUrl = options.baseUrl ?? DEFAULT_RESOURCE_BASE_URL
    this.indexPath = options.indexPath ?? DEFAULT_INDEX_PATH
    this.stateDir = options.stateDir ?? options.cache.baseDir
    this.statePath = join(this.stateDir, 'client-state.json')
    this.indexCachePath = join(this.stateDir, 'index-cache.json')
    this.timeoutMs = options.timeoutMs ?? RESOURCE_FETCH_TIMEOUT_DEFAULT_MS
    this.clock = options.clock ?? (() => new Date())
  }

  private nowIso(): string {
    return this.clock().toISOString()
  }

  private resolveUrl(path: string): string | null {
    if (!isSafeRelativePath(path)) return null
    const base = this.baseUrl.endsWith('/') ? this.baseUrl : this.baseUrl + '/'
    const url = base + path
    return isAllowedAssetUrl(url) ? url : null
  }

  private async fetchWithTimeout(url: string, maxBytes: number): Promise<FetchResult> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const timeout = new Promise<FetchResult>((resolve) => {
        timer = setTimeout(() => {
          resolve({ ok: false, error: '请求超时（' + this.timeoutMs + 'ms）', offline: true })
        }, this.timeoutMs + TIMEOUT_GRACE_MS)
      })
      const call = this.fetchImpl(url, { timeoutMs: this.timeoutMs, maxBytes })
      return await Promise.race([call, timeout])
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), offline: true }
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  private loadState(): ResourceClientState {
    if (!existsSync(this.statePath)) return emptyState()
    try {
      const raw: unknown = JSON.parse(readFileSync(this.statePath, 'utf8'))
      if (!isRecord(raw)) return emptyState()
      const parseApplied = (input: unknown): ResourceClientState['lastApplied'] => {
        if (!Array.isArray(input)) return []
        const rows: ResourceClientState['lastApplied'] = []
        for (const item of input) {
          if (!isRecord(item) || typeof item.id !== 'string' || typeof item.version !== 'string' || typeof item.at !== 'string') continue
          rows.push({
            id: item.id,
            version: item.version,
            ...(typeof item.previousVersion === 'string' ? { previousVersion: item.previousVersion } : {}),
            at: item.at,
          })
        }
        return rows
      }
      const parseUpdates = (input: unknown): ResourceClientState['lastAdapterUpdates'] => {
        if (!Array.isArray(input)) return []
        const rows: ResourceClientState['lastAdapterUpdates'] = []
        for (const item of input) {
          if (!isRecord(item) || typeof item.id !== 'string' || typeof item.fromVersion !== 'string' || typeof item.toVersion !== 'string' || typeof item.at !== 'string') continue
          rows.push({ id: item.id, fromVersion: item.fromVersion, toVersion: item.toVersion, at: item.at })
        }
        return rows
      }
      const parseRollbacks = (input: unknown): ResourceClientState['lastRollbacks'] => {
        if (!Array.isArray(input)) return []
        const rows: ResourceClientState['lastRollbacks'] = []
        for (const item of input) {
          if (!isRecord(item) || typeof item.id !== 'string' || typeof item.at !== 'string') continue
          rows.push({ id: item.id, ...(typeof item.version === 'string' ? { version: item.version } : {}), at: item.at })
        }
        return rows
      }
      return {
        schemaVersion: 1,
        ...(typeof raw.lastIndexCheckAt === 'string' ? { lastIndexCheckAt: raw.lastIndexCheckAt } : {}),
        ...(typeof raw.lastIndexOk === 'boolean' ? { lastIndexOk: raw.lastIndexOk } : {}),
        ...(typeof raw.lastIndexOffline === 'boolean' ? { lastIndexOffline: raw.lastIndexOffline } : {}),
        ...(typeof raw.lastIndexSha256 === 'string' ? { lastIndexSha256: raw.lastIndexSha256 } : {}),
        ...(typeof raw.lastIndexError === 'string' ? { lastIndexError: raw.lastIndexError } : {}),
        ...(typeof raw.lastAdapterCheckAt === 'string' ? { lastAdapterCheckAt: raw.lastAdapterCheckAt } : {}),
        lastAdapterUpdates: parseUpdates(raw.lastAdapterUpdates),
        lastApplied: parseApplied(raw.lastApplied),
        lastRollbacks: parseRollbacks(raw.lastRollbacks),
      }
    } catch {
      try { renameSync(this.statePath, this.statePath + '.corrupt-' + Date.now()) } catch { /* ignore */ }
      return emptyState()
    }
  }

  private saveState(state: ResourceClientState): void {
    try {
      atomicWriteJson(this.statePath, state)
    } catch {
      // 状态记录失败不影响主流程（下次检查重写）
    }
  }

  getState(): ResourceClientState {
    return this.loadState()
  }

  private readIndexCache(): IndexCacheFile | null {
    if (!existsSync(this.indexCachePath)) return null
    try {
      const raw: unknown = JSON.parse(readFileSync(this.indexCachePath, 'utf8'))
      if (!isRecord(raw) || raw.schemaVersion !== 1) return null
      if (typeof raw.sha256 !== 'string' || typeof raw.fetchedAt !== 'string' || typeof raw.raw !== 'string') return null
      if (sha256Hex(Buffer.from(raw.raw, 'utf8')) !== raw.sha256) return null
      return { schemaVersion: 1, sha256: raw.sha256, fetchedAt: raw.fetchedAt, raw: raw.raw }
    } catch {
      return null
    }
  }

  private writeIndexCache(rawText: string, sha256: string, fetchedAt: string): void {
    try {
      atomicWriteJson(this.indexCachePath, { schemaVersion: 1, sha256, fetchedAt, raw: rawText } satisfies IndexCacheFile)
    } catch {
      // 缓存写失败不阻断本次成功返回；下次检查会重试
    }
  }

  private rememberIndexResult(state: ResourceClientState, checkedAt: string, ok: boolean, offline: boolean, sha256: string | undefined, error: string | undefined): void {
    state.lastIndexCheckAt = checkedAt
    state.lastIndexOk = ok
    state.lastIndexOffline = offline
    if (sha256 !== undefined) state.lastIndexSha256 = sha256
    if (error !== undefined) state.lastIndexError = error
    else delete state.lastIndexError
    this.saveState(state)
  }

  private offlineOrFailedIndex(state: ResourceClientState, checkedAt: string, error: string): ResourceIndexFetchResult {
    const cached = this.readIndexCache()
    if (cached) {
      const parsed = validateResourceIndexText(cached.raw)
      if (parsed.ok) {
        this.rememberIndexResult(state, checkedAt, true, true, cached.sha256, error)
        return { ok: true, index: parsed.value, offline: true, cached: true, checkedAt, sha256: cached.sha256, cachedAt: cached.fetchedAt, error }
      }
    }
    this.rememberIndexResult(state, checkedAt, false, true, undefined, error)
    return { ok: false, index: null, offline: true, cached: false, checkedAt, error }
  }

  /** 获取资源索引：在线成功优先；失败/超时/校验失败回退到上次成功索引（cached）；从不抛出。 */
  async fetchIndex(): Promise<ResourceIndexFetchResult> {
    const checkedAt = this.nowIso()
    const state = this.loadState()
    try {
      const url = this.resolveUrl(this.indexPath)
      if (url === null) {
        return this.offlineOrFailedIndex(state, checkedAt, '索引 URL 不在允许的主机/协议白名单内')
      }
      const response = await this.fetchWithTimeout(url, MAX_INDEX_BYTES)
      if (!response.ok) {
        return this.offlineOrFailedIndex(state, checkedAt, response.error)
      }
      if (response.body.byteLength > MAX_INDEX_BYTES) {
        return this.offlineOrFailedIndex(state, checkedAt, '索引超过 2MB 上限')
      }
      const rawText = Buffer.from(response.body).toString('utf8')
      const parsed = validateResourceIndexText(rawText)
      if (!parsed.ok) {
        return this.offlineOrFailedIndex(state, checkedAt, '索引校验失败：' + parsed.error.message)
      }
      const sha256 = sha256Hex(response.body)
      this.writeIndexCache(rawText, sha256, checkedAt)
      this.rememberIndexResult(state, checkedAt, true, false, sha256, undefined)
      return { ok: true, index: parsed.value, offline: false, cached: false, checkedAt, sha256 }
    } catch (error) {
      return this.offlineOrFailedIndex(state, checkedAt, error instanceof Error ? error.message : String(error))
    }
  }

  /** 比较已安装适配器与索引；返回可用更新与权限变化；离线时基于缓存索引比较（cached=true）。 */
  async checkAdapterUpdates(installed: readonly InstalledAdapter[]): Promise<AdapterUpdateCheckResult> {
    const checkedAt = this.nowIso()
    let state = this.loadState()
    try {
      const fetched = await this.fetchIndex()
      // fetchIndex 会保存状态；重新载入避免用旧快照覆盖最近索引状态
      state = this.loadState()
      state.lastAdapterCheckAt = checkedAt
      if (!fetched.ok || !fetched.index) {
        this.saveState(state)
        return { ok: false, offline: fetched.offline, cached: fetched.cached, checkedAt, updates: [], ...(fetched.error !== undefined ? { error: fetched.error } : {}) }
      }
      const installedById = new Map<string, InstalledAdapter>()
      for (const item of installed) installedById.set(item.id, item)
      const updates: AdapterUpdateAvailable[] = []
      for (const entry of fetched.index.adapters) {
        const current = installedById.get(entry.id)
        if (!current) continue
        if (compareVersions(entry.version, current.version) <= 0) continue
        const nextPermissions = normalizePermissions(entry.requiredPermissions ?? [])
        let addedPermissions: AdapterPermission[] = []
        let removedPermissions: AdapterPermission[] = []
        if (current.requiredPermissions !== undefined) {
          const installedPermissions = normalizePermissions(current.requiredPermissions)
          addedPermissions = nextPermissions.filter((permission) => !installedPermissions.includes(permission))
          removedPermissions = installedPermissions.filter((permission) => !nextPermissions.includes(permission))
        }
        updates.push({
          id: entry.id,
          fromVersion: current.version,
          toVersion: entry.version,
          entry,
          permissionChanged: addedPermissions.length > 0 || removedPermissions.length > 0,
          addedPermissions,
          removedPermissions,
        })
      }
      for (const update of updates) {
        state.lastAdapterUpdates.push({ id: update.id, fromVersion: update.fromVersion, toVersion: update.toVersion, at: checkedAt })
      }
      state.lastAdapterUpdates = state.lastAdapterUpdates.slice(-30)
      this.saveState(state)
      return { ok: true, offline: fetched.offline, cached: fetched.cached, checkedAt, updates }
    } catch (error) {
      state = this.loadState()
      state.lastAdapterCheckAt = checkedAt
      this.saveState(state)
      return { ok: false, offline: false, cached: false, checkedAt, updates: [], error: error instanceof Error ? error.message : String(error) }
    }
  }

  /** 下载并校验适配器 manifest，成功后写入本地缓存（失败不改变旧版本）。 */
  async downloadAdapter(entry: ResourceAdapterEntry): Promise<AdapterDownloadResult> {
    try {
      const url = this.resolveUrl(entry.path)
      if (url === null) return { ok: false, offline: false, error: '适配器路径不在允许的主机/协议白名单内' }
      const response = await this.fetchWithTimeout(url, entry.size)
      if (!response.ok) return { ok: false, offline: response.offline === true, error: response.error }
      if (response.body.byteLength !== entry.size) {
        return { ok: false, offline: false, error: '内容大小 ' + response.body.byteLength + ' 与索引 ' + entry.size + ' 不一致' }
      }
      if (sha256Hex(response.body) !== entry.sha256) {
        return { ok: false, offline: false, error: '内容 sha256 与索引不一致' }
      }
      const put = this.cache.put(entry.id, entry.version, response.body, entry.sha256, entry.size)
      if (!put.ok) return { ok: false, offline: false, error: '写入缓存失败：' + put.error.message }
      return { ok: true, offline: false, entry, sha256: entry.sha256, size: entry.size }
    } catch (error) {
      return { ok: false, offline: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  private cachedPreviousPermissions(id: string): AdapterPermission[] | null {
    const previousVersion = this.cache.previousVersion(id)
    if (previousVersion === null) return null
    const cached = this.cache.get(id, previousVersion)
    if (!cached) return null
    try {
      const raw: unknown = JSON.parse(cached.bytes.toString('utf8'))
      if (!isRecord(raw)) return null
      if (!Array.isArray(raw.requestedPermissions)) return null
      const permissions = normalizePermissions(raw.requestedPermissions)
      return permissions.length > 0 ? permissions : null
    } catch {
      return null
    }
  }

  /**
   * 应用适配器更新（仅显式调用）：
   * - authorized=false → unauthorized（不下载、不改缓存）；
   * - 权限与已安装基线不同且未确认 → requires-confirmation（不下载、不启用）；
   * - 权限无变化（或已确认）→ 下载校验并缓存（保留旧版本供 rollback）。
   * 说明：本方法只管理声明式 manifest 的缓存/授权衔接，不授予写入权限；写入门禁仍由 evidence/已验证能力决定。
   */
  async applyAdapterUpdate(
    entry: ResourceAdapterEntry,
    authorized: boolean,
    options: AdapterApplyOptions = {},
  ): Promise<AdapterApplyResult> {
    try {
      if (!authorized) {
        return { status: 'unauthorized', id: entry.id, version: entry.version }
      }
      const nextPermissions = normalizePermissions(entry.requiredPermissions ?? [])
      const baseline = options.installedPermissions !== undefined
        ? normalizePermissions(options.installedPermissions)
        : this.cachedPreviousPermissions(entry.id)
      let addedPermissions: AdapterPermission[] = []
      let removedPermissions: AdapterPermission[] = []
      let permissionChanged = false
      if (baseline !== null) {
        addedPermissions = nextPermissions.filter((permission) => !baseline.includes(permission))
        removedPermissions = baseline.filter((permission) => !nextPermissions.includes(permission))
        permissionChanged = addedPermissions.length > 0 || removedPermissions.length > 0
      }
      if (permissionChanged && options.confirmedPermissions !== true) {
        return {
          status: 'requires-confirmation',
          id: entry.id,
          version: entry.version,
          permissionChanged: true,
          addedPermissions,
          removedPermissions,
        }
      }
      const existing = this.cache.getMeta(entry.id)
      if (existing && existing.currentVersion === entry.version && existing.sha256 === entry.sha256) {
        return {
          status: 'up-to-date',
          id: entry.id,
          version: entry.version,
          ...(existing.previousVersion !== undefined ? { previousVersion: existing.previousVersion } : {}),
        }
      }
      const previousVersion = existing?.currentVersion
      const downloaded = await this.downloadAdapter(entry)
      if (!downloaded.ok) {
        return { status: 'failed', id: entry.id, version: entry.version, error: downloaded.error ?? '下载失败', offline: downloaded.offline }
      }
      const state = this.loadState()
      state.lastApplied.push({
        id: entry.id,
        version: entry.version,
        ...(previousVersion !== undefined ? { previousVersion } : {}),
        at: this.nowIso(),
      })
      state.lastApplied = state.lastApplied.slice(-30)
      this.saveState(state)
      return {
        status: 'applied',
        id: entry.id,
        version: entry.version,
        ...(previousVersion !== undefined ? { previousVersion } : {}),
        rollbackAvailable: previousVersion !== undefined,
        ...(permissionChanged ? { permissionChanged: true, addedPermissions, removedPermissions } : {}),
      }
    } catch (error) {
      return { status: 'failed', id: entry.id, version: entry.version, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /** 回滚到缓存中的旧版本（仅显式调用）。 */
  rollbackAdapter(id: string): AdapterRollbackResult {
    try {
      const result = this.cache.rollback(id)
      if (!result.ok) {
        return { ok: false, id, ...(result.error !== undefined ? { error: result.error.message } : {}) }
      }
      const state = this.loadState()
      state.lastRollbacks.push({ id, ...(result.version !== undefined ? { version: result.version } : {}), at: this.nowIso() })
      state.lastRollbacks = state.lastRollbacks.slice(-30)
      this.saveState(state)
      return {
        ok: true,
        id,
        ...(result.version !== undefined ? { version: result.version } : {}),
        ...(result.previousVersion !== undefined ? { previousVersion: result.previousVersion } : {}),
      }
    } catch (error) {
      return { ok: false, id, error: error instanceof Error ? error.message : String(error) }
    }
  }
}
