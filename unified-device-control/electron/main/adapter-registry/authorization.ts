/**
 * 适配器授权状态机（声明式适配器；不执行第三方代码）。
 *
 * 状态：首次导入（无记录）→ needs-confirmation；用户确认 authorize → authorized；
 * 用户撤销 revoke → revoked；授权后 manifest 语义内容（规范化哈希）或权限/版本变化 → needs-confirmation。
 *
 * 持久化：<dir>/adapter-authorizations.json（userData 下；原子写；损坏改名 .corrupt-* 后回退空状态；
 * 载入时丢弃非法/哈希不一致的记录）。
 *
 * 重要边界：
 * - 本模块只负责“适配器识别/展示/权限登记”；**授权≠写入许可**；
 * - 写入门禁仍由 identity/evidence、已验证能力注册表与 KeyboardControlService 决定；
 * - 未 authorized 的 manifest 绝不生效（effectiveManifests 只返回 authorized 且校验通过的记录）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ADAPTER_PERMISSIONS, type AdapterPermission } from './constants'
import { adapterManifestSchema, canonicalManifestSha256, type AdapterManifest } from './import'

export const ADAPTER_AUTHORIZATION_SCHEMA_VERSION = 1 as const
export const ADAPTER_AUTHORIZATION_FILE = 'adapter-authorizations.json'

export type AuthorizationEvaluation = 'needs-confirmation' | 'authorized' | 'revoked' | 'invalid'
export type AuthorizationStatus = 'authorized' | 'revoked'

export interface AdapterAuthorizationRecord {
  adapterId: string
  version: string
  /** 规范化 manifest 的 sha256（授权绑定）。 */
  manifestSha256: string
  permissions: AdapterPermission[]
  status: AuthorizationStatus
  authorizedAt: string
  revokedAt?: string
  manifest: AdapterManifest
}

export interface AdapterAuthorizationState {
  schemaVersion: typeof ADAPTER_AUTHORIZATION_SCHEMA_VERSION
  records: Record<string, AdapterAuthorizationRecord>
  updatedAt: string
}

export type AuthorizationErrorCode = 'INVALID_MANIFEST' | 'ID_MISMATCH' | 'NOT_FOUND' | 'IO'

export interface AuthorizationError {
  code: AuthorizationErrorCode
  message: string
}

export type AuthorizationResult =
  | { ok: true; record: AdapterAuthorizationRecord }
  | { ok: false; error: AuthorizationError }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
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

