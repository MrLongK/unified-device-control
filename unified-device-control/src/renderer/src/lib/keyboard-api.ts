import { createMockKeyboardApi } from './keyboard-mock'

/** 键位动作：keyClass + keyId 两字节（一般键 keyClass=0，keyId 为键码）。 */
export interface KeyAction {
  keyClass: number
  keyId: number
}

export interface KeyPos {
  row: number
  col: number
}

export interface KeyboardKeymapKey extends KeyPos, KeyAction {}

export interface KeyboardKeymapState {
  deviceKey: string
  modelId?: string
  layer: number
  layerCount: number
  rows: number
  cols: number
  keys: KeyboardKeymapKey[]
  /** 内置层 0 出厂默认矩阵（任意层均返回，用于物理键名与透传显示）。 */
  defaults: KeyboardKeymapKey[]
  /** 层 1–3：首次读取时保存的本层基线（用于本层“已修改”标记与恢复默认）。 */
  baseline?: KeyboardKeymapKey[]
  defaultSource?: string
  readAt?: string
}

export interface KeymapChangeInput {
  deviceKey: string
  layer: number
  operation: 'set' | 'swap' | 'disable' | 'reset-key' | 'reset-all'
  target?: KeyPos
  target2?: KeyPos
  action?: KeyAction
}

export interface KeymapChangeResult {
  deviceKey?: string
  layer?: number
  operation?: string
  ok: boolean
  status?: string
  code?: string
  message?: string
  restored?: boolean
  before?: unknown
  readback?: unknown
  readAt?: string
  /** apply 结果附带最新按键配置列表。 */
  sets?: KeymapSetsState
}

export interface KeymapSetSummary {
  id: string
  name: string
  layer?: number
  keyCount?: number
  updatedAt?: string
}

export interface KeymapSetsState {
  deviceKey?: string
  modelId?: string
  sets: KeymapSetSummary[]
  activeSetId?: string | null
}

export interface KeymapSetActionResult {
  ok?: boolean
  status?: string
  code?: string
  message?: string
  set?: KeymapSetSummary
  sets?: KeymapSetsState
}

export interface NumberRange {
  min: number
  max: number
  step: number
  unit?: string
}

export interface MagneticDeadband {
  top: number
  bottom: number
}

export interface MagneticRanges {
  travel: NumberRange
  rt: NumberRange
  deadband?: NumberRange
}

export type MagneticFeatures = Record<string, boolean | undefined>

export interface KeyboardMagneticKey extends KeyPos {
  /** 触发点 mm（2 位小数）。 */
  point: number
  pressRt: number
  releaseRt: number
  rtOn: boolean
}

/** 只读高级槽位（SOCD 等；后端 readKeyboardMagnetic.advancedSlots 提供）。 */
export interface MagneticAdvancedSlot {
  index: number
  mode?: number
  modeName?: string
  key1?: KeyPos | null
  key2?: KeyPos | null
  point?: number
  rt?: boolean
  withGlobal?: boolean
  layer?: number
}

export interface MagneticBaseline {
  keys: KeyboardMagneticKey[]
  deadband: MagneticDeadband
}

export interface KeyboardMagneticState {
  deviceKey?: string
  modelId?: string
  rows: number
  cols: number
  /** 96 格全矩阵（row-major，含空位）；mm 保留 2 位小数。 */
  keys: KeyboardMagneticKey[]
  /** 内置层 0 默认键位（用于键名/物理键位映射）。 */
  defaults?: KeyboardKeymapKey[]
  ranges: MagneticRanges
  deadband?: MagneticDeadband | null
  features?: MagneticFeatures | null
  /** 首次读取保存的磁轴基线快照（用于“恢复基线”）。 */
  baseline?: MagneticBaseline
  /** 已配置的高级槽位（只读展示 SOCD；字段以后端最终契约为准）。 */
  advancedSlots?: MagneticAdvancedSlot[]
  readAt?: string
}

export interface MagneticChangeInput {
  deviceKey: string
  operation: 'travel-all' | 'travel-key' | 'rt-all' | 'rt-key' | 'deadband' | 'reset-all' | 'reset-key'
  target?: KeyPos
  travel?: number
  rt?: { on: boolean; press: number; release: number }
  deadband?: MagneticDeadband
}

