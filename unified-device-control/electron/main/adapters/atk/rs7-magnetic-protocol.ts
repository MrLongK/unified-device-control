/**
 * RS7 磁轴协议编解码（纯函数；task-11 第二阶段：travel / RT / deadband）。
 *
 * 依据（researcher/exec-platform 真机只读 + E4 单键验证；lead 定案）：
 * - 单位：RS7 专用 ×0.01mm（raw = round(mm×100)；150=1.50mm、50=0.50mm、16=0.16mm）；
 *   范围：travel 0.10–3.40 step 0.02；RT 0.02–3.40 step 0.02；deadband 0.02–0.50 step 0.02（范围未确认，按保守值，E4 0.20 已过）。
 * - GET（custom）：`02 96 0d 00 00 off_hi off_lo size` → 同头回显 + size×2B BE（每键 travel）；
 *   `02 96 0e 00 00 off_hi off_lo size` → size×5B：on(1)+release(2B BE)+press(2B BE)；
 *   `02 96 0b` → `02 96 0b top(2B BE) bottom(2B BE)`；offset/size 为**键序号**（0..95），非字节；
 *   travel chunk 12 键（24B）/ RT chunk 4 键（20B）；GET data 从 raw[8] 起。
 * - SET（单键；阶段 1 不用批量 0d/0e）：
 *   travel `03 96 03 row col apc_hi apc_lo`；
 *   RT `03 96 07 row col on rel_hi rel_lo press_hi press_lo`；
 *   deadband `03 96 0b top_hi top_lo bottom_hi bottom_lo`；
 *   设备先回显整条 TX 作 ACK，随后可能推送 `02 96 <sub> <新值>` 与 buffer 通知；写入是否成功以 GET 回读为准。
 */
import { bytesToHex, normalizeRs7Report, Rs7ProtocolError, RS7_REPORT_SIZE } from './rs7-keyboard-protocol'
import { RS7_KEYMAP_GEOMETRY } from './rs7-keymap-defaults'

export type Rs7MagneticRange = { min: number; max: number; step: number; unit: 'mm' }

export const RS7_MAGNETIC_RANGES: { travel: Rs7MagneticRange; rt: Rs7MagneticRange; deadband: Rs7MagneticRange } = {
  travel: { min: 0.1, max: 3.4, step: 0.02, unit: 'mm' },
  rt: { min: 0.02, max: 3.4, step: 0.02, unit: 'mm' },
  // 死区范围未在设备/静态中最终确认；按观测 0.16 与 E4 0.20 的保守范围 0.02–0.50 开放（文档注明）。
  deadband: { min: 0.02, max: 0.5, step: 0.02, unit: 'mm' },
}

export const RS7_MAGNETIC_COMMAND = {
  GetOneTravel: 0x03,
  GetOneRt: 0x07,
  GetDeadband: 0x0b,
  GetTravelBuffer: 0x0d,
  GetRtBuffer: 0x0e,
  SetOneTravel: 0x03,
  SetOneRt: 0x07,
  SetDeadband: 0x0b,
} as const

export const RS7_MAGNETIC_SUB = {
  customId: 0x96,
  oneTravel: 0x03,
  oneRt: 0x07,
  deadband: 0x0b,
  travelBuffer: 0x0d,
  rtBuffer: 0x0e,
} as const

/** RS7 磁轴专用换算：raw = mm×100；显示保留 2 位小数。 */
export function magneticMmToRaw(mm: number): number {
  return Math.round(mm * 100)
}

export function magneticRawToMm(raw: number): number {
  return Number((raw * 0.01).toFixed(2))
}

export interface Rs7MagneticKey {
  row: number
  col: number
  /** 触发点 mm（2 位小数）。 */
  point: number
  /** 按下 RT mm。 */
  pressRt: number
  /** 释放 RT mm。 */
  releaseRt: number
  rtOn: boolean
}

export interface Rs7MagneticDeadband {
  top: number
  bottom: number
}

export interface Rs7MagneticRt {
  on: boolean
  press: number
  release: number
}

