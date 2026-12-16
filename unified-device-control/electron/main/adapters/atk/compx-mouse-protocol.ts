/**
 * S6 · ATK 8K 无线接收器（COMPX 协议）Feature/Output Report 8 编解码。
 *
 * 来源（E1 静态 + E2 抓包交叉验证）：
 * - ATK HUB 3.2.35：resources/main/app.asar!static/filter-ede1uxOO.js
 *   （Ge 基础包 16 字节；WIRE 前缀 Report ID 8；校验 85 - sum([8, ...frame[0..14]]) & 0xff；
 *    命令枚举 Pe；tt 配置块类；Re.Address / Re.ReportRate）。
 * - 抓包：v6/v8/v9-hub2.pcapng 中主机周期发送的 GetMouseCIDMID/GetMouseVersion/GetWirelessMouseOnline
 *   与 v6 的 GetWirelessMouseOnline 响应（固定测试向量见 tests/compx-mouse-protocol.test.ts）。
 *
 * 本模块为纯函数，不引入 node-hid / Electron / Node API，可在单测中直接使用。
 */

export const COMPX_MOUSE_REPORT_ID = 8
export const COMPX_MOUSE_FRAME_SIZE = 16
export const COMPX_MOUSE_WIRE_SIZE = 17
export const COMPX_CHECKSUM_BASE = 85

export const CompxMouseCommand = {
  GetWirelessMouseOnline: 3,
  GetBatteryLevel: 4,
  SetEEPROM: 7,
  GetEEPROM: 8,
  GetCurrentConfig: 14,
  SetCurrentConfig: 15,
  GetMouseCIDMID: 16,
  GetMouseVersion: 18,
  GetDongleVersion: 29,
} as const

export type CompxMouseCommand = (typeof CompxMouseCommand)[keyof typeof CompxMouseCommand]

export const CompxMouseStatus = {
  Success: 0,
  Fail: 1,
  EEPROMError: 2,
  NotSupport: 255,
} as const

export type CompxMouseStatus = (typeof CompxMouseStatus)[keyof typeof CompxMouseStatus]

/** 静态代码 Re.ReportRate：协议字节值，不是位掩码语义的推测。 */
export const COMPX_REPORT_RATE_CODE = {
  1000: 1,
  500: 2,
  250: 4,
  125: 8,
  2000: 16,
  4000: 32,
  8000: 64,
} as const

export type CompxReportRate = keyof typeof COMPX_REPORT_RATE_CODE

export const COMPX_REPORT_RATE_OPTIONS = [125, 250, 500, 1000, 2000, 4000, 8000] as const

const CODE_TO_RATE = new Map<number, CompxReportRate>(
  Object.entries(COMPX_REPORT_RATE_CODE).map(([hz, code]) => [code, Number(hz) as CompxReportRate]),
)

export type CompxProtocolErrorCode =
  | 'FRAME_LENGTH'
  | 'REPORT_ID'
  | 'CHECKSUM'
  | 'UNEXPECTED_COMMAND'
  | 'DEVICE_REJECTED'
  | 'INVALID_CONFIG'
  | 'UNSUPPORTED'

export class CompxProtocolError extends Error {
  readonly code: CompxProtocolErrorCode

  constructor(code: CompxProtocolErrorCode, message: string) {
    super(message)
    this.name = 'CompxProtocolError'
    this.code = code
  }
}

export interface CompxMouseFrameInput {
  command: number
  status?: number
  eepromAddress?: number
  dataValidLen?: number
  payload?: Uint8Array
}

export interface CompxMouseFrame {
  /** 16 字节协议帧（不含 Report ID；commandId 在 byte 0） */
  frame: Uint8Array
  /** 17 字节 USB/Feature 报文（Report ID 8 + 16 字节帧） */
  wire: Uint8Array
  command: number
  status: number
  eepromAddress: number
  dataValidLen: number
  /** 固定 10 字节载荷（frame[5..14]） */
  payload: Uint8Array
  checksum: number
}

export function crc85(value: number): number {
  return (COMPX_CHECKSUM_BASE - value) & 0xff
}

/** 85 - (8 + frame[0..14]) & 0xff；frame 长度必须 >= 16，使用前 15 字节（checksum 字节除外）。 */
export function compxChecksum(frame: Uint8Array): number {
  if (frame.length < COMPX_MOUSE_FRAME_SIZE) {
    throw new CompxProtocolError('FRAME_LENGTH', `COMPX 帧长度不足: ${frame.length}`)
  }
  let sum = COMPX_MOUSE_REPORT_ID
  for (let index = 0; index < COMPX_MOUSE_FRAME_SIZE - 1; index += 1) {
    sum += frame[index] ?? 0
  }
  return (COMPX_CHECKSUM_BASE - (sum & 0xff)) & 0xff
}

