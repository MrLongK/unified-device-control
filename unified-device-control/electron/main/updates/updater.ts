/**
 * 主程序更新（纯 Node，可注入 fetch/opener/clock；不依赖 Electron，便于单测）。
 *
 * 策略（需求 §10.2，与适配器更新严格分开）：
 * - 自动检查：checkForUpdate 只读取 latest release 信息并比较版本，不下载、不安装、不弹窗；
 * - 下载需显式调用：downloadUpdate 仅在调用方确认后执行；校验 size + sha256 → 写入 updatesDir；
 *   失败删除临时文件且保留旧的已下载记录；
 * - 安装需显式调用：openInstaller 仅在校验文件完整后调用注入的 opener（如 shell.openPath），
 *   不做静默安装；opener 返回非空字符串视为失败（兼容 Electron shell.openPath 语义）；
 * - 离线/失败不抛错，返回状态对象；状态记录在 update-state.json（原子写、损坏回退）。
 *
 * 安全：latest.json 与安装包 URL 仅允许 https + 白名单主机（同资源中心）；无签名证书，
 * 完整性依赖 sha256 + 用户显式确认（TOFU 限制见 docs/RESOURCES-UPDATES.md）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { DEFAULT_RESOURCE_BASE_URL, isAllowedAssetUrl } from '../resources/manifest'
import { SEMVER_PATTERN } from '../adapter-registry/constants'
import {
  createHttpFetch,
  type FetchResult,
  type ResourceFetch,
} from '../resources/client'

export const UPDATE_SCHEMA_VERSION = 1 as const
export const LATEST_RELEASE_PATH = 'resources/release/latest.json'
export const MAX_LATEST_BYTES = 2 * 1024 * 1024
export const MAX_UPDATE_BYTES = 512 * 1024 * 1024
export const UPDATE_CHECK_TIMEOUT_DEFAULT_MS = 8000
export const UPDATE_DOWNLOAD_TIMEOUT_DEFAULT_MS = 120000
export const INSTALLER_FILE_PREFIX = 'KM-Hub-Setup-'

export type UpdateFetch = ResourceFetch
export type UpdateFetchResult = FetchResult

/** 注入的安装包打开器：Electron 接线可传 (path) => shell.openPath(path)；返回非空字符串视为失败。 */
export type UpdateOpener = (installerPath: string) => void | string | Promise<void | string>

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'sha256 必须是 64 位小写十六进制')
const semverSchema = z.string().regex(SEMVER_PATTERN, 'version 必须是 x.y.z 形式')

export const latestReleaseSchema = z
  .object({
    version: semverSchema,
    notes: z.string().max(4000),
    url: z
      .string()
      .max(500)
      .refine(isAllowedAssetUrl, 'url 必须是 https 且主机属于白名单（raw.githubusercontent.com / cdn.jsdelivr.net）'),
    sha256: sha256Schema,
    size: z.number().int().min(1).max(MAX_UPDATE_BYTES),
    minAppVersion: semverSchema,
    channel: z.enum(['stable', 'beta']).optional(),
    platform: z.enum(['win32-x64']).optional(),
  })
  .strict()

export type LatestRelease = z.infer<typeof latestReleaseSchema>

export type LatestReleaseParseResult =
  | { ok: true; release: LatestRelease }
  | { ok: false; error: { code: 'INVALID_JSON' | 'TOO_LARGE' | 'SCHEMA'; message: string } }

function issueMessage(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)'
      return path + ': ' + issue.message
    })
    .join('; ')
}