export interface Rs7MagneticValues {
  /** 96 项（row-major）触发点 mm。 */
  travels: number[]
  /** 96 项 RT。 */
  rts: { on: boolean; press: number; release: number }[]
  deadband: Rs7MagneticDeadband
}

export interface Rs7TravelBufferResponse {
  offset: number
  size: number
  points: number[]
}

export interface Rs7RtBufferResponse {
  offset: number
  size: number
  rts: { on: boolean; release: number; press: number }[]
}

function invalid(message: string): never {
  throw new Rs7ProtocolError('MAGNETIC_INVALID', message)
}

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

export function magneticCellIndex(row: number, col: number): number {
  return row * RS7_KEYMAP_GEOMETRY.cols + col
}

export function magneticCellOfIndex(index: number): { row: number; col: number } {
  return { row: Math.floor(index / RS7_KEYMAP_GEOMETRY.cols), col: index % RS7_KEYMAP_GEOMETRY.cols }
}

export function assertMagneticTarget(row: number, col: number): void {
  if (!isInt(row, 0, RS7_KEYMAP_GEOMETRY.rows - 1) || !isInt(col, 0, RS7_KEYMAP_GEOMETRY.cols - 1)) {
    invalid(`按键位置不合法（row 0–${RS7_KEYMAP_GEOMETRY.rows - 1}, col 0–${RS7_KEYMAP_GEOMETRY.cols - 1}），实际 (${String(row)}, ${String(col)})`)
  }
}

function assertMm(name: string, value: unknown, range: Rs7MagneticRange, unitLabel = 'mm'): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(`${name} 必须是数字（mm）`)
  const raw = magneticMmToRaw(value)
  if (Math.abs(value * 100 - raw) > 1e-6) invalid(`${name} 精度最多 2 位小数（0.01 mm）`)
  const minRaw = magneticMmToRaw(range.min)
  const maxRaw = magneticMmToRaw(range.max)
  const stepRaw = magneticMmToRaw(range.step)
  if (raw < minRaw || raw > maxRaw) invalid(`${name} 取值必须是 ${range.min.toFixed(2)}–${range.max.toFixed(2)} ${unitLabel}，实际 ${value}`)
  if ((raw - minRaw) % stepRaw !== 0) invalid(`${name} 步进必须是 ${range.step.toFixed(2)} ${unitLabel}，实际 ${value}`)
  return raw
}

function makeReport(): Uint8Array {
  return new Uint8Array(RS7_REPORT_SIZE)
}

/** 读取 travel buffer：键序号 offset/size（travel chunk ≤12 键）。 */
export function buildGetTravelBufferReport(offset: number, size: number): Uint8Array {
  if (!isInt(offset, 0, RS7_KEYMAP_GEOMETRY.keysPerLayer - 1)) invalid(`travel buffer 偏移必须是 0–95 的整数，实际 ${String(offset)}`)
  if (!isInt(size, 1, 12)) invalid(`travel buffer 单次读取 1–12 键，实际 ${String(size)}`)
  if (offset + size > RS7_KEYMAP_GEOMETRY.keysPerLayer) invalid(`travel buffer 读取越界：offset=${offset} size=${size}`)
  const report = makeReport()
  report[0] = 0x02
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_MAGNETIC_SUB.travelBuffer
  report[5] = (offset >> 8) & 0xff
  report[6] = offset & 0xff
  report[7] = size
  return report
}

/** 读取 RT buffer：键序号 offset/size（RT chunk ≤4 键）。 */
export function buildGetRtBufferReport(offset: number, size: number): Uint8Array {
  if (!isInt(offset, 0, RS7_KEYMAP_GEOMETRY.keysPerLayer - 1)) invalid(`RT buffer 偏移必须是 0–95 的整数，实际 ${String(offset)}`)
  if (!isInt(size, 1, 4)) invalid(`RT buffer 单次读取 1–4 键，实际 ${String(size)}`)
  if (offset + size > RS7_KEYMAP_GEOMETRY.keysPerLayer) invalid(`RT buffer 读取越界：offset=${offset} size=${size}`)
  const report = makeReport()
  report[0] = 0x02
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_MAGNETIC_SUB.rtBuffer
  report[5] = (offset >> 8) & 0xff
  report[6] = offset & 0xff
  report[7] = size
  return report
}