export interface KeyboardKeymapApi {
  readKeyboardKeymap: (deviceKey: string, layer?: number) => Promise<KeyboardKeymapState>
  changeKeyboardKeymap: (input: KeymapChangeInput) => Promise<KeymapChangeResult>
  listKeyboardKeymapSets: (deviceKey: string) => Promise<KeymapSetsState>
  saveKeyboardKeymapSet: (input: { deviceKey: string; name: string; layer?: number }) => Promise<KeymapSetActionResult>
  applyKeyboardKeymapSet: (input: { deviceKey: string; setId: string }) => Promise<KeymapChangeResult>
  renameKeyboardKeymapSet: (input: { deviceKey: string; setId: string; name: string }) => Promise<KeymapSetActionResult>
  deleteKeyboardKeymapSet: (input: { deviceKey: string; setId: string }) => Promise<KeymapSetActionResult>
}

export interface KeyboardMagneticApi {
  readKeyboardMagnetic: (deviceKey: string) => Promise<KeyboardMagneticState>
  changeKeyboardMagnetic: (input: MagneticChangeInput) => Promise<KeymapChangeResult>
}

export interface KeyboardFeatureSupport {
  deviceKey?: string
  modelId?: string | null
  layers?: number
  keymapRead?: boolean
  keymapWrite?: boolean
  magneticRead?: boolean
  magneticWrite?: boolean
  /** 兼容旧草案字段（后端短暂返回旧形状时使用）。 */
  keymap?: boolean
  magnetic?: boolean
  keymapWritable?: boolean
  magneticWritable?: boolean
  verified?: boolean
}

export type KeyboardSupportApi = (deviceKey: string) => Promise<KeyboardFeatureSupport>

export interface DetectedKeyboardApi {
  keymap: KeyboardKeymapApi | null
  magnetic: KeyboardMagneticApi | null
  /** 设备支持探测（决定是否显示改键/磁轴区块；非 RS7 不显示）。 */
  support: KeyboardSupportApi | null
  /** 仅用于 UI 布局验证的示例数据（localStorage 显式开启且真实接口不可用时）。 */
  mock: boolean
}

const KEYMAP_METHODS: (keyof KeyboardKeymapApi)[] = [
  'readKeyboardKeymap',
  'changeKeyboardKeymap',
  'listKeyboardKeymapSets',
  'saveKeyboardKeymapSet',
  'applyKeyboardKeymapSet',
  'renameKeyboardKeymapSet',
  'deleteKeyboardKeymapSet',
]

const MAGNETIC_METHODS: (keyof KeyboardMagneticApi)[] = ['readKeyboardMagnetic', 'changeKeyboardMagnetic']

function pickMethods<T extends object>(source: unknown, methods: (keyof T)[]): T | null {
  if (!source || typeof source !== 'object') return null
  const record = source as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const method of methods) {
    const name = String(method)
    const fn = record[name]
    if (typeof fn !== 'function') return null
    result[name] = (fn as (...args: unknown[]) => unknown).bind(source)
  }
  return result as T
}

/**
 * 特性检测接入改键/磁轴后端：方法齐全才显示对应界面；
 * 后端尚未落地时界面整体隐藏（不显示假开关、不伪造数据）。
 * `kmhub.review.keyboard-mock=1` 仅用于后端未就绪时的布局/弹层 CDP 验证（界面显式标「示例数据」）。
 */
export function resolveKeyboardApi(source: unknown): DetectedKeyboardApi {
  // 显式示例数据开关（仅用于后端未就绪或写入未批准时的 UI 布局/流程 CDP 验证；界面标「示例数据」，不触碰真机）。
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem('kmhub.review.keyboard-mock') === '1') {
      const mock = createMockKeyboardApi()
      return { keymap: mock.keymap, magnetic: mock.magnetic, support: null, mock: true }
    }
  } catch {
    /* 无 localStorage 环境（测试/SSR）走真实/无后端分支 */
  }
  const keymap = pickMethods<KeyboardKeymapApi>(source, KEYMAP_METHODS)
  const magnetic = pickMethods<KeyboardMagneticApi>(source, MAGNETIC_METHODS)
  const supportHolder = pickMethods<{ getKeyboardFeatureSupport: KeyboardSupportApi }>(source, ['getKeyboardFeatureSupport'])
  const support = supportHolder ? supportHolder.getKeyboardFeatureSupport : null
  if (keymap || magnetic || support) return { keymap, magnetic, support, mock: false }
  return { keymap: null, magnetic: null, support: null, mock: false }
}