function samePermissionSet(a: readonly AdapterPermission[], b: readonly AdapterPermission[]): boolean {
  const left = normalizePermissions(a)
  const right = normalizePermissions(b)
  if (left.length !== right.length) return false
  return left.every((permission, index) => permission === right[index])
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

function emptyState(now: string): AdapterAuthorizationState {
  return { schemaVersion: ADAPTER_AUTHORIZATION_SCHEMA_VERSION, records: {}, updatedAt: now }
}

/**
 * 评估一个 manifest 在当前授权记录下的状态（纯函数）：
 * - manifest 不满足 schema → invalid；
 * - 无记录 → needs-confirmation（首次导入）；
 * - 记录已撤销 → revoked（撤销后必须显式重新 authorize）；
 * - 记录状态非 authorized、或规范化哈希/版本/权限集合与记录不同 → needs-confirmation；
 * - 全部一致 → authorized。
 */
export function evaluateManifest(
  manifest: AdapterManifest,
  record: AdapterAuthorizationRecord | null | undefined,
): AuthorizationEvaluation {
  const parsed = adapterManifestSchema.safeParse(manifest)
  if (!parsed.success) return 'invalid'
  const valid = parsed.data
  if (!record) return 'needs-confirmation'
  if (record.adapterId !== valid.id) return 'needs-confirmation'
  if (record.status === 'revoked' || record.revokedAt !== undefined) return 'revoked'
  if (record.status !== 'authorized') return 'needs-confirmation'
  if (record.manifestSha256 !== canonicalManifestSha256(valid)) return 'needs-confirmation'
  if (record.version !== valid.version) return 'needs-confirmation'
  if (!samePermissionSet(record.permissions, valid.requestedPermissions)) return 'needs-confirmation'
  return 'authorized'
}

export class AdapterAuthorizationStore {
  readonly filePath: string
  private readonly clock: () => Date
  private state: AdapterAuthorizationState | null = null

  constructor(dir: string, clock: () => Date = () => new Date()) {
    this.filePath = join(dir, 'adapter-authorizations.json')
    this.clock = clock
  }

  private nowIso(): string {
    return this.clock().toISOString()
  }

  private normalizeRecord(raw: unknown): AdapterAuthorizationRecord | null {
    if (!isRecord(raw)) return null
    const parsed = adapterManifestSchema.safeParse(raw.manifest)
    if (!parsed.success) return null
    const manifest = parsed.data
    if (typeof raw.adapterId !== 'string' || raw.adapterId !== manifest.id) return null
    if (typeof raw.version !== 'string' || raw.version !== manifest.version) return null
    if (typeof raw.authorizedAt !== 'string') return null
    if (raw.status !== 'authorized' && raw.status !== 'revoked') return null
    const permissions = normalizePermissions(raw.permissions)
    if (!samePermissionSet(permissions, manifest.requestedPermissions)) return null
    const expectedHash = canonicalManifestSha256(manifest)
    if (typeof raw.manifestSha256 !== 'string' || raw.manifestSha256 !== expectedHash) return null
    return {
      adapterId: manifest.id,
      version: manifest.version,
      manifestSha256: expectedHash,
      permissions,
      status: raw.status,
      authorizedAt: raw.authorizedAt,
      ...(typeof raw.revokedAt === 'string' ? { revokedAt: raw.revokedAt } : {}),
      manifest,
    }
  }

  private load(): AdapterAuthorizationState {
    if (this.state) return this.state
    const now = this.nowIso()
    if (!existsSync(this.filePath)) {
      this.state = emptyState(now)
      return this.state
    }
    try {
      const raw: unknown = JSON.parse(readFileSync(this.filePath, 'utf8'))
      if (!isRecord(raw) || raw.schemaVersion !== ADAPTER_AUTHORIZATION_SCHEMA_VERSION || !isRecord(raw.records)) {
        throw new Error('unexpected authorization state')
      }
      const records: Record<string, AdapterAuthorizationRecord> = {}
      for (const [id, value] of Object.entries(raw.records)) {
        const record = this.normalizeRecord(value)
        if (!record || record.adapterId !== id) continue
        records[id] = record
      }
      this.state = {
        schemaVersion: ADAPTER_AUTHORIZATION_SCHEMA_VERSION,
        records,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      }
      return this.state
    } catch {
      try { renameSync(this.filePath, this.filePath + '.corrupt-' + Date.now()) } catch { /* ignore */ }
      this.state = emptyState(now)
      return this.state
    }
  }

  private persist(state: AdapterAuthorizationState): void {
    state.updatedAt = this.nowIso()
    atomicWriteJson(this.filePath, state)
    this.state = state
  }

  getRecord(adapterId: string): AdapterAuthorizationRecord | undefined {
    const record = this.load().records[adapterId]
    return record ? (JSON.parse(JSON.stringify(record)) as AdapterAuthorizationRecord) : undefined
  }

  listRecords(): AdapterAuthorizationRecord[] {
    return Object.values(this.load().records).map(
      (record) => JSON.parse(JSON.stringify(record)) as AdapterAuthorizationRecord,
    )
  }

  /** 用当前授权记录评估 manifest（见 evaluateManifest）。 */
  evaluate(manifest: AdapterManifest): AuthorizationEvaluation {
    return evaluateManifest(manifest, this.load().records[manifest.id])
  }

  isAuthorized(manifest: AdapterManifest): boolean {
    return this.evaluate(manifest) === 'authorized'
  }

  /**
   * 用户确认授权（首次或重新确认）：保存 id + version + manifestSha256 + permissions + manifest 快照。
   * 仅当 manifest 合法且 id 与内容一致时成功；不得在此授予任何写入能力。
   */
  authorize(id: string, manifest: AdapterManifest): AuthorizationResult {
    try {
      const parsed = adapterManifestSchema.safeParse(manifest)
      if (!parsed.success) {
        return { ok: false, error: { code: 'INVALID_MANIFEST', message: 'manifest 不合法，无法授权' } }
      }
      const valid = parsed.data
      if (valid.id !== id) {
        return { ok: false, error: { code: 'ID_MISMATCH', message: '授权 id 与 manifest.id 不一致' } }
      }
      const state = this.load()
      const now = this.nowIso()
      const record: AdapterAuthorizationRecord = {
        adapterId: valid.id,
        version: valid.version,
        manifestSha256: canonicalManifestSha256(valid),
        permissions: normalizePermissions(valid.requestedPermissions),
        status: 'authorized',
        authorizedAt: now,
        manifest: valid,
      }
      state.records[valid.id] = record
      this.persist(state)
      return { ok: true, record: JSON.parse(JSON.stringify(record)) as AdapterAuthorizationRecord }
    } catch (error) {
      return { ok: false, error: { code: 'IO', message: error instanceof Error ? error.message : String(error) } }
    }
  }

  /** 撤销授权：记录保留为 revoked（审计），不再生效；重新启用必须显式 authorize。 */
  revoke(id: string): AuthorizationResult {
    try {
      const state = this.load()
      const record = state.records[id]
      if (!record) return { ok: false, error: { code: 'NOT_FOUND', message: '没有该适配器的授权记录: ' + id } }
      record.status = 'revoked'
      record.revokedAt = this.nowIso()
      this.persist(state)
      return { ok: true, record: JSON.parse(JSON.stringify(record)) as AdapterAuthorizationRecord }
    } catch (error) {
      return { ok: false, error: { code: 'IO', message: error instanceof Error ? error.message : String(error) } }
    }
  }

  /**
   * 当前生效的适配器（仅 authorized 且经 evaluate 复核通过）；
   * 未授权/已撤销/哈希或权限已变化的记录不会出现在结果中。
   */
  effectiveManifests(): AdapterManifest[] {
    const state = this.load()
    const result: AdapterManifest[] = []
    for (const record of Object.values(state.records)) {
      if (evaluateManifest(record.manifest, state.records[record.adapterId]) === 'authorized') {
        result.push(JSON.parse(JSON.stringify(record.manifest)) as AdapterManifest)
      }
    }
    return result
  }

  /** 授权记录快照（诊断/测试/UI 用）。 */
  snapshot(): { state: AdapterAuthorizationState; records: AdapterAuthorizationRecord[] } {
    const state = this.load()
    const cloned = JSON.parse(JSON.stringify(state)) as AdapterAuthorizationState
    return { state: cloned, records: this.listRecords() }
  }
}