/** 读取死区：02 96 0b。 */
export function buildGetDeadbandReport(): Uint8Array {
  const report = makeReport()
  report[0] = 0x02
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_MAGNETIC_SUB.deadband
  return report
}

/** 读取单键触发点：02 96 03 row col。 */
export function buildGetOneTravelReport(row: number, col: number): Uint8Array {
  assertMagneticTarget(row, col)
  const report = makeReport()
  report[0] = 0x02
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_MAGNETIC_SUB.oneTravel
  report[3] = row
  report[4] = col
  return report
}

/** 读取单键 RT：02 96 07 row col。 */
export function buildGetOneRtReport(row: number, col: number): Uint8Array {
  assertMagneticTarget(row, col)
  const report = makeReport()
  report[0] = 0x02
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_MAGNETIC_SUB.oneRt
  report[3] = row
  report[4] = col
  return report
}

/** SET 单键触发点：03 96 03 row col apc_hi apc_lo（apc=mm×100，BE）。 */
export function buildSetOneTravelReport(row: number, col: number, pointMm: number): Uint8Array {
  assertMagneticTarget(row, col)
  const raw = assertMm('触发点', pointMm, RS7_MAGNETIC_RANGES.travel)
  const report = makeReport()
  report[0] = 0x03
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_MAGNETIC_SUB.oneTravel
  report[3] = row
  report[4] = col
  report[5] = (raw >> 8) & 0xff
  report[6] = raw & 0xff
  return report
}

/** SET 单键 RT：03 96 07 row col on rel_hi rel_lo press_hi press_lo。 */
export function buildSetOneRtReport(row: number, col: number, rt: Rs7MagneticRt): Uint8Array {
  assertMagneticTarget(row, col)
  const releaseRaw = assertMm('快速触发释放值', rt.release, RS7_MAGNETIC_RANGES.rt)
  const pressRaw = assertMm('快速触发按下值', rt.press, RS7_MAGNETIC_RANGES.rt)
  if (typeof rt.on !== 'boolean') invalid('快速触发开关必须是布尔值')
  const report = makeReport()
  report[0] = 0x03
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_MAGNETIC_SUB.oneRt
  report[3] = row
  report[4] = col
  report[5] = rt.on ? 1 : 0
  report[6] = (releaseRaw >> 8) & 0xff
  report[7] = releaseRaw & 0xff
  report[8] = (pressRaw >> 8) & 0xff
  report[9] = pressRaw & 0xff
  return report
}

/** SET 死区：03 96 0b top_hi top_lo bottom_hi bottom_lo。 */
export function buildSetDeadbandReport(deadband: Rs7MagneticDeadband): Uint8Array {
  const topRaw = assertMm('死区顶部', deadband.top, RS7_MAGNETIC_RANGES.deadband)
  const bottomRaw = assertMm('死区底部', deadband.bottom, RS7_MAGNETIC_RANGES.deadband)
  const report = makeReport()
  report[0] = 0x03
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_MAGNETIC_SUB.deadband
  report[3] = (topRaw >> 8) & 0xff
  report[4] = topRaw & 0xff
  report[5] = (bottomRaw >> 8) & 0xff
  report[6] = bottomRaw & 0xff
  return report
}

function expectHeader(report: Uint8Array, command: number, sub: number, label: string): void {
  if (report[0] !== command || report[1] !== RS7_MAGNETIC_SUB.customId || report[2] !== sub) {
    throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `非${label}响应: ${bytesToHex(report.slice(0, 4))}`)
  }
}

