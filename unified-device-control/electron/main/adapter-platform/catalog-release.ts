/**
 * 适配器目录安全更新（纯 Node/TS，不依赖 Electron；可注入 fetch/时钟/信任公钥，便于单测）。
 *
 * 安全边界：
 * - 只更新“资料目录”（品牌/协议/型号 JSON 数据），不加载、不执行任何远程代码；清单 strict schema 拒绝未知字段（如 executable）；
 * - 清单 Ed25519 验签（受信任公钥按 keyId 匹配）+ 目录包 sha256/size 校验 + catalogVersion 与清单一致 + minAppVersion 兼容门禁；
 * - 先校验后落盘：任何校验失败都不写入 bundles/ 与 state.json 的 current/previous；
 * - state.json 原子写（tmp+rename）；损坏回退空状态；
 * - apply 把旧 current 记为 previous（首次应用时把内置 bundledCatalog 物化为 previous 文件），rollback 校验 previous 文件存在且 sha256 匹配后回退；
 * - loadActiveCatalog 每次读取 current 文件并校验 sha256、catalogBundleSchema 与版本号，失败回退内置 bundledCatalog；
 * - 审计日志 JSONL（appendFileSync），记录 check/apply/rollback/verify-failed/bundle-rejected。
 */
import { createHash, createPublicKey, randomUUID, sign, verify } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { z } from 'zod'
import {
  catalogBundleSchema,
  catalogReleaseManifestSchema,
  catalogUpdateStateSchema,
  catalogUpdateStatusSchema,
  type CatalogBundle,
  type CatalogReleaseManifest,
  type CatalogUpdateState,
  type CatalogUpdateStatus,
} from '../../shared/adapter-platform'

/* ---------------- 基元常量 ---------------- */

/** 严格 semver x.y.z（无前导零、无预发布/构建后缀）。 */
const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/
/** state 中记录的目录包相对路径白名单（仅 stateDir/bundles 下的文件名，禁止路径穿越）。 */
const BUNDLE_FILE_PATTERN = /^bundles\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.json$/
const MAX_AUDIT_MESSAGE_LENGTH = 2000

/* ---------------- 公共类型 ---------------- */

export interface ReleaseFetchResult {
  ok: boolean
  status: number
  body?: string
  error?: string
}

export type ReleaseFetch = (url: string) => Promise<ReleaseFetchResult>

export interface TrustedKey {
  keyId: string
  publicKeyPem: string
}

export interface CatalogReleaseOptions {
  stateDir: string
  bundledCatalog: CatalogBundle
  fetchImpl: ReleaseFetch
  releaseUrl: string
  appVersion: string
  trustedKeys: readonly TrustedKey[]
  now?: () => string
  auditLogPath?: string
}

/** state.json 中的 current/previous 记录；file 为相对 stateDir 的路径（bundles/xxx.json）。 */
export interface CatalogReleaseRecord {
  version: string
  sha256: string
  file: string
  appliedAt: string
}

/** currentState() 返回的只读视图。 */
export interface CatalogReleaseStateView {
  current?: CatalogReleaseRecord
  previous?: CatalogReleaseRecord
}

export type CatalogReleaseAuditAction = 'check' | 'apply' | 'rollback' | 'verify-failed' | 'bundle-rejected'

export interface CatalogReleaseAuditEntry {
  at: string
  action: CatalogReleaseAuditAction
  ok: boolean
  state: CatalogUpdateState
  version?: string
  sha256?: string
  signature?: CatalogUpdateStatus['signature']
  message: string
}

/* ---------------- 内部工具 ---------------- */

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message
  return String(error)
}

function zodIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)'
      return path + ': ' + issue.message
    })
    .join('; ')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** 递归稳定 JSON：对象键按 UTF-16 码元排序、数组保序、无多余空白；与 JSON.stringify 对 undefined 的语义一致。 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const serialized = JSON.stringify(value)
    return serialized === undefined ? 'null' : serialized
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => (item === undefined ? 'null' : canonicalJson(item))).join(',') + ']'
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonicalJson(record[key])).join(',') + '}'
}

