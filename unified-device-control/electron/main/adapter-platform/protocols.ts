/**
 * 跨品牌适配器平台：协议编解码纯函数 + 内存协议模拟器（无 Electron / 网络 / HID 依赖）。
 *
 * 实现范围：
 * - QMK Raw HID 通用报告帧（32 字节：command + payload，payload 最多 31 字节）；
 * - VIA Raw HID 子集（公开 VIA 协议惯例的命令子集：协议版本/键盘信息/动态键位 get/set）。
 *
 * 注意：VIA 子集按公开 VIA 协议惯例实现，仅用于虚拟/模拟与单元测试，**需真机复核**；
 * 不得据此声称真实设备已验证（真机验证等级见 catalog evidence/verificationLevel）。
 */

export const QMK_RAW_HID_USAGE_PAGE = 0xff60
export const QMK_RAW_HID_USAGE = 0x61
export const RAW_HID_REPORT_BYTES = 32

/** VIA 协议版本（0x0009，子集模拟器固定返回；真实固件可能不同）。 */
export const VIA_PROTOCOL_VERSION = 0x0009

/** VIA 子集命令字节（32 字节报告首字节）。 */
export const VIA_COMMAND = {
  GetProtocolVersion: 0x01,
  GetKeyboardInfo: 0x02,
  DynamicKeymapGet: 0x03,
  DynamicKeymapSet: 0x04,
} as const

/** KM Hub 定义的 QMK Raw HID 简单扩展子集（命令字节首字节）。 */
export const QMK_EXTENSION_COMMAND = {
  GetPollingRate: 0x01,
  SetPollingRate: 0x02,
} as const

/** 默认 QMK 扩展模拟器的回报率档位。 */
export const DEFAULT_QMK_POLLING_RATE_OPTIONS: readonly number[] = [125, 250, 500, 1000]

/** 协议编解码/模拟器错误（参数越界、报告长度不符、未知命令等）。 */
export class ProtocolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProtocolError'
  }
}

function emptyReport(): Uint8Array {
  return new Uint8Array(RAW_HID_REPORT_BYTES)
}

function assertReport(raw: Uint8Array, label: string): void {
  if (!(raw instanceof Uint8Array)) {
    throw new ProtocolError(`${label}: 报告必须为 Uint8Array`)
  }
  if (raw.length !== RAW_HID_REPORT_BYTES) {
    throw new ProtocolError(`${label}: 报告长度必须为 ${RAW_HID_REPORT_BYTES} 字节，实际 ${raw.length} 字节`)
  }
}

function assertByte(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new ProtocolError(`${label} 必须为 0..255 的整数，实际 ${String(value)}`)
  }
  return value
}

function hexByte(value: number): string {
  return `0x${value.toString(16).padStart(2, '0')}`
}

/* ---------------- QMK Raw HID 通用帧 ---------------- */

/**
 * 构造 QMK Raw HID 32 字节报告：command 占 1 字节，payload 最多 31 字节，其余补 0。
 * command/payload 越界（非整数或超出 0..255 / 31 字节）抛 ProtocolError。
 */
export function buildRawHidReport(command: number, payload: readonly number[] = []): Uint8Array {
  assertByte(command, 'QMK Raw HID command')
  if (payload.length > RAW_HID_REPORT_BYTES - 1) {
    throw new ProtocolError(
      `QMK Raw HID payload 最多 ${RAW_HID_REPORT_BYTES - 1} 字节，实际 ${payload.length} 字节`,
    )
  }
  const report = emptyReport()
  report[0] = command
  payload.forEach((value, index) => {
    report[index + 1] = assertByte(value, `QMK Raw HID payload[${index}]`)
  })
  return report
}

/**
 * 解析 QMK Raw HID 32 字节报告：返回首字节 command 与剩余 31 字节 payload。
 * 长度不为 32 抛 ProtocolError。
 */
