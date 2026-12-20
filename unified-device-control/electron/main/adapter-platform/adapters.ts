/**
 * 跨品牌适配器平台：默认适配器实现与匹配规则（纯 TypeScript，不依赖 Electron/HID 驱动）。
 *
 * 匹配优先级（score）：
 * - 目录型号 / 虚拟协议精确命中：100；
 * - 真实 USB 身份（VID/PID/产品名，RS7/COMPX）或真实参考型号：90；
 * - Generic HID 通用型号：80；
 * - 未登记真实键盘/鼠标回退 Generic HID：10。
 *
 * 能力/功能声明来源：真实设备取 context.catalogModel；虚拟设备取 context.virtualProfile；
 * 仅当上下文中的型号与适配器自身匹配时才返回，否则返回 []，避免错配。
 */
import type { CapabilityBinding, FunctionSupport, ModelRecord, VirtualProfile } from '../../shared/adapter-platform'
import type { CapabilityId } from '../../shared/contracts'
import { AdapterRuntimeError } from './types'
import type { AdapterContext, AdapterMatchInput, AdapterMatchResult, DeviceAdapter } from './types'

export interface DetectHidKindInput {
  kind?: 'keyboard' | 'mouse' | 'other'
  usages?: Array<{ usagePage?: number; usage?: number }>
  modelKind?: 'keyboard' | 'mouse' | 'other'
}

/**
 * 推断 HID 设备类型：
 * 1. 优先显式声明（modelKind > kind；'other' 也算显式声明）；
 * 2. 否则看 usages：Usage Page 0x0001 / Usage 0x0006 → keyboard；
 *    Usage Page 0x0001 / Usage 0x0002 → mouse；两者同时存在时 keyboard 优先；
 * 3. 其余为 other。
 */
export function detectHidKind(input: DetectHidKindInput): 'keyboard' | 'mouse' | 'other' {
  const declared = input.modelKind ?? input.kind
  if (declared !== undefined) return declared
  const usages = input.usages ?? []
  if (usages.some((usage) => usage.usagePage === 0x0001 && usage.usage === 0x0006)) return 'keyboard'
  if (usages.some((usage) => usage.usagePage === 0x0001 && usage.usage === 0x0002)) return 'mouse'
  return 'other'
}

function matched(score: number, reason: string): AdapterMatchResult {
  return { matched: true, score, reason }
}

function notMatched(reason: string): AdapterMatchResult {
  return { matched: false, score: 0, reason }
}

/**
 * 取与当前上下文匹配的目录型号：要求 catalogModel.modelId === context.modelId，
 * 且该 modelId 属于适配器声明的 modelIds；否则返回 null（不声明任何能力）。
 */
function matchingCatalogModel(context: AdapterContext, modelIds: readonly string[]): ModelRecord | null {
  const model = context.catalogModel
  if (!model || context.modelId === null || model.modelId !== context.modelId) return null
  if (!modelIds.includes(model.modelId)) return null
  return model
}

/**
 * 取与当前上下文匹配的虚拟档案：要求 source 为 virtual、profile.modelId === context.modelId，
 * 且 profile.protocolFamily 等于适配器协议族；否则返回 null。
 */
function matchingVirtualProfile(context: AdapterContext, protocolFamily: string): VirtualProfile | null {
  if (context.source !== 'virtual') return null
  const profile = context.virtualProfile
  if (!profile || context.modelId === null || profile.modelId !== context.modelId) return null
  if (profile.protocolFamily !== protocolFamily) return null
  return profile
}

const RS7_UNSUPPORTED_MESSAGE = 'RS7 标量回报率由既有 KeyboardControlService 代理；其余能力走专用功能页'
const COMPX_UNVERIFIED_MESSAGE = 'COMPX 鼠标协议尚未完成真实设备 E3/E4 验证；统一平台暂不开放标量读写'
const GENERIC_HID_UNSUPPORTED_MESSAGE = 'Generic HID 适配器仅支持设备识别与只读信息展示，不开放标量读写'
const QMK_REAL_UNVERIFIED_MESSAGE = 'QMK Raw HID 参考型号未在真实设备验证；仅虚拟 QMK 设备可读写'
const VIA_REAL_UNVERIFIED_MESSAGE = 'VIA Raw HID 参考型号未在真实设备验证；仅虚拟 VIA 设备可读写'
const VIRTUAL_IO_MISSING_MESSAGE = '虚拟设备 IO 不可用：未找到虚拟设备运行时'