function parseSemver(value: string): [number, number, number] | null {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/** 比较两个 x.y.z 版本；非法版本抛错（调用方应先校验）。 */
export function compareSemver(a: string, b: string): number {
  const left = parseSemver(a)
  const right = parseSemver(b)
  if (!left || !right) throw new Error('非法 semver 版本: ' + a + ' / ' + b)
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

export function isNewerVersion(candidate: string, current: string): boolean {
  try {
    return compareSemver(candidate, current) > 0
  } catch {
    return false
  }
}

/** 校验 latest release 对象（未知字段拒绝；URL 白名单；sha256/size/版本校验）。 */
export function parseLatestRelease(raw: unknown): LatestReleaseParseResult {
  const parsed = latestReleaseSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: { code: 'SCHEMA', message: issueMessage(parsed.error) } }
  return { ok: true, release: parsed.data }
}

/** 校验 latest release 文本（≤2MB、合法 JSON、schema）。 */
export function parseLatestReleaseText(text: string): LatestReleaseParseResult {
  if (typeof text !== 'string') return { ok: false, error: { code: 'INVALID_JSON', message: '内容不是文本' } }
  if (Buffer.byteLength(text, 'utf8') > MAX_LATEST_BYTES) {
    return { ok: false, error: { code: 'TOO_LARGE', message: 'latest release 超过 2MB 上限' } }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: { code: 'INVALID_JSON', message: 'latest release 不是有效的 JSON' } }
  }
  return parseLatestRelease(raw)
}

export type UpdateCheckStatus = 'available' | 'up-to-date' | 'incompatible' | 'offline' | 'error'

export interface DownloadedUpdate {
  version: string
  path: string
  sha256: string
  size: number
  downloadedAt: string
}

export interface UpdateState {
  schemaVersion: 1
  lastCheckedAt?: string
  lastCheckStatus?: UpdateCheckStatus
  lastAvailable?: LatestRelease
  downloaded?: DownloadedUpdate
  lastOpenedAt?: string
  versions: string[]
  lastError?: string
}

export type UpdateCheckResult =
  | { status: 'available'; currentVersion: string; release: LatestRelease; checkedAt: string; offline: false }
  | { status: 'up-to-date'; currentVersion: string; release?: LatestRelease; checkedAt: string; offline: false }
  | { status: 'incompatible'; currentVersion: string; release: LatestRelease; checkedAt: string; offline: false }
  | { status: 'offline'; currentVersion: string; checkedAt: string; error: string; cachedAvailable?: LatestRelease }
  | { status: 'error'; currentVersion: string; checkedAt: string; error: string }

export interface UpdateDownloadResult {
  ok: boolean
  offline?: boolean
  error?: string
  path?: string
  version?: string
  sha256?: string
  size?: number
}

export interface UpdateOpenResult {
  ok: boolean
  error?: string
  path?: string
  openedAt?: string
}

export interface UpdaterOptions {
  fetchImpl: UpdateFetch
  /** 更新下载与状态目录（主进程传 app.getPath('userData')/updates 或 userData）。 */
  updatesDir: string
  baseUrl?: string
  latestPath?: string
  checkTimeoutMs?: number
  downloadTimeoutMs?: number
  maxReleaseBytes?: number
  clock?: () => Date
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function atomicWriteJson(filePath: string, value: unknown): void {
  mkdirSync(join(filePath, '..'), { recursive: true })
  const tmp = filePath + '.tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  try {
    renameSync(tmp, filePath)
  } catch {
    writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8')
    try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
  }
}

function sha256HexBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function emptyState(): UpdateState {
  return { schemaVersion: UPDATE_SCHEMA_VERSION, versions: [] }
}

function normalizeLatestRelease(raw: unknown): LatestRelease | null {
  const parsed = parseLatestRelease(raw)
  return parsed.ok ? parsed.release : null
}

function normalizeDownloaded(raw: unknown): DownloadedUpdate | null {
  if (!isRecord(raw)) return null
  if (typeof raw.version !== 'string' || !semverSchema.safeParse(raw.version).success) return null
  if (typeof raw.path !== 'string' || raw.path.length === 0) return null
  if (typeof raw.sha256 !== 'string' || !sha256Schema.safeParse(raw.sha256).success) return null
  if (typeof raw.size !== 'number' || !Number.isInteger(raw.size) || raw.size <= 0) return null
  if (typeof raw.downloadedAt !== 'string') return null
  return { version: raw.version, path: raw.path, sha256: raw.sha256, size: raw.size, downloadedAt: raw.downloadedAt }
}

export class Updater {
  private readonly fetchImpl: UpdateFetch
  private readonly updatesDir: string
  private readonly baseUrl: string
  private readonly latestPath: string
  private readonly checkTimeoutMs: number
  private readonly downloadTimeoutMs: number
  private readonly maxReleaseBytes: number
  private readonly clock: () => Date
  private readonly statePath: string

