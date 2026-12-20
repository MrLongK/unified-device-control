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
 * 统一设备展示派生（纯函数）——首页“当前设备”只表达本机此刻真实连接的硬件：
 * - 数据源只取本次 HID 枚举得到的身份结果（identities）；不在本机枚举结果里的型号一律不进入首页；
 * - 静态资料（品牌/型号/图片/Logo）仍来自已登记 Hub 注册表与官方资源清单，仅作为身份解析后的资料补充；
 * - 连接状态恒为 connected：断开即从列表消失，历史发现记录写入 seen 供发现历史使用，不用于伪装已连接/休眠；
 * - 未识别、歧义或不属于鼠标/键盘的设备不进入首页（在“设备库/诊断”中只读呈现）。
 * - 同一型号连接多台时按 deviceKey 稳定排序逐台输出（由 list() 派生唯一 key）。
 */
export function deriveShowcaseEntries(input: ShowcaseDeriveInput): ShowcaseDerived {
  const hubModelByModelId = new Map<string, { hub: OfficialHubEntry; model: OfficialHubEntry['models'][number] }>()
  /** 注册表型号顺序（如键盘在前），让默认当前设备与既有首页顺序一致；同型号多台再按 deviceKey 稳定排序。 */
  const registryOrder = new Map<string, number>()
  let order = 0
  for (const hub of input.hubs) {
    for (const model of hub.models) {
      if (!hubModelByModelId.has(model.modelId)) {
        hubModelByModelId.set(model.modelId, { hub, model })
        registryOrder.set(model.modelId, order)
        order += 1
      }
    }
  }

  const entries: ShowcaseDerivedEntry[] = []
  const seen: DevicePresenceRecord[] = []

  const sortedIdentities = [...input.identities].sort((a, b) => {
    const modelA = resolvedShowcaseModelId(a)
    const modelB = resolvedShowcaseModelId(b)
    const rankA = modelA !== null ? registryOrder.get(modelA) : undefined
    const rankB = modelB !== null ? registryOrder.get(modelB) : undefined
    if (rankA !== undefined || rankB !== undefined) {
      if ((rankA ?? Number.MAX_SAFE_INTEGER) !== (rankB ?? Number.MAX_SAFE_INTEGER)) {
        return (rankA ?? Number.MAX_SAFE_INTEGER) - (rankB ?? Number.MAX_SAFE_INTEGER)
      }
    }
    return a.deviceKey.localeCompare(b.deviceKey)
  })
  for (const identity of sortedIdentities) {
    const modelId = resolvedShowcaseModelId(identity)
    if (!modelId) continue
    const target = hubModelByModelId.get(modelId)
    if (!target) continue
    const candidate = identity.candidates.find((item) => item.modelId === modelId) ?? null
    const kind = candidate?.kind ?? null
    if (!kind || !isShowcaseKind(kind)) continue
    const discovered = input.discovery[identity.deviceKey]
    entries.push({
      hub: target.hub,
      model: target.model,
      kind,
      modelId,
      connection: 'connected',
      deviceKey: identity.deviceKey,
      lastSeenAt: input.now,
      candidateDisplayName: candidate?.displayName ?? null,
      productName: discovered?.product?.trim() || null,
    })
    seen.push({ modelId, deviceKey: identity.deviceKey, kind, lastSeenAt: input.now })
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
    const derived = deriveShowcaseEntries({
      hubs: this.dependencies.hubs,
      rules: this.dependencies.rules,
      identities,
      discovery,
      now,
    })
    if (derived.seen.length > 0) this.dependencies.presence.record(derived.seen)

    const keyCounts = new Map<string, number>()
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
        const baseKey = `${entry.hub.id}:${entry.modelId}`
        const occurrence = (keyCounts.get(baseKey) ?? 0) + 1
        keyCounts.set(baseKey, occurrence)
        return {
          key: occurrence === 1 ? baseKey : `${baseKey}#${occurrence}`,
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