export function parseRawHidReport(raw: Uint8Array): { command: number; payload: Uint8Array } {
  assertReport(raw, 'QMK Raw HID')
  const [command = 0] = raw
  return { command, payload: raw.slice(1) }
}

/* ---------------- VIA 子集 ---------------- */

function assertViaCommand(raw: Uint8Array, expected: number, label: string): void {
  assertReport(raw, label)
  const [actual = 0] = raw
  if (actual !== expected) {
    throw new ProtocolError(`${label}: 期望 VIA 命令 ${hexByte(expected)}，实际 ${hexByte(actual)}`)
  }
}

/** 校验 VIA 层/行/列坐标：layer 0..15、row 0..15、col 0..15 的整数。 */
function assertKeymapCoordinates(layer: number, row: number, col: number, label: string): void {
  if (!Number.isInteger(layer) || layer < 0 || layer > 15) {
    throw new ProtocolError(`${label}: layer 必须为 0..15 的整数，实际 ${String(layer)}`)
  }
  if (!Number.isInteger(row) || row < 0 || row > 15) {
    throw new ProtocolError(`${label}: row 必须为 0..15 的整数，实际 ${String(row)}`)
  }
  if (!Number.isInteger(col) || col < 0 || col > 15) {
    throw new ProtocolError(`${label}: col 必须为 0..15 的整数，实际 ${String(col)}`)
  }
}

function assertKeycode(keycode: number, label: string): void {
  if (!Number.isInteger(keycode) || keycode < 0 || keycode > 0xffff) {
    throw new ProtocolError(`${label}: keycode 必须为 0..0xffff 的整数，实际 ${String(keycode)}`)
  }
}

/** 构造 VIA GetProtocolVersion 请求：[0x01, 0, ...]。 */
export function buildViaGetProtocolVersionReport(): Uint8Array {
  const report = emptyReport()
  report[0] = VIA_COMMAND.GetProtocolVersion
  return report
}

/** 解析 VIA 协议版本响应：大端 u16 at raw[1..2]；校验命令 0x01 与长度 32。 */
export function parseViaProtocolVersionReport(raw: Uint8Array): { protocolVersion: number } {
  assertViaCommand(raw, VIA_COMMAND.GetProtocolVersion, 'VIA 协议版本响应')
  const [, high = 0, low = 0] = raw
  return { protocolVersion: (high << 8) | low }
}

/** 构造 VIA GetKeyboardInfo 请求：[0x02, 0, ...]。 */
export function buildViaGetKeyboardInfoReport(): Uint8Array {
  const report = emptyReport()
  report[0] = VIA_COMMAND.GetKeyboardInfo
  return report
}

/** 解析 VIA 键盘信息响应：raw[1]=rows、raw[2]=cols；校验命令 0x02 与长度 32。 */
export function parseViaKeyboardInfoReport(raw: Uint8Array): { rows: number; cols: number } {
  assertViaCommand(raw, VIA_COMMAND.GetKeyboardInfo, 'VIA 键盘信息响应')
  const [, rows = 0, cols = 0] = raw
  return { rows, cols }
}

export interface ViaKeymapCoordinates {
  layer: number
  row: number
  col: number
}

/** 构造 VIA DynamicKeymapGet 请求：[0x03, layer, row, col, 0, ...]；参数范围 0..15。 */
export function buildViaDynamicKeymapGetReport(layer: number, row: number, col: number): Uint8Array {
  assertKeymapCoordinates(layer, row, col, 'VIA 动态键位读取请求')
  const report = emptyReport()
  report[0] = VIA_COMMAND.DynamicKeymapGet
  report[1] = layer
  report[2] = row
  report[3] = col
  return report
}

/**
 * 解析 VIA DynamicKeymapGet 响应：[0x03, layer, row, col, keycodeHi, keycodeLo, ...]。
 * 校验命令 0x03、长度 32 与 layer/row/col 合法；可选 expected 用于校验回显与请求坐标一致。
 */
