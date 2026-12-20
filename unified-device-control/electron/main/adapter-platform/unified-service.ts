/**
 * 统一适配平台服务（真实 + 虚拟设备共用一套 DeviceView/读写结果模型）。
 *
 * 设计要点：
 * - 真实设备只来自注入的本机 HID 候选（showcase/identity），虚拟设备只来自 VirtualDeviceProvider（内存态）；
 *   两者从不互相写入对方的存储/证据/catalog/profiles/identity-selections。
 * - 适配器按型号/协议家族选择（AdapterRegistry），适配器只提供能力声明与标量读/写原语；
 *   事务由本服务统一编排：校验 → 锁（per-device）→ 读前值 → 写 → settle → 回读 → 比对 → 失败恢复（仅真实）/ 模拟结果。
 * - 真实设备写入门禁：capability.level 必须 >= L3 且 capability.write===true 且真实适配器支持读写；
 *   RS7 回报率经注入的 RealRateBridge（既有 KeyboardControlService，保留原 E4 门禁/回读/恢复）代理；
 *   其他能力（改键/磁轴/结构类）不在统一标量 API 暴露（unifiedScalar===false），由既有功能页专用 IPC 承载。
 * - 虚拟设备：仅虚拟回读一致可返回 status 'verified'，但结果恒带 source:'virtual', simulated:true；
 *   不写任何真实证据/配置/目录；虚拟故障由 VirtualDeviceProvider 注入。
 * - 每次操作写平台日志（内存，最多 maxLogs 条）；不落盘真实 userData。
 */
import type { CapabilityId } from '../../shared/contracts'
import type {
  AdapterCapabilityReadInput,
  AdapterCapabilityReadResult,
  AdapterCapabilityWriteInput,
  AdapterCapabilityWriteResult,
  AdapterDeviceView,
  AdapterPlatformSnapshot,
  CapabilityBinding,
  FunctionSupport,
  PlatformLogEntry,
  VirtualDeviceView,
  VirtualLabState,
} from '../../shared/adapter-platform'
import { adapterDeviceViewSchema } from '../../shared/adapter-platform'
import type { AdapterMatchInput, AdapterRegistry } from './registry'
import type {
  AdapterContext,
  DeviceAdapter,
  DeviceAdapter as DeviceAdapterType,
  RealDeviceCandidate,
  RealRateBridge,
} from './types'
import { AdapterRuntimeError } from './types'
import type { VirtualDeviceProvider } from './virtual/provider'
import type { CatalogBundle, VirtualProfiles } from '../../shared/adapter-platform'

