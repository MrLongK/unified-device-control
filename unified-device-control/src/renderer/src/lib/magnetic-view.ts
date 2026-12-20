import type { MessageKey } from '../i18n/core'
import type { KeyboardMagneticKey, MagneticAdvancedSlot, MagneticDeadband, KeyPos } from './keyboard-api'
import { posKey, summarizeNumbers, type NumberSummary } from './keyboard-view'

/** 判定槽位是否为 SOCD（modeName 含 SOCD 或 mode 2–5；RS/OKS/AKS 不在此列）。 */
export function isSocdSlot(slot: MagneticAdvancedSlot): boolean {
  const name = (slot.modeName ?? '').toUpperCase()
  if (name.includes('SOCD')) return true
  return slot.mode === 2 || slot.mode === 3 || slot.mode === 4 || slot.mode === 5
}

function normalizePos(value: unknown): KeyPos | null {
  if (!value || typeof value !== 'object') return null
  if (Array.isArray(value)) {
    const row = Number(value[0])
    const col = Number(value[1])
    return Number.isFinite(row) && Number.isFinite(col) ? { row, col } : null
  }
  const record = value as { row?: unknown; col?: unknown }
  const row = Number(record.row)
  const col = Number(record.col)
  return Number.isFinite(row) && Number.isFinite(col) ? { row, col } : null
}

/**
 * SOCD 模式 → 用户向短标签（来自 HUB 枚举映射；行为未逐一实测）：
 * 2=最后优先(Last)、3=优先键 1、4=优先键 2、5=平衡(Neutral)；RS/OKS/AKS 返回 null → 显示原名。
 */
export function socdModeLabelKey(mode: number | null | undefined, modeName: string | null | undefined): MessageKey | null {
  if (mode === 2) return 'magnetic.socdMode.last'
  if (mode === 3) return 'magnetic.socdMode.key1'
  if (mode === 4) return 'magnetic.socdMode.key2'
  if (mode === 5) return 'magnetic.socdMode.neutral'
  const name = (modeName ?? '').toUpperCase()
  if (name === 'SOCD') return 'magnetic.socdMode.last'
  if (name === 'SOCD_KEY1') return 'magnetic.socdMode.key1'
  if (name === 'SOCD_KEY2') return 'magnetic.socdMode.key2'
  if (name === 'SOCD_BALANCE') return 'magnetic.socdMode.neutral'
  return null
}

export interface SocdSlotView {
  index: number
  /** 原始枚举值（tooltip 用）。 */
  modeName: string
  mode: number | null
  key1: KeyPos | null
  key2: KeyPos | null
  point: number | null
  rt: boolean | null
  layer: number
}

/** 取已配置的 SOCD 槽（只读展示）；advancedSlots 缺省时返回空数组。 */
export function socdSlotViews(slots: MagneticAdvancedSlot[] | null | undefined): SocdSlotView[] {
  return (slots ?? [])
    .filter((slot) => isSocdSlot(slot))
    .map((slot) => ({
      index: slot.index,
      modeName: slot.modeName ?? 'SOCD',
      mode: typeof slot.mode === 'number' ? slot.mode : null,
      key1: normalizePos(slot.key1),
      key2: normalizePos(slot.key2),
      point: typeof slot.point === 'number' ? slot.point : null,
      rt: typeof slot.rt === 'boolean' ? slot.rt : null,
      layer: typeof slot.layer === 'number' ? slot.layer : 0,
    }))
    .sort((first, second) => first.index - second.index)
}

/** SOCD 管理键集合（key1/key2 的物理键位置）。 */
export function socdManagedPositions(slots: SocdSlotView[]): Set<string> {
  const managed = new Set<string>()
  for (const slot of slots) {
    if (slot.key1) managed.add(posKey(slot.key1))
    if (slot.key2) managed.add(posKey(slot.key2))
  }
  return managed
}

/** SOCD 槽的两键（按物理位置 row/col 升序：如 A + D、LShift + Z、Q + E）。 */
export function orderedSocdKeys(slot: SocdSlotView): KeyPos[] {
  return [slot.key1, slot.key2]
    .filter((key): key is KeyPos => key !== null)
    .sort((first, second) => first.row - second.row || first.col - second.col)
}

export interface MagneticGlobalSummary {
  /** 全局触发点（不含 SOCD 管理键）：全部相同/众数。 */
  travel: NumberSummary
  /** 非 SOCD 键中是否有任一开启 RT；部分开启标记。 */
  rtOn: boolean
  rtMixed: boolean
  press: NumberSummary
  release: NumberSummary
}

/**
 * 全局汇总：排除 SOCD 管理键（其 travel/RT 由 SOCD 槽联动，统一应用时会跳过）；
 * 若全部键都被 SOCD 管理则退回全部键统计。
 */
export function summarizeMagnetic(keys: KeyboardMagneticKey[], managed: Set<string>): MagneticGlobalSummary {
  const free = keys.filter((key) => !managed.has(posKey(key)))
  const base = free.length > 0 ? free : keys
  const travel = summarizeNumbers(base.map((key) => key.point))
  const onKeys = base.filter((key) => key.rtOn)
  const rtBase = onKeys.length > 0 ? onKeys : base
  return {
    travel,
    rtOn: onKeys.length > 0,
    rtMixed: onKeys.length > 0 && onKeys.length < base.length,
    press: summarizeNumbers(rtBase.map((key) => key.pressRt)),
    release: summarizeNumbers(rtBase.map((key) => key.releaseRt)),
  }
}

/** 物理键位（磁轴布局）：优先层 0 内置默认键位，其次磁轴 keys 中非空位。 */
export function magneticSlotPositions(defaults: { row: number; col: number; keyClass: number; keyId: number }[] | undefined, keys: KeyboardMagneticKey[]): KeyPos[] {
  const defaultsSlots: KeyPos[] = []
  for (const item of defaults ?? []) {
    if (item.keyClass !== 0 || item.keyId > 1) defaultsSlots.push({ row: item.row, col: item.col })
  }
  if (defaultsSlots.length > 0) return defaultsSlots.sort((first, second) => first.row - second.row || first.col - second.col)
  return keys
    .filter((key) => key.point > 0 || key.pressRt > 0 || key.releaseRt > 0 || key.rtOn)
    .map((key) => ({ row: key.row, col: key.col }))
    .sort((first, second) => first.row - second.row || first.col - second.col)
}

export function deadbandSummary(value: MagneticDeadband | null | undefined, fallbackRange: { min: number; max: number }): MagneticDeadband {
  return {
    top: clampDeadband(value?.top, fallbackRange),
    bottom: clampDeadband(value?.bottom, fallbackRange),
  }
}

function clampDeadband(value: number | undefined, range: { min: number; max: number }): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return range.min
  return Math.min(range.max, Math.max(range.min, value))
}
