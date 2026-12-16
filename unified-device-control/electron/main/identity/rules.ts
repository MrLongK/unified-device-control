import type { IdentityCandidate } from '../../shared/contracts'
import type { HidDeviceSummary } from '../../shared/contracts'

/**
 * 型号规则：仅凭本地只读枚举可得的证据（VID/PID/产品名/接口 usage）建立，
 * 不包含任何猜想的协议、固件或能力声明。rules 只是候选假设，不是支持声明。
 */
export interface ModelRule {
  modelId: string
  brand: string
  displayName: string
  kind: 'mouse' | 'keyboard' | 'other'
  confidence: IdentityCandidate['confidence']
  /** 必填：VID（数字） */
  vendorId: number
  /** 必填：候选 PID 列表 */
  productIds: number[]
  /** 产品名匹配（大小写不敏感、包含匹配）；空数组表示不限制产品名 */
  productIncludes?: string[]
  /** 接口 usagePage 约束（至少出现一个） */
  usagePages?: number[]
  /** 最小接口数（用于接收器/复合设备区分） */
  minInterfaces?: number
  /** 证据来源（可审计） */
  evidence: string[]
  /** 排除条件说明 / 待确认事项 */
  note?: string
}

export function toCandidate(rule: ModelRule): IdentityCandidate {
  return {
    modelId: rule.modelId,
    brand: rule.brand,
    displayName: rule.displayName,
    kind: rule.kind,
    confidence: rule.confidence,
    evidence: rule.evidence,
    ...(rule.note ? { note: rule.note } : {}),
  }
}

export function matchesRule(rule: ModelRule, device: HidDeviceSummary): boolean {
  if (rule.vendorId !== device.vendorId) return false
  if (!rule.productIds.includes(device.productId)) return false
  if (rule.productIncludes && rule.productIncludes.length > 0) {
    const product = (device.product ?? '').toLowerCase()
    const matched = rule.productIncludes.some((item) => product.includes(item.toLowerCase()))
    if (!matched) return false
  }
  if (rule.usagePages && rule.usagePages.length > 0) {
    const usagePages = new Set(device.interfaces.map((item) => item.usagePage ?? -1))
    if (!rule.usagePages.some((page) => usagePages.has(page))) return false
  }
  if (rule.minInterfaces !== undefined && device.interfaceCount < rule.minInterfaces) return false
  return true
}

/**
 * 本机 S0/S4 只读枚举得到的规则（2026-12-16）。
 * 同一 VID 0x373b 被多款设备共用，因此规则全部联合 PID + 产品名，避免仅凭 VID 判定。
 */
export const MODEL_RULES: ModelRule[] = [
  {
    modelId: 'atk.aero-rs7-rgb',
    brand: 'ATK',
    displayName: 'ATK RS7 RGB',
    kind: 'keyboard',
    confidence: 'medium',
    vendorId: 0x373b,
    productIds: [0x1044],
    productIncludes: ['atk rs7 rgb'],
    evidence: [
      '用户确认（2026-12-16）：键盘样机为 ATK RS7 RGB',
      '本地只读枚举（S0，2026-12-16）：VID 0x373b / PID 0x1044 / product "ATK RS7 RGB" / manufacturer "ATK GEAR"',
    ],
    note: '型号已由用户确认；磁轴能力与固件版本仍未经握手验证',
  },
  {
    modelId: 'atk.mouse-liekong-z1',
    brand: 'ATK',
    displayName: 'ATK 烈空 Z1（经 8K 无线接收器）',
    kind: 'mouse',
    confidence: 'low',
    vendorId: 0x373b,
    productIds: [0x101b],
    productIncludes: ['atk mouse 8k dongle'],
    minInterfaces: 4,
    evidence: [
      '用户确认（2026-12-16）：鼠标样机为 ATK 烈空 Z1',
      '本地只读枚举（S0，2026-12-16）：VID 0x373b / PID 0x101b / product "ATK Mouse 8K Dongle" / 10 个接口',
    ],
    note: '用户声明型号为烈空 Z1，连接方式为 2.4G（经 8K 无线接收器）；固件版本与协议证据未确认',
  },
  {
    modelId: 'atk.horizon',
    brand: 'ATK',
    displayName: 'ATK Horizon',
    kind: 'other',
    confidence: 'low',
    vendorId: 0x373b,
    productIds: [0x120c],
    productIncludes: ['atk horizon'],
    evidence: ['本地只读枚举（S0，2026-12-16）：VID 0x373b / PID 0x120c / product "ATK Horizon"'],
    note: '设备类别与能力未验证',
  },
]