/** 解析 travel buffer 响应：`02 96 0d 00 00 off_hi off_lo size <2B BE×size>`。 */
export function parseTravelBufferResponse(raw: Uint8Array, offset: number, size: number): Rs7TravelBufferResponse {
  const report = normalizeRs7Report(raw)
  expectHeader(report, 0x02, RS7_MAGNETIC_SUB.travelBuffer, '触发点缓冲')
  if (report[5] !== ((offset >> 8) & 0xff) || report[6] !== (offset & 0xff) || report[7] !== size) {
    throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `触发点缓冲回声不匹配（期望 off=${offset} size=${size}）: ${bytesToHex(report.slice(0, 8))}`)
  }
  if (8 + size * 2 > RS7_REPORT_SIZE) throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `触发点缓冲长度越界: size=${size}`)
  const points: number[] = []
  for (let i = 0; i < size; i += 1) {
    // 数据为 2B 大端：raw[8+2i]=hi、raw[9+2i]=lo（真机 150 = 00 96）
    const hi = report[8 + i * 2] ?? 0
    const lo = report[9 + i * 2] ?? 0
    points.push(magneticRawToMm((hi << 8) | lo))
  }
  return { offset, size, points }
}

/** 解析 RT buffer 响应：`02 96 0e 00 00 off_hi off_lo size <5B×size>`（on, release BE, press BE）。 */
export function parseRtBufferResponse(raw: Uint8Array, offset: number, size: number): Rs7RtBufferResponse {
  const report = normalizeRs7Report(raw)
  expectHeader(report, 0x02, RS7_MAGNETIC_SUB.rtBuffer, '快速触发缓冲')
  if (report[5] !== ((offset >> 8) & 0xff) || report[6] !== (offset & 0xff) || report[7] !== size) {
    throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `快速触发缓冲回声不匹配（期望 off=${offset} size=${size}）: ${bytesToHex(report.slice(0, 8))}`)
  }
  if (8 + size * 5 > RS7_REPORT_SIZE) throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `快速触发缓冲长度越界: size=${size}`)
  const rts: { on: boolean; release: number; press: number }[] = []
  for (let i = 0; i < size; i += 1) {
    const base = 8 + i * 5
    const onRaw = report[base] ?? 0
    if (onRaw !== 0 && onRaw !== 1) throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `快速触发开关值非法: ${onRaw}`)
    const releaseRaw = ((report[base + 1] ?? 0) << 8) | (report[base + 2] ?? 0)
    const pressRaw = ((report[base + 3] ?? 0) << 8) | (report[base + 4] ?? 0)
    rts.push({ on: onRaw === 1, release: magneticRawToMm(releaseRaw), press: magneticRawToMm(pressRaw) })
  }
  return { offset, size, rts }
}

/** 解析死区响应：`02 96 0b top_hi top_lo bottom_hi bottom_lo`。 */
export function parseDeadbandResponse(raw: Uint8Array): Rs7MagneticDeadband {
  const report = normalizeRs7Report(raw)
  expectHeader(report, 0x02, RS7_MAGNETIC_SUB.deadband, '死区')
  const topRaw = ((report[3] ?? 0) << 8) | (report[4] ?? 0)
  const bottomRaw = ((report[5] ?? 0) << 8) | (report[6] ?? 0)
  return { top: magneticRawToMm(topRaw), bottom: magneticRawToMm(bottomRaw) }
}

/** 解析单键触发点响应：`02 96 03 row col apc_hi apc_lo`。 */
export function parseOneTravelResponse(raw: Uint8Array, row: number, col: number): number {
  const report = normalizeRs7Report(raw)
  expectHeader(report, 0x02, RS7_MAGNETIC_SUB.oneTravel, '单键触发点')
  if (report[3] !== row || report[4] !== col) {
    throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `单键触发点响应坐标不匹配（期望 ${row},${col}）: ${bytesToHex(report.slice(0, 6))}`)
  }
  return magneticRawToMm(((report[5] ?? 0) << 8) | (report[6] ?? 0))
}

/** 解析单键 RT 响应：`02 96 07 row col on rel_hi rel_lo press_hi press_lo`。 */
export function parseOneRtResponse(raw: Uint8Array, row: number, col: number): Rs7MagneticRt {
  const report = normalizeRs7Report(raw)
  expectHeader(report, 0x02, RS7_MAGNETIC_SUB.oneRt, '单键快速触发')
  if (report[3] !== row || report[4] !== col) {
    throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `单键快速触发响应坐标不匹配（期望 ${row},${col}）: ${bytesToHex(report.slice(0, 6))}`)
  }
  const onRaw = report[5] ?? 0
  if (onRaw !== 0 && onRaw !== 1) throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `快速触发开关值非法: ${onRaw}`)
  return {
    on: onRaw === 1,
    release: magneticRawToMm(((report[6] ?? 0) << 8) | (report[7] ?? 0)),
    press: magneticRawToMm(((report[8] ?? 0) << 8) | (report[9] ?? 0)),
  }
}

