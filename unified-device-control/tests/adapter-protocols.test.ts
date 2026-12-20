import { describe, expect, it } from 'vitest'
import {
  DEFAULT_QMK_POLLING_RATE_OPTIONS,
  ProtocolError,
  QMK_EXTENSION_COMMAND,
  QMK_RAW_HID_USAGE,
  QMK_RAW_HID_USAGE_PAGE,
  RAW_HID_REPORT_BYTES,
  VIA_COMMAND,
  VIA_PROTOCOL_VERSION,
  ViaVirtualKeyboard,
  VirtualQmkRawHid,
  buildRawHidReport,
  buildViaDynamicKeymapGetReport,
  buildViaDynamicKeymapSetReport,
  buildViaGetKeyboardInfoReport,
  buildViaGetProtocolVersionReport,
  parseRawHidReport,
  parseViaDynamicKeymapGetReport,
  parseViaDynamicKeymapSetReport,
  parseViaKeyboardInfoReport,
  parseViaProtocolVersionReport,
} from '../electron/main/adapter-platform/protocols'

/** 构造 32 字节响应帧（prefix 之后补 0）。 */
function report(prefix: number[]): Uint8Array {
  const out = new Uint8Array(RAW_HID_REPORT_BYTES)
  out.set(prefix.slice(0, RAW_HID_REPORT_BYTES), 0)
  return out
}

function bytes(value: Uint8Array, start = 0, end = value.length): number[] {
  return Array.from(value.slice(start, end))
}

describe('QMK Raw HID 通用帧编解码', () => {
  it('常量：Usage Page 0xFF60 / Usage 0x61 / 报告 32 字节', () => {
    expect(QMK_RAW_HID_USAGE_PAGE).toBe(0xff60)
    expect(QMK_RAW_HID_USAGE).toBe(0x61)
    expect(RAW_HID_REPORT_BYTES).toBe(32)
    expect(QMK_EXTENSION_COMMAND).toEqual({ GetPollingRate: 0x01, SetPollingRate: 0x02 })
  })

  it('buildRawHidReport：command 1 字节 + payload 至多 31 字节 + 其余补 0', () => {
    const empty = buildRawHidReport(0x01)
    expect(empty).toBeInstanceOf(Uint8Array)
    expect(empty).toHaveLength(32)
    expect(bytes(empty)).toEqual([0x01, ...Array.from({ length: 31 }, () => 0)])

    const withPayload = buildRawHidReport(0x02, [0x03, 0xe8])
    expect(withPayload).toHaveLength(32)
    expect(bytes(withPayload, 0, 6)).toEqual([0x02, 0x03, 0xe8, 0, 0, 0])

    // 满载 31 字节 payload 合法
    const fullPayload = Array.from({ length: 31 }, (_, index) => index + 1)
    const full = buildRawHidReport(0x7f, fullPayload)
    expect(full).toHaveLength(32)
    expect(bytes(full, 1)).toEqual(fullPayload)
  })

  it('buildRawHidReport：command 越界 / payload 超过 31 字节 / payload 字节越界抛错', () => {
    expect(() => buildRawHidReport(-1)).toThrow(ProtocolError)
    expect(() => buildRawHidReport(256)).toThrow(ProtocolError)
    expect(() => buildRawHidReport(1.5)).toThrow(/command 必须为 0..255 的整数/)
    expect(() => buildRawHidReport(0x01, Array.from({ length: 32 }, () => 0))).toThrow(/payload 最多 31 字节/)
    expect(() => buildRawHidReport(0x01, [256])).toThrow(/payload\[0\] 必须为 0..255 的整数/)
    expect(() => buildRawHidReport(0x01, [-1])).toThrow(ProtocolError)
  })

  it('parseRawHidReport：取首字节 command 与 31 字节 payload，可与 build 互逆', () => {
    const parsed = parseRawHidReport(buildRawHidReport(0x02, [0x03, 0xe8]))
    expect(parsed.command).toBe(0x02)
    expect(parsed.payload).toBeInstanceOf(Uint8Array)
    expect(parsed.payload).toHaveLength(31)
    expect(bytes(parsed.payload, 0, 3)).toEqual([0x03, 0xe8, 0])
    // 尾部填充 0
    expect(bytes(parsed.payload, 3).every((value) => value === 0)).toBe(true)
  })

  it('parseRawHidReport：长度不是 32 时抛错', () => {
    expect(() => parseRawHidReport(new Uint8Array(0))).toThrow(/长度必须为 32 字节，实际 0 字节/)
    expect(() => parseRawHidReport(new Uint8Array(31))).toThrow(/长度必须为 32 字节，实际 31 字节/)
    expect(() => parseRawHidReport(new Uint8Array(33))).toThrow(/长度必须为 32 字节，实际 33 字节/)
  })
})

