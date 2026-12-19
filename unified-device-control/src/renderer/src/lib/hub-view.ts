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
  identityLabel: string
  identityTone: HubTone
  identityNote: string
  match: HubModelMatch | null
  supportLabel: string
  supportTone: HubTone
  supportNote: string
  compatibility: string
  evidence: string[]
  readOnlyNote: string
}

export const IDENTITY_STATUS_LABEL: Record<IdentityResult['status'], { label: string; tone: HubTone }> = {
  confirmed: { label: '已确认', tone: 'success' },
  identified: { label: '已识别（只读）', tone: 'accent' },
  ambiguous: { label: '待选择型号', tone: 'warning' },
  unknown: { label: '未识别（只读）', tone: 'outline' },
}

export const SUPPORT_LEVEL_LABEL: Record<HubModelSupport['level'], { label: string; tone: HubTone }> = {
  'webhid-filter-present': { label: '官方过滤器已登记', tone: 'accent' },
  unconfirmed: { label: '支持未确认', tone: 'warning' },
}

export const EMBED_STATE_LABEL: Record<HubEntry['embed']['state'], { label: string; tone: HubTone }> = {
  verified: { label: '已核验可内嵌', tone: 'success' },
  'fallback-only': { label: '仅系统浏览器回退', tone: 'warning' },
}

export const LOCAL_SERVICE_STATUS_LABEL: Record<HubEntry['localServices'][number]['status'], { label: string; tone: HubTone }> = {
  unconfirmed: { label: '未确认', tone: 'warning' },
  required: { label: '已确认必需', tone: 'danger' },
  'not-required': { label: '已确认非必需', tone: 'success' },
}

export const HUB_PHASE_META: Record<HubViewState['phase'], { label: string; tone: 'neutral' | 'accent' | 'success' | 'warning' }> = {
  idle: { label: '未打开', tone: 'neutral' },
  loading: { label: '加载中', tone: 'accent' },
  ready: { label: '已加载', tone: 'success' },
  fallback: { label: '系统浏览器回退', tone: 'warning' },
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

  const displayName =
    candidate?.displayName ??
    (identity.status === 'ambiguous'
      ? `待选择型号（${identity.candidates.length} 个候选）`
      : discoveredProduct ?? '未识别 HID 设备')
  const brand = candidate?.brand ?? discoveredManufacturer ?? '未知厂商'
  const vendorHex = parsed?.vendorHex ?? formatHex4(discovery?.vendorId)
  const productHex = parsed?.productHex ?? formatHex4(discovery?.productId)
  const productSlug = parsed?.slug ?? identity.deviceKey.replace(/^hid:/, '')
  const productName = discoveredProduct ?? candidate?.displayName ?? null
  const identityMeta = IDENTITY_STATUS_LABEL[identity.status]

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
    identityLabel: identityMeta.label,
    identityTone: identityMeta.tone,
    identityNote: identity.note,
    match,
    supportLabel: supportMeta?.label ?? '未匹配 Hub',
    supportTone: supportMeta?.tone ?? 'outline',
    supportNote,
    compatibility,
    evidence: match?.support.evidence ?? candidate?.evidence ?? [],
    readOnlyNote: identity.writeAllowed
      ? '该型号存在已验证能力（当前仅 RS7 回报率；见设备详情，其它能力仍未验证）'
      : '只读：writeAllowed=false；未验证能力不开放写入',
  }
}

export function toRealDeviceViews(
  hubs: HubEntry[],
  identities: IdentityResult[],
  discoveryDevices: Record<string, HidDeviceSummary> = {},
): RealDeviceView[] {
  return identities.map((identity) => toRealDeviceView(hubs, identity, discoveryDevices[identity.deviceKey]))
}

/* ---------------- 首页键鼠 DeviceShowcase 展示映射 ---------------- */

export const DEVICE_KIND_LABEL: Record<DeviceShowcaseKind, string> = {
  mouse: '鼠标',
  keyboard: '键盘',
}

export const DEVICE_CONNECTION_META: Record<
  DeviceConnectionState,
  { label: string; tone: 'success' | 'warning' | 'neutral'; hint: string }
> = {
  connected: {
    label: '已连接',
    tone: 'success',
    hint: '当前 KM Hub HID 只读枚举中存在该设备',
  },
  sleeping: {
    label: '休眠',
    tone: 'warning',
    hint: 'KM Hub 此前发现过该无线型号，当前 HID 枚举中未出现；按发现历史推断为休眠',
  },
  disconnected: {
    label: '未连接',
    tone: 'neutral',
    hint: '当前 HID 只读枚举中未发现该型号；从未发现的型号显示为未连接',
  },
}

export function formatLastSeen(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
