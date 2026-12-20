/**
 * 跨品牌适配器平台：适配器注册表（纯 TypeScript，无 Electron 依赖）。
 *
 * resolve 语义：对所有适配器调用 match，只在 matched 且 score >= 0 的候选中取最高分；
 * 同分时保持构造顺序（先构造者优先）。虚拟设备同样由注册表按协议族/档案解析。
 */
import type { AdapterMatchInput, AdapterMatchResult, DeviceAdapter } from './types'

export type { AdapterMatchInput, AdapterMatchResult, DeviceAdapter } from './types'

export interface AdapterRegistryListEntry {
  adapterId: string
  protocolFamily: string
  modelIds: string[]
  virtualOnly: boolean
}

export interface AdapterResolution {
  adapter: DeviceAdapter
  match: AdapterMatchResult
}

export class AdapterRegistry {
  private readonly adapters: readonly DeviceAdapter[]

  constructor(adapters: DeviceAdapter[]) {
    this.adapters = [...adapters]
  }

  /** 列出已注册适配器的公开元数据（按构造顺序；modelIds 为副本）。 */
  list(): AdapterRegistryListEntry[] {
    return this.adapters.map((adapter) => ({
      adapterId: adapter.adapterId,
      protocolFamily: adapter.protocolFamily,
      modelIds: [...adapter.modelIds],
      virtualOnly: adapter.virtualOnly,
    }))
  }

  /** 解析最佳适配器：仅考虑 matched && score >= 0；最高分者胜；同分按构造顺序。无匹配返回 null。 */
  resolve(input: AdapterMatchInput): AdapterResolution | null {
    let best: AdapterResolution | null = null
    for (const adapter of this.adapters) {
      const match = adapter.match(input)
      if (!match.matched || match.score < 0) continue
      if (best === null || match.score > best.match.score) {
        best = { adapter, match }
      }
    }
    return best
  }

  /** 按 adapterId 查找适配器；未找到返回 undefined。 */
  findByAdapterId(adapterId: string): DeviceAdapter | undefined {
    return this.adapters.find((adapter) => adapter.adapterId === adapterId)
  }

  /** 按协议族查找适配器（构造顺序第一个）；未找到返回 undefined。 */
  findByProtocolFamily(protocolFamily: string): DeviceAdapter | undefined {
    return this.adapters.find((adapter) => adapter.protocolFamily === protocolFamily)
  }
}
