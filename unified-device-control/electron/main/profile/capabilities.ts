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

/**
 * 标量能力（ProfileService 档案值）：仅登记已通过真机 E4 的**数值/布尔档位型**能力。
 * 矩阵/设备级能力（改键、磁轴 travel/RT/deadband 等）不进入本表——它们由下方 KEYBOARD_CAPABILITY_SPECS +
 * CAPABILITY_VERIFICATION（以及 keymapController 的 E4 门禁）管理，不写入标量档案/自动切换。
 * 新增本表条目前置条件：真机 E4（写入→回读→恢复）通过 + 证据记录到 docs/KEYBOARD-CONTROL.md。
 */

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

/**
 * ---------------------------------------------------------------------------
 * 统一键盘能力注册表（task-12 / docs/KEYBOARD-CONTROL.md）
 * ---------------------------------------------------------------------------
 * 两层注册，职责分开：
 *  1) 本文件的 VERIFIED_CAPABILITIES = **ProfileService 标量能力**（数值/布尔枚举，进入配置档案与自动切换）。
 *     目前 RS7 只有 keyboard.polling_rate（回报率）。矩阵型/设备级能力（改键、磁轴）不进入本表。
 *  2) KEYBOARD_CAPABILITY_SPECS / CAPABILITY_VERIFICATION = **键盘能力语义与验证等级的唯一登记处**：
 *     记录每个 capability id 的语义形态、当前是否开放读/写、真机验证等级；UI 门控（keymapController
 *     的 featureSupport）与文档/测试以此为准。任何能力只有真机 E4（写入→回读→恢复/持久化验证）通过后
 *     才可把 write 置 true、verification 升为 'verified'，并记录证据到 docs/KEYBOARD-CONTROL.md。
 *
 * 约定：
 *  - id 必须与 electron/shared/contracts.ts 的 capabilityIdSchema 对齐；未列入 schema 的 id（inSchema=false）
 *    仅作能力模型登记，不能在 IPC 能力通道传输（需要开放时由维护者同步 contract）。
 *  - 未验证能力保持只读或暂不开放（write=false）；不把 Mock/静态推断/单次读取当成已验证写入。
 */

/** 真机验证等级：verified=写入/回读/恢复已通过；read-only=仅只读验证；researched=源码/只读探测有证据、未 E4；unverified=未研究。 */
export type CapabilityVerification = 'verified' | 'read-only' | 'researched' | 'unverified'

/** 能力形态：scalar=单值档位（可进标量档案）；matrix=整层按键矩阵；feature=设备级/单键级数值或开关；mapping=多键映射。 */
export type CapabilityShape = 'scalar' | 'matrix' | 'feature' | 'mapping'

export interface KeyboardCapabilitySpec {
  /** capability id（与 capabilityIdSchema 对齐，或已登记待入 schema） */
  id: string
  label: string
  shape: CapabilityShape
  /** 当前是否开放读取（IPC/服务路径已实现且有真机只读证据） */
  read: boolean
  /** 当前是否开放写入（仅 verified 才可为 true） */
  write: boolean
  /** 是否已列入 contracts.capabilityIdSchema */
  inSchema: boolean
  /** 语义/范围/单位/实现位置（短说明；详细协议见 docs/KEYBOARD-CONTROL.md） */
  note: string
}