describe('VIA Raw HID 子集（需真机复核；32 字节报告，首字节为命令）', () => {
  it('常量与四个请求构造函数：命令字节 / 长度 / 字段布局', () => {
    expect(VIA_PROTOCOL_VERSION).toBe(0x0009)
    expect(VIA_COMMAND).toEqual({
      GetProtocolVersion: 0x01,
      GetKeyboardInfo: 0x02,
      DynamicKeymapGet: 0x03,
      DynamicKeymapSet: 0x04,
    })

    const version = buildViaGetProtocolVersionReport()
    expect(version).toHaveLength(32)
    expect(bytes(version, 0, 3)).toEqual([0x01, 0, 0])
    expect(bytes(version, 3).every((value) => value === 0)).toBe(true)

    const info = buildViaGetKeyboardInfoReport()
    expect(info).toHaveLength(32)
    expect(bytes(info, 0, 3)).toEqual([0x02, 0, 0])

    const get = buildViaDynamicKeymapGetReport(2, 3, 4)
    expect(get).toHaveLength(32)
    expect(bytes(get, 0, 6)).toEqual([0x03, 2, 3, 4, 0, 0])

    const set = buildViaDynamicKeymapSetReport(1, 2, 3, 0x1234)
    expect(set).toHaveLength(32)
    expect(bytes(set, 0, 7)).toEqual([0x04, 1, 2, 3, 0x12, 0x34, 0])
  })

  it('GetProtocolVersion：大端 u16 解析，校验 command 0x01 与长度 32', () => {
    expect(parseViaProtocolVersionReport(report([0x01, 0x00, 0x09]))).toEqual({ protocolVersion: 0x0009 })
    expect(parseViaProtocolVersionReport(report([0x01, 0x12, 0x34]))).toEqual({ protocolVersion: 0x1234 })
    expect(() => parseViaProtocolVersionReport(report([0x02, 0x00, 0x09]))).toThrow(/期望 VIA 命令 0x01/)
    expect(() => parseViaProtocolVersionReport(new Uint8Array(31))).toThrow(/长度必须为 32 字节/)
  })

  it('GetKeyboardInfo：raw[1]=rows / raw[2]=cols，校验 command 0x02', () => {
    expect(parseViaKeyboardInfoReport(report([0x02, 6, 16]))).toEqual({ rows: 6, cols: 16 })
    expect(parseViaKeyboardInfoReport(report([0x02, 0, 0]))).toEqual({ rows: 0, cols: 0 })
    expect(() => parseViaKeyboardInfoReport(report([0x03, 6, 16]))).toThrow(/期望 VIA 命令 0x02/)
    expect(() => parseViaKeyboardInfoReport(new Uint8Array(33))).toThrow(/长度必须为 32 字节/)
  })

  it('DynamicKeymapGet：响应 raw[4..5] 为大端 keycode；校验命令、坐标与可选回显匹配', () => {
    const response = report([0x03, 2, 3, 4, 0x12, 0x34])
    expect(parseViaDynamicKeymapGetReport(response)).toEqual({ layer: 2, row: 3, col: 4, keycode: 0x1234 })
    // 可选 expected：回显坐标与请求一致时通过，不一致时抛错
    expect(parseViaDynamicKeymapGetReport(response, { layer: 2, row: 3, col: 4 })).toEqual({
      layer: 2,
      row: 3,
      col: 4,
      keycode: 0x1234,
    })
    expect(() => parseViaDynamicKeymapGetReport(response, { layer: 1 })).toThrow(/layer 不匹配（期望 1，实际 2）/)
    expect(() => parseViaDynamicKeymapGetReport(response, { row: 9 })).toThrow(/row 不匹配（期望 9，实际 3）/)
    expect(() => parseViaDynamicKeymapGetReport(response, { col: 9 })).toThrow(/col 不匹配（期望 9，实际 4）/)
    // 对请求帧本身解析：坐标为请求坐标、keycode 为 0
    expect(parseViaDynamicKeymapGetReport(buildViaDynamicKeymapGetReport(1, 5, 6))).toEqual({
      layer: 1,
      row: 5,
      col: 6,
      keycode: 0,
    })
    expect(() => parseViaDynamicKeymapGetReport(report([0x04, 2, 3, 4, 0x12, 0x34]))).toThrow(/期望 VIA 命令 0x03/)
    expect(() => parseViaDynamicKeymapGetReport(report([0x03, 16, 0, 0]))).toThrow(/layer 必须为 0..15/)
    expect(() => parseViaDynamicKeymapGetReport(new Uint8Array(31))).toThrow(/长度必须为 32 字节/)
  })

  it('DynamicKeymapSet：请求布局 / 回显解析（ok = raw[0]===0x04）/ 参数范围校验', () => {
    const echo = report([0x04, 1, 2, 3, 0x12, 0x34])
    expect(parseViaDynamicKeymapSetReport(echo)).toEqual({
      layer: 1,
      row: 2,
      col: 3,
      keycode: 0x1234,
      ok: true,
    })
    // 回显首字节非 0x04：ok 为 false 而不是抛错
    expect(parseViaDynamicKeymapSetReport(report([0x03, 1, 2, 3, 0x12, 0x34]))).toEqual({
      layer: 1,
      row: 2,
      col: 3,
      keycode: 0x1234,
      ok: false,
    })
    expect(parseViaDynamicKeymapSetReport(buildViaDynamicKeymapSetReport(0, 0, 0, 0xffff))).toMatchObject({
      layer: 0,
      row: 0,
      col: 0,
      keycode: 0xffff,
      ok: true,
    })
    expect(() => parseViaDynamicKeymapSetReport(new Uint8Array(31))).toThrow(/长度必须为 32 字节/)

    // 构造参数范围：layer/row/col 0..15、keycode 0..0xffff
    expect(() => buildViaDynamicKeymapSetReport(16, 0, 0, 0)).toThrow(/layer 必须为 0..15/)
    expect(() => buildViaDynamicKeymapSetReport(-1, 0, 0, 0)).toThrow(/layer 必须为 0..15/)
    expect(() => buildViaDynamicKeymapSetReport(0, 16, 0, 0)).toThrow(/row 必须为 0..15/)
    expect(() => buildViaDynamicKeymapSetReport(0, 0, 16, 0)).toThrow(/col 必须为 0..15/)
    expect(() => buildViaDynamicKeymapSetReport(0, 0, 0, 0x10000)).toThrow(/keycode 必须为 0..0xffff/)
    expect(() => buildViaDynamicKeymapSetReport(0, 0, 0, -1)).toThrow(/keycode 必须为 0..0xffff/)
    expect(() => buildViaDynamicKeymapSetReport(0, 0, 0, 1.5)).toThrow(/keycode 必须为 0..0xffff/)
    expect(() => buildViaDynamicKeymapGetReport(16, 0, 0)).toThrow(/layer 必须为 0..15/)
    expect(() => buildViaDynamicKeymapGetReport(0, 0, 16)).toThrow(/col 必须为 0..15/)
  })
})