export function parseViaDynamicKeymapGetReport(
  raw: Uint8Array,
  expected?: Partial<ViaKeymapCoordinates>,
): { layer: number; row: number; col: number; keycode: number } {
  assertViaCommand(raw, VIA_COMMAND.DynamicKeymapGet, 'VIA 动态键位读取响应')
  const [, layer = 0, row = 0, col = 0, keycodeHigh = 0, keycodeLow = 0] = raw
  assertKeymapCoordinates(layer, row, col, 'VIA 动态键位读取响应')
  if (expected?.layer !== undefined && expected.layer !== layer) {
    throw new ProtocolError(`VIA 动态键位读取响应: layer 不匹配（期望 ${expected.layer}，实际 ${layer}）`)
  }
  if (expected?.row !== undefined && expected.row !== row) {
    throw new ProtocolError(`VIA 动态键位读取响应: row 不匹配（期望 ${expected.row}，实际 ${row}）`)
  }
  if (expected?.col !== undefined && expected.col !== col) {
    throw new ProtocolError(`VIA 动态键位读取响应: col 不匹配（期望 ${expected.col}，实际 ${col}）`)
  }
  return { layer, row, col, keycode: (keycodeHigh << 8) | keycodeLow }
}

/**
 * 构造 VIA DynamicKeymapSet 请求：[0x04, layer, row, col, keycodeHi, keycodeLo, 0, ...]。
 * 参数范围校验：layer 0..15、row/col 0..15、keycode 0..0xffff。
 */
export function buildViaDynamicKeymapSetReport(
  layer: number,
  row: number,
  col: number,
  keycode: number,
): Uint8Array {
  assertKeymapCoordinates(layer, row, col, 'VIA 动态键位写入请求')
  assertKeycode(keycode, 'VIA 动态键位写入请求')
  const report = emptyReport()
  report[0] = VIA_COMMAND.DynamicKeymapSet
  report[1] = layer
  report[2] = row
  report[3] = col
  report[4] = (keycode >> 8) & 0xff
  report[5] = keycode & 0xff
  return report
}

/**
 * 解析 VIA DynamicKeymapSet 响应/回显：[0x04, layer, row, col, keycodeHi, keycodeLo, ...]。
 * ok = raw[0] === 0x04（设备未回显 0x04 视为未确认）；校验长度 32 与坐标范围。
 */
export function parseViaDynamicKeymapSetReport(
  raw: Uint8Array,
): { layer: number; row: number; col: number; keycode: number; ok: boolean } {
  assertReport(raw, 'VIA 动态键位写入响应')
  const [command = 0, layer = 0, row = 0, col = 0, keycodeHigh = 0, keycodeLow = 0] = raw
  assertKeymapCoordinates(layer, row, col, 'VIA 动态键位写入响应')
  return {
    layer,
    row,
    col,
    keycode: (keycodeHigh << 8) | keycodeLow,
    ok: command === VIA_COMMAND.DynamicKeymapSet,
  }
}

/**
 * VIA 子集内存协议模拟器（仅测试/模拟；不代表真实固件行为，需真机复核）。
 * 支持 0x01/0x02/0x03/0x04 四个命令；默认 4 层 × 8 行 × 8 列，键位初值全 0。
 */
export class ViaVirtualKeyboard {
  readonly layers: number
  readonly rows: number
  readonly cols: number
  private readonly keymap: number[][][]