  constructor(options: UpdaterOptions) {
    this.fetchImpl = options.fetchImpl
    this.updatesDir = options.updatesDir
    this.baseUrl = options.baseUrl ?? DEFAULT_RESOURCE_BASE_URL
    this.latestPath = options.latestPath ?? LATEST_RELEASE_PATH
    this.checkTimeoutMs = options.checkTimeoutMs ?? UPDATE_CHECK_TIMEOUT_DEFAULT_MS
    this.downloadTimeoutMs = options.downloadTimeoutMs ?? UPDATE_DOWNLOAD_TIMEOUT_DEFAULT_MS
    this.maxReleaseBytes = Math.min(options.maxReleaseBytes ?? MAX_UPDATE_BYTES, MAX_UPDATE_BYTES)
    this.clock = options.clock ?? (() => new Date())
    this.statePath = join(options.updatesDir, 'update-state.json')
  }

  private nowIso(): string {
    return this.clock().toISOString()
  }

  private loadState(): UpdateState {
    if (!existsSync(this.statePath)) return emptyState()
    try {
      const raw: unknown = JSON.parse(readFileSync(this.statePath, 'utf8'))
      if (!isRecord(raw) || raw.schemaVersion !== UPDATE_SCHEMA_VERSION) throw new Error('unexpected state')
      const versions = Array.isArray(raw.versions)
        ? raw.versions.filter((item): item is string => typeof item === 'string')
        : []
      const lastAvailable = normalizeLatestRelease(raw.lastAvailable)
      const downloaded = normalizeDownloaded(raw.downloaded)
      return {
        schemaVersion: UPDATE_SCHEMA_VERSION,
        ...(typeof raw.lastCheckedAt === 'string' ? { lastCheckedAt: raw.lastCheckedAt } : {}),
        ...(typeof raw.lastCheckStatus === 'string' && ['available', 'up-to-date', 'incompatible', 'offline', 'error'].includes(raw.lastCheckStatus)
          ? { lastCheckStatus: raw.lastCheckStatus as UpdateCheckStatus }
          : {}),
        ...(lastAvailable ? { lastAvailable } : {}),
        ...(downloaded ? { downloaded } : {}),
        ...(typeof raw.lastOpenedAt === 'string' ? { lastOpenedAt: raw.lastOpenedAt } : {}),
        versions,
        ...(typeof raw.lastError === 'string' ? { lastError: raw.lastError } : {}),
      }
    } catch {
      try { renameSync(this.statePath, this.statePath + '.corrupt-' + Date.now()) } catch { /* ignore */ }
      return emptyState()
    }
  }

  private saveState(state: UpdateState): void {
    try {
      atomicWriteJson(this.statePath, state)
    } catch {
      // 状态写入失败不影响结果返回
    }
  }

  private rememberVersion(state: UpdateState, version: string): void {
    if (!state.versions.includes(version)) state.versions.push(version)
    state.versions = state.versions.slice(-20)
  }

  private resolveLatestUrl(): string | null {
    const base = this.baseUrl.endsWith('/') ? this.baseUrl : this.baseUrl + '/'
    const cleaned = this.latestPath.startsWith('/') ? this.latestPath.slice(1) : this.latestPath
    const url = base + cleaned
    return isAllowedAssetUrl(url) ? url : null
  }