describe('ViaVirtualKeyboard 内存协议模拟器', () => {
  it('默认 4 层 × 8 行 × 8 列，键位初值全 0；支持自定义维度', () => {
    const keyboard = new ViaVirtualKeyboard()
    expect(keyboard.layers).toBe(4)
    expect(keyboard.rows).toBe(8)
    expect(keyboard.cols).toBe(8)
    const snapshot = keyboard.keymapSnapshot()
    expect(snapshot).toHaveLength(4)
    expect(snapshot[0]).toHaveLength(8)
    expect(snapshot[0]?.[0]).toHaveLength(8)
    expect(snapshot.flat(2).every((value) => value === 0)).toBe(true)

    const custom = new ViaVirtualKeyboard(2, 3, 5)
    expect(custom.keymapSnapshot()).toHaveLength(2)
    expect(custom.keymapSnapshot()[0]).toHaveLength(3)
    expect(custom.keymapSnapshot()[0]?.[0]).toHaveLength(5)

    expect(() => new ViaVirtualKeyboard(0)).toThrow(/layers 必须为 1..16/)
    expect(() => new ViaVirtualKeyboard(4, 17)).toThrow(/rows 必须为 1..16/)
    expect(() => new ViaVirtualKeyboard(4, 8, 0)).toThrow(/cols 必须为 1..16/)
  })

  it('0x01 协议版本 → 0x0009；0x02 键盘信息 → rows/cols', () => {
    const keyboard = new ViaVirtualKeyboard(3, 6, 16)
    const versionResponse = keyboard.handle(buildViaGetProtocolVersionReport())
    expect(versionResponse).toHaveLength(32)
    expect(bytes(versionResponse, 0, 4)).toEqual([0x01, 0x00, 0x09, 0])
    expect(parseViaProtocolVersionReport(versionResponse)).toEqual({ protocolVersion: 0x0009 })

    const infoResponse = keyboard.handle(buildViaGetKeyboardInfoReport())
    expect(bytes(infoResponse, 0, 4)).toEqual([0x02, 6, 16, 0])
    expect(parseViaKeyboardInfoReport(infoResponse)).toEqual({ rows: 6, cols: 16 })
  })

  it('0x04 写入并回显；0x03 回读一致，不同层互不影响，键码边界 0xffff', () => {
    const keyboard = new ViaVirtualKeyboard(4, 8, 8)
    // 初值回读为 0
    const readInitial = keyboard.handle(buildViaDynamicKeymapGetReport(1, 2, 3))
    expect(bytes(readInitial, 0, 6)).toEqual([0x03, 1, 2, 3, 0, 0])
    expect(parseViaDynamicKeymapGetReport(readInitial, { layer: 1, row: 2, col: 3 }).keycode).toBe(0)

    // 写入 0x1234 并回显同字段
    const writeResponse = keyboard.handle(buildViaDynamicKeymapSetReport(1, 2, 3, 0x1234))
    expect(bytes(writeResponse, 0, 7)).toEqual([0x04, 1, 2, 3, 0x12, 0x34, 0])
    expect(parseViaDynamicKeymapSetReport(writeResponse)).toEqual({
      layer: 1,
      row: 2,
      col: 3,
      keycode: 0x1234,
      ok: true,
    })
    expect(keyboard.keymapSnapshot()[1]?.[2]?.[3]).toBe(0x1234)

    // 回读一致
    expect(
      parseViaDynamicKeymapGetReport(keyboard.handle(buildViaDynamicKeymapGetReport(1, 2, 3)), {
        layer: 1,
        row: 2,
        col: 3,
      }).keycode,
    ).toBe(0x1234)
    // 同层不同键 / 不同层同键均保持 0
    expect(parseViaDynamicKeymapGetReport(keyboard.handle(buildViaDynamicKeymapGetReport(1, 2, 4))).keycode).toBe(0)
    expect(parseViaDynamicKeymapGetReport(keyboard.handle(buildViaDynamicKeymapGetReport(0, 2, 3))).keycode).toBe(0)

    // 键码上界 0xffff
    keyboard.handle(buildViaDynamicKeymapSetReport(3, 7, 7, 0xffff))
    expect(parseViaDynamicKeymapGetReport(keyboard.handle(buildViaDynamicKeymapGetReport(3, 7, 7))).keycode).toBe(0xffff)
  })

  it('越界坐标抛错且不改变键位状态；未知命令 / 长度不符抛错', () => {
    const keyboard = new ViaVirtualKeyboard(4, 8, 8)
    expect(() => keyboard.handle(buildViaDynamicKeymapGetReport(4, 0, 0))).toThrow(/layer 4 越界/)
    expect(() => keyboard.handle(buildViaDynamicKeymapGetReport(0, 8, 0))).toThrow(/row 8 越界/)
    expect(() => keyboard.handle(buildViaDynamicKeymapGetReport(0, 0, 8))).toThrow(/col 8 越界/)
    expect(() => keyboard.handle(buildViaDynamicKeymapSetReport(4, 0, 0, 0x0004))).toThrow(/layer 4 越界/)
    expect(() => keyboard.handle(buildViaDynamicKeymapSetReport(0, 0, 8, 0x0004))).toThrow(/col 8 越界/)
    expect(keyboard.keymapSnapshot().flat(2).every((value) => value === 0)).toBe(true)

    const unknownCommand = new Uint8Array(32)
    unknownCommand[0] = 0x7f
    expect(() => keyboard.handle(unknownCommand)).toThrow(/未知 VIA 命令 0x7f/)
    expect(() => keyboard.handle(new Uint8Array(31))).toThrow(/长度必须为 32 字节/)
    expect(() => keyboard.handle(new Uint8Array(33))).toThrow(/长度必须为 32 字节/)
  })

  it('keymapSnapshot 返回深拷贝（修改快照不影响内部状态）', () => {
    const keyboard = new ViaVirtualKeyboard(2, 2, 2)
    keyboard.handle(buildViaDynamicKeymapSetReport(0, 0, 0, 0x0004))
    const snapshot = keyboard.keymapSnapshot()
    const row = snapshot[0]?.[0]
    if (row !== undefined) row[0] = 0x00ff
    expect(parseViaDynamicKeymapGetReport(keyboard.handle(buildViaDynamicKeymapGetReport(0, 0, 0))).keycode).toBe(0x0004)
  })
})

