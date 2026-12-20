/**
 * RS7 改键协议编解码（纯函数，不依赖 node-hid / Electron）。
 *
 * 依据（ATK HUB 3.2.35 bundle + 2026-12-20 真机只读实测）：
 * - 32B 报告：`raw[0]`=命令字节（VIA 风格），`baseOffset=1`；
 * - GET buffer `0x12 <off_hi> <off_lo> <len>`（offset 大端 u16，len≤28）→
 *   `12 <off_hi> <off_lo> <len> 14×[keyClass,keyId]`；每层 6×16=96 键=192B，4 层共 768B；
 * - GET keycode `0x04 <layer> <row> <col>` → `04 layer row col keyClass keyId`；
 * - SET keycode `0x05 <layer> <row> <col> <keyClass> <keyId>` → 设备回同命令 ACK；
 * - 层数 `0x11` → `11 <layerCount>`（RS7=4）；reset `0x06`（键盘矩阵恢复默认）；
 * - `0x1E get_default_buffer` 在 RS7 上回 `0xFF`（不支持），因此默认矩阵内置在 `rs7-keymap-defaults.ts`。
 * - 陷阱：buffer offset 为大端（HUB 的 `DataView.getUint16` 默认大端）；小端会返回全零。
 */
import { bytesToHex, normalizeRs7Report, Rs7ProtocolError, RS7_REPORT_SIZE } from './rs7-keyboard-protocol'
import { RS7_KEYMAP_GEOMETRY } from './rs7-keymap-defaults'

export { defaultKeymapKeys, RS7_KEYMAP_DEFAULT_LAYER0, RS7_KEYMAP_GEOMETRY } from './rs7-keymap-defaults'

export const RS7_KEYMAP = RS7_KEYMAP_GEOMETRY

export const RS7_KEYMAP_COMMAND = {
  GetKeycode: 0x04,
  SetKeycode: 0x05,
  ResetKeymap: 0x06,
  GetLayerCount: 0x11,
  GetBuffer: 0x12,
  SetBuffer: 0x13,
  GetDefaultBuffer: 0x1e,
} as const

/** 允许写入的 keyClass（researcher 键类表；阶段 1 UI 仅用 0 + 0x00/0x01/0x04..0xE7/0xA5..0xAE）。 */
export const RS7_ALLOWED_KEY_CLASSES: readonly number[] = [0, 64, 65, 66, 67, 82, 86, 87, 112, 113, 114, 116, 119, 120, 124, 126]

/** keyClass=0 为 QMK/HID 基本键码，最大 0xE7；其它 keyClass 允许 0..255。 */
export const RS7_MAX_GENERAL_KEY_ID = 0xe7

export interface Rs7KeyAction {
  keyClass: number
  keyId: number
}

export interface Rs7KeymapKey extends Rs7KeyAction {
  row: number
  col: number
}

export interface Rs7KeymapBufferResponse {
  offset: number
  length: number
  actions: Rs7KeyAction[]
}