const SETTLE_MS = 40
const MAX_LOGS = 300

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function errorCodeOf(error: unknown): string {
  if (error instanceof AdapterRuntimeError) return error.code
  return 'WRITE_REJECTED'
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export interface AdapterPlatformServiceOptions {
  catalog: CatalogBundle
  virtualProfiles: VirtualProfiles
  registry: AdapterRegistry
  virtual: VirtualDeviceProvider
  /** 真实设备候选（来自本机 HID 枚举/身份解析；按需注入以免模块强依赖 Electron）。 */
  realDevices: () => Promise<RealDeviceCandidate[]>
  /** 真实 RS7 回报率读写桥（既有 KeyboardControlService；门禁/串行/回读/恢复保持原样）。 */
  realRateBridge?: RealRateBridge
  now?: () => string
  settleMs?: number
  maxLogs?: number
}

type Target =
  | { source: 'real'; candidate: RealDeviceCandidate; adapter: DeviceAdapter; context: AdapterContext }
  | { source: 'virtual'; view: VirtualDeviceView; adapter: DeviceAdapter; context: AdapterContext }

export class AdapterPlatformService {
  private readonly options: AdapterPlatformServiceOptions
  private readonly logs: PlatformLogEntry[] = []
  private readonly locks = new Map<string, Promise<void>>()
  private readonly now: () => string

  constructor(options: AdapterPlatformServiceOptions) {
    this.options = options
    this.now = options.now ?? (() => new Date().toISOString())
  }

  /* ---------------- 视图/日志 ---------------- */

  virtualSnapshot(): VirtualLabState {
    return this.options.virtual.snapshot()
  }

  logsList(): PlatformLogEntry[] {
    return [...this.logs]
  }

  private pushLog(entry: Omit<PlatformLogEntry, 'at'>): void {
    this.logs.push({ at: this.now(), ...entry })
    const max = this.options.maxLogs ?? MAX_LOGS
    if (this.logs.length > max) this.logs.splice(0, this.logs.length - max)
  }

  private async withLock<T>(deviceKey: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(deviceKey) ?? Promise.resolve()
    let release: () => void = () => undefined
    const current = new Promise<void>((resolve) => {
      release = resolve
    })
    const chained = previous.then(() => current)
    this.locks.set(deviceKey, chained)
    await previous
    try {
      return await task()
    } finally {
      release()
      if (this.locks.get(deviceKey) === chained) this.locks.delete(deviceKey)
    }
  }

  /* ---------------- 设备发现/视图 ---------------- */

  private realCapabilities(adapter: DeviceAdapter, context: AdapterContext): CapabilityBinding[] {
    try {
      return adapter.capabilities(context)
    } catch {
      return []
    }
  }

  private virtualCapabilities(view: VirtualDeviceView): CapabilityBinding[] {
    // 虚拟 view 的 capabilities 已由 provider 应用 disabled/ranges 过滤；直接使用。
    return view.capabilities
  }

  private buildRealViews(candidates: RealDeviceCandidate[], adaptersByDevice: Map<string, { adapter: DeviceAdapter; context: AdapterContext }>): AdapterDeviceView[] {
    const views: AdapterDeviceView[] = []
    for (const candidate of candidates) {
      const resolved = adaptersByDevice.get(candidate.deviceKey)
      if (!resolved) continue
      const { adapter, context } = resolved
      const caps = this.realCapabilities(adapter, context)
      const funcs = safeFunctions(adapter, context)
      const model = context.catalogModel
      const brand = model?.brand ?? 'Unknown'
      const displayName =
        model?.displayName ??
        candidate.product?.trim() ??
        (candidate.kind === 'keyboard' ? '键盘设备（未登记）' : '鼠标设备（未登记）')
      views.push(
        adapterDeviceViewSchema.parse({
          deviceKey: candidate.deviceKey,
          source: 'real',
          kind: candidate.kind === 'other' ? 'keyboard' : candidate.kind,
          brand,
          modelId: candidate.modelId,
          displayName,
          protocolFamily: adapter.protocolFamily,
          adapterId: adapter.adapterId,
          connected: true,
          verificationLevel: model?.verificationLevel ?? (model ? 'L1' : 'L0'),
          simulatedOnly: false,
          capabilities: caps,
          functions: funcs,
        }),
      )
    }
    return views
  }

  private resolveReal(candidate: RealDeviceCandidate): { adapter: DeviceAdapter; context: AdapterContext } | null {
    const input: AdapterMatchInput = {
      deviceKey: candidate.deviceKey,
      source: 'real',
      modelId: candidate.modelId,
      protocolFamily: null,
      kind: candidate.kind,
      vendorId: candidate.vendorId,
      productId: candidate.productId,
      product: candidate.product,
      interfaceCount: candidate.interfaceCount,
      usages: candidate.usages,
    }
    const resolved = this.options.registry.resolve(input)
    if (!resolved) return null
    const modelId = resolved.adapter.modelIds.find((id) => id === candidate.modelId) ?? candidate.modelId
    const catalogModel = this.options.catalog.models.find((model) => model.modelId === modelId) ?? null
    const context: AdapterContext = {
      deviceKey: candidate.deviceKey,
      source: 'real',
      modelId: candidate.modelId,
      protocolFamily: resolved.adapter.protocolFamily,
      catalogModel,
      virtualProfile: null,
      connected: true,
    }
    return { adapter: resolved.adapter, context }
  }

  private resolveVirtual(view: VirtualDeviceView): { adapter: DeviceAdapter; context: AdapterContext } | null {
    const profile = this.options.virtualProfiles.profiles.find((item) => item.profileId === view.profileId) ?? null
    const input: AdapterMatchInput = {
      deviceKey: view.deviceKey,
      source: 'virtual',
      modelId: view.modelId,
      protocolFamily: view.protocolFamily,
      kind: view.kind,
      virtualProfile: profile,
    }
    const resolved = this.options.registry.resolve(input)
    if (!resolved) return null
    const catalogModel = this.options.catalog.models.find((model) => model.modelId === view.modelId) ?? null
    const context: AdapterContext = {
      deviceKey: view.deviceKey,
      source: 'virtual',
      modelId: view.modelId,
      protocolFamily: view.protocolFamily,
      catalogModel,
      virtualProfile: profile,
      connected: view.connected,
      virtual: this.options.virtual,
    }
    return { adapter: resolved.adapter, context }
  }

  private async realTargets(): Promise<Array<{ candidate: RealDeviceCandidate; adapter: DeviceAdapter; context: AdapterContext }>> {
    let candidates: RealDeviceCandidate[] = []
    try {
      candidates = await this.options.realDevices()
    } catch {
      candidates = []
    }
    const targets: Array<{ candidate: RealDeviceCandidate; adapter: DeviceAdapter; context: AdapterContext }> = []
    for (const candidate of candidates) {
      try {
        const resolved = this.resolveReal(candidate)
        if (resolved) targets.push({ candidate, ...resolved })
      } catch {
        // 单台解析失败不影响其它设备
      }
    }
    return targets
  }

  async listDevices(): Promise<AdapterDeviceView[]> {
    const real = await this.realTargets()
    const adaptersByDevice = new Map<string, { adapter: DeviceAdapter; context: AdapterContext }>()
    for (const target of real) adaptersByDevice.set(target.candidate.deviceKey, { adapter: target.adapter, context: target.context })
    const realViews = this.buildRealViews(
      real.map((target) => target.candidate),
      adaptersByDevice,
    )

    const virtualViews: AdapterDeviceView[] = []
    for (const view of this.options.virtual.list()) {
      const resolved = this.resolveVirtual(view)
      if (!resolved) continue
      const { adapter } = resolved
      virtualViews.push(
        adapterDeviceViewSchema.parse({
          deviceKey: view.deviceKey,
          source: 'virtual',
          kind: view.kind,
          brand: '虚拟设备',
          modelId: view.modelId,
          displayName: view.displayName,
          protocolFamily: view.protocolFamily,
          adapterId: adapter.adapterId,
          connected: view.connected,
          verificationLevel: 'L2',
          simulatedOnly: true,
          capabilities: this.virtualCapabilities(view),
          functions: view.functions,
          fault: view.faults.length > 0,
        }),
      )
    }
    return [...realViews, ...virtualViews]
  }

  async snapshot(): Promise<AdapterPlatformSnapshot> {
    const devices = await this.listDevices()
    const catalog = this.options.catalog
    return {
      catalog: {
        catalogVersion: catalog.catalogVersion,
        brandCount: catalog.brands.length,
        modelCount: catalog.models.length,
        protocolCount: catalog.protocols.length,
      },
      adapters: this.options.registry.list(),
      devices,
      virtual: this.options.virtual.snapshot(),
    }
  }

  /* ---------------- 目标解析/能力查找 ---------------- */

  private async resolveTarget(deviceKey: string): Promise<Target | null> {
    if (deviceKey.startsWith('virtual:')) {
      const view = this.options.virtual.get(deviceKey)
      if (!view) return null
      const resolved = this.resolveVirtual(view)
      if (!resolved) return null
      return { source: 'virtual', view, ...resolved }
    }
    const candidates = await this.realTargets()
    const found = candidates.find((target) => target.candidate.deviceKey === deviceKey)
    if (!found) return null
    return { source: 'real', candidate: found.candidate, adapter: found.adapter, context: found.context }
  }

  private capabilitiesOf(target: Target): CapabilityBinding[] {
    if (target.source === 'virtual') return this.virtualCapabilities(target.view)
    return this.realCapabilities(target.adapter, target.context)
  }

  private findCapability(target: Target, capabilityId: CapabilityId): CapabilityBinding | null {
    return this.capabilitiesOf(target).find((capability) => capability.id === capabilityId) ?? null
  }

  /* ---------------- 读 ---------------- */

  async read(input: AdapterCapabilityReadInput): Promise<AdapterCapabilityReadResult> {
    const { deviceKey, capabilityId } = input
    const target = await this.resolveTarget(deviceKey)
    const base = {
      deviceKey,
      capabilityId,
      source: target?.source ?? (deviceKey.startsWith('virtual:') ? 'virtual' : 'real'),
      simulated: deviceKey.startsWith('virtual:'),
    } as const
    if (!target) {
      this.pushLog({ deviceKey, source: base.source, operation: 'read', capabilityId, ok: false, errorCode: 'DEVICE_NOT_FOUND', message: '设备不存在或未连接' })
      return { ok: false, ...base, errorCode: 'DEVICE_NOT_FOUND', message: '设备不存在或未连接', readAt: this.now() }
    }
    if (target.source === 'virtual' && !target.view.connected) {
      this.pushLog({ deviceKey, source: 'virtual', operation: 'read', capabilityId, ok: false, errorCode: 'DEVICE_NOT_FOUND', message: '虚拟设备未连接' })
      return { ok: false, ...base, errorCode: 'DEVICE_NOT_FOUND', message: '虚拟设备未连接', readAt: this.now() }
    }
    const capability = this.findCapability(target, capabilityId)
    if (!capability) {
      this.pushLog({ deviceKey, source: target.source, operation: 'read', capabilityId, ok: false, errorCode: 'UNSUPPORTED_CAPABILITY', message: '设备未声明该能力' })
      return { ok: false, ...base, level: undefined, errorCode: 'UNSUPPORTED_CAPABILITY', message: '设备未声明该能力', readAt: this.now() }
    }
    if (capability.read !== true) {
      this.pushLog({ deviceKey, source: target.source, operation: 'read', capabilityId, ok: false, errorCode: 'UNSUPPORTED_CAPABILITY', message: '该能力未开放读取' })
      return { ok: false, ...base, level: capability.level, errorCode: 'UNSUPPORTED_CAPABILITY', message: '该能力未开放读取', readAt: this.now() }
    }
    if (target.source === 'real' && capability.unifiedScalar === false) {
      this.pushLog({ deviceKey, source: 'real', operation: 'read', capabilityId, ok: false, errorCode: 'UNSUPPORTED_CAPABILITY', message: '结构化能力请使用对应功能页' })
      return { ok: false, ...base, level: capability.level, errorCode: 'UNSUPPORTED_CAPABILITY', message: '结构化能力请使用对应功能页', readAt: this.now() }
    }
    try {
      let value: number | boolean | string
      let message: string
      if (target.source === 'real') {
        if (capabilityId === 'keyboard.polling_rate' && target.adapter.adapterId === 'atk.rs7-rgb.keyboard') {
          if (!this.options.realRateBridge) throw new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', '真实回报率读取桥未配置')
          const result = await this.options.realRateBridge.read(deviceKey)
          value = result.value
          message = result.message ?? '读取成功'
        } else {
          return await this.readViaAdapter(target, capability, capabilityId, base)
        }
      } else {
        return await this.readViaAdapter(target, capability, capabilityId, base)
      }
      this.pushLog({ deviceKey, source: 'real', operation: 'read', capabilityId, ok: true, message, value })
      return { ok: true, ...base, value, kind: capability.kind, level: capability.level, message, readAt: this.now() }
    } catch (error) {
      return this.readFailure(target, capability, capabilityId, base, error)
    }
  }

  private async readViaAdapter(target: Target, capability: CapabilityBinding, capabilityId: CapabilityId, base: { deviceKey: string; capabilityId: CapabilityId; source: 'real' | 'virtual'; simulated: boolean }): Promise<AdapterCapabilityReadResult> {
    try {
      const value = await target.adapter.read(target.context, capabilityId)
      this.pushLog({ deviceKey: base.deviceKey, source: base.source, operation: 'read', capabilityId, ok: true, message: '读取成功', value })
      return { ok: true, ...base, value, kind: capability.kind, level: capability.level, message: '读取成功', readAt: this.now() }
    } catch (error) {
      return this.readFailure(target, capability, capabilityId, base, error)
    }
  }

  private readFailure(_target: Target, capability: CapabilityBinding | null, capabilityId: CapabilityId, base: { deviceKey: string; capabilityId: CapabilityId; source: 'real' | 'virtual'; simulated: boolean }, error: unknown): AdapterCapabilityReadResult {
    const code = errorCodeOf(error)
    const message = messageOf(error)
    this.pushLog({ deviceKey: base.deviceKey, source: base.source, operation: 'read', capabilityId, ok: false, errorCode: code, message })
    return {
      ok: false,
      ...base,
      ...(capability ? { kind: capability.kind, level: capability.level } : {}),
      errorCode: code,
      message,
      readAt: this.now(),
    }
  }

  /* ---------------- 写（事务） ---------------- */

  private validateInput(capability: CapabilityBinding, value: number | boolean): string | null {
    if (capability.kind === 'mapping') return '该能力为映射类型，不支持标量写入'
    if (capability.kind === 'boolean') {
      if (typeof value !== 'boolean') return '布尔能力只接受 true/false'
      return null
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) return '数值能力只接受有限数字'
    if (capability.options && capability.options.length > 0) {
      if (!capability.options.includes(value)) return `取值必须是 ${capability.options.join(' / ')} 之一`
    }
    if (capability.min !== undefined && value < capability.min) return `取值不能小于 ${capability.min}`
    if (capability.max !== undefined && value > capability.max) return `取值不能大于 ${capability.max}`
    if (capability.step !== undefined && capability.step > 0) {
      const steps = (value - (capability.min ?? 0)) / capability.step
      if (Math.abs(steps - Math.round(steps)) > 1e-6) return `取值必须按步进 ${capability.step} 对齐`
    }
    return null
  }

  async write(input: AdapterCapabilityWriteInput): Promise<AdapterCapabilityWriteResult> {
    const { deviceKey, capabilityId, value } = input
    const target = await this.resolveTarget(deviceKey)
    const source: 'real' | 'virtual' = target?.source ?? (deviceKey.startsWith('virtual:') ? 'virtual' : 'real')
    const simulated = source === 'virtual'
    const at = () => this.now()
    const base = { deviceKey, capabilityId, requestedValue: value, source, simulated }
    if (!target) {
      const message = '设备不存在或未连接'
      this.pushLog({ deviceKey, source, operation: 'write', capabilityId, ok: false, errorCode: 'DEVICE_NOT_FOUND', message })
      return { ok: false, ...base, simulated, status: 'rejected', errorCode: 'DEVICE_NOT_FOUND', message, at: at() }
    }
    if (target.source === 'virtual' && !target.view.connected) {
      const message = '虚拟设备未连接'
      this.pushLog({ deviceKey, source: 'virtual', operation: 'write', capabilityId, ok: false, errorCode: 'DEVICE_NOT_FOUND', message })
      return { ok: false, ...base, simulated: true, status: 'rejected', errorCode: 'DEVICE_NOT_FOUND', message, at: at() }
    }
    const capability = this.findCapability(target, capabilityId)
    if (!capability) {
      const message = '设备未声明该能力'
      this.pushLog({ deviceKey, source: target.source, operation: 'write', capabilityId, ok: false, errorCode: 'UNSUPPORTED_CAPABILITY', message })
      return { ok: false, ...base, simulated, status: 'rejected', errorCode: 'UNSUPPORTED_CAPABILITY', message, at: at() }
    }
    // 门控：真实设备写仅允许 L3+ 且 write===true（虚拟设备也可写：仅 L2 模拟，结果 simulated:true）
    if (target.source === 'real') {
      if (capability.unifiedScalar === false) {
        const message = '结构化能力不在统一标量 API 中写入，请使用对应功能页'
        this.pushLog({ deviceKey, source: 'real', operation: 'write', capabilityId, ok: false, errorCode: 'UNSUPPORTED_CAPABILITY', message })
        return { ok: false, ...base, simulated: false, status: 'rejected', level: capability.level, errorCode: 'UNSUPPORTED_CAPABILITY', message, at: at() }
      }
      // 先判“未验证/未开放 L3”：L2 协议已实现但真实未验证的设备统一报 DEVICE_NOT_VERIFIED；
      // 再判只读/未开启写：即使是 L3 能力，若声明为只读也不允许标量写入。
      if (!(capability.level === 'L3' || capability.level === 'L4')) {
        const message = '该能力尚未通过真实设备验证（未达到 L3），未开放写入'
        this.pushLog({ deviceKey, source: 'real', operation: 'write', capabilityId, ok: false, errorCode: 'DEVICE_NOT_VERIFIED', message })
        return { ok: false, ...base, simulated: false, status: 'rejected', level: capability.level, errorCode: 'DEVICE_NOT_VERIFIED', message, at: at() }
      }
      if (capability.write !== true || capability.access !== 'read-write') {
        const message = '该能力为只读，未开放写入'
        this.pushLog({ deviceKey, source: 'real', operation: 'write', capabilityId, ok: false, errorCode: 'UNSUPPORTED_CAPABILITY', message })
        return { ok: false, ...base, simulated: false, status: 'rejected', level: capability.level, errorCode: 'UNSUPPORTED_CAPABILITY', message, at: at() }
      }
    } else if (capability.access !== 'read-write' || capability.write !== true) {
      const message = '该虚拟能力为只读，未开放写入'
      this.pushLog({ deviceKey, source: 'virtual', operation: 'write', capabilityId, ok: false, errorCode: 'UNSUPPORTED_CAPABILITY', message })
      return { ok: false, ...base, simulated: true, status: 'rejected', level: capability.level, errorCode: 'UNSUPPORTED_CAPABILITY', message, at: at() }
    }
    const invalid = this.validateInput(capability, value)
    if (invalid) {
      this.pushLog({ deviceKey, source: target.source, operation: 'write', capabilityId, ok: false, errorCode: 'WRITE_REJECTED', message: invalid })
      return { ok: false, ...base, status: 'rejected', level: capability.level, errorCode: 'WRITE_REJECTED', message: invalid, at: at() }
    }
    return this.withLock(deviceKey, () => this.runWriteTransaction(target, capability, deviceKey, capabilityId, value, base))
  }

  private async runWriteTransaction(
    target: Target,
    capability: CapabilityBinding,
    deviceKey: string,
    capabilityId: CapabilityId,
    value: number | boolean,
    base: { deviceKey: string; capabilityId: CapabilityId; requestedValue: number | boolean; source: 'real' | 'virtual'; simulated: boolean },
  ): Promise<AdapterCapabilityWriteResult> {
    const at = () => this.now()
    const settle = this.options.settleMs ?? SETTLE_MS
    const source = target.source
    const simulated = source === 'virtual'

    // 1) 读前值（失败则拒绝写入，不做无基线盲写）
    let beforeValue: number | boolean | undefined
    try {
      if (source === 'real') {
        if (capabilityId === 'keyboard.polling_rate' && target.adapter.adapterId === 'atk.rs7-rgb.keyboard') {
          if (!this.options.realRateBridge) throw new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', '真实回报率写入桥未配置')
          const before = await this.options.realRateBridge.read(deviceKey)
          if (typeof before.value !== 'number' && typeof before.value !== 'boolean') {
            throw new AdapterRuntimeError('INVALID_DATA', '读取设备当前值失败')
          }
          beforeValue = before.value
          void at
        } else {
          const before = await target.adapter.read(target.context, capabilityId)
          if (typeof before !== 'number' && typeof before !== 'boolean') {
            throw new AdapterRuntimeError('INVALID_DATA', '设备当前值不是标量，无法建立写入基线')
          }
          beforeValue = before
        }
      } else {
        const before = await target.adapter.read(target.context, capabilityId)
        if (typeof before !== 'number' && typeof before !== 'boolean') {
          throw new AdapterRuntimeError('INVALID_DATA', '虚拟设备当前值不是标量，无法建立写入基线')
        }
        beforeValue = before
      }
    } catch (error) {
      const code = errorCodeOf(error)
      const message = messageOf(error)
      this.pushLog({ deviceKey, source, operation: 'write', capabilityId, ok: false, errorCode: code, message })
      return { ok: false, ...base, status: code === 'DEVICE_NOT_FOUND' ? 'rejected' : 'error', level: capability.level, errorCode: code, message, at: at() }
    }

    // 2) 写（真实 RS7 回报率走既有桥：它自身含 E4 门禁、写→回读→失败恢复）
    if (source === 'real' && capabilityId === 'keyboard.polling_rate' && target.adapter.adapterId === 'atk.rs7-rgb.keyboard') {
      try {
        const result = await this.options.realRateBridge!.write({ deviceKey, capabilityId, value })
        const ok = result.status === 'verified'
        this.pushLog({ deviceKey, source: 'real', operation: 'write', capabilityId, ok, errorCode: result.errorCode, message: result.message, value: result.readbackValue })
        return {
          ok,
          deviceKey,
          capabilityId,
          status: result.status,
          requestedValue: value,
          ...(result.beforeValue !== undefined ? { beforeValue: result.beforeValue } : beforeValue !== undefined ? { beforeValue } : {}),
          ...(result.readbackValue !== undefined ? { readbackValue: result.readbackValue } : {}),
          ...(result.restored !== undefined ? { restored: result.restored } : {}),
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
          message: result.message,
          source: 'real',
          simulated: false,
          level: capability.level,
          at: result.verifiedAt ?? at(),
        }
      } catch (error) {
        const code = errorCodeOf(error)
        const message = messageOf(error)
        this.pushLog({ deviceKey, source: 'real', operation: 'write', capabilityId, ok: false, errorCode: code, message })
        return { ok: false, ...base, status: 'error', level: capability.level, errorCode: code, message, at: at() }
      }
    }

    // 3) 适配器写原语 → settle → 回读 → 比对
    let writeError: unknown = null
    try {
      await target.adapter.write(target.context, capabilityId, value)
    } catch (error) {
      writeError = error
    }
    if (writeError !== null) {
      const code = errorCodeOf(writeError)
      const message = messageOf(writeError)
      this.pushLog({ deviceKey, source, operation: 'write', capabilityId, ok: false, errorCode: code, message })
      return {
        ok: false,
        ...base,
        status: code === 'WRITE_REJECTED' || code === 'DEVICE_NOT_VERIFIED' || code === 'UNSUPPORTED_CAPABILITY' ? 'rejected' : 'error',
        level: capability.level,
        errorCode: code,
        message,
        at: at(),
      }
    }

    await sleep(settle)
    try {
      const readback = await target.adapter.read(target.context, capabilityId)
      const matched = readback === value
      if (matched) {
        const message = simulated ? '模拟写入成功并回读一致（仅虚拟设备，不代表真机验证）' : '写入成功并回读一致'
        this.pushLog({ deviceKey, source, operation: 'write', capabilityId, ok: true, message, value: readback })
        return {
          ok: true,
          ...base,
          status: 'verified',
          ...(beforeValue !== undefined ? { beforeValue } : {}),
          readbackValue: readback,
          message,
          level: capability.level,
          at: at(),
        }
      }
      // 回读不一致：真实设备尝试恢复原值；虚拟设备恢复内存值（若刚才写入成功）
      let restored = false
      try {
        if (beforeValue !== undefined) {
          await target.adapter.write(target.context, capabilityId, beforeValue)
          await sleep(settle)
          const restoredRead = await target.adapter.read(target.context, capabilityId)
          restored = restoredRead === beforeValue
        }
      } catch {
        restored = false
      }
      const message = simulated
        ? '虚拟设备回读不一致（模拟故障），已恢复原值'
        : restored
          ? '回读不一致，已恢复原值'
          : '回读不一致，未能恢复原值'
      this.pushLog({ deviceKey, source, operation: 'write', capabilityId, ok: false, errorCode: 'READBACK_MISMATCH', message, value: readback })
      return {
        ok: false,
        ...base,
        status: 'mismatch',
        ...(beforeValue !== undefined ? { beforeValue } : {}),
        readbackValue: readback as number | boolean,
        restored,
        errorCode: 'READBACK_MISMATCH',
        message,
        level: capability.level,
        at: at(),
      }
    } catch (error) {
      const code = errorCodeOf(error)
      const message = messageOf(error)
      this.pushLog({ deviceKey, source, operation: 'write', capabilityId, ok: false, errorCode: code, message })
      return { ok: false, ...base, status: 'error', level: capability.level, errorCode: code, message, at: at() }
    }
  }
}

function safeFunctions(adapter: DeviceAdapterType, context: AdapterContext): FunctionSupport[] {
  try {
    return adapter.functions(context)
  } catch {
    return []
  }
}
