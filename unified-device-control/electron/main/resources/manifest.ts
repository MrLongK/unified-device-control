/**
 * 资源中心：仓库侧 resources/index.json 的 schema 与纯函数校验（不依赖 Electron/Node API）。
 *
 * 仓库结构（公开仓库 main 分支，经 raw.githubusercontent.com 读取）：
 *   resources/index.json              资源索引（本模块校验的唯一入口）
 *   resources/adapters/<id>/<ver>.json  声明式适配器 manifest（见 adapter-registry/import.ts）
 *   resources/release/latest.json     主程序最新版本信息（见 updates/updater.ts）
 *   resources/<其他文件>               资源文件（可选）
 *
 * 安全边界：仅允许 https + 白名单主机（raw.githubusercontent.com / cdn.jsdelivr.net）；
 * path 仅相对路径且拒绝绝对路径/.. /协议；sha256 必须 64 位小写 hex；未知字段拒绝。
 * 索引与文件同源：sha256 只保证文件与索引一致，不防索引本身被篡改（TOFU，见文档）。
 */
import { z } from 'zod'
import {
  ADAPTER_ID_PATTERN,
  ADAPTER_MANIFEST_MAX_BYTES,
  ADAPTER_PERMISSIONS,
  SEMVER_PATTERN,
  type AdapterPermission,
} from '../adapter-registry/constants'

export const RESOURCE_ALLOWED_HOSTS = ['raw.githubusercontent.com', 'cdn.jsdelivr.net'] as const
export type ResourceAllowedHost = (typeof RESOURCE_ALLOWED_HOSTS)[number]

// 仓库为 workspace 根单仓库：工程文件位于 unified-device-control/ 子目录，raw 路径需带此前缀。
export const DEFAULT_RESOURCE_BASE_URL =
  'https://raw.githubusercontent.com/MrLongK/unified-device-control/main/unified-device-control/'
export const DEFAULT_INDEX_PATH = 'resources/index.json'

/** 索引响应上限 2MB；单个资源文件上限 2MB；安装包上限 512MB（主程序更新另见 updates/updater.ts）。 */
export const MAX_INDEX_BYTES = 2 * 1024 * 1024
export const MAX_RESOURCE_BYTES = 2 * 1024 * 1024
export const MAX_RELEASE_BYTES = 512 * 1024 * 1024
export const MAX_RELATIVE_PATH_LENGTH = 200

export type ResourceManifestErrorCode = 'TOO_LARGE' | 'INVALID_JSON' | 'SCHEMA' | 'URL' | 'PATH'

export class ResourceManifestError extends Error {
  readonly code: ResourceManifestErrorCode

  constructor(code: ResourceManifestErrorCode, message: string) {
    super(message)
    this.name = 'ResourceManifestError'
    this.code = code
  }
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: ResourceManifestErrorCode; message: string } }

/** 仅 https，无凭据/端口/片段，主机在白名单内且路径非空。 */
export function isAllowedAssetUrl(value: string): boolean {
  if (typeof value !== 'string' || value.length === 0 || value.length > 500) return false
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  if (url.username !== '' || url.password !== '') return false
  if (url.port !== '') return false
  if (url.hash !== '') return false
  const host = url.hostname.toLowerCase()
  if (!(RESOURCE_ALLOWED_HOSTS as readonly string[]).includes(host)) return false
  if (url.pathname === '' || url.pathname === '/') return false
  return true
}

export function assertAllowedAssetUrl(value: string): void {
  if (!isAllowedAssetUrl(value)) {
    throw new ResourceManifestError(
      'URL',
      'URL 必须是 https 且主机属于白名单（raw.githubusercontent.com / cdn.jsdelivr.net），不得含凭据/端口/片段',
    )
  }
}

/**
 * 相对路径校验：只允许由字母数字开头的分段组成（分段内允许 . _ -），
 * 拒绝绝对路径、反斜杠、空分段、'.'/'..'、协议/冒号及控制字符。
 */
export function isSafeRelativePath(value: string): boolean {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_RELATIVE_PATH_LENGTH) return false
  if (value.startsWith('/') || value.endsWith('/') || value.includes('\\')) return false
  const segments = value.split('/')
  if (segments.length === 0) return false
  for (const segment of segments) {
    if (segment.length === 0 || segment === '.' || segment === '..') return false
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment)) return false
  }
  return true
}

function issueMessage(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)'
      return path + ': ' + issue.message
    })
    .join('; ')
}

const sha256Schema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'sha256 必须是 64 位小写十六进制')
const semverSchema = z.string().regex(SEMVER_PATTERN, 'version 必须是 x.y.z 形式')
const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/, '时间必须是 ISO 8601 UTC（Z 结尾）')

export const resourceModelRefSchema = z
  .object({
    modelId: z
      .string()
      .min(3)
      .max(80)
      .regex(/^[a-z0-9][a-z0-9._-]*$/, 'modelId 格式非法'),
    displayName: z.string().min(1).max(80),
    vendorId: z.number().int().min(0).max(0xffff),
    productId: z.number().int().min(0).max(0xffff),
  })
  .strict()

