/**
 * S6-R1 · ATK RS7 RGB 键盘 32 字节 HID 报告编解码。
 *
 * 来源（E1 静态 + E2 抓包）：
 * - ATK HUB 3.2.35：resources/main/app.asar!static/useDevice-DfJPRhcq.js
 *   （qB 基类 SIZE=32 / baseOffset=1；GB 命令枚举；XB.customId=0x96；PK 灯光类；zK 回报率类）
 * - 抓包与回读：docs/s6-evidence/keyboard-hid-lighting-protocol.md
 *     SET 灯光：07 41 <effect> 00 <speed> <r> <g> <b> <brightness> 00...
 *     GET 灯光：08 41 ...（设备在中断 IN 回 08 41 ...）
 *     回报率：SET 03 96 22 <code>，GET 02 96 22 ...；code 1/2/4/8 = 1000/2000/4000/8000 Hz
 *
 * 本模块为纯函数，不引入 node-hid / Electron / Node API，可在单测中直接使用。
 */

export const RS7_REPORT_SIZE = 32

export const RS7_REPORT_RATES = [1000, 2000, 4000, 8000] as const

export type Rs7ReportRate = (typeof RS7_REPORT_RATES)[number]

/** 静态 Re.ReportRate / zK.reportRateMap：协议字节值。 */
export const RS7_REPORT_RATE_CODE = {
  1000: 1,
  2000: 2,
  4000: 4,
  8000: 8,
} as const

export const RS7_COMMAND = {
  GetConfig: 0x02,
  SetConfig: 0x03,
  LightingSet: 0x07,
  LightingGet: 0x08,
} as const

/** XB.customId（自定义配置 ID）。 */
export const RS7_CUSTOM_ID = 0x96
/** XB.reportRate。 */
export const RS7_SUB_REPORT_RATE = 0x22
/** XB.lightInfo。 */
export const RS7_SUB_LIGHT_INFO = 0x41

export type Rs7ProtocolErrorCode =
  | 'REPORT_LENGTH'
  | 'UNEXPECTED_COMMAND'
  | 'UNSUPPORTED_RATE'
  | 'INVALID_FIELD'
  | 'KEYMAP_INVALID'
  | 'KEYMAP_UNEXPECTED_COMMAND'
  | 'MAGNETIC_INVALID'
  | 'MAGNETIC_UNEXPECTED_COMMAND'

export class Rs7ProtocolError extends Error {
  readonly code: Rs7ProtocolErrorCode

  constructor(code: Rs7ProtocolErrorCode, message: string) {
    super(message)
    this.name = 'Rs7ProtocolError'
    this.code = code
  }
}

/**
 * node-hid 在 Windows 上以“无编号报告”读回时可能带一个前导 0x00（Report ID 0），
 * 也可能直接返回 32 字节载荷；两种形态都归一化为 32 字节（首字节即命令）。
 */
export function normalizeRs7Report(raw: Uint8Array): Uint8Array {
  if (raw.length === RS7_REPORT_SIZE) return raw.slice()
  if (raw.length === RS7_REPORT_SIZE + 1 && raw[0] === 0) return raw.slice(1)
  throw new Rs7ProtocolError('REPORT_LENGTH', `RS7 报告长度应为 32（或前导 0 的 33），实际 ${raw.length}`)
}

function assertByte(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new Rs7ProtocolError('INVALID_FIELD', `字段 ${name} 必须是 0-255 的整数，实际 ${value}`)
  }
}

export function reportRateToCode(hz: number): number {
  const code = (RS7_REPORT_RATE_CODE as Record<number, number | undefined>)[hz]
  if (code === undefined) {
    throw new Rs7ProtocolError('UNSUPPORTED_RATE', `不支持的 RS7 回报率: ${hz}（允许 ${RS7_REPORT_RATES.join(' / ')}）`)
  }
  return code
}

export function reportRateFromCode(code: number): Rs7ReportRate | undefined {
  for (const hz of RS7_REPORT_RATES) {
    if (RS7_REPORT_RATE_CODE[hz] === code) return hz
  }
  return undefined
}

/** GET 回报率：02 96 22 00...（只读查询）。 */
export function buildGetReportRateReport(): Uint8Array {
  const report = new Uint8Array(RS7_REPORT_SIZE)
  report[0] = RS7_COMMAND.GetConfig
  report[1] = RS7_CUSTOM_ID
  report[2] = RS7_SUB_REPORT_RATE
  return report
}