function parseSemver(value: string): [number, number, number] | null {
  const match = SEMVER_PATTERN.exec(value)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/** 比较两个 x.y.z 版本；任一非法返回 null（调用方决定如何降级）。 */
function compareSemver(a: string, b: string): number | null {
  const left = parseSemver(a)
  const right = parseSemver(b)
  if (!left || !right) return null
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

function isStrictSemver(value: unknown): value is string {
  return typeof value === 'string' && SEMVER_PATTERN.test(value)
}

function sanitizeFileComponent(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]/g, '_')
  return cleaned.length > 0 ? cleaned : 'unknown'
}

function resolveBundleFile(stateDir: string, file: string): string | null {
  if (!BUNDLE_FILE_PATTERN.test(file)) return null
  const root = resolve(stateDir)
  const candidate = resolve(root, file)
  const prefix = root.endsWith(sep) ? root : root + sep
  return candidate.startsWith(prefix) ? candidate : null
}

function atomicWriteText(filePath: string, text: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmpPath = filePath + '.tmp-' + randomUUID()
  writeFileSync(tmpPath, text, 'utf8')
  try {
    renameSync(tmpPath, filePath)
  } catch (error) {
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      /* 清理失败不掩盖原始错误 */
    }
    throw error
  }
}

/* ---------------- 清单 schema 校验 ---------------- */

/**
 * 共享 catalogReleaseManifestSchema 是主校验路径（其 semver 正则已修复为 /^\d+\.\d+\.\d+$/）。
 * 本地副本仅作防御性回退：结构与共享 schema 一致，但 catalogVersion/minAppVersion 采用更严格的
 * 无前导零 semver（x.y.z）。共享 schema 通过且版本严格 semver 时直接采用共享结果；只有共享校验
 * 失败（例如将来回归）时才尝试本地副本；未知字段（如 executable）在两套 strict schema 下都会被拒绝。
 */
const localReleaseManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    catalogVersion: z.string().regex(SEMVER_PATTERN),
    publishedAt: z.string().min(1).max(40),
    notes: z.string().max(2000),
    minAppVersion: z.string().regex(SEMVER_PATTERN),
    bundle: z
      .object({
        sha256: z.string().regex(SHA256_PATTERN),
        size: z.number().int().min(1).max(8 * 1024 * 1024),
      })
      .strict(),
    signature: z
      .object({
        algorithm: z.literal('ed25519'),
        keyId: z.string().min(1).max(40),
        value: z.string().min(1).max(256),
      })
      .strict(),
  })
  .strict()

type ManifestParseResult =
  | { ok: true; manifest: CatalogReleaseManifest }
  | { ok: false; message: string; signature: CatalogUpdateStatus['signature'] }

function parseReleaseManifest(raw: unknown): ManifestParseResult {
  const shared = catalogReleaseManifestSchema.safeParse(raw)
  if (shared.success && isStrictSemver(shared.data.catalogVersion) && isStrictSemver(shared.data.minAppVersion)) {
    return { ok: true, manifest: shared.data }
  }
  const local = localReleaseManifestSchema.safeParse(raw)
  if (local.success) return { ok: true, manifest: local.data }
  const error = shared.success ? local.error : shared.error
  const signaturePresent = isRecord(raw) && raw.signature !== undefined && raw.signature !== null
  return { ok: false, message: zodIssues(error), signature: signaturePresent ? 'not-checked' : 'missing' }
}

/* ---------------- 发布清单规范化 / 签名 / 验签 ---------------- */

/** 稳定 JSON：对象键递归排序、数组保序、无多余空白；用于 Ed25519 签名与验签的同一字节序列。 */
export function canonicalizeCatalogReleaseManifest(manifest: Omit<CatalogReleaseManifest, 'signature'>): string {
  return canonicalJson(manifest)
}

/** 用 Ed25519 私钥签署规范化清单；返回带 signature 的清单并做 schema 校验（非法时抛错）。 */
export function signCatalogReleaseManifest(
  fields: Omit<CatalogReleaseManifest, 'signature'>,
  privateKeyPem: string,
  keyId: string,
): CatalogReleaseManifest {
  const canonical = canonicalizeCatalogReleaseManifest(fields)
  const value = sign(null, Buffer.from(canonical, 'utf8'), privateKeyPem).toString('base64')
  const candidate: CatalogReleaseManifest = {
    ...fields,
    signature: { algorithm: 'ed25519', keyId, value },
  }
  const parsed = parseReleaseManifest(candidate)
  if (!parsed.ok) throw new Error('目录发布清单校验失败：' + parsed.message)
  return parsed.manifest
}

