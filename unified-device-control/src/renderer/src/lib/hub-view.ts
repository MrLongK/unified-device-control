import type { MessageKey } from '../i18n/core'
import type {
  DeviceConnectionState,
  DeviceShowcaseKind,
  HidDeviceSummary,
  HubEntry,
  HubModelSupport,
  HubViewState,
  IdentityCandidate,
  IdentityResult,
} from '@shared/contracts'

export type HubTone = 'success' | 'accent' | 'warning' | 'neutral' | 'outline' | 'danger'

export interface HubModelMatch {
  hub: HubEntry
  support: HubModelSupport
}

export interface RealDeviceView {
  deviceKey: string
  identity: IdentityResult
  candidate: IdentityCandidate | null
  modelId: string | null
  displayName: string
  brand: string
  kind: IdentityCandidate['kind'] | null
  vendorHex: string
  productHex: string
  productSlug: string
  productName: string | null
  identityLabelKey: MessageKey
  /** 旧字段：简体中文标签（兼容既有测试/诊断输出；普通界面使用 labelKey 经 t() 渲染） */
  identityLabel: string
  identityTone: HubTone
  identityNote: string
  match: HubModelMatch | null
  supportLabelKey: MessageKey
  /** 旧字段：简体中文标签（兼容既有测试/诊断输出；普通界面使用 labelKey 经 t() 渲染） */
  supportLabel: string
  supportTone: HubTone
  supportNote: string
  compatibility: string
  evidence: string[]
  readOnlyNote: string
  /** 歧义候选数量（>0 时界面用 status.ambiguous 等本地化文案展示） */
  ambiguousCount: number
  /** 名称/品牌回退键：无候选/无发现产品名时由界面按语言渲染（displayName/brand 保留简体回退，兼容既有数据合同） */
  displayNameKey?: MessageKey
  displayNameKeyVars?: Record<string, string | number>
  brandKey?: MessageKey
}

export const IDENTITY_STATUS_LABEL: Record<IdentityResult['status'], { labelKey: MessageKey; label: string; tone: HubTone }> = {
  confirmed: { labelKey: 'status.confirmed', label: '已确认', tone: 'success' },
  identified: { labelKey: 'status.identified', label: '已识别', tone: 'accent' },
  ambiguous: { labelKey: 'status.ambiguous', label: '待选择型号', tone: 'warning' },
  unknown: { labelKey: 'status.unknown', label: '未识别', tone: 'outline' },
}

export const SUPPORT_LEVEL_LABEL: Record<HubModelSupport['level'], { labelKey: MessageKey; label: string; tone: HubTone }> = {
  'webhid-filter-present': { labelKey: 'status.supportRegistered', label: '支持已登记', tone: 'accent' },
  unconfirmed: { labelKey: 'status.supportUnconfirmed', label: '支持未确认', tone: 'warning' },
}

export const EMBED_STATE_LABEL: Record<HubEntry['embed']['state'], { labelKey: MessageKey; tone: HubTone }> = {
  verified: { labelKey: 'status.embedAvailable', tone: 'success' },
  'fallback-only': { labelKey: 'status.browserOpen', tone: 'warning' },
}

export const LOCAL_SERVICE_STATUS_LABEL: Record<HubEntry['localServices'][number]['status'], { labelKey: MessageKey; tone: HubTone }> = {
  unconfirmed: { labelKey: 'status.supportUnconfirmed', tone: 'warning' },
  required: { labelKey: 'status.confirmed', tone: 'danger' },
  'not-required': { labelKey: 'status.verified', tone: 'success' },
}

export const HUB_PHASE_META: Record<HubViewState['phase'], { labelKey: MessageKey; tone: 'neutral' | 'accent' | 'success' | 'warning' }> = {
  idle: { labelKey: 'status.hubIdle', tone: 'neutral' },
  loading: { labelKey: 'status.hubOpening', tone: 'accent' },
  ready: { labelKey: 'status.hubReady', tone: 'success' },
  fallback: { labelKey: 'status.hubFallback', tone: 'warning' },
}

