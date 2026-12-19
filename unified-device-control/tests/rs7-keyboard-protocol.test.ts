import { describe, expect, it } from 'vitest'
import {
  buildGetLightingReport,
  buildGetReportRateReport,
  buildSetLightingReport,
  buildSetReportRateReport,
  bytesToHex,
  classifyRs7Response,
  normalizeRs7Report,
  parseLightingReport,
  parseReportRateReport,
  reportRateFromCode,
  reportRateToCode,
  RS7_REPORT_SIZE,
  Rs7ProtocolError,
} from '../electron/main/adapters/atk/rs7-keyboard-protocol'

function pad(prefix: number[]): Uint8Array {
  const report = new Uint8Array(RS7_REPORT_SIZE)
  report.set(prefix.slice(0, RS7_REPORT_SIZE), 0)
  return report
}

describe('S6-R1 RS7 键盘 32B 报告协议', () => {
  it('回报率 GET 报告字节：02 96 22 00...', () => {
    expect(bytesToHex(buildGetReportRateReport())).toBe('02 96 22 ' + '00 '.repeat(29).trimEnd())
    expect(buildGetReportRateReport()).toHaveLength(RS7_REPORT_SIZE)
  })

  it('回报率 SET 报告字节（抓包向量：03 96 22 02 = 2000Hz）', () => {
    expect(bytesToHex(buildSetReportRateReport(2000)).startsWith('03 96 22 02 ')).toBe(true)
    expect(bytesToHex(buildSetReportRateReport(1000))).toBe('03 96 22 01 ' + '00 '.repeat(28).trimEnd())
    expect(bytesToHex(buildSetReportRateReport(4000))).toBe('03 96 22 04 ' + '00 '.repeat(28).trimEnd())
    expect(bytesToHex(buildSetReportRateReport(8000))).toBe('03 96 22 08 ' + '00 '.repeat(28).trimEnd())
  })

  it('回报率编码表与静态定义一致：1/2/4/8 = 1000/2000/4000/8000', () => {
    expect(reportRateToCode(1000)).toBe(1)
    expect(reportRateToCode(2000)).toBe(2)
    expect(reportRateToCode(4000)).toBe(4)
    expect(reportRateToCode(8000)).toBe(8)
    expect(reportRateFromCode(2)).toBe(2000)
    expect(reportRateFromCode(3)).toBeUndefined()
    expect(() => reportRateToCode(500)).toThrow(Rs7ProtocolError)
  })

  it('解析回报率响应（抓包 GET 响应族：02 96 22 <code>）', () => {
    expect(parseReportRateReport(pad([0x02, 0x96, 0x22, 0x02]))).toBe(2000)
    expect(parseReportRateReport(pad([0x02, 0x96, 0x22, 0x08]))).toBe(8000)
  })

  it('node-hid 读回带前导 0x00 的 33 字节可归一化', () => {
    const raw = new Uint8Array(33)
    raw.set(pad([0x02, 0x96, 0x22, 0x04]), 1)
    expect(parseReportRateReport(raw)).toBe(4000)
    expect(normalizeRs7Report(raw)[0]).toBe(0x02)
  })

  it('灯光 GET 报告字节：08 41 00...', () => {
    expect(bytesToHex(buildGetLightingReport())).toBe('08 41 ' + '00 '.repeat(30).trimEnd())
  })

  it('灯光 SET 报告与抓包帧一致：07 41 13 00 7f ff 00 00 64 00...', () => {
    const report = buildSetLightingReport({
      effect: 0x13,
      speed: 0x7f,
      color: { r: 0xff, g: 0x00, b: 0x00 },
      brightness: 0x64,
    })
    expect(bytesToHex(report)).toBe('07 41 13 00 7f ff 00 00 64 ' + '00 '.repeat(23).trimEnd())
  })

  it('解析灯光响应：08 41 17 00 7f ff 00 00 64 ...', () => {
    const lighting = parseLightingReport(pad([0x08, 0x41, 0x17, 0x00, 0x7f, 0xff, 0x00, 0x00, 0x64]))
    expect(lighting).toEqual({
      effect: 0x17,
      speed: 0x7f,
      color: { r: 0xff, g: 0x00, b: 0x00 },
      brightness: 0x64,
    })
  })

  it('响应分类：回报率 / 灯光 / 其它', () => {
    expect(classifyRs7Response(pad([0x02, 0x96, 0x22, 0x01]))).toBe('report-rate')
    expect(classifyRs7Response(pad([0x08, 0x41, 0x17]))).toBe('lighting')
    expect(classifyRs7Response(pad([0x03, 0x96, 0x22, 0x01]))).toBe('other')
    expect(classifyRs7Response(pad([0x00]))).toBe('other')
  })

  it('拒绝非法长度、命令与字段范围', () => {
    expect(() => normalizeRs7Report(new Uint8Array(31))).toThrow(Rs7ProtocolError)
    expect(() => parseReportRateReport(pad([0x08, 0x41, 0x17]))).toThrow(Rs7ProtocolError)
    expect(() => parseLightingReport(pad([0x02, 0x96, 0x22, 0x01]))).toThrow(Rs7ProtocolError)
    expect(() => parseReportRateReport(pad([0x02, 0x96, 0x22, 0x03]))).toThrow(Rs7ProtocolError)
    expect(() =>
      buildSetLightingReport({ effect: -1, speed: 0, color: { r: 0, g: 0, b: 0 }, brightness: 0 }),
    ).toThrow(Rs7ProtocolError)
    expect(() => buildSetReportRateReport(1234)).toThrow(Rs7ProtocolError)
  })
})