/**
 * 验签：仅接受与 trustedKeys 中 keyId 匹配的公钥；签名对象为去掉 signature 后的规范清单 JSON。
 * 任何异常（未知 keyId、坏公钥、坏 base64、坏签名）都返回 false，不抛错。
 */
export function verifyCatalogReleaseSignature(manifest: CatalogReleaseManifest, trustedKeys: readonly TrustedKey[]): boolean {
  try {
    if (!manifest || typeof manifest !== 'object') return false
    const signature = manifest.signature
    if (!signature || signature.algorithm !== 'ed25519') return false
    if (typeof signature.keyId !== 'string' || typeof signature.value !== 'string') return false
    const { signature: _ignored, ...fields } = manifest
    void _ignored
    const payload = Buffer.from(canonicalizeCatalogReleaseManifest(fields), 'utf8')
    const signatureBytes = Buffer.from(signature.value, 'base64')
    if (signatureBytes.length === 0) return false
    for (const trustedKey of trustedKeys) {
      if (trustedKey.keyId !== signature.keyId) continue
      const publicKey = createPublicKey(trustedKey.publicKeyPem)
      if (verify(null, payload, publicKey, signatureBytes)) return true
    }
    return false
  } catch {
    return false
  }
}

/* ---------------- 目录包 ---------------- */

/** 生成目录包：紧凑 JSON 文本 + 原始 UTF-8 字节的 sha256/size。 */
export function createReleaseBundle(catalog: CatalogBundle): { text: string; sha256: string; size: number } {
  const text = JSON.stringify(catalog)
  const bytes = Buffer.from(text, 'utf8')
  return { text, sha256: sha256Hex(bytes), size: bytes.byteLength }
}

/* ---------------- state.json 结构 ---------------- */

const releaseRecordSchema = z
  .object({
    version: z.string().min(1).max(40),
    sha256: z.string().regex(SHA256_PATTERN),
    file: z.string().regex(BUNDLE_FILE_PATTERN),
    appliedAt: z.string().min(1).max(40),
  })
  .strict()

const lastCheckSchema = z
  .object({
    state: catalogUpdateStateSchema,
    availableVersion: z.string().nullable().optional(),
    notes: z.string().max(2000).optional(),
    message: z.string().min(1).max(MAX_AUDIT_MESSAGE_LENGTH),
    checkedAt: z.string().min(1).max(40),
    signature: z.enum(['valid', 'invalid', 'missing', 'not-checked']),
  })
  .strict()

const storedStateSchema = z
  .object({
    schemaVersion: z.literal(1),
    current: releaseRecordSchema.optional(),
    previous: releaseRecordSchema.optional(),
    lastCheck: lastCheckSchema.optional(),
  })
  .strict()

type StoredState = z.infer<typeof storedStateSchema>
type StoredLastCheck = z.infer<typeof lastCheckSchema>

function emptyState(): StoredState {
  return { schemaVersion: 1 }
}

function toLastCheck(status: CatalogUpdateStatus): StoredLastCheck {
  return {
    state: status.state,
    ...(status.availableVersion !== null && status.availableVersion !== undefined
      ? { availableVersion: status.availableVersion }
      : {}),
    ...(status.notes !== undefined ? { notes: status.notes } : {}),
    message: status.message,
    checkedAt: status.checkedAt,
    signature: status.signature,
  }
}

/* ---------------- fetch 结果判定 ---------------- */

function isSuccessfulResponse(response: ReleaseFetchResult): boolean {
  return response.ok === true && Number.isFinite(response.status) && response.status >= 200 && response.status < 300
}

function describeFetchFailure(label: string, response: ReleaseFetchResult): string {
  if (isSuccessfulResponse(response) && typeof response.body !== 'string') return label + '响应为空'
  const parts: string[] = []
  if (Number.isFinite(response.status) && response.status > 0) parts.push('HTTP ' + response.status)
  if (typeof response.error === 'string' && response.error.length > 0) parts.push(response.error)
  return parts.length > 0 ? '无法获取' + label + '：' + parts.join('，') : '无法获取' + label
}

/* ---------------- 评估结果（内部） ---------------- */