/** 键盘能力语义目录（跨型号通用；型号级验证等级见 CAPABILITY_VERIFICATION）。 */
export const KEYBOARD_CAPABILITY_SPECS: readonly KeyboardCapabilitySpec[] = [
  {
    id: 'keyboard.polling_rate',
    label: '回报率',
    shape: 'scalar',
    read: true,
    write: true,
    inSchema: true,
    note: '1000/2000/4000/8000 Hz；RS7 四档 E4 通过；ProfileService 标量档案；GET 02 96 22 → raw[3]=code',
  },
  {
    id: 'keyboard.keymap',
    label: '改键',
    shape: 'matrix',
    read: true,
    write: true,
    inSchema: true,
    note: 'RS7 4 层 × 6×16 键 × 2B（keyClass,keyId）；只读 GET(0x04/0x12) 真机复核；app 层 E4 通过（2026-12-20：F12→F11(0x44) 回读→reset-key(F12=0x45)→save/applyKeymapSet 回读→整层 diff=0，且 F11/F12 恢复）；0x1e 默认层不支持→内置默认；层 1–3 首次读取基线',
  },
  {
    id: 'keyboard.actuation',
    label: '触发行程',
    shape: 'feature',
    read: true,
    write: true,
    inSchema: true,
    note: 'travel：raw×0.01 mm（150=1.50mm）；范围 0.10–3.40mm、步进 0.02；GET 02 96 0d（缓冲，键序号+2B BE）/ 02 96 03（单键）；app 层 E4 通过（2026-12-20：F12 1.50→2.00→1.50，回读 verified，全量 diff=0）',
  },
  {
    id: 'keyboard.rapid_trigger',
    label: '快速触发',
    shape: 'feature',
    read: true,
    write: true,
    inSchema: true,
    note: 'RT：每键 on + release/press（raw×0.01 mm；50/50=0.50mm）；GET 02 96 0e（5B/键）/ 02 96 07（单键）；app 层 E4 通过（2026-12-20：F12 0.50/0.50→0.60/0.60→0.50/0.50，回读 verified，全量 diff=0）',
  },
  {
    id: 'keyboard.deadband',
    label: '死区',
    shape: 'feature',
    read: true,
    write: true,
    inSchema: true,
    note: 'deadband top/bottom（全局）：raw 16/16（0.16mm）；GET 02 96 0b；范围 0.02–0.50、步进 0.02；app 层 E4 通过（0.16/0.16→0.20/0.20→0.16/0.16，回读 verified）；经磁轴 API（readMagnetic/changeMagnetic deadband）暴露，已列入 capabilityIdSchema',
  },
  {
    id: 'keyboard.dks',
    label: 'DKS',
    shape: 'feature',
    read: false,
    write: false,
    inSchema: true,
    note: 'schema 已预留 id；RS7 协议（0x02 96 0f 全 0、DKS 类存在但策略未研究）未验证，不开放',
  },
  {
    id: 'keyboard.socd',
    label: 'SOCD',
    shape: 'feature',
    read: false,
    write: false,
    inSchema: true,
    note: 'schema 已预留 id；协议无证据、未实现，不开放',
  },
  {
    id: 'keyboard.mt',
    label: 'Mod-Tap',
    shape: 'feature',
    read: false,
    write: false,
    inSchema: false,
    note: '未研究（ATK 键类/行为映射未确认），不开放',
  },
  {
    id: 'keyboard.tgl',
    label: 'Toggle',
    shape: 'feature',
    read: false,
    write: false,
    inSchema: false,
    note: '未研究，不开放',
  },
  {
    id: 'keyboard.rs',
    label: 'RS（类 RS 行为）',
    shape: 'feature',
    read: false,
    write: false,
    inSchema: false,
    note: '未研究（0x02 96 13 layer / 类 82 等仅观察），不开放',
  },
  {
    id: 'keyboard.oks',
    label: 'OKS',
    shape: 'feature',
    read: false,
    write: false,
    inSchema: false,
    note: '未研究，不开放',
  },
  {
    id: 'keyboard.aks',
    label: 'AKS',
    shape: 'feature',
    read: false,
    write: false,
    inSchema: false,
    note: '未研究，不开放',
  },
]

/** 型号级能力验证等级（唯一登记处；E4 通过后更新并同步文档/证据）。 */
export const CAPABILITY_VERIFICATION: Record<string, Readonly<Record<string, CapabilityVerification>>> = {
  'atk.aero-rs7-rgb': {
    'keyboard.polling_rate': 'verified',
    'keyboard.keymap': 'verified', // 2026-12-20 app 层 E4 通过（--keymap-e4 --confirm-write）：set/reset-key/save/apply/整层 diff=0；证据见 docs/KEYBOARD-CONTROL.md
    'keyboard.actuation': 'verified', // 2026-12-20 app 层磁轴 E4 通过（--magnetic-e4 --confirm-write）；证据见 docs/KEYBOARD-CONTROL.md
    'keyboard.rapid_trigger': 'verified',
    'keyboard.deadband': 'verified', // 全局 deadband E4 通过；未入 capabilityIdSchema（磁轴 API 暴露）
    'keyboard.dks': 'unverified',
    'keyboard.socd': 'unverified',
    'keyboard.mt': 'unverified',
    'keyboard.tgl': 'unverified',
    'keyboard.rs': 'unverified',
    'keyboard.oks': 'unverified',
    'keyboard.aks': 'unverified',
  },
}

/** 查询某型号某能力的验证等级；未知返回 'unverified'。 */
export function capabilityVerificationOf(modelId: string, capabilityId: string): CapabilityVerification {
  return CAPABILITY_VERIFICATION[modelId]?.[capabilityId] ?? 'unverified'
}

/** 查询键盘能力语义定义；未知返回 undefined。 */
export function keyboardCapabilitySpec(capabilityId: string): KeyboardCapabilitySpec | undefined {
  return KEYBOARD_CAPABILITY_SPECS.find((spec) => spec.id === capabilityId)
}

/** 能力是否已真机验证通过（可写）。 */
export function isCapabilityVerified(modelId: string, capabilityId: string): boolean {
  return capabilityVerificationOf(modelId, capabilityId) === 'verified'
}