export type ResourceModelRef = z.infer<typeof resourceModelRefSchema>

const adapterIdSchema = z.string().regex(ADAPTER_ID_PATTERN, 'id 格式非法（小写字母数字 . _ -，3–64 字符）')
const permissionSchema = z.enum(ADAPTER_PERMISSIONS)
const relativePathSchema = z
  .string()
  .max(MAX_RELATIVE_PATH_LENGTH)
  .refine(isSafeRelativePath, 'path 必须是安全的相对路径（禁止绝对路径、..、反斜杠与协议）')
const httpsUrlSchema = z
  .string()
  .max(500)
  .refine(isAllowedAssetUrl, 'url 必须是 https 且主机属于白名单（raw.githubusercontent.com / cdn.jsdelivr.net）')

export const adapterEntrySchema = z
  .object({
    id: adapterIdSchema,
    name: z.string().min(1).max(64),
    brand: z.string().min(1).max(40),
    version: semverSchema,
    description: z.string().max(200),
    sha256: sha256Schema,
    size: z.number().int().min(1).max(ADAPTER_MANIFEST_MAX_BYTES),
    path: relativePathSchema.refine((value) => value.startsWith('adapters/'), '适配器 path 必须以 adapters/ 开头'),
    models: z.array(resourceModelRefSchema).min(1).max(8),
    requiredPermissions: z.array(permissionSchema).max(4).optional(),
  })
  .strict()

export type ResourceAdapterEntry = z.infer<typeof adapterEntrySchema>

export const releaseEntrySchema = z
  .object({
    channel: z.enum(['stable', 'beta']),
    platform: z.enum(['win32-x64']),
    version: semverSchema,
    url: httpsUrlSchema,
    sha256: sha256Schema,
    size: z.number().int().min(1).max(MAX_RELEASE_BYTES),
    notes: z.string().max(4000),
    minAppVersion: semverSchema,
  })
  .strict()

export type ResourceReleaseEntry = z.infer<typeof releaseEntrySchema>

export const resourceEntrySchema = z
  .object({
    id: adapterIdSchema,
    version: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'version 格式非法'),
    path: relativePathSchema,
    sha256: sha256Schema,
    size: z.number().int().min(1).max(MAX_RESOURCE_BYTES),
    description: z.string().max(200).optional(),
  })
  .strict()

export type ResourceEntry = z.infer<typeof resourceEntrySchema>

export const resourceIndexSchema = z
  .object({
    schemaVersion: z.literal(1),
    generatedAt: isoDateSchema,
    adapters: z.array(adapterEntrySchema).max(64),
    releases: z.array(releaseEntrySchema).max(8),
    resources: z.array(resourceEntrySchema).max(64).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const adapterIds = new Set<string>()
    for (const entry of value.adapters) {
      if (adapterIds.has(entry.id)) {
        ctx.addIssue({ code: 'custom', path: ['adapters'], message: '适配器 id 重复: ' + entry.id })
      }
      adapterIds.add(entry.id)
    }
    const releaseKeys = new Set<string>()
    for (const release of value.releases) {
      const key = release.channel + '/' + release.platform
      if (releaseKeys.has(key)) {
        ctx.addIssue({ code: 'custom', path: ['releases'], message: '同一 channel/platform 只能有一个 release: ' + key })
      }
      releaseKeys.add(key)
    }
    const resourceIds = new Set<string>()
    for (const item of value.resources ?? []) {
      if (resourceIds.has(item.id)) {
        ctx.addIssue({ code: 'custom', path: ['resources'], message: '资源 id 重复: ' + item.id })
      }
      resourceIds.add(item.id)
    }
  })

export type ResourceIndex = z.infer<typeof resourceIndexSchema>

export function validateResourceIndex(raw: unknown): ParseResult<ResourceIndex> {
  const parsed = resourceIndexSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: { code: 'SCHEMA', message: issueMessage(parsed.error) } }
  }
  return { ok: true, value: parsed.data }
}

export function validateResourceIndexText(text: string): ParseResult<ResourceIndex> {
  if (typeof text !== 'string') {
    return { ok: false, error: { code: 'INVALID_JSON', message: '索引内容不是文本' } }
  }
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > MAX_INDEX_BYTES) {
    return { ok: false, error: { code: 'TOO_LARGE', message: '索引超过 ' + MAX_INDEX_BYTES + ' 字节上限' } }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: { code: 'INVALID_JSON', message: '索引不是有效的 JSON' } }
  }
  return validateResourceIndex(raw)
}

export function parseResourceIndex(raw: unknown): ResourceIndex {
  const result = validateResourceIndex(raw)
  if (!result.ok) throw new ResourceManifestError(result.error.code, result.error.message)
  return result.value
}

export function parseResourceIndexText(text: string): ResourceIndex {
  const result = validateResourceIndexText(text)
  if (!result.ok) throw new ResourceManifestError(result.error.code, result.error.message)
  return result.value
}

/** 供适配器条目/授权层复用的权限类型导出。 */
export type ResourceAdapterPermission = AdapterPermission