/** SET 回报率：03 96 22 <code> 00...（仅改目标字段）。 */
export function buildSetReportRateReport(hz: number): Uint8Array {
  const code = reportRateToCode(hz)
  const report = new Uint8Array(RS7_REPORT_SIZE)
  report[0] = RS7_COMMAND.SetConfig
  report[1] = RS7_CUSTOM_ID
  report[2] = RS7_SUB_REPORT_RATE
  report[3] = code
  return report
}

/** 解析回报率响应：02 96 22 <code> ...；非该命令则抛 UNEXPECTED_COMMAND。 */
export function parseReportRateReport(raw: Uint8Array): Rs7ReportRate {
  const report = normalizeRs7Report(raw)
  if (
    report[0] !== RS7_COMMAND.GetConfig ||
    report[1] !== RS7_CUSTOM_ID ||
    report[2] !== RS7_SUB_REPORT_RATE
  ) {
    throw new Rs7ProtocolError(
      'UNEXPECTED_COMMAND',
      `非回报率响应: ${bytesToHex(report.slice(0, 4))}`,
    )
  }
  const code = report[3] ?? 0
  const hz = reportRateFromCode(code)
  if (hz === undefined) {
    throw new Rs7ProtocolError('UNEXPECTED_COMMAND', `未知回报率编码: 0x${code.toString(16)}`)
  }
  return hz
}

export interface Rs7Lighting {
  /** 灯光模式编号（effect）；名称映射未确认，按设备回读值透传。 */
  effect: number
  /** speed 量纲未确认（抓包值 0x7f），按设备回读值透传。 */
  speed: number
  color: { r: number; g: number; b: number }
  /** brightness 量纲未确认（抓包值 0x64），按设备回读值透传。 */
  brightness: number
}

/** GET 主灯光：08 41 00...（只读查询）。 */
export function buildGetLightingReport(): Uint8Array {
  const report = new Uint8Array(RS7_REPORT_SIZE)
  report[0] = RS7_COMMAND.LightingGet
  report[1] = RS7_SUB_LIGHT_INFO
  return report
}

/** SET 主灯光：07 41 <effect> 00 <speed> <r> <g> <b> <brightness> 00... */
export function buildSetLightingReport(input: Rs7Lighting): Uint8Array {
  assertByte('effect', input.effect)
  assertByte('speed', input.speed)
  assertByte('color.r', input.color.r)
  assertByte('color.g', input.color.g)
  assertByte('color.b', input.color.b)
  assertByte('brightness', input.brightness)
  const report = new Uint8Array(RS7_REPORT_SIZE)
  report[0] = RS7_COMMAND.LightingSet
  report[1] = RS7_SUB_LIGHT_INFO
  report[2] = input.effect
  report[4] = input.speed
  report[5] = input.color.r
  report[6] = input.color.g
  report[7] = input.color.b
  report[8] = input.brightness
  return report
}

/** 解析灯光响应：08 41 <effect> 00 <speed> <r> <g> <b> <brightness> ... */
export function parseLightingReport(raw: Uint8Array): Rs7Lighting {
  const report = normalizeRs7Report(raw)
  if (report[0] !== RS7_COMMAND.LightingGet || report[1] !== RS7_SUB_LIGHT_INFO) {
    throw new Rs7ProtocolError(
      'UNEXPECTED_COMMAND',
      `非灯光响应: ${bytesToHex(report.slice(0, 4))}`,
    )
  }
  return {
    effect: report[2] ?? 0,
    speed: report[4] ?? 0,
    color: { r: report[5] ?? 0, g: report[6] ?? 0, b: report[7] ?? 0 },
    brightness: report[8] ?? 0,
  }
}

export type Rs7ResponseKind = 'report-rate' | 'lighting'

/** 判定一个从设备读到的 32 字节报告是否为可识别的 GET 响应。 */
export function classifyRs7Response(raw: Uint8Array): Rs7ResponseKind | 'other' {
  let report: Uint8Array
  try {
    report = normalizeRs7Report(raw)
  } catch {
    return 'other'
  }
  if (
    report[0] === RS7_COMMAND.GetConfig &&
    report[1] === RS7_CUSTOM_ID &&
    report[2] === RS7_SUB_REPORT_RATE
  ) {
    return 'report-rate'
  }
  if (report[0] === RS7_COMMAND.LightingGet && report[1] === RS7_SUB_LIGHT_INFO) {
    return 'lighting'
  }
  return 'other'
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join(' ')
}
