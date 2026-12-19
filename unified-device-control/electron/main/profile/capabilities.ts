import type { CapabilityId } from '../../shared/contracts'
import { MODEL_RULES } from '../identity/rules'

/** 已通过真实设备验证、可写入配置档案的能力（按型号；未验证能力不进入档案）。 */
export interface VerifiedCapabilityDef {
  id: CapabilityId
  label: string
  kind: 'numeric' | 'boolean'
  options?: number[]
  unit: 'dpi' | 'hz' | 'mm' | 'level' | 'none'
}

export const VERIFIED_CAPABILITIES: Record<string, VerifiedCapabilityDef[]> = {
  'atk.aero-rs7-rgb': [
    // 四档均经真机 E4 验证（1000/2000：2026-12-19 本产品；4000/8000：2026-12-19 补充验证，见证据 §7.2.1）
    { id: 'keyboard.polling_rate', label: '回报率', kind: 'numeric', options: [1000, 2000, 4000, 8000], unit: 'hz' },
  ],
}

export interface ProfileDeviceDef {
  deviceKey: string
  modelId: string
  displayName: string
  brand: string
  kind: 'mouse' | 'keyboard'
  capabilities: VerifiedCapabilityDef[]
}

function hex4(value: number): string {
  return value.toString(16).padStart(4, '0')
}

function slug(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)
  return normalized.length > 0 ? normalized : 'unknown'
}

/** 已登记且具备已验证能力的型号设备（离线时也用于档案展示，deviceKey 与 HID 发现规则一致）。 */
export function profileDeviceDefs(): ProfileDeviceDef[] {
  const defs: ProfileDeviceDef[] = []
  for (const rule of MODEL_RULES) {
    const capabilities = VERIFIED_CAPABILITIES[rule.modelId]
    if (!capabilities || capabilities.length === 0) continue
    if (rule.kind !== 'mouse' && rule.kind !== 'keyboard') continue
    const productName = rule.productIncludes?.[0] ?? rule.displayName
    const productId = rule.productIds[0]
    if (productId === undefined) continue
    defs.push({
      deviceKey: `hid:${hex4(rule.vendorId)}:${hex4(productId)}:${slug(productName)}`,
      modelId: rule.modelId,
      displayName: rule.displayName,
      brand: rule.brand,
      kind: rule.kind,
      capabilities,
    })
  }
  return defs
}

export function findProfileDevice(deviceKey: string): ProfileDeviceDef | undefined {
  return profileDeviceDefs().find((def) => def.deviceKey === deviceKey)
}

export function findProfileDeviceByModel(modelId: string): ProfileDeviceDef | undefined {
  return profileDeviceDefs().find((def) => def.modelId === modelId)
}

export function validateCapabilityValue(def: VerifiedCapabilityDef, value: number | boolean): boolean {
  if (def.kind === 'boolean') return typeof value === 'boolean'
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  return (def.options ?? []).includes(value)
}