export interface Rs7KeymapKeycodeResponse {
  layer: number
  row: number
  col: number
  action: Rs7KeyAction
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function invalid(message: string): never {
  throw new Rs7ProtocolError('KEYMAP_INVALID', message)
}

function assertLayer(layer: number): void {
  if (!isIntInRange(layer, 0, RS7_KEYMAP.layers - 1)) {
    invalid(`按键层必须是 0–${RS7_KEYMAP.layers - 1} 的整数，实际 ${String(layer)}`)
  }
}

function assertTarget(row: number, col: number): void {
  if (!isIntInRange(row, 0, RS7_KEYMAP.rows - 1) || !isIntInRange(col, 0, RS7_KEYMAP.cols - 1)) {
    invalid(`按键位置不合法（row 0–${RS7_KEYMAP.rows - 1}, col 0–${RS7_KEYMAP.cols - 1}），实际 (${String(row)}, ${String(col)})`)
  }
}

export function isValidKeyAction(action: unknown): action is Rs7KeyAction {
  if (action === null || typeof action !== 'object') return false
  const { keyClass, keyId } = action as { keyClass?: unknown; keyId?: unknown }
  if (!isIntInRange(keyClass, 0, 255) || !isIntInRange(keyId, 0, 255)) return false
  if (!RS7_ALLOWED_KEY_CLASSES.includes(keyClass)) return false
  if (keyClass === 0 && keyId > RS7_MAX_GENERAL_KEY_ID) return false
  return true
}

export function assertKeyAction(action: unknown): asserts action is Rs7KeyAction {
  if (!isValidKeyAction(action)) {
    invalid(`按键动作不合法（keyClass/keyId 超出允许范围）：${JSON.stringify(action)}`)
  }
}

export function keyActionEquals(a: Rs7KeyAction, b: Rs7KeyAction): boolean {
  return a.keyClass === b.keyClass && a.keyId === b.keyId
}

export function keymapCellIndex(row: number, col: number): number {
  return row * RS7_KEYMAP.cols + col
}

export function layerOffset(layer: number): number {
  return layer * RS7_KEYMAP.layerBytes
}

/** 每层读取分块：6×28B + 24B = 192B（96 键）；末块 24B 已真机确认设备接受。 */
export function layerChunkPlan(layer: number): { offset: number; length: number }[] {
  assertLayer(layer)
  const base = layerOffset(layer)
  const plan: { offset: number; length: number }[] = []
  for (let i = 0; i < 6; i += 1) plan.push({ offset: base + i * RS7_KEYMAP.chunkBytes, length: RS7_KEYMAP.chunkBytes })
  plan.push({ offset: base + 6 * RS7_KEYMAP.chunkBytes, length: RS7_KEYMAP.layerBytes - 6 * RS7_KEYMAP.chunkBytes })
  return plan
}

function makeReport(): Uint8Array {
  return new Uint8Array(RS7_REPORT_SIZE)
}

/** GET keycode：04 <layer> <row> <col>。 */
export function buildGetKeycodeReport(layer: number, row: number, col: number): Uint8Array {
  assertLayer(layer)
  assertTarget(row, col)
  const report = makeReport()
  report[0] = RS7_KEYMAP_COMMAND.GetKeycode
  report[1] = layer
  report[2] = row
  report[3] = col
  return report
}

/** SET keycode：05 <layer> <row> <col> <keyClass> <keyId>。 */
export function buildSetKeycodeReport(layer: number, row: number, col: number, action: Rs7KeyAction): Uint8Array {
  assertLayer(layer)
  assertTarget(row, col)
  assertKeyAction(action)
  const report = makeReport()
  report[0] = RS7_KEYMAP_COMMAND.SetKeycode
  report[1] = layer
  report[2] = row
  report[3] = col
  report[4] = action.keyClass
  report[5] = action.keyId
  return report
}

/** GET buffer：12 <off_hi> <off_lo> <len>（offset 大端；len 为偶数 2..28；offset+len ≤ 768）。 */
export function buildGetKeymapBufferReport(offset: number, length: number, command: number = RS7_KEYMAP_COMMAND.GetBuffer): Uint8Array {
  if (!isIntInRange(offset, 0, RS7_KEYMAP.layerBytes * RS7_KEYMAP.layers - 2) || offset % 2 !== 0) {
    invalid(`buffer 偏移必须是 0–767 的偶整数，实际 ${String(offset)}`)
  }
  if (!isIntInRange(length, 2, RS7_KEYMAP.chunkBytes) || length % 2 !== 0) {
    invalid(`buffer 长度必须是 2–${RS7_KEYMAP.chunkBytes} 的偶整数，实际 ${String(length)}`)
  }
  if (offset + length > RS7_KEYMAP.layerBytes * RS7_KEYMAP.layers) {
    invalid(`buffer 读取越界：offset=${offset} length=${length}`)
  }
  const report = makeReport()
  report[0] = command
  report[1] = (offset >> 8) & 0xff
  report[2] = offset & 0xff
  report[3] = length
  return report
}

/** SET buffer（0x13）：阶段 1 不使用，仅保留与测试（批量写入未经真机 E4 验证）。 */
export function buildSetKeymapBufferReport(offset: number, actions: Rs7KeyAction[]): Uint8Array {
  if (!isIntInRange(offset, 0, RS7_KEYMAP.layerBytes * RS7_KEYMAP.layers - 2) || offset % 2 !== 0) {
    invalid(`buffer 偏移必须是 0–767 的偶整数，实际 ${String(offset)}`)
  }
  const length = actions.length * 2
  if (!isIntInRange(length, 2, RS7_KEYMAP.chunkBytes)) invalid(`buffer 写入长度必须是 2–${RS7_KEYMAP.chunkBytes}，实际 ${Number(length)}`)
  if (offset + length > RS7_KEYMAP.layerBytes * RS7_KEYMAP.layers) invalid(`buffer 写入越界：offset=${offset} length=${length}`)
  actions.forEach((action) => assertKeyAction(action))
  const report = makeReport()
  report[0] = RS7_KEYMAP_COMMAND.SetBuffer
  report[1] = (offset >> 8) & 0xff
  report[2] = offset & 0xff
  report[3] = length
  actions.forEach((action, index) => {
    report[4 + index * 2] = action.keyClass
    report[5 + index * 2] = action.keyId
  })
  return report
}

/** 读取层数：11 00... */
export function buildGetLayerCountReport(): Uint8Array {
  const report = makeReport()
  report[0] = RS7_KEYMAP_COMMAND.GetLayerCount
  return report
}

/** 重置键盘矩阵（0x06）；本服务仅按层写默认/基线，不直接依赖整机 reset（保留供后续验证）。 */
export function buildResetKeymapReport(): Uint8Array {
  const report = makeReport()
  report[0] = RS7_KEYMAP_COMMAND.ResetKeymap
  return report
}

/** GET default buffer（0x1E）：RS7 返回 0xFF（不支持），仅用于诊断/测试。 */
export function buildGetDefaultKeymapBufferReport(offset: number, length: number): Uint8Array {
  return buildGetKeymapBufferReport(offset, length, RS7_KEYMAP_COMMAND.GetDefaultBuffer)
}

function parseKeyActionAt(report: Uint8Array, offset: number): Rs7KeyAction {
  return { keyClass: report[offset] ?? 0, keyId: report[offset + 1] ?? 0 }
}

/** 解析 keycode 响应：04 <layer> <row> <col> <keyClass> <keyId>。 */
export function parseKeycodeResponse(raw: Uint8Array): Rs7KeymapKeycodeResponse {
  const report = normalizeRs7Report(raw)
  if (report[0] !== RS7_KEYMAP_COMMAND.GetKeycode) {
    throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `非按键查询响应: ${bytesToHex(report.slice(0, 4))}`)
  }
  const layer = report[1] ?? 0
  const row = report[2] ?? 0
  const col = report[3] ?? 0
  if (!isIntInRange(layer, 0, RS7_KEYMAP.layers - 1) || !isIntInRange(row, 0, RS7_KEYMAP.rows - 1) || !isIntInRange(col, 0, RS7_KEYMAP.cols - 1)) {
    throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `按键查询响应坐标非法: ${bytesToHex(report.slice(0, 6))}`)
  }
  return { layer, row, col, action: parseKeyActionAt(report, 4) }
}