/** 全量读取分块计划：travel 8×12 键；RT 24×4 键（键序号）。 */
export function travelChunkPlan(): { offset: number; size: number }[] {
  const plan: { offset: number; size: number }[] = []
  for (let offset = 0; offset < RS7_KEYMAP_GEOMETRY.keysPerLayer; offset += 12) plan.push({ offset, size: 12 })
  return plan
}

export function rtChunkPlan(): { offset: number; size: number }[] {
  const plan: { offset: number; size: number }[] = []
  for (let offset = 0; offset < RS7_KEYMAP_GEOMETRY.keysPerLayer; offset += 4) plan.push({ offset, size: 4 })
  return plan
}

/** 把 96 项 travel/RT 值组合为 UI 键列表（row-major；mm 2 位小数）。 */
export function magneticValuesToKeys(values: Rs7MagneticValues): Rs7MagneticKey[] {
  const keys: Rs7MagneticKey[] = []
  for (let row = 0; row < RS7_KEYMAP_GEOMETRY.rows; row += 1) {
    for (let col = 0; col < RS7_KEYMAP_GEOMETRY.cols; col += 1) {
      const index = magneticCellIndex(row, col)
      const rt = values.rts[index] ?? { on: false, press: 0, release: 0 }
      keys.push({
        row,
        col,
        point: values.travels[index] ?? 0,
        pressRt: rt.press,
        releaseRt: rt.release,
        rtOn: rt.on,
      })
    }
  }
  return keys
}

/** 键列表 → 96 项 travel/RT 值（缺项按 0/false 补）。 */
export function magneticKeysToValues(keys: Rs7MagneticKey[], deadband: Rs7MagneticDeadband): Rs7MagneticValues {
  const travels: number[] = Array.from({ length: RS7_KEYMAP_GEOMETRY.keysPerLayer }, () => 0)
  const rts: { on: boolean; press: number; release: number }[] = Array.from({ length: RS7_KEYMAP_GEOMETRY.keysPerLayer }, () => ({ on: false, press: 0, release: 0 }))
  keys.forEach((key) => {
    const index = magneticCellIndex(key.row, key.col)
    travels[index] = key.point
    rts[index] = { on: key.rtOn, press: key.pressRt, release: key.releaseRt }
  })
  return { travels, rts, deadband: { top: deadband.top, bottom: deadband.bottom } }
}

/* ---------------- 高级动作槽（SOCD 等，0x20；只读用于识别 SOCD 管理键） ---------------- */

export const RS7_ADVANCED_SLOT_COUNT = 20
export const RS7_ADVANCED_SUB = 0x20
export const RS7_ADVANCED_GET_SUBFIELD = 0x01

export type Rs7AdvancedModeName = 'NONE' | 'RS' | 'SOCD' | 'SOCD_KEY1' | 'SOCD_KEY2' | 'SOCD_BALANCE' | 'OKS' | 'AKS_KEY1' | 'AKS_KEY2' | 'AKS_BALANCE' | 'UNKNOWN'

const ADVANCED_MODE_NAMES: Record<number, Rs7AdvancedModeName> = {
  0: 'NONE',
  1: 'RS',
  2: 'SOCD',
  3: 'SOCD_KEY1',
  4: 'SOCD_KEY2',
  5: 'SOCD_BALANCE',
  6: 'OKS',
  7: 'AKS_KEY1',
  8: 'AKS_KEY2',
  9: 'AKS_BALANCE',
}

export function advancedModeName(mode: number): Rs7AdvancedModeName {
  return ADVANCED_MODE_NAMES[mode] ?? 'UNKNOWN'
}

