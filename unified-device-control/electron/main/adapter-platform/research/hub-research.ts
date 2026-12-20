/**
 * Hub Research：官方 Hub 公开页面/脚本的只读静态分析模块（纯 Node/TS，不依赖 Electron）。
 *
 * 安全边界：
 * - 只允许 https 公网地址；拒绝内网/本机主机、带凭据 URL、非 https 协议；可选 allowedHosts 白名单；
 * - 不执行任何远程代码（无动态求值、不运行页面脚本、不加载/反编译/执行 WASM）；
 * - 不访问 HID/USB/串口/蓝牙设备，不写文件，不发起设备写命令；
 * - 分析结论只作候选证据：最高 B 级（公开代码），不输出 A 级；参数范围/型号为 C 级推测。
 *
 * 仅支持两类抓取：目标 Hub/产品页 HTML 与同源或白名单内的公开脚本；其余资产只记录引用。
 */
import { createHash } from 'node:crypto'
import {
  EVIDENCE_GRADE_LABELS,
  hubResearchReportSchema,
  type EvidenceGrade,
  type HubResearchArtifact,
  type HubResearchReport,
  type HubResearchTarget,
  type SourceRef,
} from '../../../shared/adapter-platform'

type ResearchFilterFinding = HubResearchReport['findings']['webhidFilters'][number]
type ResearchParamFinding = HubResearchReport['findings']['paramHints'][number]

export const RESEARCH_ENGINE_VERSION = '1.0.0'

export interface ResearchFetchResult {
  ok: boolean
  status: number
  contentType?: string
  body?: string | Uint8Array
  error?: string
}

export type ResearchFetch = (url: string) => Promise<ResearchFetchResult>

export interface HubResearchOptions {
  target: HubResearchTarget
  fetchImpl: ResearchFetch
  allowedHosts?: readonly string[]
  now?: () => string
  maxScripts?: number
  maxArtifactBytes?: number
  maxTotalBytes?: number
  maxEndpoints?: number
}

const DEFAULT_MAX_SCRIPTS = 12
const DEFAULT_MAX_ARTIFACT_BYTES = 1_500_000
const DEFAULT_MAX_TOTAL_BYTES = 8_000_000
const DEFAULT_MAX_ENDPOINTS = 30
const MAX_WASM_REFS = 4
const MAX_MODEL_HINTS = 20
const MAX_PARAM_HINTS = 12
const MAX_FILTERS = 64
const MAX_WEBAPI_HITS = 20
const WASM_NOTE = 'WASM 仅记录引用，不下载/不反编译/不执行'
const ASSET_LINK_NOTE = '资源引用仅记录，未下载'
const STYLESHEET_NOTE = '样式表仅记录引用，未下载'

/* ---------------- 通用工具 ---------------- */

function clip(value: string, maxLength: number): string {
  if (maxLength <= 0) return ''
  if (value.length <= maxLength) return value
  const cut = Math.max(0, maxLength - 1)
  return value.slice(0, cut) + '…'
}

function collapseText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  return '未知错误'
}

function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

function toBuffer(body: string | Uint8Array | undefined): Buffer {
  if (body === undefined) return Buffer.alloc(0)
  if (typeof body === 'string') return Buffer.from(body, 'utf8')
  return Buffer.from(body)
}

function currentTime(now?: () => string): string {
  try {
    const value = now ? now() : new Date().toISOString()
    if (typeof value === 'string' && value.trim().length > 0) return value
  } catch {
    // 回退到系统时间
  }
  return new Date().toISOString()
}

function normalizeLimit(value: number | undefined, fallback: number, minimum: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(minimum, Math.floor(value))
}

/* ---------------- URL 安全策略 ---------------- */

function normalizeHostname(hostname: string): string {
  let value = hostname.trim().toLowerCase()
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1)
  while (value.endsWith('.')) value = value.slice(0, -1)
  return value
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true
  const a = parts[0] ?? 0
  const b = parts[1] ?? 0
  const c = parts[2] ?? 0
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  if (a >= 224) return true
  return false
}

function isBlockedIpv6(host: string): boolean {
  const value = host.toLowerCase()
  if (value === '::' || value === '::1') return true
  if (value.startsWith('::')) return true
  const firstToken = value.split(':')[0] ?? ''
  const firstHextet = Number.parseInt(firstToken, 16)
  if (!Number.isFinite(firstHextet)) return true
  if (firstHextet === 0) return true
  if (firstHextet >= 0xfc00 && firstHextet <= 0xfdff) return true
  if (firstHextet >= 0xfe80 && firstHextet <= 0xfeff) return true
  if (firstHextet >= 0xff00) return true
  return false
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.localdomain', '.corp']

function isBlockedHostname(hostname: string): boolean {
  const host = normalizeHostname(hostname)
  if (!host) return true
  if (host === 'localhost') return true
  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (host.endsWith(suffix) || host === suffix.slice(1)) return true
  }
  if (host.includes(':')) return isBlockedIpv6(host)
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return isBlockedIpv4(host)
  if (!host.includes('.')) return true
  return false
}

function hasUserInfo(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.username !== '' || parsed.password !== '') return true
  } catch {
    return true
  }
  return /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*@/i.test(rawUrl)
}

function parseHttpsUrl(value: string): URL | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (!parsed.hostname) return null
  return parsed
}

function isHostInAllowlist(hostname: string, allowedHosts: readonly string[]): boolean {
  const host = normalizeHostname(hostname)
  if (!host) return false
  for (const rawEntry of allowedHosts) {
    if (typeof rawEntry !== 'string') continue
    let entry = rawEntry.trim().toLowerCase()
    while (entry.endsWith('.')) entry = entry.slice(0, -1)
    if (entry.startsWith('*.')) entry = entry.slice(2)
    else if (entry.startsWith('.')) entry = entry.slice(1)
    if (!entry) continue
    if (host === entry || host.endsWith('.' + entry)) return true
  }
  return false
}

/**
 * 校验研究 URL：仅 https 公网地址；拒绝 userinfo（凭据）、localhost/回环/私网/链路本地/保留地址等内网主机；
 * allowedHosts 提供时 hostname 必须精确匹配或为其子域（.host）。
 */
export function isResearchUrlAllowed(url: string, allowedHosts?: readonly string[]): boolean {
  const parsed = parseHttpsUrl(url)
  if (!parsed) return false
  const raw = url.trim()
  if (hasUserInfo(raw)) return false
  if (isBlockedHostname(parsed.hostname)) return false
  if (allowedHosts !== undefined) {
    if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) return false
    if (!isHostInAllowlist(parsed.hostname, allowedHosts)) return false
  }
  return true
}

function checkRefSafety(parsed: URL, hubOrigin: string, allowedHosts?: readonly string[]): { fetchable: boolean; note: string } {
  if (parsed.protocol !== 'https:') return { fetchable: false, note: '非 https 协议，未抓取' }
  if (hasUserInfo(parsed.href)) return { fetchable: false, note: 'URL 含凭据信息，拒绝抓取' }
  if (!isResearchUrlAllowed(parsed.href)) {
    return { fetchable: false, note: 'URL 未通过安全校验（内网/本机/凭据/非 https），未抓取' }
  }
  const sameOrigin = parsed.origin === hubOrigin
  const allowlisted = allowedHosts !== undefined && isHostInAllowlist(parsed.hostname, allowedHosts)
  if (!sameOrigin && !allowlisted) {
    return { fetchable: false, note: '主机不在同源或 allowedHosts 白名单内，未抓取' }
  }
  return { fetchable: true, note: '' }
}