/** 解析 buffer 响应：12 <off_hi> <off_lo> <len> <len bytes data>。 */
export function parseBufferResponse(raw: Uint8Array, command: number = RS7_KEYMAP_COMMAND.GetBuffer): Rs7KeymapBufferResponse {
  const report = normalizeRs7Report(raw)
  if (report[0] !== command) {
    throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `非 buffer 响应: ${bytesToHex(report.slice(0, 4))}`)
  }
  const offset = ((report[1] ?? 0) << 8) | (report[2] ?? 0)
  const length = report[3] ?? 0
  if (!isIntInRange(offset, 0, RS7_KEYMAP.layerBytes * RS7_KEYMAP.layers - 2) || offset % 2 !== 0) {
    throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `buffer 响应偏移非法: ${offset}`)
  }
  if (!isIntInRange(length, 2, RS7_KEYMAP.chunkBytes) || length % 2 !== 0) {
    throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `buffer 响应长度非法: ${length}`)
  }
  if (offset + length > RS7_KEYMAP.layerBytes * RS7_KEYMAP.layers) {
    throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `buffer 响应越界: offset=${offset} length=${length}`)
  }
  const actions: Rs7KeyAction[] = []
  for (let i = 0; i < length / 2; i += 1) actions.push(parseKeyActionAt(report, 4 + i * 2))
  return { offset, length, actions }
}

/** 解析层数响应：11 <layerCount>。 */
export function parseLayerCountResponse(raw: Uint8Array): number {
  const report = normalizeRs7Report(raw)
  if (report[0] !== RS7_KEYMAP_COMMAND.GetLayerCount) {
    throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `非层数响应: ${bytesToHex(report.slice(0, 3))}`)
  }
  const count = report[1] ?? 0
  if (!isIntInRange(count, 1, 8)) throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `层数非法: ${Number(count)}`)
  return count
}