export function formatHex4(value: number | undefined): string {
  return typeof value === 'number' ? `0x${value.toString(16).padStart(4, '0')}` : '—'
}

export function hubDisplayName(hub: Pick<HubEntry, 'brand' | 'name'>): string {
  return hub.name.toLowerCase().startsWith(hub.brand.toLowerCase()) ? hub.name : `${hub.brand} ${hub.name}`
}

export function matchHubForModel(hubs: HubEntry[], modelId: string | null | undefined): HubModelMatch | null {
  if (!modelId) return null
  for (const hub of hubs) {
    const support = hub.models.find((model) => model.modelId === modelId)
    if (support) return { hub, support }
  }
  return null
}

function parseDeviceKey(deviceKey: string): { vendorHex: string; productHex: string; slug: string } | null {
  const match = /^hid:([0-9a-f]{4}):([0-9a-f]{4}):(.+)$/i.exec(deviceKey)
  if (!match) return null
  return {
    vendorHex: `0x${(match[1] ?? '').toLowerCase()}`,
    productHex: `0x${(match[2] ?? '').toLowerCase()}`,
    slug: match[3] ?? 'unknown',
  }
}

export function toRealDeviceView(
  hubs: HubEntry[],
  identity: IdentityResult,
  discovery?: HidDeviceSummary,
): RealDeviceView {
  const selected = identity.modelId
    ? identity.candidates.find((item) => item.modelId === identity.modelId) ?? null
    : null
  const single = identity.candidates.length === 1 ? identity.candidates[0] ?? null : null
  const candidate = selected ?? (identity.status === 'identified' ? single : null)
  const modelId = candidate?.modelId ?? identity.modelId ?? null
  const match = matchHubForModel(hubs, modelId)
  const parsed = parseDeviceKey(identity.deviceKey)
  const discoveredProduct = discovery?.product?.trim() || null
  const discoveredManufacturer = discovery?.manufacturer?.trim() || null

  // 显示名称：候选/官方名或已发现的产品名；歧义与无产品名的未知设备由界面按语言渲染（displayNameKey/displayNameKeyVars）
  const displayName =
    candidate?.displayName ??
    (identity.status === 'ambiguous'
      ? `待选择型号（${identity.candidates.length} 个候选）`
      : discoveredProduct ?? '未识别设备')
  const displayNameKey: MessageKey | undefined =
    candidate?.displayName !== undefined
      ? undefined
      : identity.status === 'ambiguous'
        ? 'status.ambiguous'
        : discoveredProduct
          ? undefined
          : 'status.unidentifiedDevice'
  const displayNameKeyVars =
    displayNameKey === 'status.ambiguous' ? { count: identity.candidates.length } : undefined
  const brand = candidate?.brand ?? discoveredManufacturer ?? '未知厂商'
  const brandKey: MessageKey | undefined = candidate?.brand !== undefined || discoveredManufacturer ? undefined : 'status.unknownVendor'
  const vendorHex = parsed?.vendorHex ?? formatHex4(discovery?.vendorId)
  const productHex = parsed?.productHex ?? formatHex4(discovery?.productId)
  const productSlug = parsed?.slug ?? identity.deviceKey.replace(/^hid:/, '')
  const productName = discoveredProduct ?? candidate?.displayName ?? null
  const identityMeta = IDENTITY_STATUS_LABEL[identity.status]

  // 以下 compatibility / supportNote / readOnlyNote 为技术/诊断说明（不作为普通界面文案展示），保留中文原文
  let compatibility: string
  if (!modelId) {
    compatibility =
      identity.status === 'ambiguous'
        ? '存在多个候选型号；选择型号后才能匹配原厂 Hub'
        : '无型号候选，无法匹配原厂 Hub；保持只读'
  } else if (!match) {
    compatibility = `型号 ${modelId} 尚未登记原厂 Hub 条目；不推断兼容性`
  } else {
    const embedNote = match.hub.embed.state === 'verified' ? '可内嵌' : '仅外部浏览器回退'
    compatibility =
      match.support.level === 'webhid-filter-present'
        ? `已匹配 ${hubDisplayName(match.hub)}（${embedNote}）· 官方 WebHID 过滤器已登记，真实控制尚未验收`
        : `已匹配 ${hubDisplayName(match.hub)}（${embedNote}）· 型号支持未确认，不得宣称支持`
  }

  const supportMeta = match ? SUPPORT_LEVEL_LABEL[match.support.level] : null
  const supportNote =
    match?.support.note ??
    (modelId
      ? '无已登记原厂 Hub 条目，不推断兼容性'
      : identity.status === 'ambiguous'
        ? '选择型号后按注册表匹配原厂 Hub'
        : '未识别设备保持只读；不匹配任何原厂 Hub')

  return {
    deviceKey: identity.deviceKey,
    identity,
    candidate,
    modelId,
    displayName,
    brand,
    kind: candidate?.kind ?? null,
    vendorHex,
    productHex,
    productSlug,
    productName,
    identityLabelKey: identityMeta.labelKey,
    identityLabel: identityMeta.label,
    identityTone: identityMeta.tone,
    identityNote: identity.note,
    match,
    supportLabelKey: supportMeta?.labelKey ?? 'status.notMatchedHub',
    supportLabel: supportMeta?.label ?? '未匹配 Hub',
    supportTone: supportMeta?.tone ?? 'outline',
    supportNote,
    compatibility,
    evidence: match?.support.evidence ?? candidate?.evidence ?? [],
    readOnlyNote: identity.writeAllowed
      ? '该型号存在已验证能力（当前仅 RS7 回报率；见设备详情，其它能力仍未验证）'
      : '只读：writeAllowed=false；未验证能力不开放写入',
    ambiguousCount: identity.status === 'ambiguous' ? identity.candidates.length : 0,
    displayNameKey,
    displayNameKeyVars,
    brandKey,
  }
}

