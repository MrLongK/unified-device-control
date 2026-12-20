import { describe, expect, it } from 'vitest'
import {
  actionsToKeymapKeys,
  buildGetDefaultKeymapBufferReport,
  buildGetKeymapBufferReport,
  buildGetKeycodeReport,
  buildGetLayerCountReport,
  buildResetKeymapReport,
  buildSetKeycodeReport,
  buildSetKeymapBufferReport,
  classifyKeymapResponse,
  defaultKeymapKeys,
  diffKeyActions,
  isValidKeyAction,
  keymapCellIndex,
  keymapKeysToActions,
  layerChunkPlan,
  mergeLayerChunks,
  parseAckResponse,
  parseBufferResponse,
  parseKeycodeResponse,
  parseLayerCountResponse,
  RS7_KEYMAP_DEFAULT_LAYER0,
  RS7_KEYMAP_GEOMETRY,
} from '../electron/main/adapters/atk/rs7-keymap-protocol'
import { bytesToHex, RS7_REPORT_SIZE, Rs7ProtocolError } from '../electron/main/adapters/atk/rs7-keyboard-protocol'

function pad(prefix: number[]): Uint8Array {
  const report = new Uint8Array(RS7_REPORT_SIZE)
  report.set(prefix.slice(0, RS7_REPORT_SIZE), 0)
  return report
}

function bufferResponse(offset: number, length: number, data: number[]): Uint8Array {
  return pad([0x12, (offset >> 8) & 0xff, offset & 0xff, length, ...data])
}