/** 解析写入 ACK：响应的命令字节必须与请求一致（05/06/13/1E）。 */
export function parseAckResponse(raw: Uint8Array, command: number): Uint8Array {
  const report = normalizeRs7Report(raw)
  if (report[0] !== command) {
    throw new Rs7ProtocolError('KEYMAP_UNEXPECTED_COMMAND', `非期望的 ACK 响应: ${bytesToHex(report.slice(0, 4))}`)
  }
  return report
}

export type Rs7KeymapResponseKind = 'keycode' | 'buffer' | 'layer-count' | 'ack' | 'default-buffer' | 'other'

/** 仅按响应首字节分类（配合匹配函数使用；噪声报告归 other）。 */
export function classifyKeymapResponse(raw: Uint8Array): Rs7KeymapResponseKind {
  let report: Uint8Array
  try {
    report = normalizeRs7Report(raw)
  } catch {
    return 'other'
  }
  switch (report[0]) {
    case RS7_KEYMAP_COMMAND.GetKeycode:
      return 'keycode'
    case RS7_KEYMAP_COMMAND.GetBuffer:
      return 'buffer'
    case RS7_KEYMAP_COMMAND.GetLayerCount:
      return 'layer-count'
    case RS7_KEYMAP_COMMAND.SetKeycode:
    case RS7_KEYMAP_COMMAND.ResetKeymap:
    case RS7_KEYMAP_COMMAND.SetBuffer:
      return 'ack'
    case RS7_KEYMAP_COMMAND.GetDefaultBuffer:
      return 'default-buffer'
    default:
      return 'other'
  }
}

/** 把一层 7 个分块的 actions 合并为 96 项（row-major），并校验键数。 */
export function mergeLayerChunks(layer: number, responses: Rs7KeymapBufferResponse[]): Rs7KeyAction[] {
  assertLayer(layer)
  const plan = layerChunkPlan(layer)
  if (responses.length !== plan.length) {
    invalid(`层 ${layer} 分块数量应为 ${plan.length}，实际 ${responses.length}`)
  }
  const actions: Rs7KeyAction[] = []
  responses.forEach((response, index) => {
    const expected = plan[index]
    if (!expected) return
    if (response.offset !== expected.offset) {
      invalid(`分块 ${index} 偏移不匹配：期望 ${expected.offset}，实际 ${response.offset}`)
    }
    if (response.length !== expected.length) {
      invalid(`分块 ${index} 长度不匹配：期望 ${expected.length}，实际 ${response.length}`)
    }
    actions.push(...response.actions)
  })
  if (actions.length !== RS7_KEYMAP.keysPerLayer) {
    invalid(`层 ${layer} 键数应为 ${RS7_KEYMAP.keysPerLayer}，实际 ${actions.length}`)
  }
  return actions
}

/** actions → 带坐标的键列表（row-major，96 项）。 */
export function actionsToKeymapKeys(actions: Rs7KeyAction[]): Rs7KeymapKey[] {
  const keys: Rs7KeymapKey[] = []
  for (let row = 0; row < RS7_KEYMAP.rows; row += 1) {
    for (let col = 0; col < RS7_KEYMAP.cols; col += 1) {
      const action = actions[keymapCellIndex(row, col)] ?? { keyClass: 0, keyId: 0 }
      keys.push({ row, col, keyClass: action.keyClass, keyId: action.keyId })
    }
  }
  return keys
}

/** 键列表 → actions（按 keymapCellIndex 放置；缺项补 (0,0)）。 */
export function keymapKeysToActions(keys: Rs7KeymapKey[]): Rs7KeyAction[] {
  const actions: Rs7KeyAction[] = Array.from({ length: RS7_KEYMAP.keysPerLayer }, () => ({ keyClass: 0, keyId: 0 }))
  keys.forEach((key) => {
    const index = keymapCellIndex(key.row, key.col)
    actions[index] = { keyClass: key.keyClass, keyId: key.keyId }
  })
  return actions
}

/** 比较两层 actions（96 项），返回不一致的 cell 索引。 */
export function diffKeyActions(expected: Rs7KeyAction[], actual: Rs7KeyAction[]): number[] {
  const diffs: number[] = []
  for (let index = 0; index < RS7_KEYMAP.keysPerLayer; index += 1) {
    const a = expected[index] ?? { keyClass: 0, keyId: 0 }
    const b = actual[index] ?? { keyClass: 0, keyId: 0 }
    if (!keyActionEquals(a, b)) diffs.push(index)
  }
  return diffs
}

export function keyActionAt(keys: Rs7KeymapKey[], row: number, col: number): Rs7KeymapKey | undefined {
  return keys.find((key) => key.row === row && key.col === col)
}
