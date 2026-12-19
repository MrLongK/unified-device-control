import type {
  DeviceConnectionState,
  DeviceShowcaseItem,
  DeviceShowcaseKind,
  HidDeviceSummary,
  IdentityResult,
} from '../../shared/contracts'
import type { HidWatcher } from '../hid/watch'
import type { IdentityService } from '../identity/service'
import type { ModelRule } from '../identity/rules'
import type { HubAssetService } from './asset-service'
import type { DevicePresenceRecord, DevicePresenceStore } from './presence-store'
import type { OfficialHubEntry } from './registry'

export interface ShowcaseDerivedEntry {
  hub: OfficialHubEntry
  model: OfficialHubEntry['models'][number]
  kind: DeviceShowcaseKind
  modelId: string
  connection: DeviceConnectionState
  deviceKey: string | null
  lastSeenAt: string | null
  candidateDisplayName: string | null
  productName: string | null
}

export interface ShowcaseDerived {
  entries: ShowcaseDerivedEntry[]
  seen: DevicePresenceRecord[]
}

export interface ShowcaseDeriveInput {
  hubs: readonly OfficialHubEntry[]
  rules: readonly ModelRule[]
  identities: readonly IdentityResult[]
  discovery: Readonly<Record<string, HidDeviceSummary>>
  presence: Readonly<Record<string, DevicePresenceRecord>>
  now: string
}

function isShowcaseKind(kind: ModelRule['kind']): kind is DeviceShowcaseKind {
  return kind === 'mouse' || kind === 'keyboard'
}

/** 从身份结果提取可展示的型号（已识别/已确认/单选候选）；歧义与未识别返回 null。 */
export function resolvedShowcaseModelId(identity: IdentityResult): string | null {
  if (identity.modelId) return identity.modelId
  if (identity.status === 'identified' && identity.candidates.length === 1) {
    return identity.candidates[0]?.modelId ?? null
  }
  return null
}

/** 只有无线连接方式（2.4G/蓝牙/无线）在“曾发现但当前缺席”时推测为休眠。 */
export function isWirelessConnection(connection: string): boolean {
  return /无线|2\.4g|蓝牙|wireless/i.test(connection)
}

/**
 * 统一设备展示派生（纯函数）：
 * - 数据源仅为首页目标：鼠标、键盘型号（由身份规则 kind 决定；耳机/其他不进入）；
 * - 卡片目录来自已登记 Hub 注册表型号 + 官方资源清单；
 * - 连接状态只由 KM Hub HID 身份结果与自身发现历史决定，不读取原厂页面。
 *   - connected：当前 HID 枚举解析到该型号；
 *   - sleeping：当前缺席，但本机此前发现过，且型号为无线连接；
 *   - disconnected：当前缺席且从未发现，或型号为有线连接。
 */
export function deriveShowcaseEntries(input: ShowcaseDeriveInput): ShowcaseDerived {
  const kindByModel = new Map<string, DeviceShowcaseKind>()
  for (const rule of input.rules) {
    if (isShowcaseKind(rule.kind)) kindByModel.set(rule.modelId, rule.kind)
  }

  const identityByModel = new Map<string, IdentityResult>()
  for (const identity of input.identities) {
    const modelId = resolvedShowcaseModelId(identity)
    if (modelId && !identityByModel.has(modelId)) identityByModel.set(modelId, identity)
  }

  const entries: ShowcaseDerivedEntry[] = []
  const seen: DevicePresenceRecord[] = []

  for (const hub of input.hubs) {
    for (const model of hub.models) {
      const kind = kindByModel.get(model.modelId)
      if (!kind) continue
      const identity = identityByModel.get(model.modelId)
      const previous = input.presence[model.modelId]
      let connection: DeviceConnectionState
      let lastSeenAt: string | null = previous?.lastSeenAt ?? null
      if (identity) {
        connection = 'connected'
        lastSeenAt = input.now
        seen.push({ modelId: model.modelId, deviceKey: identity.deviceKey, kind, lastSeenAt: input.now })
      } else if (previous && isWirelessConnection(model.connection)) {
        connection = 'sleeping'
      } else {
        connection = 'disconnected'
        if (previous && !isWirelessConnection(model.connection)) lastSeenAt = previous.lastSeenAt
      }
      const candidate = identity?.candidates.find((item) => item.modelId === model.modelId) ?? null
      const discovered = identity ? input.discovery[identity.deviceKey] : undefined
      entries.push({
        hub,
        model,
        kind,
        modelId: model.modelId,
        connection,
        deviceKey: identity?.deviceKey ?? null,
        lastSeenAt,
        candidateDisplayName: candidate?.displayName ?? null,
        productName: discovered?.product?.trim() || null,
      })
    }
  }

  return { entries, seen }
}

export interface HubShowcaseDependencies {
  hubs: readonly OfficialHubEntry[]
  rules: readonly ModelRule[]
  identity: Pick<IdentityService, 'map'>
  hid: Pick<HidWatcher, 'getSnapshot'>
  assets: Pick<HubAssetService, 'getDisplayName' | 'getBrandLogo' | 'getProductImage'>
  presence: Pick<DevicePresenceStore, 'snapshot' | 'record'>
  now?: () => string
}

/**
 * 首页键鼠设备展示服务（主进程）：
 * 读取 KM Hub 自己的 HID 身份 + 发现历史得出连接状态，解析官方 Hub 展示名称与图片，
 * 最后输出统一 DeviceShowcaseItem 列表；资源失败只表现为占位/错误字段，不阻断其他卡片。
 */
export class HubShowcaseService {
  constructor(private readonly dependencies: HubShowcaseDependencies) {}

  async list(): Promise<DeviceShowcaseItem[]> {
    const now = this.dependencies.now?.() ?? new Date().toISOString()
    const identities = await this.dependencies.identity.map()
    const snapshot = this.dependencies.hid.getSnapshot()
    const discovery: Record<string, HidDeviceSummary> = {}
    for (const device of snapshot?.devices ?? []) discovery[device.deviceKey] = device
    const presence = this.dependencies.presence.snapshot()
    const derived = deriveShowcaseEntries({
      hubs: this.dependencies.hubs,
      rules: this.dependencies.rules,
      identities,
      discovery,
      presence,
      now,
    })
    if (derived.seen.length > 0) this.dependencies.presence.record(derived.seen)

    return Promise.all(
      derived.entries.map(async (entry): Promise<DeviceShowcaseItem> => {
        const [brandLogo, productImage] = await Promise.all([
          this.dependencies.assets.getBrandLogo(entry.hub.id),
          this.dependencies.assets.getProductImage(entry.modelId),
        ])
        const displayName =
          this.dependencies.assets.getDisplayName(entry.modelId) ??
          entry.candidateDisplayName ??
          entry.productName ??
          entry.model.displayName
        return {
          key: `${entry.hub.id}:${entry.modelId}`,
          hubId: entry.hub.id,
          hubName: entry.hub.name,
          hubEmbedState: entry.hub.embed.state,
          brand: entry.hub.brand,
          brandLogo,
          modelId: entry.modelId,
          displayName,
          kind: entry.kind,
          productImage,
          connection: entry.connection,
          deviceKey: entry.deviceKey,
          lastSeenAt: entry.lastSeenAt,
        }
      }),
    )
  }
}