  constructor(layers = 4, rows = 8, cols = 8) {
    if (!Number.isInteger(layers) || layers < 1 || layers > 16) {
      throw new ProtocolError(`ViaVirtualKeyboard: layers 必须为 1..16 的整数，实际 ${String(layers)}`)
    }
    if (!Number.isInteger(rows) || rows < 1 || rows > 16) {
      throw new ProtocolError(`ViaVirtualKeyboard: rows 必须为 1..16 的整数，实际 ${String(rows)}`)
    }
    if (!Number.isInteger(cols) || cols < 1 || cols > 16) {
      throw new ProtocolError(`ViaVirtualKeyboard: cols 必须为 1..16 的整数，实际 ${String(cols)}`)
    }
    this.layers = layers
    this.rows = rows
    this.cols = cols
    this.keymap = Array.from({ length: layers }, () =>
      Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0)),
    )
  }

  private assertPosition(layer: number, row: number, col: number, label: string): void {
    assertKeymapCoordinates(layer, row, col, label)
    if (layer >= this.layers) {
      throw new ProtocolError(`${label}: layer ${layer} 越界（共 ${this.layers} 层，可用 0..${this.layers - 1}）`)
    }
    if (row >= this.rows) {
      throw new ProtocolError(`${label}: row ${row} 越界（共 ${this.rows} 行，可用 0..${this.rows - 1}）`)
    }
    if (col >= this.cols) {
      throw new ProtocolError(`${label}: col ${col} 越界（共 ${this.cols} 列，可用 0..${this.cols - 1}）`)
    }
  }

  private getKeycode(layer: number, row: number, col: number): number {
    this.assertPosition(layer, row, col, 'ViaVirtualKeyboard 读取')
    return this.keymap[layer]?.[row]?.[col] ?? 0
  }

  private setKeycode(layer: number, row: number, col: number, keycode: number): void {
    this.assertPosition(layer, row, col, 'ViaVirtualKeyboard 写入')
    assertKeycode(keycode, 'ViaVirtualKeyboard 写入')
    const rowCells = this.keymap[layer]?.[row]
    if (rowCells === undefined) {
      throw new ProtocolError(`ViaVirtualKeyboard 写入: 无法定位键位 [${layer},${row},${col}]`)
    }
    rowCells[col] = keycode
  }

  /** 深拷贝键位快照 [layer][row][col] = keycode，便于断言（修改快照不影响内部状态）。 */
  keymapSnapshot(): number[][][] {
    return this.keymap.map((layer) => layer.map((row) => [...row]))
  }

  /**
   * 处理一帧 32 字节 VIA 请求并返回 32 字节响应。
   * 0x01 返回协议版本 0x0009；0x02 返回 rows/cols；0x03 返回键位；0x04 写入并回显同字段。
   * 未知命令、报告长度不符或坐标越界抛 ProtocolError。
   */
  handle(report: Uint8Array): Uint8Array {
    assertReport(report, 'ViaVirtualKeyboard')
    const [command = 0, layer = 0, row = 0, col = 0, keycodeHigh = 0, keycodeLow = 0] = report
    switch (command) {
      case VIA_COMMAND.GetProtocolVersion: {
        const response = emptyReport()
        response[0] = VIA_COMMAND.GetProtocolVersion
        response[1] = (VIA_PROTOCOL_VERSION >> 8) & 0xff
        response[2] = VIA_PROTOCOL_VERSION & 0xff
        return response
      }
      case VIA_COMMAND.GetKeyboardInfo: {
        const response = emptyReport()
        response[0] = VIA_COMMAND.GetKeyboardInfo
        response[1] = this.rows
        response[2] = this.cols
        return response
      }
      case VIA_COMMAND.DynamicKeymapGet: {
        const keycode = this.getKeycode(layer, row, col)
        const response = emptyReport()
        response[0] = VIA_COMMAND.DynamicKeymapGet
        response[1] = layer
        response[2] = row
        response[3] = col
        response[4] = (keycode >> 8) & 0xff
        response[5] = keycode & 0xff
        return response
      }
      case VIA_COMMAND.DynamicKeymapSet: {
        const keycode = (keycodeHigh << 8) | keycodeLow
        this.setKeycode(layer, row, col, keycode)
        const response = emptyReport()
        response[0] = VIA_COMMAND.DynamicKeymapSet
        response[1] = layer
        response[2] = row
        response[3] = col
        response[4] = keycodeHigh
        response[5] = keycodeLow
        return response
      }
      default:
        throw new ProtocolError(`ViaVirtualKeyboard: 未知 VIA 命令 ${hexByte(command)}`)
    }
  }
}

