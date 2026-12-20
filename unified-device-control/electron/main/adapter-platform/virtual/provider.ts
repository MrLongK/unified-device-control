/**
 * 虚拟设备 Provider（仅开发 / 测试 / 演示，不对应真实产品）。
 *
 * 职责：
 * - 由已校验的 VirtualProfiles 生成内存态虚拟设备（virtual:<profileId>:<序号>）；
 * - 提供连接 / 断开、切换档案、能力启用禁用、能力范围覆盖、故障注入、通信日志与重置；
 * - 实现 VirtualIo 的 read/write：校验值、注入故障、记录日志，只用内存、不触碰文件与真实设备。
 *
 * 设计约束：
 * - 不写真实设备、不写 userData、不持久化；reset() 后恢复「启动时无虚拟设备」状态；
 * - 所有读取/写入都走统一的日志与错误码；故障剩余次数命中后递减，减到 0 自动移除；
 * - capability 缺省（scope=all）的 fault 与按 capability 限定的 fault 可并存，读写时优先匹配按 capability 限定的 fault。
 */
import { AdapterRuntimeError } from '../types'
import type { VirtualDeviceState, VirtualIo } from '../types'
import type {
  CapabilityBinding,
  FaultConfig,
  FaultKind,
  PlatformLogEntry,
  VirtualDeviceView,
  VirtualLabState,
  VirtualProfile,
  VirtualProfiles,
} from '../../../shared/adapter-platform'
import type { CapabilityId } from '../../../shared/contracts'

export interface VirtualCapabilityRange {
  min?: number
  max?: number
  step?: number
}

export interface VirtualProviderOptions {
  /** 已通过 virtualProfilesSchema 校验的档案集合（启动时只消费，不再解析/校验）。 */
  profiles: VirtualProfiles
  /** 时间源，缺省 new Date().toISOString()；便于测试确定性时间戳。 */
  now?: () => string
  /** 日志上限，缺省 200；超出后丢弃最旧的一条。 */
  maxLogs?: number
}

type ScalarValue = number | boolean | string

const DEFAULT_MAX_LOGS = 200
/** reset() 会清空全部设备，其日志没有归属设备，统一用该保留键。 */
const LAB_LOG_DEVICE_KEY = 'virtual:*'
const MIN_REMAINING = 1
const MAX_REMAINING = 1000

/** 作用于读取的故障类型（其余类型不影响读取）。 */
const READ_FAULT_KINDS: ReadonlySet<FaultKind> = new Set<FaultKind>([
  'read-timeout',
  'invalid-data',
  'device-busy',
  'disconnect',
])

/** 作用于写入的故障类型（其余类型不影响写入）。 */
const WRITE_FAULT_KINDS: ReadonlySet<FaultKind> = new Set<FaultKind>([
  'write-rejected',
  'write-ignored',
  'write-timeout',
  'device-busy',
  'disconnect',
])

interface LogInput {
  operation: PlatformLogEntry['operation']
  deviceKey: string
  capabilityId?: CapabilityId
  ok: boolean
  message: string
  errorCode?: string
  value?: ScalarValue
}

function defaultCapabilityValue(capability: CapabilityBinding): number | boolean | string {
  switch (capability.kind) {
    case 'numeric':
      return capability.options?.[0] ?? capability.min ?? 0
    case 'boolean':
      return false
    case 'mapping':
      return ''
  }
}

function clone<T>(value: T): T {
  return structuredClone(value)
}

/** 只保留调用方显式给出的范围字段，避免把 undefined 写进覆盖对象。 */
function rangePatch(range: VirtualCapabilityRange): VirtualCapabilityRange {
  const patch: VirtualCapabilityRange = {}
  if (range.min !== undefined) patch.min = range.min
  if (range.max !== undefined) patch.max = range.max
  if (range.step !== undefined) patch.step = range.step
  return patch
}