describe('VirtualQmkRawHid 内存扩展模拟器（KM Hub 简单扩展子集）', () => {
  it('0x01 get → [0x01, hi, lo]；0x02 set 校验档位、回显并更新 pollingRate', () => {
    const qmk = new VirtualQmkRawHid({ pollingRateOptions: [125, 250, 500, 1000, 8000], initialRate: 500 })
    expect(qmk.pollingRate()).toBe(500)

    const getResponse = qmk.handle(buildRawHidReport(QMK_EXTENSION_COMMAND.GetPollingRate))
    expect(getResponse).toHaveLength(32)
    expect(bytes(getResponse, 0, 4)).toEqual([0x01, 0x01, 0xf4, 0])
    expect(parseRawHidReport(getResponse).command).toBe(0x01)

    // 写入 1000（0x03e8）
    const setResponse = qmk.handle(buildRawHidReport(QMK_EXTENSION_COMMAND.SetPollingRate, [0x03, 0xe8]))
    expect(bytes(setResponse, 0, 4)).toEqual([0x02, 0x03, 0xe8, 0])
    expect(qmk.pollingRate()).toBe(1000)
    expect(bytes(qmk.handle(buildRawHidReport(0x01)), 0, 3)).toEqual([0x01, 0x03, 0xe8])

    // 写入 8000（0x1f40）
    qmk.handle(buildRawHidReport(QMK_EXTENSION_COMMAND.SetPollingRate, [0x1f, 0x40]))
    expect(qmk.pollingRate()).toBe(8000)
    expect(bytes(qmk.handle(buildRawHidReport(0x01)), 0, 3)).toEqual([0x01, 0x1f, 0x40])
  })

  it('非法档位 / 未知命令 / 长度不符抛错且不改变当前回报率', () => {
    const qmk = new VirtualQmkRawHid({ pollingRateOptions: [125, 250, 1000], initialRate: 250 })
    expect(() => qmk.handle(buildRawHidReport(0x02, [0x07, 0xd0]))).toThrow(/不支持的回报率档位 2000/)
    expect(qmk.pollingRate()).toBe(250)
    expect(() => qmk.handle(buildRawHidReport(0x03))).toThrow(/未知 QMK 扩展命令 0x03/)
    expect(() => qmk.handle(new Uint8Array(31))).toThrow(/长度必须为 32 字节/)
    expect(() => qmk.handle(new Uint8Array(33))).toThrow(/长度必须为 32 字节/)
  })

  it('构造参数：缺省档位/初值、首档回退与非法配置校验', () => {
    expect(Array.from(DEFAULT_QMK_POLLING_RATE_OPTIONS)).toEqual([125, 250, 500, 1000])
    expect(new VirtualQmkRawHid().pollingRate()).toBe(1000)
    expect(new VirtualQmkRawHid({ pollingRateOptions: [125, 250] }).pollingRate()).toBe(125)
    expect(() => new VirtualQmkRawHid({ pollingRateOptions: [125], initialRate: 1000 })).toThrow(
      /initialRate 1000 不在 pollingRateOptions/,
    )
    expect(() => new VirtualQmkRawHid({ pollingRateOptions: [] })).toThrow(/pollingRateOptions 不能为空/)
    expect(() => new VirtualQmkRawHid({ pollingRateOptions: [0, 1000] })).toThrow(/回报率档位必须为 1..65535 的整数/)
    expect(() => new VirtualQmkRawHid({ pollingRateOptions: [1000, 1000] })).toThrow(/不能包含重复档位/)
  })
})