/** ATK RS7 RGB 有线键盘：匹配目录型号或真实 USB 身份；标量读写由服务层代理/专用功能页承载。 */
export class AtkRs7Adapter implements DeviceAdapter {
  readonly adapterId = 'atk.rs7-rgb.keyboard'
  readonly protocolFamily = 'atk.rs7-hid'
  readonly virtualOnly = false
  readonly modelIds: readonly string[] = ['atk.aero-rs7-rgb']

  match(input: AdapterMatchInput): AdapterMatchResult {
    if (input.modelId === 'atk.aero-rs7-rgb') {
      return matched(100, '型号匹配 atk.aero-rs7-rgb')
    }
    if (
      input.source === 'real' &&
      input.vendorId === 0x373b &&
      input.productId === 0x1044 &&
      (input.product ?? '').toLowerCase().includes('atk rs7 rgb')
    ) {
      return matched(90, '真实 USB 身份匹配 ATK RS7 RGB（VID 0x373b / PID 0x1044 / 产品名）')
    }
    return notMatched('未匹配 ATK RS7 RGB 目录型号或真实 USB 身份')
  }

  capabilities(context: AdapterContext): CapabilityBinding[] {
    return matchingCatalogModel(context, this.modelIds)?.capabilities ?? []
  }

  functions(context: AdapterContext): FunctionSupport[] {
    return matchingCatalogModel(context, this.modelIds)?.functions ?? []
  }