describe('RS7 改键协议编解码（32B 帧 / offset 大端 / 分块）', () => {
  it('矩阵几何与内置默认：4 层 × 6 行 × 16 列 = 96；层 0 出厂布局（Esc/F1..F12/Del 等，特殊键保留 keyClass）', () => {
    expect(RS7_KEYMAP_GEOMETRY).toMatchObject({ layers: 4, rows: 6, cols: 16, keysPerLayer: 96, layerBytes: 192, chunkBytes: 28, keysPerChunk: 14 })
    expect(RS7_KEYMAP_DEFAULT_LAYER0).toHaveLength(96)
    const defaults = defaultKeymapKeys()
    expect(defaults).toHaveLength(96)
    // 行 0：Esc(0x29), F1..F4, NO, F5..F8, NO, F9..F12, Del(0x4c)
    expect(defaults[0]).toEqual({ keyClass: 0, keyId: 0x29 })
    expect(defaults[1]).toEqual({ keyClass: 0, keyId: 0x3a })
    expect(defaults[5]).toEqual({ keyClass: 0, keyId: 0 })
    expect(defaults[14]).toEqual({ keyClass: 0, keyId: 0x45 })
    expect(defaults[15]).toEqual({ keyClass: 0, keyId: 0x4c })
    // 行 1 首键 grave；行 4 首键 LShift；行 5 首键 LCtrl、末键 Right
    expect(defaults[16]).toEqual({ keyClass: 0, keyId: 0x35 })
    expect(defaults[64]).toEqual({ keyClass: 0, keyId: 0xe1 })
    expect(defaults[80]).toEqual({ keyClass: 0, keyId: 0xe0 })
    expect(defaults[95]).toEqual({ keyClass: 0, keyId: 0x4f })
    // 行 5 col 11：keyClass=82 特殊键，keyId=33；必须保留类与 id 成对（不能只存 keyId）
    expect(defaults[91]).toEqual({ keyClass: 82, keyId: 33 })
    // 返回的是副本，可安全修改
    defaults[0] = { keyClass: 0, keyId: 0 }
    expect(RS7_KEYMAP_DEFAULT_LAYER0[0]).toEqual({ keyClass: 0, keyId: 0x29 })
  })

  it('GET keycode 帧：04 layer row col；解析回显 04 layer row col class id', () => {
    expect(bytesToHex(buildGetKeycodeReport(0, 0, 0))).toBe('04 00 00 00 ' + '00 '.repeat(28).trimEnd())
    expect(bytesToHex(buildGetKeycodeReport(2, 5, 15))).toMatch(/^04 02 05 0f /)
    const parsed = parseKeycodeResponse(pad([0x04, 0, 0, 0, 0x00, 0x29]))
    expect(parsed).toEqual({ layer: 0, row: 0, col: 0, action: { keyClass: 0, keyId: 0x29 } })
    // 带前导 0x00 的 33 字节归一化
    const raw33 = new Uint8Array(33)
    raw33.set(pad([0x04, 0, 0, 14, 0x00, 0x45]), 1)
    expect(parseKeycodeResponse(raw33).action).toEqual({ keyClass: 0, keyId: 0x45 })
    // 特殊键类保留
    expect(parseKeycodeResponse(pad([0x04, 0, 5, 11, 0x52, 0x21])).action).toEqual({ keyClass: 82, keyId: 33 })
    expect(() => parseKeycodeResponse(pad([0x12, 0, 0, 0, 0x00, 0x29]))).toThrow(Rs7ProtocolError)
    expect(() => parseKeycodeResponse(pad([0x04, 0, 9, 0, 0, 0]))).toThrow(Rs7ProtocolError)
  })

  it('GET buffer 帧：offset 大端（12 off_hi off_lo len）；小端请求语义不同（真机踩坑）', () => {
    const frame = buildGetKeymapBufferReport(0, 28)
    expect(bytesToHex(frame)).toBe('12 00 00 1c ' + '00 '.repeat(28).trimEnd())
    // off=28 → hi=0x00, lo=0x1c；off=168(0xa8) → 00 a8；off=744(0x2e8) → 02 e8
    expect(bytesToHex(buildGetKeymapBufferReport(28, 28)).startsWith('12 00 1c 1c ')).toBe(true)
    expect(bytesToHex(buildGetKeymapBufferReport(168, 24)).startsWith('12 00 a8 18 ')).toBe(true)
    expect(bytesToHex(buildGetKeymapBufferReport(744, 24)).startsWith('12 02 e8 18 ')).toBe(true)
    // 默认缓冲区命令 0x1E（RS7 不支持，回 0xFF；保留编码供诊断）
    expect(bytesToHex(buildGetDefaultKeymapBufferReport(0, 28)).startsWith('1e 00 00 1c ')).toBe(true)
    expect(() => buildGetKeymapBufferReport(1, 28)).toThrow(Rs7ProtocolError)
    expect(() => buildGetKeymapBufferReport(0, 30)).toThrow(Rs7ProtocolError)
    expect(() => buildGetKeymapBufferReport(0, 27)).toThrow(Rs7ProtocolError)
    expect(() => buildGetKeymapBufferReport(756, 28)).toThrow(Rs7ProtocolError)
  })

  it('解析 buffer 响应：12 off_hi off_lo len + 14×[class,id]；校验 offset/长度/越界', () => {
    const data = [0x00, 0x29, 0x00, 0x3a, 0x00, 0x3b, 0x00, 0x3c, 0x00, 0x3d, 0x00, 0x00, 0x00, 0x3e, 0x00, 0x3f, 0x00, 0x40, 0x00, 0x41, 0x00, 0x00, 0x00, 0x42, 0x00, 0x43, 0x00, 0x44]
    const parsed = parseBufferResponse(bufferResponse(0, 28, data))
    expect(parsed.offset).toBe(0)
    expect(parsed.length).toBe(28)
    expect(parsed.actions).toHaveLength(14)
    expect(parsed.actions[0]).toEqual({ keyClass: 0, keyId: 0x29 })
    expect(parsed.actions[13]).toEqual({ keyClass: 0, keyId: 0x44 })
    // 24 字节末块 = 12 键
    expect(parseBufferResponse(bufferResponse(168, 24, data.slice(0, 24))).actions).toHaveLength(12)
    // 末尾全层块（layer3 off=744）
    expect(parseBufferResponse(bufferResponse(744, 24, data.slice(0, 24))).offset).toBe(744)
    expect(() => parseBufferResponse(pad([0x11, 0, 0, 28]))).toThrow(Rs7ProtocolError)
    expect(() => parseBufferResponse(bufferResponse(0, 27, data.slice(0, 27)))).toThrow(Rs7ProtocolError)
    expect(() => parseBufferResponse(bufferResponse(0, 29, data))).toThrow(Rs7ProtocolError)
    expect(() => parseBufferResponse(bufferResponse(756, 28, data))).toThrow(Rs7ProtocolError)
  })

  it('层数 11 → 11 04；写入/重置帧 05/13/06 与严格 ACK 解析', () => {
    expect(bytesToHex(buildGetLayerCountReport())).toBe('11 ' + '00 '.repeat(31).trimEnd())
    expect(parseLayerCountResponse(pad([0x11, 4]))).toBe(4)
    expect(() => parseLayerCountResponse(pad([0x11, 0]))).toThrow(Rs7ProtocolError)
    expect(() => parseLayerCountResponse(pad([0x12, 4]))).toThrow(Rs7ProtocolError)
    expect(bytesToHex(buildSetKeycodeReport(0, 0, 14, { keyClass: 0, keyId: 0x44 }))).toMatch(/^05 00 00 0e 00 44 /)
    expect(bytesToHex(buildSetKeycodeReport(1, 2, 3, { keyClass: 0, keyId: 1 }))).toMatch(/^05 01 02 03 00 01 /)
    // 单键触发点/RT 等 keyClass 特殊键写入允许
    expect(bytesToHex(buildSetKeycodeReport(0, 5, 11, { keyClass: 82, keyId: 33 }))).toMatch(/^05 00 05 0b 52 21 /)
    // 批量 set_buffer（阶段 1 不使用；编码保留）
    const setBuf = buildSetKeymapBufferReport(28, [{ keyClass: 0, keyId: 0x44 }, { keyClass: 0, keyId: 0x45 }])
    expect(bytesToHex(setBuf)).toMatch(/^13 00 1c 04 00 44 00 45 /)
    expect(bytesToHex(buildResetKeymapReport())).toBe('06 ' + '00 '.repeat(31).trimEnd())
    expect(parseAckResponse(pad([0x05, 0, 0, 14, 0, 0x44]), 0x05)).toHaveLength(32)
    expect(parseAckResponse(pad([0x05, 0, 0, 14, 0, 0x44]), 0x05)[5]).toBe(0x44)
    expect(() => parseAckResponse(pad([0x04, 0, 0, 0]), 0x05)).toThrow(Rs7ProtocolError)
    // keycode 响应不应当作 ACK
    expect(() => parseAckResponse(pad([0x04, 0, 0, 0, 0, 0x29]), 0x05)).toThrow(Rs7ProtocolError)
  })

  it('keyAction 校验：keyClass 允许集合；keyClass=0 的 keyId ≤ 0xE7；(0,0) 禁用 / (0,1) 透传合法', () => {
    expect(isValidKeyAction({ keyClass: 0, keyId: 0 })).toBe(true)
    expect(isValidKeyAction({ keyClass: 0, keyId: 1 })).toBe(true)
    expect(isValidKeyAction({ keyClass: 0, keyId: 0xe7 })).toBe(true)
    expect(isValidKeyAction({ keyClass: 0, keyId: 0xe8 })).toBe(false)
    expect(isValidKeyAction({ keyClass: 0, keyId: 256 })).toBe(false)
    expect(isValidKeyAction({ keyClass: 0, keyId: -1 })).toBe(false)
    expect(isValidKeyAction({ keyClass: 82, keyId: 33 })).toBe(true)
    expect(isValidKeyAction({ keyClass: 120, keyId: 9 })).toBe(true)
    expect(isValidKeyAction({ keyClass: 126, keyId: 1 })).toBe(true)
    expect(isValidKeyAction({ keyClass: 1, keyId: 0 })).toBe(false)
    expect(isValidKeyAction({ keyClass: 200, keyId: 0 })).toBe(false)
    expect(() => buildSetKeycodeReport(0, 0, 0, { keyClass: 1, keyId: 0 })).toThrow(Rs7ProtocolError)
    expect(() => buildSetKeycodeReport(4, 0, 0, { keyClass: 0, keyId: 0 })).toThrow(Rs7ProtocolError)
    expect(() => buildSetKeycodeReport(0, 6, 0, { keyClass: 0, keyId: 0 })).toThrow(Rs7ProtocolError)
    expect(() => buildSetKeycodeReport(0, 0, 16, { keyClass: 0, keyId: 0 })).toThrow(Rs7ProtocolError)
  })

  it('分块计划：每层 7 块（6×28 + 24 = 192B）；分组合并对齐 96 键并校验回声偏移/长度', () => {
    expect(layerChunkPlan(0).map((c) => [c.offset, c.length])).toEqual([
      [0, 28], [28, 28], [56, 28], [84, 28], [112, 28], [140, 28], [168, 24],
    ])
    expect(layerChunkPlan(3).map((c) => [c.offset, c.length])).toEqual([
      [576, 28], [604, 28], [632, 28], [660, 28], [688, 28], [716, 28], [744, 24],
    ])
    const makeResponses = (layer: number) => layerChunkPlan(layer).map((chunk) => ({
      offset: chunk.offset,
      length: chunk.length,
      actions: Array.from({ length: chunk.length / 2 }, (_, index) => ({ keyClass: 0, keyId: (index + 1) & 0x7f })),
    }))
    const actions = mergeLayerChunks(1, makeResponses(1))
    expect(actions).toHaveLength(96)
    expect(actions[0]).toEqual({ keyClass: 0, keyId: 1 })
    expect(actions[84]).toEqual({ keyClass: 0, keyId: 1 })
    expect(actions[95]).toEqual({ keyClass: 0, keyId: 12 })
    // 回声偏移错误 → 拒绝（避免多读者并发时错位拼层）
    const wrongOffset = makeResponses(0)
    wrongOffset[1] = { ...wrongOffset[1]!, offset: 0 }
    expect(() => mergeLayerChunks(0, wrongOffset)).toThrow(Rs7ProtocolError)
    const wrongLength = makeResponses(0)
    wrongLength[6] = { ...wrongLength[6]!, length: 28 }
    expect(() => mergeLayerChunks(0, wrongLength)).toThrow(Rs7ProtocolError)
    expect(() => mergeLayerChunks(0, makeResponses(0).slice(0, 6))).toThrow(Rs7ProtocolError)
  })

  it('actions ↔ keys 双向转换：row-major；diff 按 cell 索引；键数校验', () => {
    const keys = actionsToKeymapKeys(defaultKeymapKeys())
    expect(keys).toHaveLength(96)
    expect(keys[0]).toEqual({ row: 0, col: 0, keyClass: 0, keyId: 0x29 })
    expect(keys[15]).toEqual({ row: 0, col: 15, keyClass: 0, keyId: 0x4c })
    expect(keys[91]).toEqual({ row: 5, col: 11, keyClass: 82, keyId: 33 })
    expect(keymapCellIndex(5, 15)).toBe(95)
    const back = keymapKeysToActions(keys)
    expect(back).toEqual(defaultKeymapKeys())
    // 缺项补 (0,0)
    expect(keymapKeysToActions([{ row: 0, col: 0, keyClass: 0, keyId: 0x29 }])[1]).toEqual({ keyClass: 0, keyId: 0 })
    expect(keymapKeysToActions([{ row: 0, col: 0, keyClass: 0, keyId: 0x29 }])).toHaveLength(96)
    // diff：只报告变化单元
    const changed = defaultKeymapKeys()
    changed[14] = { keyClass: 0, keyId: 0x44 }
    changed[95] = { keyClass: 0, keyId: 0 }
    expect(diffKeyActions(defaultKeymapKeys(), changed)).toEqual([14, 95])
    expect(diffKeyActions(defaultKeymapKeys(), defaultKeymapKeys())).toEqual([])
  })

  it('响应分类：按首字节识别 keycode/buffer/layer-count/ack/default-buffer/other', () => {
    expect(classifyKeymapResponse(pad([0x04, 0, 0, 0]))).toBe('keycode')
    expect(classifyKeymapResponse(pad([0x12, 0, 0, 28]))).toBe('buffer')
    expect(classifyKeymapResponse(pad([0x11, 4]))).toBe('layer-count')
    expect(classifyKeymapResponse(pad([0x05, 0, 0, 0]))).toBe('ack')
    expect(classifyKeymapResponse(pad([0x06]))).toBe('ack')
    expect(classifyKeymapResponse(pad([0x13, 0, 0, 4]))).toBe('ack')
    expect(classifyKeymapResponse(pad([0x1e, 0, 0, 28]))).toBe('default-buffer')
    expect(classifyKeymapResponse(pad([0xff, 0, 0, 28]))).toBe('other')
    expect(classifyKeymapResponse(new Uint8Array(10))).toBe('other')
  })
})