export function reportRateToCode(hz: number): number {
  const code = (COMPX_REPORT_RATE_CODE as Record<number, number | undefined>)[hz]
  if (code === undefined) {
    throw new CompxProtocolError('UNSUPPORTED', `不支持的回报率: ${hz}`)
  }
  return code
}

export function reportRateFromCode(code: number): CompxReportRate | undefined {
  return CODE_TO_RATE.get(code)
}

/** 编码 17 字节 wire 报文（可直接传给 node-hid device.write / sendReport）。 */
export function buildCompxMouseWireFrame(input: CompxMouseFrameInput): Uint8Array {
  if (!Number.isInteger(input.command) || input.command < 0 || input.command > 0xff) {
    throw new CompxProtocolError('UNSUPPORTED', `非法命令号: ${input.command}`)
  }
  const status = input.status ?? 0
  const eepromAddress = input.eepromAddress ?? 0
  const payload = input.payload ?? new Uint8Array(0)
  if (payload.length > 10) {
    throw new CompxProtocolError('FRAME_LENGTH', `载荷超过 10 字节上限: ${payload.length}`)
  }
  const dataValidLen = input.dataValidLen ?? payload.length
  if (dataValidLen < 0 || dataValidLen > 10) {
    throw new CompxProtocolError('FRAME_LENGTH', `dataValidLen 越界: ${dataValidLen}`)
  }
  const frame = new Uint8Array(COMPX_MOUSE_FRAME_SIZE)
  frame[0] = input.command
  frame[1] = status & 0xff
  frame[2] = eepromAddress & 0xff
  frame[3] = (eepromAddress >> 8) & 0xff
  frame[4] = dataValidLen
  frame.set(payload, 5)
  frame[15] = compxChecksum(frame)
  const wire = new Uint8Array(COMPX_MOUSE_WIRE_SIZE)
  wire[0] = COMPX_MOUSE_REPORT_ID
  wire.set(frame, 1)
  return wire
}

/** 解析 17 字节 wire 报文；也接受不含 Report ID 的 16 字节帧（校验仍按 Report ID 8 计算）。 */
export function parseCompxMouseWireFrame(raw: Uint8Array): CompxMouseFrame {
  let frame: Uint8Array
  let wire: Uint8Array
  if (raw.length === COMPX_MOUSE_WIRE_SIZE) {
    if (raw[0] !== COMPX_MOUSE_REPORT_ID) {
      throw new CompxProtocolError('REPORT_ID', `Report ID 不是 8: 0x${(raw[0] ?? 0).toString(16)}`)
    }
    wire = raw
    frame = raw.subarray(1)
  } else if (raw.length === COMPX_MOUSE_FRAME_SIZE) {
    frame = raw
    wire = new Uint8Array(COMPX_MOUSE_WIRE_SIZE)
    wire[0] = COMPX_MOUSE_REPORT_ID
    wire.set(raw, 1)
  } else {
    throw new CompxProtocolError('FRAME_LENGTH', `COMPX 报文长度应为 16/17，实际 ${raw.length}`)
  }

  const expected = compxChecksum(frame)
  const checksum = frame[15] ?? 0
  if (checksum !== expected) {
    throw new CompxProtocolError('CHECKSUM', `COMPX 校验失败: 期望 0x${expected.toString(16)}，收到 0x${checksum.toString(16)}`)
  }

  return {
    frame: frame.slice(),
    wire: wire.slice(),
    command: frame[0] ?? 0,
    status: frame[1] ?? 0,
    eepromAddress: (frame[2] ?? 0) | ((frame[3] ?? 0) << 8),
    dataValidLen: frame[4] ?? 0,
    payload: frame.slice(5, 15),
    checksum,
  }
}

export interface CompxConfigBlock {
  reportRate: CompxReportRate
  /** 协议字段 maxDpi（实际是 DPI 档位总数，见静态 tt.create 的 dpiTotal）。 */
  maxDpi: number
  /** 协议字段 currentDpi（当前 DPI 档位索引，见 tt.create 的 dpiLevel）。 */
  currentDpi: number
  bhop: number
  buttonOperationMode: number
}

export function encodeCompxConfigBlock(input: CompxConfigBlock): Uint8Array {
  const code = reportRateToCode(input.reportRate)
  const fields = [code, input.maxDpi & 0xff, input.currentDpi & 0xff, input.bhop & 0xff, input.buttonOperationMode & 0xff]
  const block = new Uint8Array(10)
  for (let index = 0; index < fields.length; index += 1) {
    const value = fields[index] ?? 0
    block[index * 2] = value
    block[index * 2 + 1] = crc85(value)
  }
  return block
}

function assertFrame(
  frame: CompxMouseFrame,
  expectedCommand: CompxMouseCommand,
): asserts frame is CompxMouseFrame & { status: CompxMouseStatus } {
  if (frame.command !== expectedCommand) {
    throw new CompxProtocolError(
      'UNEXPECTED_COMMAND',
      `响应命令不匹配: 期望 0x${expectedCommand.toString(16)}，收到 0x${frame.command.toString(16)}`,
    )
  }
  if (frame.status !== CompxMouseStatus.Success) {
    throw new CompxProtocolError('DEVICE_REJECTED', `设备拒绝/失败，commandStatus=${frame.status}`)
  }
}