export class VirtualDeviceProvider implements VirtualIo {
  private readonly profileList: VirtualProfile[]
  private readonly profileIndex: Map<string, VirtualProfile>
  private readonly devices: Map<string, VirtualDeviceState>
  /** 每个 profile 已分配过的最大序号（只增不减；reset() 清零）。 */
  private readonly sequenceByProfile: Map<string, number>
  /** deviceKey -> 序号，供 switchProfile 保留原序号后缀。 */
  private readonly sequenceByKey: Map<string, number>
  private readonly logEntries: PlatformLogEntry[]
  private readonly now: () => string
  private readonly maxLogs: number

  constructor(options: VirtualProviderOptions) {
    // 深拷贝输入：外部对 options.profiles 的后续修改不影响本实例。
    this.profileList = options.profiles.profiles.map((profile) => clone(profile))
    this.profileIndex = new Map(this.profileList.map((profile) => [profile.profileId, profile]))
    this.devices = new Map()
    this.sequenceByProfile = new Map()
    this.sequenceByKey = new Map()
    this.logEntries = []
    this.now = options.now ?? (() => new Date().toISOString())
    const requested = options.maxLogs ?? DEFAULT_MAX_LOGS
    this.maxLogs = Math.max(1, Math.floor(Number.isFinite(requested) ? requested : DEFAULT_MAX_LOGS))
  }

  /* ---------------- 查询 ---------------- */

  profiles(): VirtualProfile[] {
    return this.profileList.map((profile) => clone(profile))
  }

  list(): VirtualDeviceView[] {
    return Array.from(this.devices.values(), (state) => this.buildView(state))
  }

  snapshot(): VirtualLabState {
    return {
      profiles: this.profiles(),
      devices: this.list(),
      logs: this.logs(),
    }
  }

  get(deviceKey: string): VirtualDeviceView | undefined {
    const state = this.devices.get(deviceKey)
    return state ? this.buildView(state) : undefined
  }

  has(deviceKey: string): boolean {
    return this.devices.has(deviceKey)
  }

  profileOf(deviceKey: string): VirtualProfile | undefined {
    const state = this.devices.get(deviceKey)
    if (!state) return undefined
    const profile = this.profileIndex.get(state.profileId)
    return profile ? clone(profile) : undefined
  }

  logs(): PlatformLogEntry[] {
    return this.logEntries.map((entry) => clone(entry))
  }

  /* ---------------- 设备生命周期 ---------------- */

  add(profileId: string, displayName?: string): VirtualDeviceView {
    const profile = this.requireProfile(profileId)
    const sequence = (this.sequenceByProfile.get(profileId) ?? 0) + 1
    this.sequenceByProfile.set(profileId, sequence)
    const deviceKey = `virtual:${profileId}:${sequence}`
    const name =
      displayName !== undefined && displayName.length > 0
        ? displayName
        : `${profile.displayName} #${sequence}`
    const state: VirtualDeviceState = {
      deviceKey,
      profileId: profile.profileId,
      modelId: profile.modelId,
      displayName: name,
      kind: profile.kind,
      protocolFamily: profile.protocolFamily,
      connected: true,
      createdAt: this.now(),
      disabled: [],
      ranges: {},
      values: this.initialValues(profile),
      faults: [],
    }
    this.devices.set(deviceKey, state)
    this.sequenceByKey.set(deviceKey, sequence)
    this.appendLog({ operation: 'connect', deviceKey, ok: true, message: '已添加虚拟设备' })
    return this.buildView(state)
  }