interface Evaluation {
  status: CatalogUpdateStatus
  audit?: CatalogReleaseAuditEntry
  /** 仅 available（校验并比较通过）时提供，供 apply 落盘。 */
  bundleText?: string
  /** 清单验签通过后提供，供 apply/rollback 相关审计与版本判断使用。 */
  manifest?: CatalogReleaseManifest
}

/* ---------------- 服务 ---------------- */

export class CatalogReleaseService {
  private readonly stateDir: string
  private readonly bundledCatalog: CatalogBundle
  private readonly fetchImpl: ReleaseFetch
  private readonly releaseUrl: string
  private readonly appVersion: string
  private readonly trustedKeys: readonly TrustedKey[]
  private readonly now: () => string
  private readonly auditPath: string

  constructor(options: CatalogReleaseOptions) {
    this.stateDir = options.stateDir
    this.bundledCatalog = options.bundledCatalog
    this.fetchImpl = options.fetchImpl
    this.releaseUrl = typeof options.releaseUrl === 'string' ? options.releaseUrl.trim() : ''
    this.appVersion = options.appVersion
    this.trustedKeys = [...options.trustedKeys]
    this.now = options.now ?? (() => new Date().toISOString())
    this.auditPath =
      typeof options.auditLogPath === 'string' && options.auditLogPath.trim().length > 0
        ? options.auditLogPath
        : join(options.stateDir, 'audit.jsonl')
  }

  /** 审计日志路径（options.auditLogPath 或 <stateDir>/audit.jsonl）。 */
  auditLogPath(): string {
    return this.auditPath
  }

  /** 只读状态：不发网络请求；未配置更新源时恒为 not-configured；否则返回上次记录或 up-to-date。 */
  async status(): Promise<CatalogUpdateStatus> {
    // 仅读内存/状态文件（同步实现），保留 Promise 形状与调用方约定一致
    await Promise.resolve()
    const state = this.readState()
    const currentVersion = state.current?.version ?? this.bundledCatalog.catalogVersion
    const checkedAt = this.now()
    if (this.releaseUrl.length === 0) {
      return this.buildStatus({
        state: 'not-configured',
        currentVersion,
        availableVersion: null,
        message: '未配置目录更新源',
        checkedAt,
        signature: 'not-checked',
      })
    }
    const lastCheck = state.lastCheck
    if (lastCheck) {
      return this.buildStatus({
        state: lastCheck.state,
        currentVersion,
        availableVersion: lastCheck.availableVersion ?? null,
        ...(lastCheck.notes !== undefined ? { notes: lastCheck.notes } : {}),
        message: lastCheck.message,
        checkedAt: lastCheck.checkedAt,
        signature: lastCheck.signature,
      })
    }
    return this.buildStatus({
      state: 'up-to-date',
      currentVersion,
      availableVersion: null,
      message: '当前目录版本 ' + currentVersion + '，尚未检查更新源',
      checkedAt,
      signature: 'not-checked',
    })
  }

  /** 检查更新源：拉取并验签清单、校验目录包与版本；失败不抛错，结果写入 state.lastCheck 并审计。 */
  async check(): Promise<CatalogUpdateStatus> {
    const evaluation = await this.evaluate('check')
    if (evaluation.audit) this.appendAudit(evaluation.audit)
    if (evaluation.status.state !== 'not-configured') {
      try {
        this.persistLastCheck(evaluation.status)
      } catch {
        /* state 写入失败不改变本次检查结果（已是只读校验结论） */
      }
    }
    return evaluation.status
  }

