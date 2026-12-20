import type {
  KeyboardKeymapApi,
  KeyboardKeymapState,
  KeyboardMagneticApi,
  KeyboardMagneticKey,
  KeyboardMagneticState,
  KeymapChangeInput,
  KeymapChangeResult,
  KeymapSetActionResult,
  KeymapSetSummary,
  KeymapSetsState,
  KeyAction,
  MagneticChangeInput,
  MagneticDeadband,
  MagneticAdvancedSlot,
} from './keyboard-api'
import { posKey } from './keyboard-view'

/**
 * 仅用于 UI 布局/写入流程 CDP 验证的示例数据（localStorage 显式开关 kmhub.review.keyboard-mock=1 时启用）。
 * 界面显式标注「示例数据」；不触碰真机，不得把这里的结果当作真机验证。
 * 数据形状镜像后端契约（96 格矩阵、defaults=层0内置、baseline 仅层1-3、SOCD 槽与联动值）。
 */

const ROWS = 6
const COLS = 16
const LAYER_COUNT = 4

interface MockSlot {
  row: number
  col: number
  action: KeyAction
}

const general = (keyId: number): KeyAction => ({ keyClass: 0, keyId })
const fnKey: KeyAction = { keyClass: 82, keyId: 33 }
const transparent: KeyAction = { keyClass: 0, keyId: 1 }
const disabled: KeyAction = { keyClass: 0, keyId: 0 }

/** 75% 示意布局（示例数据；真实排布以设备默认矩阵为准：6×16 + 16 空位）。 */
const MOCK_LAYER0: MockSlot[] = (() => {
  const slots: MockSlot[] = []
  const add = (row: number, col: number, keyId: number): void => {
    slots.push({ row, col, action: general(keyId) })
  }
  add(0, 0, 41)
  for (let i = 0; i < 12; i += 1) add(0, 1 + i, 58 + i)
  add(0, 13, 70)
  add(0, 14, 76)
  add(1, 0, 53)
  for (let i = 0; i < 10; i += 1) add(1, 1 + i, 30 + i)
  add(1, 11, 45)
  add(1, 12, 46)
  add(1, 13, 42)
  add(1, 14, 74)
  add(1, 15, 77)
  add(2, 0, 43)
  const qwerty = [20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49]
  qwerty.forEach((keyId, index) => add(2, 1 + index, keyId))
  add(2, 14, 75)
  add(2, 15, 78)
  add(3, 0, 57)
  const homeRow = [4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52]
  homeRow.forEach((keyId, index) => add(3, 1 + index, keyId))
  add(3, 12, 40)
  add(4, 0, 225)
  const bottomRow = [29, 27, 6, 25, 5, 17, 16, 54, 55, 56]
  bottomRow.forEach((keyId, index) => add(4, 1 + index, keyId))
  add(4, 11, 229)
  add(4, 12, 82)
  add(5, 0, 224)
  add(5, 1, 227)
  add(5, 2, 226)
  add(5, 3, 44)
  add(5, 4, 230)
  slots.push({ row: 5, col: 5, action: fnKey })
  add(5, 6, 228)
  add(5, 7, 80)
  add(5, 8, 81)
  add(5, 9, 79)
  return slots
})()

const SOCD_POSITIONS: [number, number][] = [
  [3, 1], // A
  [3, 3], // D
  [4, 0], // LShift
  [4, 1], // Z
  [2, 1], // Q
  [2, 3], // E
]
const SOCD_MANAGED = new Set(SOCD_POSITIONS.map(([row, col]) => row + ',' + col))

const MOCK_SOCD_SLOTS: MagneticAdvancedSlot[] = [
  { index: 0, mode: 5, modeName: 'SOCD_BALANCE', key1: { row: 3, col: 3 }, key2: { row: 3, col: 1 }, point: 0.3, rt: true, withGlobal: false, layer: 0 },
  { index: 1, mode: 2, modeName: 'SOCD', key1: { row: 4, col: 0 }, key2: { row: 4, col: 1 }, point: 1.5, rt: false, withGlobal: false, layer: 0 },
  { index: 2, mode: 2, modeName: 'SOCD', key1: { row: 2, col: 1 }, key2: { row: 2, col: 3 }, point: 1.5, rt: false, withGlobal: false, layer: 0 },
]

