/**
 * 声明式适配器 manifest 导入校验（纯 Node，无 Electron 依赖）。
 *
 * 安全原则：
 * - 适配器包 = 纯 JSON 声明，不含可执行代码；本模块不做任何代码加载/执行；
 * - driver 只能引用 BUILTIN_DRIVER_IDS 白名单（随应用构建的驱动）；
 * - declaredCapabilities 仅用于展示，**不得声明 verified**：内容中任何位置出现 verified 键直接拒绝；
 * - requestedPermissions 仅登记身份/展示/读取/写入意图；write 仍受本地 evidence/已验证能力门禁约束；
 * - 文件 ≤ 64KB；字段长度/数量上限；未知字段拒绝（Zod strict）；
 * - 若提供 sourceSha256（来自 resources/index.json 的 sha256），必须与内容字节哈希一致。
 *
 * 哈希约定：
 * - contentSha256 = sha256(原始文本 UTF-8 字节)，用于与资源索引/下载内容一致性校验；
 * - manifestSha256 = sha256(规范化 JSON：对象键排序、无多余空白)，用于授权绑定（语义内容变化才需重新确认）。
 */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  ADAPTER_ID_PATTERN,
  ADAPTER_MANIFEST_MAX_BYTES,
  ADAPTER_PERMISSIONS,
  BUILTIN_DRIVER_IDS,
  SEMVER_PATTERN,
  WRITE_PERMISSION_NOTE,
  type AdapterPermission,
} from './constants'

export type AdapterImportErrorCode =
  | 'TOO_LARGE'
  | 'INVALID_JSON'
  | 'SCHEMA'
  | 'VERIFIED_CLAIM'
  | 'SOURCE_SHA_MISMATCH'

export interface AdapterImportError {
  code: AdapterImportErrorCode
  message: string
}

export interface AdapterImportPreview {
  manifest: AdapterManifest
  /** 规范化 JSON 的 sha256（授权绑定用）。 */
  manifestSha256: string
  /** 原始文本 UTF-8 字节的 sha256（与资源索引/下载一致性校验用）。 */
  contentSha256: string
  size: number
  warnings: string[]
}

export type AdapterImportResult =
  | { ok: true; preview: AdapterImportPreview }
  | { ok: false; error: AdapterImportError }

const semverSchema = z.string().regex(SEMVER_PATTERN, 'version 必须是 x.y.z 形式')
const httpsUrlSchema = z
  .string()
  .max(300)
  .refine((value) => {
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && url.username === '' && url.password === ''
    } catch {
      return false
    }
  }, 'sourceUrl 必须是 https URL（仅作展示，不会被访问）')

const modelSchema = z
  .object({
    modelId: z
      .string()
      .min(3)
      .max(80)
      .regex(/^[a-z0-9][a-z0-9._-]*$/, 'modelId 格式非法'),
    displayName: z.string().min(1).max(60),
    vendorId: z.number().int().min(0).max(0xffff),
    productId: z.number().int().min(0).max(0xffff),
  })
  .strict()

const capabilitySchema = z
  .object({
    id: z
      .string()
      .min(3)
      .max(64)
      .regex(/^[a-z][a-z0-9_.]{2,63}$/, '能力 id 格式非法'),
    label: z.string().min(1).max(40),
    access: z.enum(['read-only', 'read-write']),
  })
  .strict()

const driverSchema = z
  .object({
    kind: z.literal('builtin'),
    id: z.enum(BUILTIN_DRIVER_IDS),
  })
  .strict()

const permissionSchema = z.enum(ADAPTER_PERMISSIONS)

export const adapterManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().regex(ADAPTER_ID_PATTERN, 'id 格式非法（小写字母数字 . _ -，3–64 字符）'),
    name: z.string().min(1).max(64),
    brand: z.string().min(1).max(40),
    version: semverSchema,
    description: z.string().max(200),
    sourceUrl: httpsUrlSchema.optional(),
    driver: driverSchema,
    models: z.array(modelSchema).min(1).max(8),
    declaredCapabilities: z.array(capabilitySchema).max(8),
    requestedPermissions: z.array(permissionSchema).min(1).max(4),
  })
  .strict()
  .superRefine((value, ctx) => {
    const modelIds = new Set<string>()
    for (const model of value.models) {
      if (modelIds.has(model.modelId)) {
        ctx.addIssue({ code: 'custom', path: ['models'], message: 'modelId 重复: ' + model.modelId })
      }
      modelIds.add(model.modelId)
    }
    const capabilityIds = new Set<string>()
    for (const capability of value.declaredCapabilities) {
      if (capabilityIds.has(capability.id)) {
        ctx.addIssue({ code: 'custom', path: ['declaredCapabilities'], message: '能力 id 重复: ' + capability.id })
      }
      capabilityIds.add(capability.id)
    }
    const permissions = new Set<string>()
    for (const permission of value.requestedPermissions) {
      if (permissions.has(permission)) {
        ctx.addIssue({ code: 'custom', path: ['requestedPermissions'], message: '权限重复: ' + permission })
      }
      permissions.add(permission)
    }
  })