  /**
   * 应用更新：重新完整校验（与 check 相同），仅 available 时落盘；
   * 任何校验失败/不兼容/已是最新都不写 bundles 与 current/previous（也不写 state.json）。
   */
  async apply(): Promise<CatalogUpdateStatus> {
    const evaluation = await this.evaluate('apply')
    if (evaluation.audit) this.appendAudit(evaluation.audit)
    const { status, manifest, bundleText } = evaluation
    if (status.state === 'up-to-date') {
      this.appendAudit({
        at: status.checkedAt,
        action: 'apply',
        ok: false,
        state: 'up-to-date',
        ...(manifest ? { version: manifest.catalogVersion, sha256: manifest.bundle.sha256 } : {}),
        signature: 'valid',
        message: '当前目录已是最新（版本 ' + status.currentVersion + '），未应用任何变更',
      })
      return status
    }
    if (status.state !== 'available' || !manifest || bundleText === undefined) return status

    const appliedAt = this.now()
    try {
      const bytes = Buffer.from(bundleText, 'utf8')
      const actualSha = sha256Hex(bytes)
      const actualSize = bytes.byteLength
      if (actualSha !== manifest.bundle.sha256 || actualSize !== manifest.bundle.size) {
        throw new Error('目录包在应用前发生变更（sha256/大小不一致）')
      }
      const bundleFile = 'bundles/' + sanitizeFileComponent(manifest.catalogVersion) + '.json'
      atomicWriteText(join(this.stateDir, bundleFile), bundleText)

      const state = this.readState()
      let previous: CatalogReleaseRecord
      if (state.current) {
        previous = state.current
      } else {
        // 首次应用：把内置 bundledCatalog 物化为 previous 文件，使 rollback 能“回到内置版本”。
        const bundledText = JSON.stringify(this.bundledCatalog)
        const bundledSha = sha256Hex(Buffer.from(bundledText, 'utf8'))
        const bundledFile = 'bundles/bundled-' + sanitizeFileComponent(this.bundledCatalog.catalogVersion) + '.json'
        atomicWriteText(join(this.stateDir, bundledFile), bundledText)
        previous = {
          version: this.bundledCatalog.catalogVersion,
          sha256: bundledSha,
          file: bundledFile,
          appliedAt,
        }
      }

      const current: CatalogReleaseRecord = {
        version: manifest.catalogVersion,
        sha256: actualSha,
        file: bundleFile,
        appliedAt,
      }
      const message = '已应用目录版本 ' + current.version + '（签名与哈希校验通过）'
      const appliedStatus = this.buildStatus({
        state: 'up-to-date',
        currentVersion: current.version,
        availableVersion: null,
        message,
        checkedAt: appliedAt,
        signature: 'valid',
      })
      this.writeState({
        schemaVersion: 1,
        current,
        previous,
        lastCheck: toLastCheck(appliedStatus),
      })
      this.appendAudit({
        at: appliedAt,
        action: 'apply',
        ok: true,
        state: 'up-to-date',
        version: current.version,
        sha256: current.sha256,
        signature: 'valid',
        message,
      })
      return appliedStatus
    } catch (error) {
      const message = '应用目录版本 ' + manifest.catalogVersion + ' 失败：' + errorMessage(error)
      const failedStatus = this.buildStatus({
        state: 'error',
        currentVersion: this.currentVersion(),
        availableVersion: null,
        message,
        checkedAt: appliedAt,
        signature: 'valid',
      })
      this.appendAudit({
        at: appliedAt,
        action: 'apply',
        ok: false,
        state: 'error',
        version: manifest.catalogVersion,
        sha256: manifest.bundle.sha256,
        signature: 'valid',
        message,
      })
      return failedStatus
    }
  }

  /**
   * 回滚：无 previous → error 不改 state；有 previous → 校验其文件存在且 sha256 匹配后交换 current/previous；
   * 任何校验失败都不改 state.
   */
  async rollback(): Promise<CatalogUpdateStatus> {
    // 文件读写为同步实现，保留 Promise 形状与调用方约定一致
    await Promise.resolve()
    const checkedAt = this.now()
    const state = this.readState()
    const currentVersion = state.current?.version ?? this.bundledCatalog.catalogVersion
    const previousRecord = state.previous
    if (!previousRecord) {
      const message = '没有可回滚的上一版本'
      const status = this.buildStatus({
        state: 'error',
        currentVersion,
        availableVersion: null,
        message,
        checkedAt,
        signature: 'not-checked',
      })
      this.appendAudit({ at: checkedAt, action: 'rollback', ok: false, state: 'error', message })
      return status
    }
    const previous = previousRecord
    const fail = (message: string): CatalogUpdateStatus => {
      const status = this.buildStatus({
        state: 'error',
        currentVersion,
        availableVersion: null,
        message,
        checkedAt,
        signature: 'not-checked',
      })
      this.appendAudit({
        at: checkedAt,
        action: 'rollback',
        ok: false,
        state: 'error',
        version: previous.version,
        sha256: previous.sha256,
        message,
      })
      return status
    }
    const previousPath = resolveBundleFile(this.stateDir, previous.file)
    if (!previousPath) return fail('上一版本文件路径无效：' + previous.file)
    let previousBytes: Buffer
    try {
      previousBytes = readFileSync(previousPath)
    } catch {
      return fail('上一版本文件不存在或不可读：' + previous.file)
    }
    const actualSha = sha256Hex(previousBytes)
    if (actualSha !== previous.sha256) {
      return fail('上一版本文件 sha256 不匹配（期望 ' + previous.sha256 + '，实际 ' + actualSha + '）')
    }
    try {
      const message = '已回滚到目录版本 ' + previous.version + '（签名/哈希校验通过）'
      const status = this.buildStatus({
        state: 'up-to-date',
        currentVersion: previous.version,
        availableVersion: null,
        message,
        checkedAt,
        signature: 'valid',
      })
      this.writeState({
        schemaVersion: 1,
        current: previous,
        ...(state.current ? { previous: state.current } : {}),
        lastCheck: toLastCheck(status),
      })
      this.appendAudit({
        at: checkedAt,
        action: 'rollback',
        ok: true,
        state: 'up-to-date',
        version: previous.version,
        sha256: previous.sha256,
        signature: 'valid',
        message,
      })
      return status
    } catch (error) {
      return fail('回滚到目录版本 ' + previous.version + ' 失败：' + errorMessage(error))
    }
  }