export function parseCompxConfigBlock(raw: Uint8Array): CompxConfigBlock {
  const frame = parseCompxMouseWireFrame(raw)
  assertFrame(frame, CompxMouseCommand.GetEEPROM)
  if (frame.eepromAddress !== 0) {
    throw new CompxProtocolError('INVALID_CONFIG', `配置块地址不是 0: ${frame.eepromAddress}`)
  }
  const payload = frame.payload
  const reportRateCode = payload[0] ?? 0
  const checks: Array<[string, number, number]> = [
    ['reportRate', reportRateCode, payload[1] ?? 0],
    ['maxDpi', payload[2] ?? 0, payload[3] ?? 0],
    ['currentDpi', payload[4] ?? 0, payload[5] ?? 0],
    ['bhop', payload[6] ?? 0, payload[7] ?? 0],
    ['buttonOperationMode', payload[8] ?? 0, payload[9] ?? 0],
  ]
  for (const [name, value, crc] of checks) {
    if (crc !== crc85(value)) {
      throw new CompxProtocolError('INVALID_CONFIG', `配置字段 ${name} 校验失败: value=${value}, crc=${crc}`)
    }
  }
  const reportRate = reportRateFromCode(reportRateCode)
  if (reportRate === undefined) {
    throw new CompxProtocolError('INVALID_CONFIG', `未知回报率编码: 0x${reportRateCode.toString(16)}`)
  }
  return {
    reportRate,
    maxDpi: payload[2] ?? 0,
    currentDpi: payload[4] ?? 0,
    bhop: payload[6] ?? 0,
    buttonOperationMode: payload[8] ?? 0,
  }
}

export interface CompxWirelessOnline {
  online: boolean
  rfId3: number
  rfId2: number
  rfId1: number
}

export function parseCompxWirelessOnline(raw: Uint8Array): CompxWirelessOnline {
  const frame = parseCompxMouseWireFrame(raw)
  assertFrame(frame, CompxMouseCommand.GetWirelessMouseOnline)
  const payload = frame.payload
  return {
    online: payload[0] === 1,
    rfId3: payload[1] ?? 0,
    rfId2: payload[2] ?? 0,
    rfId1: payload[3] ?? 0,
  }
}

export interface CompxMouseVersion {
  version: string
  features: number
}

export function parseCompxMouseVersion(raw: Uint8Array): CompxMouseVersion {
  const frame = parseCompxMouseWireFrame(raw)
  assertFrame(frame, CompxMouseCommand.GetMouseVersion)
  const major = (frame.payload[0] ?? 0).toString(16)
  const minor = (frame.payload[1] ?? 0).toString(16).padStart(2, '0')
  return { version: `${major}.${minor}`, features: frame.payload[2] ?? 0 }
}

export interface CompxCidMid {
  cid: number
  mid: number
  uniqueId: string
}

export function parseCompxCidMid(raw: Uint8Array): CompxCidMid {
  const frame = parseCompxMouseWireFrame(raw)
  assertFrame(frame, CompxMouseCommand.GetMouseCIDMID)
  const payload = frame.payload
  const uniqueId = Array.from(payload.slice(6, 10), (value) => value.toString(16).padStart(2, '0')).join('.')
  return { cid: payload[0] ?? 0, mid: payload[1] ?? 0, uniqueId }
}

export function parseCompxDongleVersion(raw: Uint8Array): string {
  const frame = parseCompxMouseWireFrame(raw)
  assertFrame(frame, CompxMouseCommand.GetDongleVersion)
  const major = (frame.payload[0] ?? 0).toString(16)
  const minor = (frame.payload[1] ?? 0).toString(16).padStart(2, '0')
  return `${major}.${minor}`
}

/** 无参数查询命令（GetWirelessMouseOnline/GetMouseCIDMID/GetMouseVersion/GetDongleVersion 等）。 */
export function buildCompxSimpleQueryWire(command: CompxMouseCommand): Uint8Array {
  return buildCompxMouseWireFrame({ command })
}

/** 使用静态 tt.get()/tt.create() 的固定协议命令构造请求。 */
export function buildCompxGetConfigWire(): Uint8Array {
  return buildCompxMouseWireFrame({
    command: CompxMouseCommand.GetEEPROM,
    eepromAddress: 0,
    dataValidLen: 10,
  })
}

export function buildCompxSetConfigWire(block: CompxConfigBlock): Uint8Array {
  return buildCompxMouseWireFrame({
    command: CompxMouseCommand.SetEEPROM,
    eepromAddress: 0,
    dataValidLen: 10,
    payload: encodeCompxConfigBlock(block),
  })
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
}