export function toRealDeviceViews(
  hubs: HubEntry[],
  identities: IdentityResult[],
  discoveryDevices: Record<string, HidDeviceSummary> = {},
): RealDeviceView[] {
  return identities.map((identity) => toRealDeviceView(hubs, identity, discoveryDevices[identity.deviceKey]))
}

/* ---------------- 首页键鼠 DeviceShowcase 展示映射（文案键） ---------------- */

export const DEVICE_KIND_LABEL: Record<DeviceShowcaseKind, MessageKey> = {
  mouse: 'kind.mouse',
  keyboard: 'kind.keyboard',
}

export const DEVICE_CONNECTION_META: Record<
  DeviceConnectionState,
  { labelKey: MessageKey; tone: 'success' | 'warning' | 'neutral'; hintKey: MessageKey }
> = {
  connected: {
    labelKey: 'status.connected',
    tone: 'success',
    hintKey: 'status.connected',
  },
  sleeping: {
    labelKey: 'status.sleeping',
    tone: 'warning',
    hintKey: 'status.sleeping',
  },
  disconnected: {
    labelKey: 'status.disconnected',
    tone: 'neutral',
    hintKey: 'status.disconnected',
  },
}

/** 上次发现时间的格式选项（配合 i18n 的 formatDate 使用，避免硬编码地区）。 */
export const LAST_SEEN_FORMAT: Intl.DateTimeFormatOptions = {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
}

/** 格式化上次发现时间；传入本地化的日期格式化函数（formatDate），未提供时使用默认本地格式。 */
export function formatLastSeen(
  iso: string | null | undefined,
  formatter?: (value: string, options?: Intl.DateTimeFormatOptions) => string,
): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  if (formatter) return formatter(iso, LAST_SEEN_FORMAT)
  return date.toLocaleString(undefined, LAST_SEEN_FORMAT)
}