/* ---------------- 抓取封装 ---------------- */

interface SafeFetchResult {
  ok: boolean
  status: number
  bytes: Buffer
  text: string
  error?: string
}

async function safeFetch(fetchImpl: ResearchFetch, url: string): Promise<SafeFetchResult> {
  try {
    const result = await fetchImpl(url)
    if (!result || typeof result !== 'object') {
      return { ok: false, status: 0, bytes: Buffer.alloc(0), text: '', error: 'fetch 返回为空或格式非法' }
    }
    const status = typeof result.status === 'number' ? result.status : 0
    const success = result.ok === true && status >= 200 && status < 300
    if (!success) {
      let reason = result.error || 'fetch 失败'
      if (status > 0) reason = result.error ? result.error + '（HTTP ' + status + '）' : 'HTTP ' + status
      return { ok: false, status, bytes: Buffer.alloc(0), text: '', error: reason }
    }
    const bytes = toBuffer(result.body)
    return { ok: true, status, bytes, text: bytes.toString('utf8') }
  } catch (error) {
    return { ok: false, status: 0, bytes: Buffer.alloc(0), text: '', error: 'fetch 异常：' + errorMessage(error) }
  }
}

/* ---------------- HTML 解析 ---------------- */

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? whole
  })
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, ' ')
}

function cleanText(value: string): string {
  return collapseText(decodeEntities(stripTags(value)))
}