/* ---------------- QMK Raw HID 扩展模拟器 ---------------- */

export interface VirtualQmkRawHidOptions {
  /** 允许的回报率档位（Hz）；缺省 [125, 250, 500, 1000]。 */
  pollingRateOptions?: readonly number[]
  /** 初始回报率（Hz）；缺省优先 1000，否则取第一档；必须在 pollingRateOptions 中。 */
  initialRate?: number
}

/**
 * QMK Raw HID 内存扩展模拟器（KM Hub 自定义子集，仅测试/模拟）：
 * - 0x01 get polling rate → [0x01, hi, lo, 0, ...]
 * - 0x02 set polling rate → 校验档位后设置并回显 [0x02, hi, lo, 0, ...]
 * 未知命令、非法档位、长度不符抛 ProtocolError。
 */
export class VirtualQmkRawHid {
  private readonly pollingRateOptions: readonly number[]
  private rate: number

  constructor(options: VirtualQmkRawHidOptions = {}) {
    const rateOptions = options.pollingRateOptions ?? DEFAULT_QMK_POLLING_RATE_OPTIONS
    if (rateOptions.length === 0) {
      throw new ProtocolError('VirtualQmkRawHid: pollingRateOptions 不能为空')
    }
    for (const option of rateOptions) {
      if (!Number.isInteger(option) || option <= 0 || option > 0xffff) {
        throw new ProtocolError(`VirtualQmkRawHid: 回报率档位必须为 1..65535 的整数，实际 ${String(option)}`)
      }
    }
    if (new Set(rateOptions).size !== rateOptions.length) {
      throw new ProtocolError('VirtualQmkRawHid: pollingRateOptions 不能包含重复档位')
    }
    this.pollingRateOptions = [...rateOptions]
    const initialRate =
      options.initialRate ?? (this.pollingRateOptions.includes(1000) ? 1000 : (this.pollingRateOptions[0] ?? 125))
    if (!this.pollingRateOptions.includes(initialRate)) {
      throw new ProtocolError(
        `VirtualQmkRawHid: initialRate ${initialRate} 不在 pollingRateOptions [${this.pollingRateOptions.join(', ')}] 中`,
      )
    }
    this.rate = initialRate
  }

  /** 当前回报率（Hz）。 */
  pollingRate(): number {
    return this.rate
  }

  /**
   * 处理一帧 32 字节 QMK 扩展报告并返回 32 字节响应。
   * 未知命令、非法档位或报告长度不符抛 ProtocolError。
   */
  handle(report: Uint8Array): Uint8Array {
    assertReport(report, 'VirtualQmkRawHid')
    const [command = 0, high = 0, low = 0] = report
    switch (command) {
      case QMK_EXTENSION_COMMAND.GetPollingRate: {
        const response = emptyReport()
        response[0] = QMK_EXTENSION_COMMAND.GetPollingRate
        response[1] = (this.rate >> 8) & 0xff
        response[2] = this.rate & 0xff
        return response
      }
      case QMK_EXTENSION_COMMAND.SetPollingRate: {
        const rate = (high << 8) | low
        if (!this.pollingRateOptions.includes(rate)) {
          throw new ProtocolError(
            `VirtualQmkRawHid: 不支持的回报率档位 ${rate}（可选：${this.pollingRateOptions.join(', ')}）`,
          )
        }
        this.rate = rate
        const response = emptyReport()
        response[0] = QMK_EXTENSION_COMMAND.SetPollingRate
        response[1] = high
        response[2] = low
        return response
      }
      default:
        throw new ProtocolError(`VirtualQmkRawHid: 未知 QMK 扩展命令 ${hexByte(command)}`)
    }
  }
}