  read(_context: AdapterContext, _capabilityId: CapabilityId): Promise<number | boolean | string> {
    return Promise.reject(new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', RS7_UNSUPPORTED_MESSAGE))
  }

  write(_context: AdapterContext, _capabilityId: CapabilityId, _value: number | boolean): Promise<void> {
    return Promise.reject(new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', RS7_UNSUPPORTED_MESSAGE))
  }
}

/** ATK 烈空 Z1（经 ATK Mouse 8K Dongle 接收器）：仅识别与能力声明，真实标量读写未验证。 */
export class AtkCompxAdapter implements DeviceAdapter {
  readonly adapterId = 'atk.compx.mouse-8k-dongle'
  readonly protocolFamily = 'atk.compx-hid'
  readonly virtualOnly = false
  readonly modelIds: readonly string[] = ['atk.mouse-liekong-z1']

  match(input: AdapterMatchInput): AdapterMatchResult {
    if (input.modelId === 'atk.mouse-liekong-z1') {
      return matched(100, '型号匹配 atk.mouse-liekong-z1')
    }
    if (
      input.source === 'real' &&
      input.vendorId === 0x373b &&
      input.productId === 0x101b &&
      (input.product ?? '').toLowerCase().includes('atk mouse 8k dongle')
    ) {
      return matched(90, '真实 USB 身份匹配 ATK Mouse 8K Dongle（VID 0x373b / PID 0x101b / 产品名）')
    }
    return notMatched('未匹配 ATK 烈空 Z1 目录型号或 ATK Mouse 8K Dongle USB 身份')
  }

  capabilities(context: AdapterContext): CapabilityBinding[] {
    return matchingCatalogModel(context, this.modelIds)?.capabilities ?? []
  }

  functions(context: AdapterContext): FunctionSupport[] {
    return matchingCatalogModel(context, this.modelIds)?.functions ?? []
  }

  read(_context: AdapterContext, _capabilityId: CapabilityId): Promise<number | boolean | string> {
    return Promise.reject(new AdapterRuntimeError('DEVICE_NOT_VERIFIED', COMPX_UNVERIFIED_MESSAGE))
  }

  write(_context: AdapterContext, _capabilityId: CapabilityId, _value: number | boolean): Promise<void> {
    return Promise.reject(new AdapterRuntimeError('DEVICE_NOT_VERIFIED', COMPX_UNVERIFIED_MESSAGE))
  }
}

/** Generic HID 标准设备：仅识别/只读，不假设厂商私有协议；未登记真实键盘/鼠标回退到此适配器。 */
export class GenericHidAdapter implements DeviceAdapter {
  readonly adapterId = 'generic.hid'
  readonly protocolFamily = 'generic.hid'
  readonly virtualOnly = false
  readonly modelIds: readonly string[] = ['generic.hid-keyboard', 'generic.hid-mouse']

  match(input: AdapterMatchInput): AdapterMatchResult {
    if (input.source !== 'real') {
      return notMatched('Generic HID 仅匹配真实设备')
    }
    if (input.modelId !== null && this.modelIds.includes(input.modelId)) {
      return matched(80, `通用 HID 型号匹配 ${input.modelId}`)
    }
    if (input.modelId === null) {
      const kind = detectHidKind(input)
      if (kind === 'keyboard' || kind === 'mouse') {
        return matched(10, `未登记真实 ${kind} 设备回退到 Generic HID`)
      }
      return notMatched('未登记真实设备且类型为 other，不回退 Generic HID')
    }
    return notMatched(`型号 ${input.modelId} 不属于 Generic HID 通用型号`)
  }

  capabilities(context: AdapterContext): CapabilityBinding[] {
    return matchingCatalogModel(context, this.modelIds)?.capabilities ?? []
  }

  functions(context: AdapterContext): FunctionSupport[] {
    return matchingCatalogModel(context, this.modelIds)?.functions ?? []
  }

  read(_context: AdapterContext, _capabilityId: CapabilityId): Promise<number | boolean | string> {
    return Promise.reject(new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', GENERIC_HID_UNSUPPORTED_MESSAGE))
  }

  write(_context: AdapterContext, _capabilityId: CapabilityId, _value: number | boolean): Promise<void> {
    return Promise.reject(new AdapterRuntimeError('UNSUPPORTED_CAPABILITY', GENERIC_HID_UNSUPPORTED_MESSAGE))
  }
}

/** QMK Raw HID：虚拟 QMK 设备读写走 virtual IO；真实参考型号仅声明能力，不开放标量读写。 */
export class QmkAdapter implements DeviceAdapter {
  readonly adapterId = 'qmk.raw-hid'
  readonly protocolFamily = 'qmk.raw-hid'
  readonly virtualOnly = false
  readonly modelIds: readonly string[] = ['qmk.generic-keyboard', 'virtual.qmk-65']

  match(input: AdapterMatchInput): AdapterMatchResult {
    if (input.source === 'virtual') {
      const profileFamily = input.virtualProfile?.protocolFamily
      if (profileFamily === this.protocolFamily || input.protocolFamily === this.protocolFamily) {
        return matched(100, '虚拟设备协议族匹配 QMK Raw HID')
      }
      return notMatched('虚拟设备不属于 QMK Raw HID 协议族')
    }
    if (input.modelId === 'qmk.generic-keyboard') {
      return matched(90, '真实参考型号匹配 qmk.generic-keyboard')
    }
    return notMatched('未匹配 QMK 参考型号或虚拟协议族')
  }

  capabilities(context: AdapterContext): CapabilityBinding[] {
    if (context.source === 'virtual') {
      return matchingVirtualProfile(context, this.protocolFamily)?.capabilities ?? []
    }
    return matchingCatalogModel(context, this.modelIds)?.capabilities ?? []
  }

  functions(context: AdapterContext): FunctionSupport[] {
    if (context.source === 'virtual') {
      return matchingVirtualProfile(context, this.protocolFamily)?.functions ?? []
    }
    return matchingCatalogModel(context, this.modelIds)?.functions ?? []
  }

  read(context: AdapterContext, capabilityId: CapabilityId): Promise<number | boolean | string> {
    if (context.source === 'virtual' && context.virtual) {
      return context.virtual.read(context.deviceKey, capabilityId)
    }
    return Promise.reject(new AdapterRuntimeError('DEVICE_NOT_VERIFIED', QMK_REAL_UNVERIFIED_MESSAGE))
  }

  write(context: AdapterContext, capabilityId: CapabilityId, value: number | boolean): Promise<void> {
    if (context.source === 'virtual' && context.virtual) {
      return context.virtual.write(context.deviceKey, capabilityId, value)
    }
    return Promise.reject(new AdapterRuntimeError('DEVICE_NOT_VERIFIED', QMK_REAL_UNVERIFIED_MESSAGE))
  }
}

/** VIA Raw HID：虚拟 VIA 设备读写走 virtual IO；真实参考型号仅声明能力，不开放标量读写。 */
export class ViaAdapter implements DeviceAdapter {
  readonly adapterId = 'via.raw-hid'
  readonly protocolFamily = 'via.raw-hid'
  readonly virtualOnly = false
  readonly modelIds: readonly string[] = ['via.generic-keyboard', 'virtual.via-65']

  match(input: AdapterMatchInput): AdapterMatchResult {
    if (input.source === 'virtual') {
      const profileFamily = input.virtualProfile?.protocolFamily
      if (profileFamily === this.protocolFamily || input.protocolFamily === this.protocolFamily) {
        return matched(100, '虚拟设备协议族匹配 VIA Raw HID')
      }
      return notMatched('虚拟设备不属于 VIA Raw HID 协议族')
    }
    if (input.modelId === 'via.generic-keyboard') {
      return matched(90, '真实参考型号匹配 via.generic-keyboard')
    }
    return notMatched('未匹配 VIA 参考型号或虚拟协议族')
  }

  capabilities(context: AdapterContext): CapabilityBinding[] {
    if (context.source === 'virtual') {
      return matchingVirtualProfile(context, this.protocolFamily)?.capabilities ?? []
    }
    return matchingCatalogModel(context, this.modelIds)?.capabilities ?? []
  }

  functions(context: AdapterContext): FunctionSupport[] {
    if (context.source === 'virtual') {
      return matchingVirtualProfile(context, this.protocolFamily)?.functions ?? []
    }
    return matchingCatalogModel(context, this.modelIds)?.functions ?? []
  }

  read(context: AdapterContext, capabilityId: CapabilityId): Promise<number | boolean | string> {
    if (context.source === 'virtual' && context.virtual) {
      return context.virtual.read(context.deviceKey, capabilityId)
    }
    return Promise.reject(new AdapterRuntimeError('DEVICE_NOT_VERIFIED', VIA_REAL_UNVERIFIED_MESSAGE))
  }

  write(context: AdapterContext, capabilityId: CapabilityId, value: number | boolean): Promise<void> {
    if (context.source === 'virtual' && context.virtual) {
      return context.virtual.write(context.deviceKey, capabilityId, value)
    }
    return Promise.reject(new AdapterRuntimeError('DEVICE_NOT_VERIFIED', VIA_REAL_UNVERIFIED_MESSAGE))
  }
}

/** Virtual HID：仅服务虚拟设备（virtualOnly）；读写必须存在 context.virtual。 */
export class VirtualAdapter implements DeviceAdapter {
  readonly adapterId = 'virtual.hid'
  readonly protocolFamily = 'virtual.hid'
  readonly virtualOnly = true
  readonly modelIds: readonly string[] = ['virtual.magnetic-75', 'virtual.keyboard-wireless', 'virtual.mouse-gaming']

  match(input: AdapterMatchInput): AdapterMatchResult {
    if (input.source !== 'virtual') {
      return notMatched('Virtual HID 仅匹配虚拟设备（virtualOnly）')
    }
    const profileFamily = input.virtualProfile?.protocolFamily
    if (profileFamily === this.protocolFamily || input.protocolFamily === this.protocolFamily) {
      return matched(100, '虚拟设备协议族匹配 Virtual HID')
    }
    return notMatched('虚拟设备不属于 Virtual HID 协议族')
  }

  capabilities(context: AdapterContext): CapabilityBinding[] {
    return matchingVirtualProfile(context, this.protocolFamily)?.capabilities ?? []
  }

  functions(context: AdapterContext): FunctionSupport[] {
    return matchingVirtualProfile(context, this.protocolFamily)?.functions ?? []
  }

  read(context: AdapterContext, capabilityId: CapabilityId): Promise<number | boolean | string> {
    if (!context.virtual) {
      return Promise.reject(new AdapterRuntimeError('DEVICE_NOT_FOUND', VIRTUAL_IO_MISSING_MESSAGE))
    }
    return context.virtual.read(context.deviceKey, capabilityId)
  }

  write(context: AdapterContext, capabilityId: CapabilityId, value: number | boolean): Promise<void> {
    if (!context.virtual) {
      return Promise.reject(new AdapterRuntimeError('DEVICE_NOT_FOUND', VIRTUAL_IO_MISSING_MESSAGE))
    }
    return context.virtual.write(context.deviceKey, capabilityId, value)
  }
}

/** 默认适配器集合；顺序即 registry 的构造顺序（同分时先构造者优先）。 */
export function createDefaultAdapters(): DeviceAdapter[] {
  return [
    new AtkRs7Adapter(),
    new AtkCompxAdapter(),
    new GenericHidAdapter(),
    new QmkAdapter(),
    new ViaAdapter(),
    new VirtualAdapter(),
  ]
}
