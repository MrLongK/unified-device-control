import type { Translate } from '../i18n/core'
import type { KeyAction, KeyPos } from './keyboard-api'
import { isNoneAction, isRealAction, isTransparentAction, keycapLabel, sameAction } from './keymap-labels'
import { posKey } from './keyboard-view'

export type KeymapTone = 'normal' | 'modified' | 'disabled' | 'inherited' | 'special'

export interface KeymapCell {
  pos: KeyPos
  key: string
  label: string
  /** 次行小字：已修改/已禁用时显示默认键名（当前功能在主行，默认在次行）。 */
  sub?: string
  tone: KeymapTone
  modified: boolean
  kind: 'key' | 'special' | 'disabled' | 'inherited' | 'empty'
  /** 当前层原始动作（缺失为 null）。 */
  current: KeyAction | null
  /** 当前层默认动作（缺失/未知为 null）。 */
  defaultAction: KeyAction | null
  /** 第 0 层默认动作。 */
  baseAction: KeyAction | null
  isDefault: boolean
  canReset: boolean
  defaultLabel: string
}

const EMPTY_ACTION: KeyAction = { keyClass: 0, keyId: 0 }

export function posFromKey(key: string): KeyPos {
  const parts = key.split(',')
  const row = Number(parts[0] ?? 0)
  const col = Number(parts[1] ?? 0)
  return { row: Number.isFinite(row) ? row : 0, col: Number.isFinite(col) ? col : 0 }
}

/** 物理键位集合：优先第 0 层默认键，其次当前层/默认层中真实存在的键。 */
export function resolveKeymapSlots(
  current: Map<string, KeyAction>,
  defaults: Map<string, KeyAction>,
  base: Map<string, KeyAction>,
): KeyPos[] {
  const slots = new Map<string, KeyPos>()
  const add = (map: Map<string, KeyAction>, predicate: (action: KeyAction) => boolean): void => {
    for (const [key, action] of map) {
      if (predicate(action)) slots.set(key, posFromKey(key))
    }
  }
  add(base, isRealAction)
  add(current, isRealAction)
  if (slots.size === 0) add(defaults, isRealAction)
  return [...slots.values()].sort((first, second) => first.row - second.row || first.col - second.col)
}

export interface BuildKeymapCellsInput {
  t: Translate
  /** 当前层（0 为基准层）。 */
  layer: number
  current: Map<string, KeyAction>
  defaults: Map<string, KeyAction>
  base: Map<string, KeyAction>
  slots: KeyPos[]
}

/**
 * 构造改键布局的键格：
 * - 当前键与默认键比较：不同且真实 → 已修改（圆点）；默认键未知（后端未提供该层默认）时不标修改。
 * - (0,1) 透传 → 继承默认：显示第 0 层默认键名（弱化样式）。
 * - (0,0) 且默认键真实 → 已禁用；否则 → 未设置。
 * - 特殊键（keyClass≠0，如 Fn/灯光/高级键）单独弱化显示。
 */
export function buildKeymapCells({ t, layer, current, defaults, base, slots }: BuildKeymapCellsInput): KeymapCell[] {
  const defaultsKnown = defaults.size > 0
  const cells: KeymapCell[] = []
  for (const pos of slots) {
    const key = posKey(pos)
    const rawCur = current.get(key) ?? null
    const rawDef = defaults.get(key) ?? null
    const rawBase = base.get(key) ?? null
    const cur: KeyAction = rawCur ?? rawDef ?? EMPTY_ACTION
    const def: KeyAction = rawDef ?? EMPTY_ACTION
    const baseDef = rawBase && isRealAction(rawBase) ? rawBase : null
    const defaultLabel = rawDef ? keycapLabel(t, rawDef) : t('keymap.unknownDefault')
    const isDefault = sameAction(cur, def)
    const inherited = isTransparentAction(cur) || (rawCur === null && layer > 0 && !defaultsKnown)
    if (isRealAction(cur) && !inherited) {
      const special = cur.keyClass !== 0
      const modified = defaultsKnown && (!isRealAction(def) || !sameAction(cur, def))
      const tone: KeymapTone = special ? 'special' : modified ? 'modified' : 'normal'
      cells.push({
        pos,
        key,
        label: keycapLabel(t, cur),
        ...(modified && rawDef ? { sub: defaultLabel } : {}),
        tone,
        modified,
        kind: special ? 'special' : 'key',
        current: rawCur,
        defaultAction: rawDef,
        baseAction: rawBase,
        isDefault,
        canReset: modified,
        defaultLabel,
      })
    } else if (inherited) {
      const label = baseDef ? keycapLabel(t, baseDef) : keycapLabel(t, cur)
      cells.push({
        pos,
        key,
        label,
        tone: 'inherited',
        modified: false,
        kind: 'inherited',
        current: rawCur,
        defaultAction: rawDef,
        baseAction: rawBase,
        isDefault,
        canReset: false,
        defaultLabel,
      })
    } else {
      const disabled = defaultsKnown && isRealAction(def)
      const modified = defaultsKnown ? !isNoneAction(defaults.get(key)) && !isDefault : false
      cells.push({
        pos,
        key,
        label: disabled ? t('keymap.disabledKey') : t('keymap.emptyKey'),
        ...(disabled && modified ? { sub: defaultLabel } : {}),
        tone: 'disabled',
        modified,
        kind: disabled ? 'disabled' : 'empty',
        current: rawCur,
        defaultAction: rawDef,
        baseAction: rawBase,
        isDefault,
        canReset: defaultsKnown ? !isDefault : rawCur !== null,
        defaultLabel,
      })
    }
  }
  return cells
}