export interface Rs7AdvancedSlot {
  index: number
  mode: number
  modeName: Rs7AdvancedModeName
  /** 槽内 id（当前 SOCD 槽为 1/2；空槽 0xFF）。 */
  id: number
  key1: { row: number; col: number } | null
  key2: { row: number; col: number } | null
  point: number
  rt: boolean
  withGlobal: boolean
  layer: number
}

/** GET 高级动作槽：`02 96 20 00 00 01 <index>`（index 0..19）。 */
export function buildGetAdvancedSlotReport(index: number): Uint8Array {
  if (!isInt(index, 0, RS7_ADVANCED_SLOT_COUNT - 1)) invalid(`高级动作槽索引必须是 0–${RS7_ADVANCED_SLOT_COUNT - 1} 的整数，实际 ${String(index)}`)
  const report = makeReport()
  report[0] = 0x02
  report[1] = RS7_MAGNETIC_SUB.customId
  report[2] = RS7_ADVANCED_SUB
  report[5] = RS7_ADVANCED_GET_SUBFIELD
  report[6] = index
  return report
}

function slotKey(report: Uint8Array, base: number): { row: number; col: number } | null {
  const row = report[base] ?? 0xff
  const col = report[base + 1] ?? 0xff
  if (row === 0xff || col === 0xff) return null
  if (!isInt(row, 0, RS7_KEYMAP_GEOMETRY.rows - 1) || !isInt(col, 0, RS7_KEYMAP_GEOMETRY.cols - 1)) return null
  return { row, col }
}

/**
 * 解析高级动作槽响应：`02 96 20 00 00 01 <index> <mode> <id> <point 2B BE> <withGlobal> <rt> <key1 row,col> <key2 row,col> <layer>`
 * （字段位置 raw[7..17]；空槽 mode=0 / id=0xFF / keys=ff ff）。空槽返回 null。
 */
export function parseAdvancedSlotResponse(raw: Uint8Array, index: number): Rs7AdvancedSlot | null {
  const report = normalizeRs7Report(raw)
  if (report[0] !== 0x02 || report[1] !== RS7_MAGNETIC_SUB.customId || report[2] !== RS7_ADVANCED_SUB || report[5] !== RS7_ADVANCED_GET_SUBFIELD) {
    throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `非高级动作槽响应: ${bytesToHex(report.slice(0, 8))}`)
  }
  if (report[6] !== index) {
    throw new Rs7ProtocolError('MAGNETIC_UNEXPECTED_COMMAND', `高级动作槽响应索引不匹配（期望 ${index}）: ${bytesToHex(report.slice(0, 8))}`)
  }
  const mode = report[7] ?? 0
  if (mode === 0) return null
  const id = report[8] ?? 0xff
  const pointRaw = ((report[9] ?? 0) << 8) | (report[10] ?? 0)
  return {
    index,
    mode,
    modeName: advancedModeName(mode),
    id,
    key1: slotKey(report, 13),
    key2: slotKey(report, 15),
    point: magneticRawToMm(pointRaw),
    withGlobal: (report[11] ?? 0) === 1,
    rt: (report[12] ?? 0) === 1,
    layer: report[17] ?? 0,
  }
}

/** SOCD 管理键：所有 modeName 以 SOCD 开头的已配置槽的 key1/key2 的 cell 索引。 */
export function socdManagedIndices(slots: Rs7AdvancedSlot[]): Set<number> {
  const indices = new Set<number>()
  for (const slot of slots) {
    if (!slot.modeName.startsWith('SOCD')) continue
    for (const key of [slot.key1, slot.key2]) {
      if (key) indices.add(magneticCellIndex(key.row, key.col))
    }
  }
  return indices
}

/** 写入 ACK 匹配：设备回显整条 TX（03 96 sub ...），按前 N 字节严格匹配（忽略后续推送）。 */
export function magneticAckMatcher(frame: Uint8Array, length: number): (report: Uint8Array) => boolean {
  return (report: Uint8Array): boolean => {
    if (report.length !== RS7_REPORT_SIZE) return false
    for (let i = 0; i < length; i += 1) if (report[i] !== frame[i]) return false
    return true
  }
}