function getAttr(attrs: string, name: string): string | undefined {
  const re = new RegExp('(?:^|[\\s])' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i')
  const match = re.exec(attrs)
  if (!match) return undefined
  return match[1] ?? match[2] ?? match[3]
}

interface PageInfo {
  title?: string
  ogTitle?: string
  headings: string[]
  imageCount: number
}

function extractPageInfo(html: string, includeHeadings: boolean): PageInfo {
  const info: PageInfo = { headings: [], imageCount: 0 }
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  if (titleMatch) {
    const title = cleanText(titleMatch[1] ?? '')
    if (title.length >= 2) info.title = clip(title, 120)
  }
  const metaRe = /<meta\b[^>]*>/gi
  let meta: RegExpExecArray | null
  while ((meta = metaRe.exec(html)) !== null) {
    const tag = meta[0]
    const key = (getAttr(tag, 'property') ?? getAttr(tag, 'name') ?? '').toLowerCase()
    if (key !== 'og:title') continue
    const content = getAttr(tag, 'content')
    if (content === undefined) continue
    const value = cleanText(content)
    if (value.length >= 2) {
      info.ogTitle = clip(value, 120)
      break
    }
  }
  if (includeHeadings) {
    const headingRe = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi
    let heading: RegExpExecArray | null
    while ((heading = headingRe.exec(html)) !== null) {
      const value = cleanText(heading[2] ?? '')
      if (value.length >= 2) info.headings.push(clip(value, 120))
      if (info.headings.length >= 8) break
    }
  }
  const imgMatches = html.match(/<img\b/gi)
  info.imageCount = imgMatches ? imgMatches.length : 0
  return info
}

type AssetKind = 'script' | 'stylesheet' | 'wasm' | 'image' | 'other'

interface TagRef {
  raw: string
  kind: AssetKind
}

function stripQueryAndHash(value: string): string {
  const queryIndex = value.search(/[?#]/)
  return queryIndex >= 0 ? value.slice(0, queryIndex) : value
}

function classifyLink(href: string, attrs: string): AssetKind {
  const rel = (getAttr(attrs, 'rel') ?? '').toLowerCase()
  const asValue = (getAttr(attrs, 'as') ?? '').toLowerCase()
  const path = stripQueryAndHash(decodeEntities(href).trim()).toLowerCase()
  if (path.endsWith('.wasm')) return 'wasm'
  if (rel.includes('stylesheet')) return 'stylesheet'
  if (rel.includes('icon') || asValue === 'image' || /\.(?:png|jpe?g|webp|gif|svg|ico|avif)$/.test(path)) return 'image'
  if (asValue === 'script' || rel.includes('modulepreload') || /\.(?:m?js|cjs)$/.test(path)) return 'script'
  return 'other'
}

function extractTagRefs(html: string): TagRef[] {
  const refs: TagRef[] = []
  const tagRe = /<(script|link)\b([^>]*)>/gi
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(html)) !== null) {
    const tag = (match[1] ?? '').toLowerCase()
    const attrs = match[2] ?? ''
    if (tag === 'script') {
      const src = getAttr(attrs, 'src')
      if (src !== undefined && src.trim()) refs.push({ raw: src, kind: 'script' })
    } else {
      const href = getAttr(attrs, 'href')
      if (href !== undefined && href.trim()) refs.push({ raw: href, kind: classifyLink(href, attrs) })
    }
  }
  return refs
}

function resolveRawUrl(raw: string, base: string): URL | null {
  const value = decodeEntities(raw).trim()
  if (!value || value.startsWith('#')) return null
  if (/^(?:javascript|data|blob|mailto|tel|about):/i.test(value)) return null
  try {
    const parsed = new URL(value, base)
    parsed.hash = ''
    return parsed
  } catch {
    return null
  }
}

// 仅匹配 URL/路径风格的 .wasm 引用；不下载、不反编译、不执行。
function extractWasmTokens(text: string): string[] {
  const re = /(?:https?:\/\/[^\s"'\x60<>()]+?|(?:\.{0,2}\/)?[A-Za-z0-9_\-./~%]+?)\.wasm(?:\?[^\s"'\x60<>()]*)?/gi
  const out: string[] = []
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    out.push(match[0])
  }
  return out
}

/* ---------------- 静态文本提取 ---------------- */

function findingSource(url: string, offset: number): string {
  const base = url.length <= 160 ? url : clip(url, 160)
  return clip(base + ' @' + offset, 200)
}

const FILTER_OBJECT_RE = /\{[^{}]{0,700}\}/g
const FILTER_FIELD_RE = /["']?\b(vendorId|productId|usagePage|usage)\b["']?\s*:\s*["']?(0[xX][0-9a-fA-F]+|\d+)["']?/g

function collectFilterFindings(texts: ReadonlyArray<{ url: string; text: string }>): ResearchFilterFinding[] {
  const out: ResearchFilterFinding[] = []
  const seen = new Set<string>()
  for (const item of texts) {
    FILTER_OBJECT_RE.lastIndex = 0
    let obj: RegExpExecArray | null
    while ((obj = FILTER_OBJECT_RE.exec(item.text)) !== null) {
      if (out.length >= MAX_FILTERS) break
      const block = obj[0]
      if (!/vendorId|productId/.test(block)) continue
      const fields: { vendorId: number | null; productId: number | null; usagePage: number | null; usage: number | null } = {
        vendorId: null,
        productId: null,
        usagePage: null,
        usage: null,
      }
      let valid = true
      FILTER_FIELD_RE.lastIndex = 0
      let field: RegExpExecArray | null
      while ((field = FILTER_FIELD_RE.exec(block)) !== null) {
        const key = field[1] ?? ''
        const literal = field[2] ?? ''
        const value = /^0[xX]/.test(literal) ? Number.parseInt(literal.slice(2), 16) : Number.parseInt(literal, 10)
        if (!Number.isFinite(value) || value < 0 || value > 0xffff) {
          valid = false
          break
        }
        if (key === 'vendorId') fields.vendorId = value
        else if (key === 'productId') fields.productId = value
        else if (key === 'usagePage') fields.usagePage = value
        else if (key === 'usage') fields.usage = value
      }
      if (!valid) continue
      if (/vendorId/.test(block) && fields.vendorId === null) continue
      if (/productId/.test(block) && fields.productId === null) continue
      if (fields.vendorId === null && fields.productId === null) continue
      const dedupeKey = String(fields.vendorId) + '|' + String(fields.productId) + '|' + String(fields.usagePage) + '|' + String(fields.usage)
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      out.push({
        vendorId: fields.vendorId,
        productId: fields.productId,
        usagePage: fields.usagePage,
        usage: fields.usage,
        source: findingSource(item.url, obj.index),
        grade: 'B',
      })
    }
  }
  return out
}

function collectMechanisms(texts: ReadonlyArray<{ url: string; text: string }>): string[] {
  const combined = texts.map((item) => item.text).join('\n')
  const out: string[] = []
  if (/navigator\.hid|requestDevice|WebHID/i.test(combined)) out.push('WebHID')
  if (/navigator\.usb|WebUSB/i.test(combined)) out.push('WebUSB')
  if (/\.wasm|WebAssembly/i.test(combined)) out.push('WASM（引用）')
  if (/(?:wss:\/\/)|(?:ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?)/i.test(combined)) out.push('本地服务/WebSocket（线索）')
  return out
}

const WEB_API_HITS: ReadonlyArray<{ token: string; pattern: RegExp }> = [
  { token: 'navigator.bluetooth', pattern: /navigator\.bluetooth|Web\s*Bluetooth/i },
  { token: 'navigator.serial', pattern: /navigator\.serial|Web\s*Serial/i },
  { token: 'navigator.nfc', pattern: /navigator\.nfc|Web\s*NFC/i },
]

function collectWebApiHits(texts: ReadonlyArray<{ url: string; text: string }>): string[] {
  const combined = texts.map((item) => item.text).join('\n')
  const out: string[] = []
  for (const hit of WEB_API_HITS) {
    if (out.length >= MAX_WEBAPI_HITS) break
    if (hit.pattern.test(combined)) out.push(hit.token)
  }
  return out
}

function collectEndpoints(texts: ReadonlyArray<{ url: string; text: string }>, limit: number): string[] {
  const out: string[] = []
  if (limit <= 0) return out
  const seen = new Set<string>()
  for (const item of texts) {
    if (out.length >= limit) break
    const re = /(?:https?|wss?):\/\/[^\s"'\x60<>)\]},;{]+/gi
    let match: RegExpExecArray | null
    while ((match = re.exec(item.text)) !== null && out.length < limit) {
      const candidate = match[0].replace(/[.,;:!?]+$/g, '')
      if (!candidate) continue
      try {
        const parsed = new URL(candidate)
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:' && parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') continue
        if (!parsed.hostname) continue
      } catch {
        continue
      }
      const prefix = item.text.slice(Math.max(0, match.index - 5), match.index).toLowerCase()
      if (prefix.endsWith('blob:') || prefix.endsWith('data:')) continue
      if (seen.has(candidate)) continue
      seen.add(candidate)
      out.push(clip(candidate, 200))
    }
  }
  return out
}

function collectScriptModelStrings(text: string, limit: number, add: (value: string) => void): void {
  const directRe = /(?:["']?(?:custom\.name|title|model)["']?)\s*:\s*(?:"([^"\\\n]{2,60})"|'([^'\\\n]{2,60})'|\x60([^\x60\\\n]{2,60})\x60)/g
  let match: RegExpExecArray | null
  let count = 0
  while ((match = directRe.exec(text)) !== null && count < limit) {
    count += 1
    add(match[1] ?? match[2] ?? match[3] ?? '')
  }
  const nestedRe = /\bcustom\s*:\s*\{[^{}]{0,200}?\bname\s*:\s*(?:"([^"\\\n]{2,60})"|'([^'\\\n]{2,60})'|\x60([^\x60\\\n]{2,60})\x60)/g
  while ((match = nestedRe.exec(text)) !== null && count < limit) {
    count += 1
    add(match[1] ?? match[2] ?? match[3] ?? '')
  }
}

interface PageInfoLike {
  title?: string
  ogTitle?: string
  headings: readonly string[]
}

function collectModelHints(
  texts: ReadonlyArray<{ url: string; text: string }>,
  hubInfo: PageInfoLike | undefined,
  productInfo: PageInfoLike | undefined,
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const add = (raw: string, maxLength: number): void => {
    if (out.length >= MAX_MODEL_HINTS) return
    const cleaned = collapseText(decodeEntities(raw))
    if (cleaned.length < 2 || cleaned.length > maxLength) return
    if (/[<>]/.test(cleaned)) return
    if (/^https?:\/\//i.test(cleaned)) return
    if (seen.has(cleaned)) return
    seen.add(cleaned)
    out.push(clip(cleaned, 120))
  }
  if (productInfo) {
    if (productInfo.title) add(productInfo.title, 120)
    if (productInfo.ogTitle) add(productInfo.ogTitle, 120)
    for (const heading of productInfo.headings) add(heading, 120)
  }
  if (hubInfo) {
    if (hubInfo.title) add(hubInfo.title, 120)
    if (hubInfo.ogTitle) add(hubInfo.ogTitle, 120)
  }
  for (const item of texts) {
    if (out.length >= MAX_MODEL_HINTS) break
    collectScriptModelStrings(item.text, MAX_MODEL_HINTS, (value) => add(value, 60))
  }
  return out
}

/* ---------------- 参数范围候选（C 级推测） ---------------- */

const PARAM_KEYWORD_SOURCE = '(reportRate|pollingRate|actuation|deadband|travel|rapid|dpi)'
const PARAM_CANONICAL: Record<string, string> = {
  reportrate: 'reportRate',
  pollingrate: 'pollingRate',
  actuation: 'actuation',
  deadband: 'deadband',
  travel: 'travel',
  rapid: 'rapid',
  dpi: 'dpi',
}

function canonicalParamKeyword(token: string): string | null {
  return PARAM_CANONICAL[token.toLowerCase()] ?? null
}

function lastParamKeyword(source: string): string | null {
  const re = new RegExp(PARAM_KEYWORD_SOURCE, 'gi')
  let result: string | null = null
  let match: RegExpExecArray | null
  while ((match = re.exec(source)) !== null) {
    const canonical = canonicalParamKeyword(match[0])
    if (canonical) result = canonical
  }
  return result
}

function firstParamKeyword(source: string): string | null {
  const re = new RegExp(PARAM_KEYWORD_SOURCE, 'i')
  const match = re.exec(source)
  if (!match) return null
  return canonicalParamKeyword(match[0])
}

function adjacentParamKeyword(prefix: string): string | null {
  const re = new RegExp(PARAM_KEYWORD_SOURCE, 'gi')
  let result: string | null = null
  let match: RegExpExecArray | null
  while ((match = re.exec(prefix)) !== null) {
    const canonical = canonicalParamKeyword(match[0])
    if (!canonical) continue
    const gap = prefix.length - (match.index + match[0].length)
    if (gap <= 10) result = canonical
  }
  return result
}

const BOUND_MIN_RE = /["']?\b(?:minimum|minValue|min_value|minVal|min)\b["']?\s*(?:[:=]\s*)?["']?(-?(?:\d+(?:\.\d+)?|\.\d+))["']?/i
const BOUND_MAX_RE = /["']?\b(?:maximum|maxValue|max_value|maxVal|max)\b["']?\s*(?:[:=]\s*)?["']?(-?(?:\d+(?:\.\d+)?|\.\d+))["']?/i

function matchBound(source: string, kind: 'min' | 'max'): { value: number; index: number } | null {
  const match = (kind === 'min' ? BOUND_MIN_RE : BOUND_MAX_RE).exec(source)
  if (!match) return null
  const value = Number(match[1] ?? '')
  if (!Number.isFinite(value)) return null
  return { value, index: match.index }
}

function collectBoundMatches(source: string, kind: 'min' | 'max'): Array<{ value: number; index: number }> {
  const base = kind === 'min' ? BOUND_MIN_RE : BOUND_MAX_RE
  const re = new RegExp(base.source, 'gi')
  const out: Array<{ value: number; index: number }> = []
  let match: RegExpExecArray | null
  while ((match = re.exec(source)) !== null) {
    const value = Number(match[1] ?? '')
    if (Number.isFinite(value)) out.push({ value, index: match.index })
  }
  return out
}

function tokenizeKey(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length > 0)
}

const KEYWORD_TOKEN_RE = /(reportrate|pollingrate|actuation|deadband|travel|rapid|dpi)/

function keywordFromKey(key: string): string | null {
  const joined = tokenizeKey(key).join('')
  const match = KEYWORD_TOKEN_RE.exec(joined)
  return match ? canonicalParamKeyword(match[0]) : null
}

function boundFromKey(key: string): 'min' | 'max' | null {
  const tokens = tokenizeKey(key)
  if (tokens.includes('min') || tokens.includes('minimum')) return 'min'
  if (tokens.includes('max') || tokens.includes('maximum')) return 'max'
  return null
}

type ParamPush = (name: string, min: number | null, max: number | null, pos: number) => void

function collectObjectParams(text: string, push: ParamPush): void {
  const objectRe = /\{[^{}]{0,700}\}/g
  let obj: RegExpExecArray | null
  while ((obj = objectRe.exec(text)) !== null) {
    const block = obj[0]
    if (!/min|max/i.test(block)) continue
    const minMatch = matchBound(block, 'min')
    const maxMatch = matchBound(block, 'max')
    if (!minMatch && !maxMatch) continue
    const prefix = text.slice(Math.max(0, obj.index - 80), obj.index)
    let name = adjacentParamKeyword(prefix)
    if (!name) name = firstParamKeyword(block)
    if (!name) name = lastParamKeyword(prefix)
    if (!name) continue
    push(name, minMatch ? minMatch.value : null, maxMatch ? maxMatch.value : null, obj.index)
  }
}

function collectKeyedParams(text: string, push: ParamPush): void {
  const re = /["']?([A-Za-z_$][\w$]*)["']?\s*[:=]\s*["']?(-?(?:\d+(?:\.\d+)?|\.\d+))["']?/g
  const points: Array<{ name: string; bound: 'min' | 'max'; value: number; pos: number }> = []
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const key = match[1] ?? ''
    const bound = boundFromKey(key)
    if (!bound) continue
    const name = keywordFromKey(key)
    if (!name) continue
    const value = Number(match[2] ?? '')
    if (!Number.isFinite(value)) continue
    points.push({ name, bound, value, pos: match.index })
  }
  const grouped = new Map<string, Array<{ bound: 'min' | 'max'; value: number; pos: number }>>()
  for (const point of points) {
    const existing = grouped.get(point.name)
    if (existing) existing.push({ bound: point.bound, value: point.value, pos: point.pos })
    else grouped.set(point.name, [{ bound: point.bound, value: point.value, pos: point.pos }])
  }
  for (const [name, list] of grouped) {
    list.sort((a, b) => a.pos - b.pos)
    const used = new Set<number>()
    for (let i = 0; i < list.length; i += 1) {
      const current = list[i]
      if (!current || used.has(i)) continue
      let partner = -1
      let bestDistance = Number.POSITIVE_INFINITY
      for (let j = 0; j < list.length; j += 1) {
        const other = list[j]
        if (!other || j === i || used.has(j) || other.bound === current.bound) continue
        const distance = Math.abs(other.pos - current.pos)
        if (distance <= 320 && distance < bestDistance) {
          bestDistance = distance
          partner = j
        }
      }
      used.add(i)
      if (partner >= 0) {
        const other = list[partner]
        used.add(partner)
        if (!other) continue
        const minValue = current.bound === 'min' ? current.value : other.value
        const maxValue = current.bound === 'max' ? current.value : other.value
        push(name, minValue, maxValue, Math.min(current.pos, other.pos))
      } else {
        push(name, current.bound === 'min' ? current.value : null, current.bound === 'max' ? current.value : null, current.pos)
      }
    }
  }
}

function collectProximityParams(text: string, push: ParamPush): void {
  const keywordRe = /(reportRate|pollingRate|actuation|deadband|travel|rapid|dpi)/gi
  let match: RegExpExecArray | null
  while ((match = keywordRe.exec(text)) !== null) {
    const name = canonicalParamKeyword(match[0])
    if (!name) continue
    const keywordEnd = match.index + match[0].length
    const beforeChar = match.index > 0 ? text.charAt(match.index - 1) : ''
    const afterChar = keywordEnd < text.length ? text.charAt(keywordEnd) : ''
    if (/[A-Za-z0-9_$]/.test(beforeChar) || /[A-Za-z0-9_$]/.test(afterChar)) continue
    const after = text.slice(keywordEnd, keywordEnd + 150)
    const afterMin = collectBoundMatches(after, 'min')
    const afterMax = collectBoundMatches(after, 'max')
    if (afterMin.length > 0 || afterMax.length > 0) {
      const firstMin = afterMin[0]
      const firstMax = afterMax[0]
      if (firstMin && firstMax && Math.abs(firstMin.index - firstMax.index) <= 60) {
        push(name, firstMin.value, firstMax.value, match.index)
      }
      continue
    }
    const beforeStart = Math.max(0, match.index - 150)
    const before = text.slice(beforeStart, match.index)
    const beforeMin = collectBoundMatches(before, 'min')
    const beforeMax = collectBoundMatches(before, 'max')
    const lastMin = beforeMin[beforeMin.length - 1]
    const lastMax = beforeMax[beforeMax.length - 1]
    if (lastMin && lastMax && Math.abs(lastMin.index - lastMax.index) <= 60) {
      push(name, lastMin.value, lastMax.value, beforeStart + lastMin.index)
    }
  }
}

function extractParamFindings(texts: ReadonlyArray<{ url: string; text: string }>, limit: number): ResearchParamFinding[] {
  const out: ResearchParamFinding[] = []
  const seen = new Set<string>()
  const pushFor = (url: string): ParamPush => (name, min, max, pos) => {
    if (out.length >= limit) return
    const dedupeKey = name + '|' + String(min) + '|' + String(max)
    if (seen.has(dedupeKey)) return
    seen.add(dedupeKey)
    out.push({ name, min, max, source: findingSource(url, pos), grade: 'C' })
  }
  for (const item of texts) {
    if (out.length >= limit) break
    collectObjectParams(item.text, pushFor(item.url))
  }
  for (const item of texts) {
    if (out.length >= limit) break
    collectKeyedParams(item.text, pushFor(item.url))
  }
  for (const item of texts) {
    if (out.length >= limit) break
    collectProximityParams(item.text, pushFor(item.url))
  }
  return out
}

/* ---------------- 报告组装 ---------------- */

function makeArtifact(
  url: string,
  kind: HubResearchArtifact['kind'],
  status: HubResearchArtifact['status'],
  extra?: { bytes?: number; sha256?: string; note?: string },
): HubResearchArtifact {
  const artifact: HubResearchArtifact = { url, kind, status }
  if (extra?.bytes !== undefined) artifact.bytes = extra.bytes
  if (extra?.sha256 !== undefined) artifact.sha256 = extra.sha256
  if (extra?.note !== undefined && extra.note.length > 0) artifact.note = clip(extra.note, 300)
  return artifact
}

function makeSource(input: {
  id: string
  grade: 'A' | 'B'
  title: string
  url: string
  retrievedAt: string
  artifactSha256?: string
  note?: string
}): SourceRef {
  const source: SourceRef = {
    id: clip(input.id, 64),
    grade: input.grade,
    method: 'E1',
    title: clip(input.title, 240),
    url: input.url,
    retrievedAt: clip(input.retrievedAt, 40),
  }
  if (input.artifactSha256) source.artifactSha256 = input.artifactSha256
  if (input.note) source.note = clip(input.note, 600)
  return source
}

function urlLabel(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.hostname + (parsed.pathname === '/' ? '/' : parsed.pathname)
  } catch {
    return url
  }
}

function pushEvidence(target: string[], value: string): void {
  const text = collapseText(value)
  if (!text) return
  target.push(clip(text, 400))
}

/**
 * 运行 Hub 研究：抓取目标 Hub/产品页 HTML 与同源/白名单内公开脚本，静态提取候选证据并产出结构化报告。
 * 抓取失败不抛出（记录 artifact 并继续）；target.hubUrl/productUrl 未通过安全校验时抛错。
 */
export async function runHubResearch(options: HubResearchOptions): Promise<HubResearchReport> {
  if (!options || !options.target || typeof options.target.hubUrl !== 'string') {
    throw new Error('HubResearchOptions.target 缺失或 hubUrl 非法')
  }
  if (typeof options.fetchImpl !== 'function') throw new Error('HubResearchOptions.fetchImpl 必须为函数')
  const rawTarget = options.target
  const allowedHosts = options.allowedHosts
  const hubUrl = rawTarget.hubUrl.trim()
  if (!isResearchUrlAllowed(hubUrl, allowedHosts)) {
    throw new Error('Hub Research 目标 Hub URL 未通过安全校验（仅允许 https 公网地址、无凭据，且需满足 allowedHosts）')
  }
  const hubParsed = new URL(hubUrl)
  const hubOrigin = hubParsed.origin
  let productUrl: string | undefined
  if (typeof rawTarget.productUrl === 'string') {
    const trimmed = rawTarget.productUrl.trim()
    if (!isResearchUrlAllowed(trimmed, allowedHosts)) {
      throw new Error('Hub Research 产品页 URL 未通过安全校验（仅允许 https 公网地址、无凭据，且需满足 allowedHosts）')
    }
    productUrl = trimmed
  }

  const maxScripts = normalizeLimit(options.maxScripts, DEFAULT_MAX_SCRIPTS, 0)
  const maxArtifactBytes = normalizeLimit(options.maxArtifactBytes, DEFAULT_MAX_ARTIFACT_BYTES, 0)
  const maxTotalBytes = normalizeLimit(options.maxTotalBytes, DEFAULT_MAX_TOTAL_BYTES, 0)
  const maxEndpoints = normalizeLimit(options.maxEndpoints, DEFAULT_MAX_ENDPOINTS, 0)
  const generatedAt = clip(currentTime(options.now), 40)

  const rawDownloads = Array.isArray(rawTarget.downloadUrls) ? rawTarget.downloadUrls : []
  const reportDownloads: string[] = []
  for (const rawDownload of rawDownloads) {
    if (typeof rawDownload !== 'string') continue
    const trimmed = rawDownload.trim()
    if (!trimmed) continue
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol === 'https:') reportDownloads.push(trimmed)
    } catch {
      // 忽略非法下载 URL
    }
  }

  const artifacts: HubResearchArtifact[] = []
  const analysisTexts: Array<{ url: string; text: string }> = []
  const fetchedScripts: Array<{ url: string; sha256: string; title: string }> = []
  const wasmRefs: string[] = []
  const wasmSeen = new Set<string>()
  const assetSeen = new Set<string>()
  const scriptAttempts = { count: 0 }
  let scriptCount = 0
  let wasmRecorded = 0
  let totalBytes = 0
  let budgetExhausted = false
  let insecureRefCount = 0
  let productOk = false
  let productSha: string | undefined
  let productInfo: PageInfo | undefined
  let productError: string | undefined

  // 1) 抓取 Hub 页面
  const hubResult = await safeFetch(options.fetchImpl, hubUrl)
  const hubOk = hubResult.ok
  let hubSha: string | undefined
  if (hubOk) {
    hubSha = sha256Hex(hubResult.bytes)
    totalBytes += hubResult.bytes.length
    analysisTexts.push({ url: hubUrl, text: hubResult.text })
  }
  artifacts.push(
    makeArtifact(hubUrl, 'html', hubOk ? 'fetched' : 'failed', {
      bytes: hubOk ? hubResult.bytes.length : undefined,
      sha256: hubSha,
      note: hubOk ? undefined : clip(hubResult.error ?? 'Hub 页面抓取失败', 300),
    }),
  )

  // 2) 可选产品页（最多 1 个）
  if (productUrl) {
    const productResult = await safeFetch(options.fetchImpl, productUrl)
    productOk = productResult.ok
    productError = productOk ? undefined : productResult.error ?? '产品页抓取失败'
    if (productOk) {
      productSha = sha256Hex(productResult.bytes)
      totalBytes += productResult.bytes.length
      productInfo = extractPageInfo(productResult.text, true)
      analysisTexts.push({ url: productUrl, text: productResult.text })
    }
    artifacts.push(
      makeArtifact(productUrl, 'html', productOk ? 'fetched' : 'failed', {
        bytes: productOk ? productResult.bytes.length : undefined,
        sha256: productSha,
        note: productOk
          ? clip('产品页：title=' + (productInfo?.title ?? '（未提取）') + '；img 候选 ' + (productInfo?.imageCount ?? 0) + ' 个（仅计数，未下载）', 300)
          : clip(productError ?? '产品页抓取失败', 300),
      }),
    )
  }

  // 下载/安装包 URL：仅登记，不下载、不执行
  for (const downloadUrl of reportDownloads) {
    let parsed: URL | null = null
    try {
      parsed = new URL(downloadUrl)
    } catch {
      parsed = null
    }
    if (!parsed || parsed.protocol !== 'https:') continue
    const check = checkRefSafety(parsed, hubOrigin, allowedHosts)
    if (check.fetchable) {
      artifacts.push(makeArtifact(downloadUrl, 'other', 'skipped', { note: '下载/安装包 URL 仅登记，不下载、不执行' }))
    } else {
      artifacts.push(makeArtifact(downloadUrl, 'other', 'blocked', { note: check.note }))
    }
  }

  const trackWasm = (parsed: URL): void => {
    if (wasmRecorded >= MAX_WASM_REFS) return
    if (parsed.protocol === 'http:') {
      insecureRefCount += 1
      return
    }
    if (parsed.protocol !== 'https:') return
    const url = parsed.href
    if (wasmSeen.has(url)) return
    wasmSeen.add(url)
    wasmRecorded += 1
    const check = checkRefSafety(parsed, hubOrigin, allowedHosts)
    if (!check.fetchable) {
      artifacts.push(makeArtifact(url, 'wasm', 'blocked', { note: clip(check.note + '；' + WASM_NOTE, 300) }))
      return
    }
    wasmRefs.push(clip(url, 200))
    artifacts.push(makeArtifact(url, 'wasm', 'skipped', { note: WASM_NOTE }))
  }

  // 3) 解析 Hub HTML 内的 script/link/wasm 引用（文档顺序）；仅抓取 script
  if (hubOk) {
    for (const ref of extractTagRefs(hubResult.text)) {
      const parsed = resolveRawUrl(ref.raw, hubUrl)
      if (!parsed) continue
      if (parsed.protocol === 'http:') {
        insecureRefCount += 1
        continue
      }
      if (parsed.protocol !== 'https:') continue
      const url = parsed.href
      if (assetSeen.has(url)) continue
      assetSeen.add(url)
      if (ref.kind === 'wasm') {
        trackWasm(parsed)
        continue
      }
      const check = checkRefSafety(parsed, hubOrigin, allowedHosts)
      if (ref.kind !== 'script') {
        if (check.fetchable) {
          artifacts.push(makeArtifact(url, ref.kind, 'skipped', { note: ref.kind === 'stylesheet' ? STYLESHEET_NOTE : ASSET_LINK_NOTE }))
        } else {
          artifacts.push(makeArtifact(url, ref.kind, 'blocked', { note: check.note }))
        }
        continue
      }
      if (!check.fetchable) {
        artifacts.push(makeArtifact(url, 'script', 'blocked', { note: check.note }))
        continue
      }
      scriptCount += 1
      if (budgetExhausted || totalBytes >= maxTotalBytes) {
        budgetExhausted = true
        artifacts.push(makeArtifact(url, 'script', 'skipped', { note: '累计超过总字节上限（maxTotalBytes=' + maxTotalBytes + '），未抓取' }))
        continue
      }
      if (scriptAttempts.count >= maxScripts) {
        artifacts.push(makeArtifact(url, 'script', 'skipped', { note: '超过 script 抓取上限（maxScripts=' + maxScripts + '），未抓取' }))
        continue
      }
      scriptAttempts.count += 1
      const scriptResult = await safeFetch(options.fetchImpl, url)
      if (!scriptResult.ok) {
        artifacts.push(makeArtifact(url, 'script', 'failed', { note: clip(scriptResult.error ?? '脚本抓取失败', 300) }))
        continue
      }
      const length = scriptResult.bytes.length
      if (length > maxArtifactBytes) {
        artifacts.push(makeArtifact(url, 'script', 'skipped', { bytes: length, note: '超过单文件字节上限（maxArtifactBytes=' + maxArtifactBytes + '），未分析' }))
        continue
      }
      if (totalBytes + length > maxTotalBytes) {
        budgetExhausted = true
        artifacts.push(makeArtifact(url, 'script', 'skipped', { bytes: length, note: '累计超过总字节上限（maxTotalBytes=' + maxTotalBytes + '），未分析' }))
        continue
      }
      totalBytes += length
      const scriptSha = sha256Hex(scriptResult.bytes)
      artifacts.push(makeArtifact(url, 'script', 'fetched', { bytes: length, sha256: scriptSha }))
      fetchedScripts.push({ url, sha256: scriptSha, title: clip('公开脚本：' + urlLabel(url), 240) })
      analysisTexts.push({ url, text: scriptResult.text })
      for (const rawWasm of extractWasmTokens(scriptResult.text)) {
        if (wasmRecorded >= MAX_WASM_REFS) break
        const parsedWasm = resolveRawUrl(rawWasm, url)
        if (parsedWasm) trackWasm(parsedWasm)
      }
    }
    // HTML 文本中的 .wasm 引用（如内联脚本 fetch("x.wasm")）；已记录的去重
    for (const rawWasm of extractWasmTokens(hubResult.text)) {
      if (wasmRecorded >= MAX_WASM_REFS) break
      const parsedWasm = resolveRawUrl(rawWasm, hubUrl)
      if (parsedWasm) trackWasm(parsedWasm)
    }
  }

  // 4) 静态分析（纯文本正则，不执行任何远程代码）
  const hubInfo = extractPageInfo(hubOk ? hubResult.text : '', false)
  const webhidFilters = collectFilterFindings(analysisTexts)
  const mechanisms = collectMechanisms(analysisTexts)
  const endpoints = collectEndpoints(analysisTexts, maxEndpoints)
  const modelHints = collectModelHints(analysisTexts, hubInfo, productInfo)
  const paramHints = extractParamFindings(analysisTexts, MAX_PARAM_HINTS)
  const webApiHits = collectWebApiHits(analysisTexts)
  const combinedText = analysisTexts.map((item) => item.text).join('\n')
  const webusbMentions = /navigator\.usb|WebUSB/i.test(combinedText)

  // 5) 证据评级：最高 B；有 WebHID 过滤器 → B；抓到页面/脚本且发现机制/端点/Web API 线索 → C；否则 D
  const fetchedAny = hubOk || productOk || fetchedScripts.length > 0
  let grade: EvidenceGrade = 'D'
  if (webhidFilters.length > 0) grade = 'B'
  else if (fetchedAny && (mechanisms.length > 0 || endpoints.length > 0 || webApiHits.length > 0)) grade = 'C'

  const fetchedArtifactCount = artifacts.filter((artifact) => artifact.status === 'fetched').length
  const skippedCount = artifacts.filter((artifact) => artifact.status === 'skipped').length
  const blockedCount = artifacts.filter((artifact) => artifact.status === 'blocked').length
  const failedCount = artifacts.filter((artifact) => artifact.status === 'failed').length
  const summary = clip(
    '只读静态分析（引擎 ' +
      RESEARCH_ENGINE_VERSION +
      '）：抓取成功 ' +
      fetchedArtifactCount +
      ' 个公开产物（跳过 ' +
      skippedCount +
      '，拦截 ' +
      blockedCount +
      '，失败 ' +
      failedCount +
      '）；提取 WebHID 过滤器 ' +
      webhidFilters.length +
      ' 条、机制 ' +
      mechanisms.length +
      ' 项、端点 ' +
      endpoints.length +
      ' 个、参数候选 ' +
      paramHints.length +
      ' 条、Web API 线索 ' +
      webApiHits.length +
      ' 项；证据等级 ' +
      grade +
      '（' +
      EVIDENCE_GRADE_LABELS[grade] +
      '）。最高 B，不输出 A 级；参数/型号等仅作候选，未经真机验证。',
    1000,
  )

  const proven: string[] = []
  const inferred: string[] = []
  const unknowns: string[] = []
  const nextSteps: string[] = []

  if (hubOk) {
    pushEvidence(proven, 'Hub 页面已抓取：HTTP ' + hubResult.status + '，' + hubResult.bytes.length + ' 字节，sha256=' + (hubSha ?? ''))
  } else {
    pushEvidence(proven, 'Hub 页面抓取失败：' + (hubResult.error ?? '未知错误') + '（报告仍基于可用产物产出）')
  }
  if (productUrl) {
    if (productOk && productInfo) {
      pushEvidence(
        proven,
        '产品页已抓取：' +
          (productSha ?? '') +
          '；title=' +
          (productInfo.title ?? '（未提取）') +
          '；og:title=' +
          (productInfo.ogTitle ?? '（未提取）') +
          '；img 候选 ' +
          productInfo.imageCount +
          ' 个（仅计数，未下载）',
      )
    } else {
      pushEvidence(proven, '产品页抓取失败：' + (productError ?? '未知错误'))
    }
  }
  pushEvidence(proven, '脚本产物数 ' + scriptCount + '（已抓取并分析 ' + fetchedScripts.length + ' 个）；WASM 引用数 ' + wasmRefs.length)
  if (webhidFilters.length > 0) pushEvidence(proven, '公开页面/脚本中直接出现 WebHID 过滤器 ' + webhidFilters.length + ' 条（vendorId/productId/usagePage/usage 字段，B 级）')
  if (mechanisms.length > 0) pushEvidence(proven, '机制线索：' + mechanisms.join('、'))
  if (endpoints.length > 0) pushEvidence(proven, '从公开文本提取端点 ' + endpoints.length + ' 个（https/ws 线索）')
  if (modelHints.length > 0) pushEvidence(proven, '标题/脚本字符串中的型号/产品候选 ' + modelHints.length + ' 个：' + modelHints.slice(0, 8).join('、'))
  if (webApiHits.length > 0) pushEvidence(proven, '其他 Web 设备 API 线索：' + webApiHits.join('、'))

  if (paramHints.length > 0) {
    pushEvidence(
      inferred,
      '参数范围候选 ' +
        paramHints.length +
        ' 条（C 级，静态代码/文本推测）：' +
        paramHints
          .slice(0, 5)
          .map((item) => item.name + '[' + (item.min === null ? 'null' : String(item.min)) + '..' + (item.max === null ? 'null' : String(item.max)) + ']')
          .join('、') +
        (paramHints.length > 5 ? ' 等' : ''),
    )
  }
  if (modelHints.length > 0) pushEvidence(inferred, '型号候选来自标题/脚本字符串，可能含营销文案或通用词，需人工确认后再写入资料库')
  if (wasmRefs.length > 0 || mechanisms.includes('WASM（引用）')) {
    pushEvidence(inferred, 'WASM 引用仅记录，未下载、未反编译、未执行，无法推断其协议语义或能力')
  }
  if (endpoints.length > 0) pushEvidence(inferred, '端点为文本中出现的 URL 线索；本工具除目标页与公开脚本外未主动请求这些端点')
  if (webhidFilters.length > 0) pushEvidence(inferred, 'WebHID 过滤器为公开代码中的 B 级线索，需人工复核并真机核对后方可入库/声明设备识别')

  pushEvidence(unknowns, '固件版本：公开页面/脚本未提供固件版本证据，未读取设备，未知')
  pushEvidence(unknowns, '真实设备读写验证：本工具不访问 HID/USB/串口/蓝牙设备，未做真机读写验证')
  pushEvidence(unknowns, 'WASM 内容/协议语义：未下载/未反编译/未执行，未知')
  pushEvidence(
    unknowns,
    '未抓取的资产：skipped=' + skippedCount + '、blocked=' + blockedCount + '、failed=' + failedCount + '（超限/非白名单/失败资产未分析）',
  )
  if (insecureRefCount > 0) pushEvidence(unknowns, '非 https 引用 ' + insecureRefCount + ' 个已被忽略（安全策略仅允许 https）')
  pushEvidence(unknowns, 'Hub 动态加载/DOM 运行时行为：未执行页面脚本，未观察运行时加载、设备筛选与动态请求')
  pushEvidence(unknowns, '登录/鉴权/加密后的内容：未访问（不绕过登录、加密或安全机制）')
  if (webhidFilters.length === 0) pushEvidence(unknowns, 'WebHID 过滤器：未在已抓取的公开页面/脚本中提取到')
  if (!hubOk) pushEvidence(unknowns, 'Hub 页面抓取失败，静态分析基于的产物不足，证据等级受限')

  pushEvidence(nextSteps, '真机只读探测（E3）：核对 VID/PID、HID 接口、usagePage/usage 与报告描述符；不执行写入')
  pushEvidence(nextSteps, 'Hub 动态加载/DOM 观察：在隔离 Session 中只读观察运行时加载、设备筛选与请求；不自动化绕过权限')
  pushEvidence(nextSteps, '参数范围真机核对：将 C 级候选逐项与设备能力/实测回读对照，再决定是否入库')
  pushEvidence(nextSteps, '官方文档交叉验证：以厂商说明书、固件发布说明等 A 级来源交叉验证 B/C 级发现')
  pushEvidence(nextSteps, '人工复核 WebHID 过滤器/端点后，再写入型号资料库 sources 与能力声明（不得直接当 A 级）')

  // 6) 来源（仅 https 且已校验）
  const sources: SourceRef[] = []
  const reportTarget: HubResearchTarget = {
    brand: clip(rawTarget.brand, 40),
    modelName: clip(rawTarget.modelName, 80),
    ...(productUrl ? { productUrl } : {}),
    hubUrl,
    downloadUrls: reportDownloads.slice(0, 8),
  }
  sources.push(
    makeSource({
      id: 'hub-page',
      grade: 'A',
      title: '官方 Hub 页面：' + reportTarget.brand + ' / ' + reportTarget.modelName,
      url: hubUrl,
      retrievedAt: generatedAt,
      artifactSha256: hubSha,
      note: hubOk ? undefined : 'Hub 页面抓取失败，仅登记目标地址；静态分析基于可用产物',
    }),
  )
  if (productUrl) {
    sources.push(
      makeSource({
        id: 'product-page',
        grade: 'A',
        title: '产品页：' + reportTarget.brand + ' / ' + reportTarget.modelName,
        url: productUrl,
        retrievedAt: generatedAt,
        artifactSha256: productSha,
        note: productOk ? undefined : '产品页抓取失败，仅登记目标地址',
      }),
    )
  }
  for (let index = 0; index < fetchedScripts.length; index += 1) {
    const script = fetchedScripts[index]
    if (!script) continue
    sources.push(
      makeSource({
        id: 'script-' + (index + 1),
        grade: 'B',
        title: script.title,
        url: script.url,
        retrievedAt: generatedAt,
        artifactSha256: script.sha256,
      }),
    )
  }

  const report: HubResearchReport = {
    schemaVersion: 1,
    engineVersion: RESEARCH_ENGINE_VERSION,
    generatedAt,
    target: reportTarget,
    artifacts,
    findings: {
      mechanisms,
      webhidFilters,
      modelHints,
      paramHints,
      endpoints,
      webApiHits,
      webusbMentions,
      wasmRefs,
      scriptCount,
      wasmCount: wasmRefs.length,
    },
    evidence: { grade, summary, proven, inferred, unknowns, nextSteps },
    sources,
  }
  return hubResearchReportSchema.parse(report)
}

/* ---------------- Markdown 渲染 ---------------- */

function mdText(value: string): string {
  return value.replace(/\r?\n/g, ' ')
}

function mdCell(value: string): string {
  return mdText(value).replace(/\|/g, '\\|')
}

function formatHexValue(value: number | null): string {
  if (value === null) return 'null'
  return '0x' + value.toString(16) + ' (' + value + ')'
}

function appendSection(lines: string[], title: string, items: readonly string[]): void {
  lines.push('## ' + title)
  if (items.length === 0) lines.push('- （无）')
  else for (const item of items) lines.push('- ' + mdText(item))
  lines.push('')
}

export function renderHubResearchMarkdown(report: HubResearchReport): string {
  const lines: string[] = []
  const target = report.target
  const findings = report.findings
  const evidence = report.evidence
  lines.push('# Hub 研究报告：' + target.brand + ' · ' + target.modelName)
  lines.push('')
  lines.push('> 引擎版本：' + report.engineVersion + ' · 生成时间：' + report.generatedAt + ' · 只读静态分析；不执行远程代码、不接触设备；最高证据等级 B。')
  lines.push('')

  lines.push('## 目标')
  lines.push('- 品牌：' + target.brand)
  lines.push('- 型号：' + target.modelName)
  lines.push('- 官方 Hub：' + target.hubUrl)
  lines.push('- 产品页：' + (target.productUrl ?? '（未提供）'))
  lines.push('- 下载 URL：' + (target.downloadUrls.length > 0 ? target.downloadUrls.join('、') : '（无）'))
  lines.push('')

  lines.push('## 证据等级')
  lines.push('- 等级：' + evidence.grade + '（' + EVIDENCE_GRADE_LABELS[evidence.grade] + '）')
  lines.push('- 摘要：' + mdText(evidence.summary))
  lines.push('')

  lines.push('## 机制')
  if (findings.mechanisms.length === 0) lines.push('- （无）')
  else for (const mechanism of findings.mechanisms) lines.push('- ' + mdText(mechanism))
  lines.push('- WebUSB 提及：' + (findings.webusbMentions ? '是' : '否'))
  lines.push('- 其他 Web 设备 API 线索（webApiHits）：' + (findings.webApiHits.length > 0 ? findings.webApiHits.join('、') : '（无）'))
  lines.push('- 脚本产物数：' + findings.scriptCount + '；WASM 引用数：' + findings.wasmCount)
  lines.push('')

  lines.push('## WebHID 过滤器')
  if (findings.webhidFilters.length === 0) lines.push('（未提取到）')
  else {
    lines.push('| vendorId | productId | usagePage | usage | 来源 | 等级 |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    for (const filter of findings.webhidFilters) {
      lines.push(
        '| ' +
          [
            formatHexValue(filter.vendorId),
            formatHexValue(filter.productId),
            formatHexValue(filter.usagePage),
            formatHexValue(filter.usage),
            mdCell(filter.source),
            filter.grade,
          ].join(' | ') +
          ' |',
      )
    }
  }
  lines.push('')

  lines.push('## 型号/产品候选')
  if (findings.modelHints.length === 0) lines.push('- （无）')
  else for (const hint of findings.modelHints) lines.push('- ' + mdText(hint))
  lines.push('')

  lines.push('## 参数候选（C 级推测）')
  if (findings.paramHints.length === 0) lines.push('（未提取到）')
  else {
    lines.push('| 名称 | min | max | 来源 | 等级 |')
    lines.push('| --- | --- | --- | --- | --- |')
    for (const param of findings.paramHints) {
      lines.push(
        '| ' +
          [param.name, param.min === null ? 'null' : String(param.min), param.max === null ? 'null' : String(param.max), mdCell(param.source), param.grade].join(' | ') +
          ' |',
      )
    }
  }
  lines.push('')

  lines.push('## 端点')
  if (findings.endpoints.length === 0) lines.push('- （无）')
  else for (const endpoint of findings.endpoints) lines.push('- ' + mdText(endpoint))
  lines.push('')

  lines.push('## WASM 引用（仅记录）')
  if (findings.wasmRefs.length === 0) lines.push('- （无）')
  else for (const wasmRef of findings.wasmRefs) lines.push('- ' + mdText(wasmRef))
  lines.push('')

  lines.push('## 产物')
  if (report.artifacts.length === 0) lines.push('（无）')
  else {
    lines.push('| URL | 类型 | 状态 | 字节 | sha256 | 备注 |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    for (const artifact of report.artifacts) {
      lines.push(
        '| ' +
          [
            mdCell(artifact.url),
            artifact.kind,
            artifact.status,
            artifact.bytes === undefined ? '-' : String(artifact.bytes),
            artifact.sha256 ?? '-',
            mdCell(artifact.note ?? ''),
          ].join(' | ') +
          ' |',
      )
    }
  }
  lines.push('')

  appendSection(lines, '已证明', evidence.proven)
  appendSection(lines, '推测', evidence.inferred)
  appendSection(lines, '未知', evidence.unknowns)
  appendSection(lines, '下一步', evidence.nextSteps)

  lines.push('## 来源')
  if (report.sources.length === 0) lines.push('（无）')
  else {
    lines.push('| id | 等级 | 方法 | 标题 | URL | 检索时间 | sha256 |')
    lines.push('| --- | --- | --- | --- | --- | --- | --- |')
    for (const source of report.sources) {
      lines.push(
        '| ' +
          [
            mdCell(source.id),
            source.grade,
            source.method,
            mdCell(source.title),
            mdCell(source.url ?? ''),
            mdCell(source.retrievedAt ?? ''),
            source.artifactSha256 ?? '-',
          ].join(' | ') +
          ' |',
      )
    }
  }
  lines.push('')
  return lines.join('\n')
}