  /** 当前生效目录：state.current 存在时读取其文件并校验 sha256、schema 与版本号；任何失败回退 bundledCatalog。 */
  loadActiveCatalog(): CatalogBundle {
    const state = this.readState()
    const current = state.current
    if (!current) return this.bundledCatalog
    const filePath = resolveBundleFile(this.stateDir, current.file)
    if (!filePath) return this.bundledCatalog
    try {
      const bytes = readFileSync(filePath)
      if (sha256Hex(bytes) !== current.sha256) return this.bundledCatalog
      const raw: unknown = JSON.parse(bytes.toString('utf8'))
      const parsed = catalogBundleSchema.safeParse(raw)
      if (!parsed.success) return this.bundledCatalog
      if (parsed.data.catalogVersion !== current.version) return this.bundledCatalog
      return parsed.data
    } catch {
      return this.bundledCatalog
    }
  }

  /** 当前/上一版本的只读视图（state 损坏时返回空对象）。 */
  currentState(): CatalogReleaseStateView {
    const state = this.readState()
    return {
      ...(state.current ? { current: { ...state.current } } : {}),
      ...(state.previous ? { previous: { ...state.previous } } : {}),
    }
  }

  /* ---------------- 内部：校验流程 ---------------- */

  private async evaluate(operation: 'check' | 'apply'): Promise<Evaluation> {
    const checkedAt = this.now()
    const currentVersion = this.currentVersion()

    if (this.releaseUrl.length === 0) {
      const message = '未配置目录更新源'
      return {
        status: this.buildStatus({
          state: 'not-configured',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'not-checked',
        }),
        audit: { at: checkedAt, action: operation, ok: false, state: 'not-configured', message },
      }
    }

    let bundleUrl: string
    try {
      bundleUrl = new URL('catalog.bundle.json', this.releaseUrl).toString()
    } catch {
      const message = '目录更新源地址无效'
      return {
        status: this.buildStatus({
          state: 'error',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'not-checked',
        }),
        audit: { at: checkedAt, action: operation, ok: false, state: 'error', message },
      }
    }

    const manifestResponse = await this.fetchSafely(this.releaseUrl)
    if (!isSuccessfulResponse(manifestResponse) || typeof manifestResponse.body !== 'string') {
      const message = describeFetchFailure('目录清单', manifestResponse)
      return {
        status: this.buildStatus({
          state: 'offline',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'not-checked',
        }),
        audit: { at: checkedAt, action: operation, ok: false, state: 'offline', message },
      }
    }

    let rawManifest: unknown
    try {
      rawManifest = JSON.parse(manifestResponse.body)
    } catch {
      const message = '目录清单不是有效的 JSON'
      return {
        status: this.buildStatus({
          state: 'error',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'not-checked',
        }),
        audit: { at: checkedAt, action: operation, ok: false, state: 'error', message },
      }
    }

    const parsedManifest = parseReleaseManifest(rawManifest)
    if (!parsedManifest.ok) {
      const message = '目录清单校验失败：' + parsedManifest.message
      return {
        status: this.buildStatus({
          state: 'error',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: parsedManifest.signature,
        }),
        audit: { at: checkedAt, action: operation, ok: false, state: 'error', message },
      }
    }
    const manifest = parsedManifest.manifest

    if (!verifyCatalogReleaseSignature(manifest, this.trustedKeys)) {
      const keyKnown = this.trustedKeys.some((key) => key.keyId === manifest.signature.keyId)
      const message = keyKnown
        ? '目录清单签名校验失败'
        : '未找到受信任的签名公钥（keyId=' + manifest.signature.keyId + '）'
      return {
        status: this.buildStatus({
          state: 'invalid-signature',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'invalid',
        }),
        audit: {
          at: checkedAt,
          action: 'verify-failed',
          ok: false,
          state: 'invalid-signature',
          version: manifest.catalogVersion,
          signature: 'invalid',
          message,
        },
      }
    }

    const compatibility = compareSemver(manifest.minAppVersion, this.appVersion)
    if (compatibility === null || compatibility > 0) {
      const message =
        compatibility === null
          ? '当前应用版本 ' + this.appVersion + ' 不是合法的 x.y.z 版本，无法判断目录版本 ' + manifest.catalogVersion + ' 的兼容性'
          : '目录版本 ' + manifest.catalogVersion + ' 需要应用版本 >= ' + manifest.minAppVersion + '，当前应用版本为 ' + this.appVersion
      return {
        status: this.buildStatus({
          state: 'incompatible',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'valid',
        }),
        audit: {
          at: checkedAt,
          action: operation,
          ok: false,
          state: 'incompatible',
          version: manifest.catalogVersion,
          sha256: manifest.bundle.sha256,
          signature: 'valid',
          message,
        },
        manifest,
      }
    }

    const bundleResponse = await this.fetchSafely(bundleUrl)
    if (!isSuccessfulResponse(bundleResponse) || typeof bundleResponse.body !== 'string') {
      const message = describeFetchFailure('目录包', bundleResponse)
      return {
        status: this.buildStatus({
          state: 'offline',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'valid',
        }),
        audit: {
          at: checkedAt,
          action: operation,
          ok: false,
          state: 'offline',
          version: manifest.catalogVersion,
          sha256: manifest.bundle.sha256,
          signature: 'valid',
          message,
        },
        manifest,
      }
    }

    const bundleText = bundleResponse.body
    const bundleBytes = Buffer.from(bundleText, 'utf8')
    const actualSha = sha256Hex(bundleBytes)
    const actualSize = bundleBytes.byteLength
    const rejectBundle = (reason: string): Evaluation => {
      const message = '目录包校验失败：' + reason
      return {
        status: this.buildStatus({
          state: 'invalid-bundle',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'valid',
        }),
        audit: {
          at: checkedAt,
          action: 'bundle-rejected',
          ok: false,
          state: 'invalid-bundle',
          version: manifest.catalogVersion,
          sha256: manifest.bundle.sha256,
          signature: 'valid',
          message,
        },
        manifest,
      }
    }
    if (actualSize !== manifest.bundle.size) {
      return rejectBundle('大小不匹配（清单 ' + manifest.bundle.size + ' 字节，实际 ' + actualSize + ' 字节）')
    }
    if (actualSha !== manifest.bundle.sha256) {
      return rejectBundle('sha256 不匹配（清单 ' + manifest.bundle.sha256 + '，实际 ' + actualSha + '）')
    }
    let rawBundle: unknown
    try {
      rawBundle = JSON.parse(bundleText)
    } catch {
      return rejectBundle('不是有效的 JSON')
    }
    const parsedBundle = catalogBundleSchema.safeParse(rawBundle)
    if (!parsedBundle.success) {
      return rejectBundle('目录 schema 不匹配（' + zodIssues(parsedBundle.error) + '）')
    }
    const bundle = parsedBundle.data
    if (bundle.catalogVersion !== manifest.catalogVersion) {
      return rejectBundle('目录版本 ' + bundle.catalogVersion + ' 与清单版本 ' + manifest.catalogVersion + ' 不一致')
    }

    const order = compareSemver(manifest.catalogVersion, currentVersion)
    if (order === null) {
      const message = '当前目录版本 ' + currentVersion + ' 不是合法的 x.y.z 版本，无法比较'
      return {
        status: this.buildStatus({
          state: 'error',
          currentVersion,
          availableVersion: null,
          message,
          checkedAt,
          signature: 'valid',
        }),
        audit: {
          at: checkedAt,
          action: operation,
          ok: false,
          state: 'error',
          version: manifest.catalogVersion,
          sha256: manifest.bundle.sha256,
          signature: 'valid',
          message,
        },
        manifest,
      }
    }

    if (order > 0) {
      const message = '发现新目录版本 ' + manifest.catalogVersion + '（当前 ' + currentVersion + '）'
      const status = this.buildStatus({
        state: 'available',
        currentVersion,
        availableVersion: manifest.catalogVersion,
        notes: manifest.notes,
        message,
        checkedAt,
        signature: 'valid',
      })
      const audit: CatalogReleaseAuditEntry | undefined =
        operation === 'check'
          ? {
              at: checkedAt,
              action: 'check',
              ok: true,
              state: 'available',
              version: manifest.catalogVersion,
              sha256: manifest.bundle.sha256,
              signature: 'valid',
              message,
            }
          : undefined
      return { status, ...(audit ? { audit } : {}), bundleText, manifest }
    }

    const message =
      order === 0
        ? '当前目录版本 ' + currentVersion + ' 已是最新'
        : '远端目录版本 ' + manifest.catalogVersion + ' 不高于当前版本 ' + currentVersion + '，保持当前版本'
    const status = this.buildStatus({
      state: 'up-to-date',
      currentVersion,
      availableVersion: null,
      message,
      checkedAt,
      signature: 'valid',
    })
    const audit: CatalogReleaseAuditEntry | undefined =
      operation === 'check'
        ? {
            at: checkedAt,
            action: 'check',
            ok: true,
            state: 'up-to-date',
            version: manifest.catalogVersion,
            sha256: manifest.bundle.sha256,
            signature: 'valid',
            message,
          }
        : undefined
    return { status, ...(audit ? { audit } : {}), manifest }
  }