const MOCK_DEADBAND: MagneticDeadband = { top: 0.16, bottom: 0.16 }

interface MockMagneticValue {
  point: number
  pressRt: number
  releaseRt: number
  rtOn: boolean
}

function cloneAction(action: KeyAction): KeyAction {
  return { keyClass: action.keyClass, keyId: action.keyId }
}

function actionEq(first: KeyAction, second: KeyAction): boolean {
  return first.keyClass === second.keyClass && first.keyId === second.keyId
}

class MockKeyboard implements KeyboardKeymapApi, KeyboardMagneticApi {
  private layerCurrent: KeyAction[][] = []
  private layerDefaults: KeyAction[][] = []
  private layerBaseline: KeyAction[][] = []
  private sets: KeymapSetSummary[] = []
  private setKeys = new Map<string, KeyAction[]>()
  private activeSetId: string | null = null
  private setSeq = 1
  private magnetic = new Map<string, MockMagneticValue>()
  private magneticBaseline = new Map<string, MockMagneticValue>()
  private deadband: MagneticDeadband = { ...MOCK_DEADBAND }
  private deadbandBaseline: MagneticDeadband = { ...MOCK_DEADBAND }

  constructor() {
    for (let layer = 0; layer < LAYER_COUNT; layer += 1) {
      const defaults: KeyAction[] = []
      const current: KeyAction[] = []
      for (const slot of MOCK_LAYER0) {
        if (layer === 0) {
          defaults.push(cloneAction(slot.action))
          current.push(cloneAction(slot.action))
        } else {
          const base = actionEq(slot.action, fnKey) ? cloneAction(fnKey) : cloneAction(transparent)
          defaults.push(cloneAction(base))
          current.push(cloneAction(base))
        }
      }
      if (layer === 1) {
        const caps = this.indexOf(3, 0)
        if (caps >= 0) current[caps] = general(41)
      }
      if (layer === 2) {
        const map: [number, number, number][] = [
          [2, 1, 82],
          [3, 1, 80],
          [3, 2, 81],
          [3, 3, 79],
        ]
        for (const [row, col, keyId] of map) {
          const index = this.indexOf(row, col)
          if (index >= 0) current[index] = general(keyId)
        }
      }
      this.layerDefaults.push(defaults)
      this.layerCurrent.push(current)
      this.layerBaseline.push(current.map(cloneAction))
    }
    const now = new Date().toISOString()
    this.sets.push({ id: 'set-1', name: '日常', layer: 0, keyCount: MOCK_LAYER0.length, updatedAt: now })
    this.setKeys.set('set-1', (this.layerCurrent[0] ?? []).map(cloneAction))
    this.activeSetId = 'set-1'

    // 磁轴示例值镜像真机读数：默认 1.50/0.50；A/D=0.30（SOCD 槽）；Q/E/LShift/Z RT 关；LCtrl=0.80/0.80。
    for (const slot of MOCK_LAYER0) {
      const key = posKey(slot)
      this.magnetic.set(key, { point: 1.5, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
      this.magneticBaseline.set(key, { point: 1.5, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
    }
    const setValue = (row: number, col: number, patch: Partial<MockMagneticValue>): void => {
      const key = row + ',' + col
      const base = this.magnetic.get(key)
      if (base) this.magnetic.set(key, { ...base, ...patch })
      const baseSnapshot = this.magneticBaseline.get(key)
      if (baseSnapshot) this.magneticBaseline.set(key, { ...baseSnapshot, ...patch })
    }
    setValue(3, 1, { point: 0.3 })
    setValue(3, 3, { point: 0.3 })
    setValue(2, 1, { rtOn: false })
    setValue(2, 3, { rtOn: false })
    setValue(4, 0, { rtOn: false })
    setValue(4, 1, { rtOn: false })
    setValue(5, 0, { point: 0.8, pressRt: 0.8, releaseRt: 0.8 })
  }

  private indexOf(row: number, col: number): number {
    return MOCK_LAYER0.findIndex((slot) => slot.row === row && slot.col === col)
  }

  /** 96 格全矩阵（row-major；空位为 NO）。 */
  private fullKeysForLayer(source: KeyAction[]): { row: number; col: number; keyClass: number; keyId: number }[] {
    const keys: { row: number; col: number; keyClass: number; keyId: number }[] = []
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        const index = this.indexOf(row, col)
        const action = index >= 0 ? source[index] ?? disabled : disabled
        keys.push({ row, col, keyClass: action.keyClass, keyId: action.keyId })
      }
    }
    return keys
  }

  private toKeymap(layer: number, deviceKey: string): KeyboardKeymapState {
    const baselineSource = layer === 0 ? this.layerDefaults[0] ?? [] : this.layerBaseline[layer] ?? []
    return {
      deviceKey,
      modelId: 'atk.aero-rs7-rgb',
      layer,
      layerCount: LAYER_COUNT,
      rows: ROWS,
      cols: COLS,
      keys: this.fullKeysForLayer(this.layerCurrent[layer] ?? []),
      defaults: this.fullKeysForLayer(this.layerDefaults[0] ?? []),
      ...(layer > 0 ? { baseline: this.fullKeysForLayer(baselineSource) } : {}),
      defaultSource: 'builtin',
      readAt: new Date().toISOString(),
    }
  }

  private resetSource(layer: number): KeyAction[] {
    return layer === 0 ? this.layerDefaults[0] ?? [] : this.layerBaseline[layer] ?? []
  }

  private async flush(): Promise<void> {
    await Promise.resolve()
  }

  readKeyboardKeymap = async (deviceKey: string, layer = 0): Promise<KeyboardKeymapState> => {
    await this.flush()
    const safeLayer = Math.min(LAYER_COUNT - 1, Math.max(0, layer))
    return this.toKeymap(safeLayer, deviceKey)
  }

  changeKeyboardKeymap = async (input: KeymapChangeInput): Promise<KeymapChangeResult> => {
    await this.flush()
    const now = new Date().toISOString()
    const base = { deviceKey: input.deviceKey, layer: input.layer, operation: input.operation, readAt: now }
    const current = this.layerCurrent[input.layer]
    if (!current) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键层必须是 0–3 的整数' }
    const indexOfTarget = input.target ? this.indexOf(input.target.row, input.target.col) : -1
    const indexOfTarget2 = input.target2 ? this.indexOf(input.target2.row, input.target2.col) : -1
    if (input.operation === 'set') {
      if (indexOfTarget < 0 || !input.action) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键位置不合法（row 0–5, col 0–15）' }
      current[indexOfTarget] = cloneAction(input.action)
    } else if (input.operation === 'swap') {
      if (indexOfTarget < 0 || indexOfTarget2 < 0) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键位置不合法（row 0–5, col 0–15）' }
      const a = current[indexOfTarget] ?? disabled
      const b = current[indexOfTarget2] ?? disabled
      current[indexOfTarget] = cloneAction(b)
      current[indexOfTarget2] = cloneAction(a)
    } else if (input.operation === 'disable') {
      if (indexOfTarget < 0) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键位置不合法（row 0–5, col 0–15）' }
      current[indexOfTarget] = cloneAction(disabled)
    } else if (input.operation === 'reset-key') {
      if (indexOfTarget < 0) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键位置不合法（row 0–5, col 0–15）' }
      current[indexOfTarget] = cloneAction(this.resetSource(input.layer)[indexOfTarget] ?? disabled)
    } else if (input.operation === 'reset-all') {
      this.layerCurrent[input.layer] = this.resetSource(input.layer).map(cloneAction)
    } else {
      return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '不支持的改键操作' }
    }
    return { ...base, ok: true, status: 'verified', message: '已应用到设备', readAt: new Date().toISOString() }
  }

  listKeyboardKeymapSets = async (deviceKey: string): Promise<KeymapSetsState> => {
    await this.flush()
    return {
      deviceKey,
      modelId: 'atk.aero-rs7-rgb',
      sets: this.sets.map((item) => ({ ...item })),
      activeSetId: this.activeSetId,
    }
  }

  saveKeyboardKeymapSet = async (input: { deviceKey: string; name: string; layer?: number }): Promise<KeymapSetActionResult> => {
    await this.flush()
    const name = input.name.trim()
    if (!name) return { ok: false, code: 'SET_NAME_INVALID', message: '按键配置名称不能为空' }
    if (this.sets.length >= 20) return { ok: false, code: 'SET_LIMIT', message: '按键配置数量已达上限（20 套）' }
    if (this.sets.some((item) => item.name === name)) return { ok: false, code: 'SET_NAME_DUPLICATE', message: '已存在同名按键配置' }
    const layer = Math.min(LAYER_COUNT - 1, Math.max(0, input.layer ?? 0))
    const set: KeymapSetSummary = {
      id: 'set-' + String(this.setSeq + 1),
      name,
      layer,
      keyCount: MOCK_LAYER0.length,
      updatedAt: new Date().toISOString(),
    }
    this.setSeq += 1
    this.sets = [...this.sets, set]
    this.setKeys.set(set.id, (this.layerCurrent[layer] ?? []).map(cloneAction))
    return { ok: true, message: '已保存按键配置', set, sets: await this.listKeyboardKeymapSets(input.deviceKey) }
  }

  applyKeyboardKeymapSet = async (input: { deviceKey: string; setId: string }): Promise<KeymapChangeResult> => {
    await this.flush()
    const now = new Date().toISOString()
    const set = this.sets.find((item) => item.id === input.setId)
    const keys = this.setKeys.get(input.setId)
    if (!set || !keys) {
      return { ok: false, status: 'rejected', code: 'SET_NOT_FOUND', message: '按键配置不存在', sets: await this.listKeyboardKeymapSets(input.deviceKey) }
    }
    const layer = set.layer ?? 0
    this.layerCurrent[layer] = keys.map(cloneAction)
    this.activeSetId = set.id
    return {
      deviceKey: input.deviceKey,
      layer,
      operation: 'apply-set',
      ok: true,
      status: 'verified',
      message: '已应用按键配置「' + set.name + '」并回读一致',
      readAt: now,
      sets: await this.listKeyboardKeymapSets(input.deviceKey),
    }
  }

  renameKeyboardKeymapSet = async (input: { deviceKey: string; setId: string; name: string }): Promise<KeymapSetActionResult> => {
    await this.flush()
    const name = input.name.trim()
    if (!name) return { ok: false, code: 'SET_NAME_INVALID', message: '按键配置名称不能为空' }
    if (this.sets.some((item) => item.id !== input.setId && item.name === name)) return { ok: false, code: 'SET_NAME_DUPLICATE', message: '已存在同名按键配置' }
    const set = this.sets.find((item) => item.id === input.setId)
    if (!set) return { ok: false, code: 'SET_NOT_FOUND', message: '按键配置不存在' }
    this.sets = this.sets.map((item) => (item.id === input.setId ? { ...item, name, updatedAt: new Date().toISOString() } : item))
    return { ok: true, message: '已重命名按键配置', set: { ...set, name }, sets: await this.listKeyboardKeymapSets(input.deviceKey) }
  }

  deleteKeyboardKeymapSet = async (input: { deviceKey: string; setId: string }): Promise<KeymapSetActionResult> => {
    await this.flush()
    const set = this.sets.find((item) => item.id === input.setId)
    if (!set) return { ok: false, code: 'SET_NOT_FOUND', message: '按键配置不存在' }
    this.sets = this.sets.filter((item) => item.id !== input.setId)
    this.setKeys.delete(input.setId)
    if (this.activeSetId === input.setId) this.activeSetId = null
    return { ok: true, message: '已删除按键配置', sets: await this.listKeyboardKeymapSets(input.deviceKey) }
  }

  private magneticKeysForState(): KeyboardMagneticKey[] {
    const keys: KeyboardMagneticKey[] = []
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        const value = this.magnetic.get(row + ',' + col)
        if (value) keys.push({ row, col, ...value })
        else keys.push({ row, col, point: 0, pressRt: 0, releaseRt: 0, rtOn: false })
      }
    }
    return keys
  }

  readKeyboardMagnetic = async (deviceKey: string): Promise<KeyboardMagneticState> => {
    await this.flush()
    const baselineKeys = this.magneticKeysForState().map((key) => {
      const base = this.magneticBaseline.get(posKey(key))
      return base ? { row: key.row, col: key.col, ...base } : { row: key.row, col: key.col, point: 0, pressRt: 0, releaseRt: 0, rtOn: false }
    })
    return {
      deviceKey,
      modelId: 'atk.aero-rs7-rgb',
      rows: ROWS,
      cols: COLS,
      keys: this.magneticKeysForState(),
      defaults: this.fullKeysForLayer(this.layerDefaults[0] ?? []),
      ranges: {
        travel: { min: 0.1, max: 3.4, step: 0.02, unit: 'mm' },
        rt: { min: 0.02, max: 3.4, step: 0.02, unit: 'mm' },
        deadband: { min: 0.02, max: 0.5, step: 0.02, unit: 'mm' },
      },
      deadband: { ...this.deadband },
      features: { travel: true, rt: true, deadband: true },
      baseline: { keys: baselineKeys, deadband: { ...this.deadbandBaseline } },
      advancedSlots: MOCK_SOCD_SLOTS.map((slot) => ({ ...slot })),
      readAt: new Date().toISOString(),
    }
  }

  changeKeyboardMagnetic = async (input: MagneticChangeInput): Promise<KeymapChangeResult> => {
    await this.flush()
    const now = new Date().toISOString()
    const base = { deviceKey: input.deviceKey, operation: input.operation, readAt: now }
    const targetPos = input.target ? posKey(input.target) : null
    if (input.operation === 'travel-all') {
      const travel = input.travel ?? 1.5
      for (const [key, value] of this.magnetic) {
        if (!SOCD_MANAGED.has(key)) value.point = travel
      }
    } else if (input.operation === 'travel-key') {
      const value = targetPos ? this.magnetic.get(targetPos) : undefined
      if (!value) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键位置不合法（row 0–5, col 0–15）' }
      value.point = input.travel ?? value.point
    } else if (input.operation === 'rt-all') {
      const rt = input.rt ?? { on: false, press: 0.5, release: 0.5 }
      for (const [key, value] of this.magnetic) {
        if (SOCD_MANAGED.has(key)) continue
        value.rtOn = rt.on
        value.pressRt = rt.press
        value.releaseRt = rt.release
      }
    } else if (input.operation === 'rt-key') {
      const value = targetPos ? this.magnetic.get(targetPos) : undefined
      if (!value) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键位置不合法（row 0–5, col 0–15）' }
      const rt = input.rt ?? { on: false, press: 0.5, release: 0.5 }
      value.rtOn = rt.on
      value.pressRt = rt.press
      value.releaseRt = rt.release
    } else if (input.operation === 'deadband') {
      if (!input.deadband) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '缺少死区取值' }
      this.deadband = { ...input.deadband }
    } else if (input.operation === 'reset-all') {
      for (const key of this.magnetic.keys()) {
        const baselineValue = this.magneticBaseline.get(key)
        if (baselineValue) this.magnetic.set(key, { ...baselineValue })
      }
      this.deadband = { ...this.deadbandBaseline }
    } else if (input.operation === 'reset-key') {
      const baselineValue = targetPos ? this.magneticBaseline.get(targetPos) : undefined
      if (!targetPos || !baselineValue) return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键位置不合法（row 0–5, col 0–15）' }
      this.magnetic.set(targetPos, { ...baselineValue })
    } else {
      return { ...base, ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '不支持的磁轴操作' }
    }
    return { ...base, ok: true, status: 'verified', message: '已应用到设备', readAt: new Date().toISOString() }
  }
}

export function createMockKeyboardApi(): { keymap: KeyboardKeymapApi; magnetic: KeyboardMagneticApi } {
  const api = new MockKeyboard()
  return { keymap: api, magnetic: api }
}
