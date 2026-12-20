/**
 * 跨品牌适配平台运行时接口（纯 TypeScript；不依赖 Electron，便于单测与 CLI/服务复用）。
 * 真实设备与虚拟设备使用同一 DeviceAdapter/AdapterContext 与统一 AdapterPlatformService。
 */
import type { CapabilityId } from '../../shared/contracts'
import type {
  AdapterDeviceView,
  CapabilityBinding,
  FunctionSupport,
  ModelRecord,
  PlatformLogEntry,
  VirtualDeviceView,
  VirtualLabState,
  VirtualProfile,
} from '../../shared/adapter-platform'

/** 统一运行时错误：code 为稳定错误码（DEVICE_NOT_FOUND/DEVICE_NOT_VERIFIED/PROTOCOL_TIMEOUT/WRITE_REJECTED/INTERFACE_BUSY/INVALID_DATA/UNSUPPORTED_CAPABILITY 等）。 */
export class AdapterRuntimeError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'AdapterRuntimeError'
    this.code = code
  }
}

export type AdapterSource = 'real' | 'virtual'

/** 仅虚拟设备提供的 IO：故障注入、连接状态、日志由 VirtualDeviceProvider 负责；适配器只调用 read/write。 */
export interface VirtualIo {
  read(deviceKey: string, capabilityId: CapabilityId): Promise<number | boolean | string>
  write(deviceKey: string, capabilityId: CapabilityId, value: number | boolean): Promise<void>
}

/** 适配器上下文：真实设备（virtual 缺省）或虚拟设备（带 virtual IO + profile）。 */
export interface AdapterContext {
  deviceKey: string
  source: AdapterSource
  modelId: string | null
  protocolFamily: string
  catalogModel: ModelRecord | null
  virtualProfile: VirtualProfile | null
  connected: boolean
  virtual?: VirtualIo
}

export interface AdapterMatchInput {
  deviceKey: string
  source: AdapterSource
  modelId: string | null
  protocolFamily: string | null
  kind?: 'keyboard' | 'mouse' | 'other'
  vendorId?: number
  productId?: number
  product?: string
  interfaceCount?: number
  usages?: Array<{ usagePage?: number; usage?: number }>
  /** 仅虚拟：虚拟档案的 protocolFamily 与 modelId（用于按协议家族选择适配器）。 */
  virtualProfile?: VirtualProfile | null
}

export interface AdapterMatchResult {
  matched: boolean
  score: number
  reason: string
}

/**
 * 统一设备适配器：
 * - match：按型号/协议家族/VID-PID/productIncludes/接口特征选择；
 * - capabilities/functions：返回该设备可声明能力/统一功能（来自 catalog 或 virtual profile）；
 * - read/write：标量读写原语；事务（校验→锁→写→回读→恢复）由 AdapterPlatformService 负责；
 *   真实 RS7 回报率由服务层的既有 KeyboardControlService 桥代理（不在此重复实现协议）。
 */
export interface DeviceAdapter {
  readonly adapterId: string
  readonly protocolFamily: string
  /** true = 仅能服务虚拟设备（不会匹配真实 HID）。 */
  readonly virtualOnly: boolean
  readonly modelIds: readonly string[]
  match(input: AdapterMatchInput): AdapterMatchResult
  capabilities(context: AdapterContext): CapabilityBinding[]
  functions(context: AdapterContext): FunctionSupport[]
  read(context: AdapterContext, capabilityId: CapabilityId): Promise<number | boolean | string>
  write(context: AdapterContext, capabilityId: CapabilityId, value: number | boolean): Promise<void>
}

/** 真实 RS7 回报率桥：复用既有 KeyboardControlService（E4 门禁/串行队列/回读/恢复），不重复实现协议。 */
export interface RealRateBridge {
  read(deviceKey: string): Promise<{ value: number | boolean | string; message?: string }>
  write(input: { deviceKey: string; capabilityId: CapabilityId; value: number | boolean }): Promise<{
    status: 'verified' | 'mismatch' | 'rejected' | 'error'
    requestedValue: number | boolean
    beforeValue?: number | boolean
    readbackValue?: number | boolean
    errorCode?: string
    message: string
    verifiedAt?: string
    restored?: boolean
  }>
}

/** 真实设备候选（来自本机 HID 枚举 + 身份解析；不含虚拟设备）。 */
export interface RealDeviceCandidate {
  deviceKey: string
  modelId: string | null
  vendorId?: number
  productId?: number
  product?: string
  manufacturer?: string
  interfaceCount?: number
  usages?: Array<{ usagePage?: number; usage?: number }>
  kind: 'keyboard' | 'mouse' | 'other'
}

/** 虚拟设备内部记录（provider 持久化于内存；不含真实 userData）。 */
export interface VirtualDeviceState {
  deviceKey: string
  profileId: string
  modelId: string
  displayName: string
  kind: 'keyboard' | 'mouse'
  protocolFamily: string
  connected: boolean
  createdAt: string
  /** 被临时禁用（修改设备能力）的 capability id。 */
  disabled: string[]
  /** 数值能力范围覆盖（修改参数范围）。 */
  ranges: Record<string, { min?: number; max?: number; step?: number }>
  /** 当前值（键盘/鼠标标量能力值；mapping 为字符串）。 */
  values: Record<string, number | boolean | string>
  faults: import('../../shared/adapter-platform').FaultConfig[]
}

export type VirtualDeviceSnapshot = VirtualDeviceView

export interface AdapterPlatformServiceLike {
  listDevices(): Promise<AdapterDeviceView[]>
  read(input: { deviceKey: string; capabilityId: CapabilityId }): Promise<import('../../shared/adapter-platform').AdapterCapabilityReadResult>
  write(input: { deviceKey: string; capabilityId: CapabilityId; value: number | boolean }): Promise<import('../../shared/adapter-platform').AdapterCapabilityWriteResult>
  virtualSnapshot(): VirtualLabState
  logs(): PlatformLogEntry[]
}