  private async fetchSafely(url: string): Promise<ReleaseFetchResult> {
    try {
      const result = await this.fetchImpl(url)
      if (!isRecord(result)) return { ok: false, status: 0, error: '更新源无响应' }
      return result
    } catch (error) {
      return { ok: false, status: 0, error: errorMessage(error) }
    }
  }

  /* ---------------- 内部：state / 审计 / 状态对象 ---------------- */

  private readState(): StoredState {
    try {
      const raw = readFileSync(join(this.stateDir, 'state.json'), 'utf8')
      const parsed = storedStateSchema.safeParse(JSON.parse(raw))
      return parsed.success ? parsed.data : emptyState()
    } catch {
      return emptyState()
    }
  }

  private writeState(state: StoredState): void {
    const validated = storedStateSchema.parse(state)
    atomicWriteText(join(this.stateDir, 'state.json'), JSON.stringify(validated, null, 2))
  }

  private persistLastCheck(status: CatalogUpdateStatus): void {
    const state = this.readState()
    this.writeState({ ...state, lastCheck: toLastCheck(status) })
  }

  private currentVersion(): string {
    const state = this.readState()
    return state.current?.version ?? this.bundledCatalog.catalogVersion
  }

  private buildStatus(input: {
    state: CatalogUpdateState
    currentVersion: string
    availableVersion: string | null
    notes?: string
    message: string
    checkedAt: string
    signature: CatalogUpdateStatus['signature']
  }): CatalogUpdateStatus {
    const candidate: CatalogUpdateStatus = {
      state: input.state,
      currentVersion: input.currentVersion,
      availableVersion: input.availableVersion,
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      message: input.message,
      checkedAt: input.checkedAt,
      signature: input.signature,
      auditLogPath: this.auditPath,
    }
    return catalogUpdateStatusSchema.parse(candidate)
  }

  private appendAudit(entry: CatalogReleaseAuditEntry): void {
    try {
      mkdirSync(dirname(this.auditPath), { recursive: true })
      appendFileSync(this.auditPath, JSON.stringify(entry) + '\n', 'utf8')
    } catch {
      /* 审计写入失败不中断业务；路径与错误已在调用方状态/消息中体现 */
    }
  }
}