export type AdapterManifest = z.infer<typeof adapterManifestSchema>

export interface AdapterModelDecl {
  modelId: string
  displayName: string
  vendorId: number
  productId: number
}

export interface AdapterCapabilityDecl {
  id: string
  label: string
  access: 'read-only' | 'read-write'
}

function issueMessage(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)'
      return path + ': ' + issue.message
    })
    .join('; ')
}

/** 递归检查任意位置是否出现 verified 键（适配器不得声明已验证）。 */
export function hasVerifiedClaim(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => hasVerifiedClaim(item))
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (Object.prototype.hasOwnProperty.call(record, 'verified')) return true
    return Object.values(record).some((item) => hasVerifiedClaim(item))
  }
  return false
}

/** 规范化 JSON：对象键按字典序排序，数组保持顺序，无多余空白。 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return '[' + value.map((item) => canonicalJson(item)).join(',') + ']'
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonicalJson(record[key])).join(',') + '}'
  }
  return JSON.stringify(value) ?? 'null'
}

function sha256HexText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function canonicalManifestSha256(manifest: AdapterManifest): string {
  return sha256HexText(canonicalJson(manifest))
}

function normalizePermissions(raw: readonly AdapterPermission[]): AdapterPermission[] {
  return [...new Set(raw)].sort()
}

function warningsFor(manifest: AdapterManifest): string[] {
  const warnings: string[] = []
  const permissions = new Set(manifest.requestedPermissions)
  if (permissions.has('write')) warnings.push(WRITE_PERMISSION_NOTE)
  const declaresWrite = manifest.declaredCapabilities.some((capability) => capability.access === 'read-write')
  if (declaresWrite && !permissions.has('write')) {
    warnings.push('声明了可写能力但未请求 write 权限；写入不会开放')
  }
  if (manifest.sourceUrl === undefined) {
    warnings.push('未提供来源链接（sourceUrl 仅作展示，不会被访问）')
  }
  return warnings
}

export interface AdapterImportOptions {
  /** 来自资源索引或下载内容的原始字节 sha256；提供时必须与 manifest 内容一致。 */
  sourceSha256?: string
}

/** 校验适配器 manifest 文本；成功返回预览（含哈希与警告），失败返回明确错误。 */
export function importAdapterManifest(text: string, options: AdapterImportOptions = {}): AdapterImportResult {
  if (typeof text !== 'string') {
    return { ok: false, error: { code: 'INVALID_JSON', message: 'manifest 内容不是文本' } }
  }
  const size = Buffer.byteLength(text, 'utf8')
  if (size === 0) return { ok: false, error: { code: 'INVALID_JSON', message: 'manifest 内容为空' } }
  if (size > ADAPTER_MANIFEST_MAX_BYTES) {
    return { ok: false, error: { code: 'TOO_LARGE', message: 'manifest 超过 ' + ADAPTER_MANIFEST_MAX_BYTES + ' 字节上限' } }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: { code: 'INVALID_JSON', message: 'manifest 不是有效的 JSON' } }
  }
  if (hasVerifiedClaim(raw)) {
    return {
      ok: false,
      error: { code: 'VERIFIED_CLAIM', message: '适配器 manifest 不得声明 verified（能力验证状态只由本地证据决定）' },
    }
  }
  const parsed = adapterManifestSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: { code: 'SCHEMA', message: issueMessage(parsed.error) } }
  }
  const manifest = parsed.data
  const contentSha256 = sha256HexText(text)
  if (options.sourceSha256 !== undefined && contentSha256 !== options.sourceSha256) {
    return { ok: false, error: { code: 'SOURCE_SHA_MISMATCH', message: 'manifest 内容 sha256 与来源声明不一致' } }
  }
  return {
    ok: true,
    preview: {
      manifest,
      manifestSha256: canonicalManifestSha256(manifest),
      contentSha256,
      size,
      warnings: warningsFor(manifest),
    },
  }
}

/** 校验已解析对象（供测试/内部使用）；不计算文本哈希。 */
export function validateAdapterManifestObject(raw: unknown): AdapterImportResult {
  if (hasVerifiedClaim(raw)) {
    return {
      ok: false,
      error: { code: 'VERIFIED_CLAIM', message: '适配器 manifest 不得声明 verified（能力验证状态只由本地证据决定）' },
    }
  }
  const parsed = adapterManifestSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: { code: 'SCHEMA', message: issueMessage(parsed.error) } }
  const manifest = parsed.data
  const normalized = canonicalJson(manifest)
  return {
    ok: true,
    preview: {
      manifest,
      manifestSha256: sha256HexText(normalized),
      contentSha256: sha256HexText(normalized),
      size: Buffer.byteLength(normalized, 'utf8'),
      warnings: warningsFor(manifest),
    },
  }
}

/** 供 UI/测试：权限排序归一化。 */
export function sortPermissions(permissions: readonly AdapterPermission[]): AdapterPermission[] {
  return normalizePermissions(permissions)
}