  remove(deviceKey: string): void {
    if (!this.devices.has(deviceKey)) {
      this.appendLog({
        operation: 'disconnect',
        deviceKey,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    this.devices.delete(deviceKey)
    this.sequenceByKey.delete(deviceKey)
    this.appendLog({ operation: 'disconnect', deviceKey, ok: true, message: '已移除虚拟设备' })
  }

  setConnected(deviceKey: string, connected: boolean): void {
    const state = this.devices.get(deviceKey)
    const operation = connected ? 'connect' : 'disconnect'
    if (!state) {
      this.appendLog({
        operation,
        deviceKey,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    state.connected = connected
    this.appendLog({
      operation,
      deviceKey,
      ok: true,
      message: connected ? '虚拟设备已连接' : '虚拟设备已断开',
    })
  }

  switchProfile(deviceKey: string, profileId: string): void {
    const state = this.devices.get(deviceKey)
    if (!state) {
      this.appendLog({
        operation: 'model',
        deviceKey,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    const profile = this.profileIndex.get(profileId)
    if (!profile) {
      this.appendLog({
        operation: 'model',
        deviceKey,
        ok: false,
        errorCode: 'PROFILE_NOT_FOUND',
        message: `虚拟档案不存在：${profileId}`,
      })
      throw new AdapterRuntimeError('PROFILE_NOT_FOUND', `虚拟档案不存在：${profileId}`)
    }
    const sequence = this.sequenceByKey.get(deviceKey) ?? this.sequenceFromKey(deviceKey)
    // 保留 deviceKey / 序号 / 连接状态 / createdAt；型号相关字段与全部运行态重置为新档案默认。
    state.profileId = profile.profileId
    state.modelId = profile.modelId
    state.kind = profile.kind
    state.protocolFamily = profile.protocolFamily
    state.displayName = `${profile.displayName} #${sequence}`
    state.disabled = []
    state.ranges = {}
    state.values = this.initialValues(profile)
    state.faults = []
    this.sequenceByKey.set(deviceKey, sequence)
    this.appendLog({
      operation: 'model',
      deviceKey,
      ok: true,
      message: `已切换虚拟档案：${profile.displayName}`,
    })
  }

  /* ---------------- 能力开关与范围 ---------------- */

  setCapabilityEnabled(deviceKey: string, capabilityId: CapabilityId, enabled: boolean): void {
    const state = this.devices.get(deviceKey)
    if (!state) {
      this.appendLog({
        operation: 'model',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    const capability = this.findCapability(state, capabilityId)
    if (!capability) {
      this.appendLog({
        operation: 'model',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'UNSUPPORTED_CAPABILITY',
        message: `能力不存在：${capabilityId}`,
      })
      throw new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', `能力不存在：${capabilityId}`)
    }
    if (enabled) {
      state.disabled = state.disabled.filter((id) => id !== capabilityId)
    } else if (!state.disabled.includes(capabilityId)) {
      state.disabled.push(capabilityId)
    }
    this.appendLog({
      operation: 'model',
      deviceKey,
      capabilityId,
      ok: true,
      message: enabled ? `已启用能力：${capabilityId}` : `已禁用能力：${capabilityId}`,
    })
  }

  setCapabilityRange(deviceKey: string, capabilityId: CapabilityId, range: VirtualCapabilityRange): void {
    const state = this.devices.get(deviceKey)
    if (!state) {
      this.appendLog({
        operation: 'model',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    const capability = this.findCapability(state, capabilityId)
    if (!capability) {
      this.appendLog({
        operation: 'model',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'UNSUPPORTED_CAPABILITY',
        message: `能力不存在：${capabilityId}`,
      })
      throw new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', `能力不存在：${capabilityId}`)
    }
    if (capability.kind !== 'numeric') {
      const message = `仅数值能力支持设置范围：${capabilityId}`
      this.appendLog({
        operation: 'model',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'UNSUPPORTED_CAPABILITY',
        message,
      })
      throw new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', message)
    }
    const patch = rangePatch(range)
    const merged: VirtualCapabilityRange = { ...(state.ranges[capabilityId] ?? {}), ...patch }
    // 实际生效范围 = 覆盖值优先、缺省回落到 profile 原值；例如把 max 设到原 min 以下应判定为无效。
    const effective: VirtualCapabilityRange = {
      min: merged.min ?? capability.min,
      max: merged.max ?? capability.max,
      step: merged.step ?? capability.step,
    }
    const rejection = this.validateRange(effective, patch)
    if (rejection !== null) {
      this.appendLog({
        operation: 'model',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'WRITE_REJECTED',
        message: rejection,
      })
      throw new AdapterRuntimeError('WRITE_REJECTED', rejection)
    }
    state.ranges[capabilityId] = merged
    this.appendLog({
      operation: 'model',
      deviceKey,
      capabilityId,
      ok: true,
      message: `已设置能力范围：${capabilityId}`,
    })
  }

  /* ---------------- 故障注入 ---------------- */

  setFault(
    deviceKey: string,
    kind: FaultKind,
    capabilityId?: CapabilityId,
    remaining?: number | null,
  ): void {
    const state = this.devices.get(deviceKey)
    if (!state) {
      this.appendLog({
        operation: 'fault',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    if (kind === 'none') {
      this.applyClearFaults(state, deviceKey)
      return
    }
    const resolvedRemaining = remaining === undefined ? 1 : remaining
    if (
      resolvedRemaining !== null &&
      (!Number.isInteger(resolvedRemaining) ||
        resolvedRemaining < MIN_REMAINING ||
        resolvedRemaining > MAX_REMAINING)
    ) {
      const message = `remaining 必须为 ${MIN_REMAINING}–${MAX_REMAINING} 的整数或 null`
      this.appendLog({
        operation: 'fault',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'INVALID_DATA',
        message,
      })
      throw new AdapterRuntimeError('INVALID_DATA', message)
    }
    const fault: FaultConfig =
      capabilityId !== undefined
        ? { kind, capabilityId, remaining: resolvedRemaining }
        : { kind, remaining: resolvedRemaining }
    if (capabilityId === undefined) {
      // 缺省 capabilityId = scope=all：清掉全部旧故障，只保留这一条覆盖全设备的故障。
      state.faults = [fault]
    } else {
      // 只替换同 capabilityId 的旧 fault，保留其它 capability 与 scope=all 的 fault。
      state.faults = state.faults.filter((item) => item.capabilityId !== capabilityId)
      state.faults.push(fault)
    }
    const duration = resolvedRemaining === null ? '持续生效' : `剩余 ${resolvedRemaining} 次`
    this.appendLog({
      operation: 'fault',
      deviceKey,
      capabilityId,
      ok: true,
      message: `已注入故障：${kind}（${duration}）`,
    })
  }

  clearFaults(deviceKey: string): void {
    const state = this.devices.get(deviceKey)
    if (!state) {
      this.appendLog({
        operation: 'fault',
        deviceKey,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    this.applyClearFaults(state, deviceKey)
  }

  clearLogs(): void {
    this.logEntries.length = 0
  }

  reset(): void {
    this.devices.clear()
    this.sequenceByProfile.clear()
    this.sequenceByKey.clear()
    this.logEntries.length = 0
    this.appendLog({
      operation: 'reset',
      deviceKey: LAB_LOG_DEVICE_KEY,
      ok: true,
      message: '已重置虚拟实验室',
    })
  }

  /* ---------------- VirtualIo：读 / 写 ---------------- */

  async read(deviceKey: string, capabilityId: CapabilityId): Promise<number | boolean | string> {
    // 内存同步实现；保留异步签名以匹配 VirtualIo 接口约定
    await Promise.resolve()
    const state = this.devices.get(deviceKey)
    if (!state) {
      this.appendLog({
        operation: 'read',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    if (!state.connected) {
      this.appendLog({
        operation: 'read',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备未连接',
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备未连接：${deviceKey}`)
    }
    const capability = this.findCapability(state, capabilityId)
    if (!capability || state.disabled.includes(capabilityId)) {
      this.appendLog({
        operation: 'read',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'UNSUPPORTED_CAPABILITY',
        message: '能力不存在或已禁用',
      })
      throw new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', `能力不存在或已禁用：${capabilityId}`)
    }

    const faultKind = this.takeFault(state, capabilityId, READ_FAULT_KINDS)
    if (faultKind !== null) {
      switch (faultKind) {
        case 'read-timeout': {
          const message = '读取超时（模拟故障）'
          this.appendLog({
            operation: 'read',
            deviceKey,
            capabilityId,
            ok: false,
            errorCode: 'PROTOCOL_TIMEOUT',
            message,
          })
          throw new AdapterRuntimeError('PROTOCOL_TIMEOUT', message)
        }
        case 'invalid-data': {
          const message = '读取数据无效（模拟故障）'
          this.appendLog({
            operation: 'read',
            deviceKey,
            capabilityId,
            ok: false,
            errorCode: 'INVALID_DATA',
            message,
          })
          throw new AdapterRuntimeError('INVALID_DATA', message)
        }
        case 'device-busy': {
          const message = '设备忙（模拟故障）'
          this.appendLog({
            operation: 'read',
            deviceKey,
            capabilityId,
            ok: false,
            errorCode: 'INTERFACE_BUSY',
            message,
          })
          throw new AdapterRuntimeError('INTERFACE_BUSY', message)
        }
        case 'disconnect': {
          state.connected = false
          const message = '设备连接已断开（模拟故障）'
          this.appendLog({
            operation: 'read',
            deviceKey,
            capabilityId,
            ok: false,
            errorCode: 'DEVICE_NOT_FOUND',
            message,
          })
          throw new AdapterRuntimeError('DEVICE_NOT_FOUND', message)
        }
        default:
          // READ_FAULT_KINDS 已过滤；这里仅为类型穷尽兜底。
          break
      }
    }

    const stored = state.values[capabilityId]
    const value: ScalarValue = stored !== undefined ? stored : defaultCapabilityValue(capability)
    this.appendLog({
      operation: 'read',
      deviceKey,
      capabilityId,
      ok: true,
      message: '读取成功',
      value,
    })
    return value
  }

  async write(deviceKey: string, capabilityId: CapabilityId, value: number | boolean): Promise<void> {
    // 内存同步实现；保留异步签名以匹配 VirtualIo 接口约定
    await Promise.resolve()
    const state = this.devices.get(deviceKey)
    if (!state) {
      this.appendLog({
        operation: 'write',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备不存在',
        value,
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备不存在：${deviceKey}`)
    }
    if (!state.connected) {
      this.appendLog({
        operation: 'write',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'DEVICE_NOT_FOUND',
        message: '虚拟设备未连接',
        value,
      })
      throw new AdapterRuntimeError('DEVICE_NOT_FOUND', `虚拟设备未连接：${deviceKey}`)
    }
    const capability = this.findCapability(state, capabilityId)
    if (!capability || state.disabled.includes(capabilityId)) {
      this.appendLog({
        operation: 'write',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'UNSUPPORTED_CAPABILITY',
        message: '能力不存在或已禁用',
        value,
      })
      throw new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', `能力不存在或已禁用：${capabilityId}`)
    }

    const faultKind = this.takeFault(state, capabilityId, WRITE_FAULT_KINDS)
    if (faultKind !== null) {
      switch (faultKind) {
        case 'write-rejected': {
          const message = '写入被拒绝（模拟故障）'
          this.appendLog({
            operation: 'write',
            deviceKey,
            capabilityId,
            ok: false,
            errorCode: 'WRITE_REJECTED',
            message,
            value,
          })
          throw new AdapterRuntimeError('WRITE_REJECTED', message)
        }
        case 'write-timeout': {
          const message = '写入超时（模拟故障）'
          this.appendLog({
            operation: 'write',
            deviceKey,
            capabilityId,
            ok: false,
            errorCode: 'PROTOCOL_TIMEOUT',
            message,
            value,
          })
          throw new AdapterRuntimeError('PROTOCOL_TIMEOUT', message)
        }
        case 'device-busy': {
          const message = '设备忙（模拟故障）'
          this.appendLog({
            operation: 'write',
            deviceKey,
            capabilityId,
            ok: false,
            errorCode: 'INTERFACE_BUSY',
            message,
            value,
          })
          throw new AdapterRuntimeError('INTERFACE_BUSY', message)
        }
        case 'disconnect': {
          state.connected = false
          const message = '设备连接已断开（模拟故障）'
          this.appendLog({
            operation: 'write',
            deviceKey,
            capabilityId,
            ok: false,
            errorCode: 'DEVICE_NOT_FOUND',
            message,
            value,
          })
          throw new AdapterRuntimeError('DEVICE_NOT_FOUND', message)
        }
        case 'write-ignored': {
          // 不修改存储值；上层通过回读会发现写入未生效（log ok=true 且 message 含 ignored）。
          this.appendLog({
            operation: 'write',
            deviceKey,
            capabilityId,
            ok: true,
            message: '写入被忽略（ignored，模拟故障）',
            value,
          })
          return
        }
        default:
          // WRITE_FAULT_KINDS 已过滤；这里仅为类型穷尽兜底。
          break
      }
    }

    const rejection = this.validateWrite(capability, state.ranges[capabilityId], value)
    if (rejection !== null) {
      this.appendLog({
        operation: 'write',
        deviceKey,
        capabilityId,
        ok: false,
        errorCode: 'WRITE_REJECTED',
        message: rejection,
        value,
      })
      throw new AdapterRuntimeError('WRITE_REJECTED', rejection)
    }
    state.values[capabilityId] = value
    this.appendLog({
      operation: 'write',
      deviceKey,
      capabilityId,
      ok: true,
      message: '写入成功',
      value,
    })
  }

  /* ---------------- 内部辅助 ---------------- */

  private requireProfile(profileId: string): VirtualProfile {
    const profile = this.profileIndex.get(profileId)
    if (!profile) {
      throw new AdapterRuntimeError('PROFILE_NOT_FOUND', `虚拟档案不存在：${profileId}`)
    }
    return profile
  }

  private findCapability(state: VirtualDeviceState, capabilityId: CapabilityId): CapabilityBinding | undefined {
    const profile = this.profileIndex.get(state.profileId)
    return profile?.capabilities.find((capability) => capability.id === capabilityId)
  }

  private initialValues(profile: VirtualProfile): Record<string, ScalarValue> {
    const values: Record<string, ScalarValue> = {}
    for (const capability of profile.capabilities) {
      const preset = profile.initialValues[capability.id]
      values[capability.id] = preset !== undefined ? preset : defaultCapabilityValue(capability)
    }
    return values
  }

  private buildView(state: VirtualDeviceState): VirtualDeviceView {
    const profile = this.profileIndex.get(state.profileId)
    if (!profile) {
      // 不可达：设备只由本类按已存在的档案创建 / 切换。
      throw new AdapterRuntimeError('PROFILE_NOT_FOUND', `虚拟档案不存在：${state.profileId}`)
    }
    const capabilities = profile.capabilities
      .filter((capability) => !state.disabled.includes(capability.id))
      .map((capability) => {
        const override = state.ranges[capability.id]
        return override ? { ...capability, ...override } : { ...capability }
      })
    return {
      deviceKey: state.deviceKey,
      profileId: state.profileId,
      modelId: state.modelId,
      displayName: state.displayName,
      kind: state.kind,
      protocolFamily: state.protocolFamily,
      connected: state.connected,
      capabilities: clone(capabilities),
      functions: clone(profile.functions),
      values: clone(state.values),
      faults: clone(state.faults),
      createdAt: state.createdAt,
    }
  }

  private validateRange(effective: VirtualCapabilityRange, patch: VirtualCapabilityRange): string | null {
    if (
      (patch.min !== undefined && !Number.isFinite(patch.min)) ||
      (patch.max !== undefined && !Number.isFinite(patch.max)) ||
      (patch.step !== undefined && !Number.isFinite(patch.step))
    ) {
      return '范围上下限与步进必须为有限数字'
    }
    if (effective.step !== undefined && !(Number.isFinite(effective.step) && effective.step > 0)) {
      return '范围步进 step 必须大于 0'
    }
    if (effective.min !== undefined && effective.max !== undefined && effective.min > effective.max) {
      return `范围无效：min(${effective.min}) 不能大于 max(${effective.max})`
    }
    return null
  }

  private validateWrite(
    capability: CapabilityBinding,
    override: VirtualCapabilityRange | undefined,
    value: number | boolean,
  ): string | null {
    if (capability.kind === 'mapping') {
      return `能力 ${capability.id} 为 mapping，不支持标量写入`
    }
    if (capability.access === 'read-only' || !capability.write) {
      return `能力 ${capability.id} 为只读或未开放写入`
    }
    if (capability.kind === 'numeric') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return `数值能力 ${capability.id} 需要写入有限数字`
      }
      if (capability.options !== undefined && !capability.options.includes(value)) {
        return `写入值 ${value} 不在 ${capability.id} 的 options 允许列表中`
      }
      const min = override?.min ?? capability.min
      const max = override?.max ?? capability.max
      if (min !== undefined && value < min) {
        return `写入值 ${value} 小于 ${capability.id} 的最小值 ${min}`
      }
      if (max !== undefined && value > max) {
        return `写入值 ${value} 大于 ${capability.id} 的最大值 ${max}`
      }
      return null
    }
    if (typeof value !== 'boolean') {
      return `布尔能力 ${capability.id} 需要写入 true/false`
    }
    return null
  }

  /**
   * 取出并消耗一条命中本次读/写的故障：
   * - 先找 capabilityId 等于本次能力的（更具体），再找 capabilityId 缺省的（scope=all）；
   * - 仅匹配 applicable 中列出的故障类型（其余类型不作用于该操作，不消耗）；
   * - remaining 非 null 时减 1，减到 0 自动移除；null 持续生效。
   */
  private takeFault(
    state: VirtualDeviceState,
    capabilityId: CapabilityId,
    applicable: ReadonlySet<FaultKind>,
  ): FaultKind | null {
    const specificIndex = state.faults.findIndex(
      (fault) => fault.capabilityId === capabilityId && applicable.has(fault.kind),
    )
    const allIndex = state.faults.findIndex(
      (fault) => fault.capabilityId === undefined && applicable.has(fault.kind),
    )
    const index = specificIndex >= 0 ? specificIndex : allIndex
    if (index < 0) return null
    const fault = state.faults[index]
    if (!fault) return null
    if (fault.remaining !== null) {
      const next = fault.remaining - 1
      if (next <= 0) state.faults.splice(index, 1)
      else state.faults[index] = { ...fault, remaining: next }
    }
    return fault.kind
  }

  private applyClearFaults(state: VirtualDeviceState, deviceKey: string): void {
    state.faults = []
    this.appendLog({ operation: 'fault', deviceKey, ok: true, message: '已清除全部故障' })
  }

  private sequenceFromKey(deviceKey: string): number {
    const suffix = deviceKey.slice(deviceKey.lastIndexOf(':') + 1)
    const parsed = Number.parseInt(suffix, 10)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1
  }

  private appendLog(input: LogInput): void {
    const entry: PlatformLogEntry = {
      at: this.now(),
      deviceKey: input.deviceKey.length > 0 ? input.deviceKey : LAB_LOG_DEVICE_KEY,
      source: 'virtual',
      operation: input.operation,
      ok: input.ok,
      message: input.message,
    }
    if (input.capabilityId !== undefined) entry.capabilityId = input.capabilityId
    if (input.errorCode !== undefined) entry.errorCode = input.errorCode
    if (input.value !== undefined) entry.value = input.value
    this.logEntries.push(entry)
    if (this.logEntries.length > this.maxLogs) {
      this.logEntries.splice(0, this.logEntries.length - this.maxLogs)
    }
  }
}