  private async fetchWithTimeout(url: string, maxBytes: number, timeoutMs: number): Promise<UpdateFetchResult> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const timeout = new Promise<UpdateFetchResult>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, error: '请求超时（' + timeoutMs + 'ms）', offline: true }), timeoutMs + 250)
      })
      return await Promise.race([this.fetchImpl(url, { timeoutMs, maxBytes }), timeout])
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), offline: true }
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  getState(): UpdateState {
    return this.loadState()
  }

  /**
   * 自动检查更新（只读，不下载/不安装）：可用时记录 lastAvailable；失败/离线不抛错。
   */
  async checkForUpdate(currentVersion: string): Promise<UpdateCheckResult> {
    const checkedAt = this.nowIso()
    if (!semverSchema.safeParse(currentVersion).success) {
      return { status: 'error', currentVersion, checkedAt, error: '当前版本号非法: ' + currentVersion }
    }
    const state = this.loadState()
    try {
      const url = this.resolveLatestUrl()
      if (url === null) {
        state.lastCheckedAt = checkedAt
        state.lastCheckStatus = 'error'
        state.lastError = 'latest release URL 不在白名单内'
        this.saveState(state)
        return { status: 'error', currentVersion, checkedAt, error: 'latest release URL 不在白名单内' }
      }
      const response = await this.fetchWithTimeout(url, MAX_LATEST_BYTES, this.checkTimeoutMs)
      if (!response.ok) {
        // 尚未发布 latest.json（404）：视为暂无更新，不当作检查失败
        if (response.status === 404) {
          state.lastCheckedAt = checkedAt
          state.lastCheckStatus = 'up-to-date'
          delete state.lastAvailable
          delete state.lastError
          this.saveState(state)
          return { status: 'up-to-date', currentVersion, checkedAt, offline: false }
        }
        const status: UpdateCheckStatus = response.offline === true ? 'offline' : 'error'
        state.lastCheckedAt = checkedAt
        state.lastCheckStatus = status
        state.lastError = response.error
        this.saveState(state)
        if (status === 'offline') {
          const cached = state.lastAvailable && isNewerVersion(state.lastAvailable.version, currentVersion)
            ? state.lastAvailable
            : undefined
          return {
            status: 'offline',
            currentVersion,
            checkedAt,
            error: response.error,
            ...(cached ? { cachedAvailable: cached } : {}),
          }
        }
        return { status: 'error', currentVersion, checkedAt, error: response.error }
      }
      if (response.body.byteLength > MAX_LATEST_BYTES) {
        state.lastCheckedAt = checkedAt
        state.lastCheckStatus = 'error'
        state.lastError = 'latest release 超过大小上限'
        this.saveState(state)
        return { status: 'error', currentVersion, checkedAt, error: 'latest release 超过大小上限' }
      }
      const parsed = parseLatestReleaseText(Buffer.from(response.body).toString('utf8'))
      if (!parsed.ok) {
        state.lastCheckedAt = checkedAt
        state.lastCheckStatus = 'error'
        state.lastError = 'latest release 校验失败：' + parsed.error.message
        this.saveState(state)
        return { status: 'error', currentVersion, checkedAt, error: 'latest release 校验失败：' + parsed.error.message }
      }
      const release = parsed.release
      this.rememberVersion(state, release.version)
      state.lastCheckedAt = checkedAt
      delete state.lastError
      const newer = compareSemver(release.version, currentVersion) > 0
      const compatible = compareSemver(currentVersion, release.minAppVersion) >= 0
      if (newer && compatible) {
        state.lastCheckStatus = 'available'
        state.lastAvailable = release
        this.saveState(state)
        return { status: 'available', currentVersion, release, checkedAt, offline: false }
      }
      if (newer && !compatible) {
        state.lastCheckStatus = 'incompatible'
        delete state.lastAvailable
        this.saveState(state)
        return { status: 'incompatible', currentVersion, release, checkedAt, offline: false }
      }
      state.lastCheckStatus = 'up-to-date'
      delete state.lastAvailable
      this.saveState(state)
      return { status: 'up-to-date', currentVersion, release, checkedAt, offline: false }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      state.lastCheckedAt = checkedAt
      state.lastCheckStatus = 'error'
      state.lastError = message
      this.saveState(state)
      return { status: 'error', currentVersion, checkedAt, error: message }
    }
  }

  /**
   * 下载更新（必须由用户确认后显式调用）：校验 size+sha256 → 临时文件 → 原子改名；失败清理临时文件、
   * 保留已有旧下载记录与状态。不安装、不打开。
   */
  async downloadUpdate(release: LatestRelease): Promise<UpdateDownloadResult> {
    const state = this.loadState()
    try {
      const checked = parseLatestRelease(release)
      if (!checked.ok) {
        return { ok: false, error: 'release 信息校验失败：' + checked.error.message }
      }
      const target = checked.release
      if (target.size > this.maxReleaseBytes) {
        return { ok: false, error: '安装包超过允许大小上限' }
      }
      const url = isAllowedAssetUrl(target.url) ? target.url : null
      if (url === null) return { ok: false, error: '安装包 URL 不在白名单内' }
      const response = await this.fetchWithTimeout(url, target.size, this.downloadTimeoutMs)
      if (!response.ok) {
        state.lastError = response.error
        this.saveState(state)
        return { ok: false, offline: response.offline === true, error: response.error }
      }
      if (response.body.byteLength !== target.size) {
        const message = '安装包大小 ' + response.body.byteLength + ' 与声明 ' + target.size + ' 不一致'
        state.lastError = message
        this.saveState(state)
        return { ok: false, error: message }
      }
      if (sha256HexBytes(response.body) !== target.sha256) {
        const message = '安装包 sha256 与声明不一致'
        state.lastError = message
        this.saveState(state)
        return { ok: false, error: message }
      }
      mkdirSync(this.updatesDir, { recursive: true })
      const fileName = INSTALLER_FILE_PREFIX + target.version + '.exe'
      const filePath = join(this.updatesDir, fileName)
      const tmpPath = filePath + '.tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
      try {
        writeFileSync(tmpPath, response.body)
        try {
          renameSync(tmpPath, filePath)
        } catch {
          writeFileSync(filePath, response.body)
          try { rmSync(tmpPath, { force: true }) } catch { /* ignore */ }
        }
      } catch (error) {
        try { rmSync(tmpPath, { force: true }) } catch { /* ignore */ }
        const message = '写入安装包失败：' + (error instanceof Error ? error.message : String(error))
        state.lastError = message
        this.saveState(state)
        return { ok: false, error: message }
      }
      this.rememberVersion(state, target.version)
      state.downloaded = {
        version: target.version,
        path: filePath,
        sha256: target.sha256,
        size: target.size,
        downloadedAt: this.nowIso(),
      }
      delete state.lastError
      this.saveState(state)
      return { ok: true, offline: false, path: filePath, version: target.version, sha256: target.sha256, size: target.size }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      state.lastError = message
      this.saveState(state)
      return { ok: false, error: message }
    }
  }

  /**
   * 打开已下载安装包（必须由用户确认后显式调用）：
   * 校验路径在 updatesDir 内、文件存在且 size+sha256 与记录一致后，才调用注入的 opener；不静默安装。
   */
  async openInstaller(downloaded: DownloadedUpdate, opener: UpdateOpener): Promise<UpdateOpenResult> {
    try {
      if (typeof opener !== 'function') return { ok: false, error: '未提供安装包打开器' }
      if (!semverSchema.safeParse(downloaded.version).success) return { ok: false, error: '下载记录版本号非法' }
      if (!sha256Schema.safeParse(downloaded.sha256).success) return { ok: false, error: '下载记录 sha256 非法' }
      if (!Number.isInteger(downloaded.size) || downloaded.size <= 0) return { ok: false, error: '下载记录大小非法' }
      const expectedPath = join(this.updatesDir, INSTALLER_FILE_PREFIX + downloaded.version + '.exe')
      if (resolve(downloaded.path) !== resolve(expectedPath)) {
        return { ok: false, error: '安装包路径不在更新目录内' }
      }
      if (!existsSync(expectedPath)) return { ok: false, error: '安装包文件不存在' }
      const bytes = readFileSync(expectedPath)
      if (bytes.byteLength !== downloaded.size || sha256HexBytes(bytes) !== downloaded.sha256) {
        return { ok: false, error: '安装包内容校验失败，未打开' }
      }
      let opened: void | string
      try {
        opened = await opener(expectedPath)
      } catch (error) {
        return { ok: false, error: '打开安装包失败：' + (error instanceof Error ? error.message : String(error)) }
      }
      if (typeof opened === 'string' && opened.length > 0) {
        return { ok: false, error: '打开安装包失败：' + opened }
      }
      const openedAt = this.nowIso()
      const state = this.loadState()
      state.lastOpenedAt = openedAt
      delete state.lastError
      this.saveState(state)
      return { ok: true, path: expectedPath, openedAt }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
}

/** 默认抓取实现（全局 fetch；主进程接线可直接复用）。 */
export function createUpdaterFetch(): UpdateFetch {
  return createHttpFetch()
}
