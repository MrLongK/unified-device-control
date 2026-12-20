import type { KeyAction, KeyPos, MagneticDeadband, MagneticFeatures, NumberRange } from './keyboard-api'

export function posKey(pos: KeyPos): string {
  return pos.row + ',' + pos.col
}

export function samePos(first: KeyPos | null | undefined, second: KeyPos | null | undefined): boolean {
  return !!first && !!second && first.row === second.row && first.col === second.col
}

/** 把带 row/col 的键位列表转成 Map（以 posKey 为键）。 */
export function toPosMap<T extends KeyPos>(items: T[] | null | undefined): Map<string, T> {
  const map = new Map<string, T>()
  for (const item of items ?? []) map.set(posKey(item), item)
  return map
}

/** 键位动作列表 → Map（只保留 keyClass/keyId，避免 Map 值类型不协变）。 */
export function toActionMap(items: (KeyPos & { keyClass: number; keyId: number })[] | null | undefined): Map<string, KeyAction> {
  const map = new Map<string, KeyAction>()
  for (const item of items ?? []) map.set(posKey(item), { keyClass: item.keyClass, keyId: item.keyId })
  return map
}

/** 从步进取小数位数（0.1 → 1，0.01 → 2，1 → 0）。 */
export function decimalsForStep(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2
  if (step >= 1) return 0
  const text = String(step)
  const dot = text.indexOf('.')
  return dot >= 0 ? Math.min(3, text.length - dot - 1) : 0
}

/** 按步进取整，避免滑块浮点误差。 */
export function roundToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value
  const decimals = decimalsForStep(step)
  const factor = Math.pow(10, decimals)
  return Math.round((Math.round(value / step) * step) * factor) / factor
}

export function normalizeRange(range: NumberRange | null | undefined, fallback: NumberRange): NumberRange {
  if (!range) return fallback
  const { min, max, step } = range
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || max <= min || step <= 0) return fallback
  return { min, max, step, ...(range.unit ? { unit: range.unit } : {}) }
}

export function clampNumber(value: number, range: NumberRange): number {
  if (!Number.isFinite(value)) return range.min
  return Math.min(range.max, Math.max(range.min, value))
}

/** 触发点等毫米值：按步进格式化（不带单位）。 */
export function formatMm(value: number, step: number): string {
  return value.toFixed(decimalsForStep(step))
}

export interface NumberSummary {
  uniform: boolean
  value: number
  count: number
}

/** 汇总一组数值：全部相同 → uniform + 该值；否则取众数（无众数取首项）并标 non-uniform。 */
export function summarizeNumbers(values: number[]): NumberSummary {
  if (values.length === 0) return { uniform: true, value: 0, count: 0 }
  const counts = new Map<number, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  let mode = values[0] ?? 0
  let modeCount = 0
  for (const [value, count] of counts) {
    if (count > modeCount) {
      mode = value
      modeCount = count
    }
  }
  return { uniform: counts.size <= 1, value: mode, count: values.length }
}

export function average(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/** 磁轴功能开关：features 缺省时核心项按可用处理；显式 false 才隐藏。 */
export function featureEnabled(features: MagneticFeatures | null | undefined, names: string[], fallback: boolean): boolean {
  if (!features) return fallback
  const known = names.filter((name) => name in features)
  if (known.length === 0) return fallback
  return known.some((name) => features[name] === true)
}

export type DeadbandState = MagneticDeadband | null

export function deadbandSupported(features: MagneticFeatures | null | undefined, deadband: DeadbandState | undefined): boolean {
  if (!deadband) return false
  return featureEnabled(features, ['deadband', 'deadbandTop', 'deadbandBottom'], true)
}

/** 判断某个动作是否应视为“未设置/禁用/透传”等占位（由调用方配合默认键判断）。 */
export function isPlaceholderActionKey(action: KeyAction): boolean {
  return action.keyClass === 0 && (action.keyId === 0 || action.keyId === 1)
}

export const RS7_ROWS = 6
export const RS7_COLS = 16
