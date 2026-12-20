import { describe, expect, it } from 'vitest'
import {
  advancedModeName,
  buildGetAdvancedSlotReport,
  buildGetDeadbandReport,
  buildGetOneRtReport,
  buildGetOneTravelReport,
  buildGetRtBufferReport,
  buildGetTravelBufferReport,
  buildSetDeadbandReport,
  buildSetOneRtReport,
  buildSetOneTravelReport,
  magneticAckMatcher,
  magneticCellIndex,
  magneticKeysToValues,
  magneticMmToRaw,
  magneticRawToMm,
  magneticValuesToKeys,
  parseAdvancedSlotResponse,
  parseDeadbandResponse,
  parseOneRtResponse,
  parseOneTravelResponse,
  parseRtBufferResponse,
  parseTravelBufferResponse,
  RS7_ADVANCED_SLOT_COUNT,
  RS7_MAGNETIC_RANGES,
  rtChunkPlan,
  socdManagedIndices,
  travelChunkPlan,
} from '../electron/main/adapters/atk/rs7-magnetic-protocol'
import { bytesToHex, Rs7ProtocolError } from '../electron/main/adapters/atk/rs7-keyboard-protocol'

function pad(values: number[], length = 32): Uint8Array {
  const report = new Uint8Array(length)
  report.set(values.slice(0, length), 0)
  return report
}

function be(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff]
}

describe('RS7 磁轴协议：单位换算与范围校验（×0.01mm）', () => {
  it('mm ↔ raw：150=1.50、50=0.50、16=0.16、30=0.30、80=0.80；2 位小数', () => {
    expect(RS7_MAGNETIC_RANGES.travel).toEqual({ min: 0.1, max: 3.4, step: 0.02, unit: 'mm' })
    expect(RS7_MAGNETIC_RANGES.rt).toEqual({ min: 0.02, max: 3.4, step: 0.02, unit: 'mm' })
    expect(RS7_MAGNETIC_RANGES.deadband).toEqual({ min: 0.02, max: 0.5, step: 0.02, unit: 'mm' })
    expect(magneticMmToRaw(1.5)).toBe(150)
    expect(magneticMmToRaw(0.5)).toBe(50)
    expect(magneticMmToRaw(0.16)).toBe(16)
    expect(magneticMmToRaw(0.02)).toBe(2)
    expect(magneticMmToRaw(3.4)).toBe(340)
    expect(magneticRawToMm(150)).toBe(1.5)
    expect(magneticRawToMm(16)).toBe(0.16)
    expect(magneticRawToMm(2)).toBe(0.02)
    expect(magneticRawToMm(339)).toBe(3.39)
  })

  it('SET travel 帧：03 96 03 row col apc_hi apc_lo；范围 0.10–3.40、步进 0.02', () => {
    expect(bytesToHex(buildSetOneTravelReport(0, 14, 2.0))).toMatch(/^03 96 03 00 0e 00 c8 /)
    expect(bytesToHex(buildSetOneTravelReport(0, 14, 1.5))).toMatch(/^03 96 03 00 0e 00 96 /)
    expect(bytesToHex(buildSetOneTravelReport(3, 1, 0.3))).toMatch(/^03 96 03 03 01 00 1e /)
    expect(bytesToHex(buildSetOneTravelReport(5, 15, 3.4))).toMatch(/^03 96 03 05 0f 01 54 /)
    // 范围外 / 非步进 / 3 位小数 / 非数字
    expect(() => buildSetOneTravelReport(0, 0, 0.08)).toThrow(Rs7ProtocolError)
    expect(() => buildSetOneTravelReport(0, 0, 3.42)).toThrow(/触发点 取值必须是 0.10–3.40 mm/)
    expect(() => buildSetOneTravelReport(0, 0, 1.51)).toThrow(/触发点 步进必须是 0.02 mm/)
    expect(() => buildSetOneTravelReport(0, 0, 1.555)).toThrow(/触发点 精度最多 2 位小数/)
    expect(() => buildSetOneTravelReport(0, 0, Number.NaN)).toThrow(/触发点 必须是数字/)
    expect(() => buildSetOneTravelReport(6, 0, 1.5)).toThrow(/按键位置不合法/)
    expect(() => buildSetOneTravelReport(0, 16, 1.5)).toThrow(/按键位置不合法/)
  })

  it('SET RT 帧：03 96 07 row col on rel_hi rel_lo press_hi press_lo；范围 0.02–3.40', () => {
    // researcher E4 实测：0.60mm → 03 96 07 00 0e 01 00 3c 00 3c；恢复 0.50mm → ...01 00 32 00 32
    expect(bytesToHex(buildSetOneRtReport(0, 14, { on: true, press: 0.6, release: 0.6 }))).toMatch(/^03 96 07 00 0e 01 00 3c 00 3c /)
    expect(bytesToHex(buildSetOneRtReport(0, 14, { on: true, press: 0.5, release: 0.5 }))).toMatch(/^03 96 07 00 0e 01 00 32 00 32 /)
    expect(bytesToHex(buildSetOneRtReport(2, 3, { on: false, press: 0.5, release: 0.5 }))).toMatch(/^03 96 07 02 03 00 00 32 00 32 /)
    expect(() => buildSetOneRtReport(0, 0, { on: true, press: 0.0, release: 0.5 })).toThrow(/快速触发按下值 取值必须是 0.02–3.40 mm/)
    expect(() => buildSetOneRtReport(0, 0, { on: true, press: 0.5, release: 0.52 })).not.toThrow()
    expect(() => buildSetOneRtReport(0, 0, { on: true, press: 0.51, release: 0.5 })).toThrow(/步进/)
    expect(() => buildSetOneRtReport(0, 0, { on: true, press: 0.5, release: 3.42 })).toThrow(/范围|取值/)
    expect(() => buildSetOneRtReport(0, 0, { on: 'yes' as unknown as boolean, press: 0.5, release: 0.5 })).toThrow(/布尔/)
  })

  it('SET deadband 帧：03 96 0b top_hi top_lo bot_hi bot_lo；E4 实测 20/20 与恢复 16/16', () => {
    expect(bytesToHex(buildSetDeadbandReport({ top: 0.2, bottom: 0.2 }))).toMatch(/^03 96 0b 00 14 00 14 /)
    expect(bytesToHex(buildSetDeadbandReport({ top: 0.16, bottom: 0.16 }))).toMatch(/^03 96 0b 00 10 00 10 /)
    expect(bytesToHex(buildSetDeadbandReport({ top: 0.02, bottom: 0.5 }))).toMatch(/^03 96 0b 00 02 00 32 /)
    expect(() => buildSetDeadbandReport({ top: 0.52, bottom: 0.2 })).toThrow(/死区顶部 取值必须是 0.02–0.50 mm/)
    expect(() => buildSetDeadbandReport({ top: 0.2, bottom: 0.21 })).toThrow(/步进/)
    expect(() => buildSetDeadbandReport({ top: 0, bottom: 0.2 })).toThrow(/取值/)
  })
})

describe('RS7 磁轴 GET 帧与解析（键序号 offset/size；data 从 raw[8] 起）', () => {
  it('GET travel buffer：02 96 0d 00 00 off_hi off_lo size；解析回显 + size×2B BE', () => {
    const frame = buildGetTravelBufferReport(0, 12)
    expect(bytesToHex(frame)).toMatch(/^02 96 0d 00 00 00 00 0c /)
    expect(bytesToHex(buildGetTravelBufferReport(24, 12))).toMatch(/^02 96 0d 00 00 00 18 0c /)
    expect(bytesToHex(buildGetTravelBufferReport(95, 1))).toMatch(/^02 96 0d 00 00 00 5f 01 /)
    expect(() => buildGetTravelBufferReport(0, 13)).toThrow(/1–12 键/)
    expect(() => buildGetTravelBufferReport(0, 0)).toThrow(/1–12 键/)
    expect(() => buildGetTravelBufferReport(90, 12)).toThrow(/越界/)
    expect(() => buildGetTravelBufferReport(96, 1)).toThrow(/偏移/)
    // 解析：全 150（00 96）
    const response = pad([0x02, 0x96, 0x0d, 0x00, 0x00, 0x00, 0x00, 0x0c, ...Array(12).fill(0).flatMap(() => [0x00, 0x96])])
    const parsed = parseTravelBufferResponse(response, 0, 12)
    expect(parsed).toEqual({ offset: 0, size: 12, points: Array.from({ length: 12 }, () => 1.5) })
    // 特殊值 30 / 80（00 1e / 00 50）
    const special = pad([0x02, 0x96, 0x0d, 0x00, 0x00, 0x00, 0x31, 0x01, 0x00, 0x1e])
    expect(parseTravelBufferResponse(special, 49, 1).points).toEqual([0.3])
    const ctrl = pad([0x02, 0x96, 0x0d, 0x00, 0x00, 0x00, 0x50, 0x01, 0x00, 0x50])
    expect(parseTravelBufferResponse(ctrl, 80, 1).points).toEqual([0.8])
    // 回声不匹配（offset/size）→ 拒绝
    expect(() => parseTravelBufferResponse(response, 12, 12)).toThrow(/回声不匹配/)
    expect(() => parseTravelBufferResponse(response, 0, 4)).toThrow(/回声不匹配/)
    expect(() => parseTravelBufferResponse(pad([0x02, 0x96, 0x0e, 0, 0, 0, 0, 12]), 0, 12)).toThrow(Rs7ProtocolError)
  })

  it('GET RT buffer：02 96 0e ...；解析 on+release BE+press BE（5B/键）', () => {
    expect(bytesToHex(buildGetRtBufferReport(0, 4))).toMatch(/^02 96 0e 00 00 00 00 04 /)
    const response = pad([
      0x02, 0x96, 0x0e, 0x00, 0x00, 0x00, 0x00, 0x04,
      0x01, ...be(50), ...be(50),
      0x01, ...be(50), ...be(50),
      0x01, ...be(80), ...be(80),
      0x00, ...be(50), ...be(50),
    ])
    const parsed = parseRtBufferResponse(response, 0, 4)
    expect(parsed.offset).toBe(0)
    expect(parsed.size).toBe(4)
    expect(parsed.rts).toEqual([
      { on: true, release: 0.5, press: 0.5 },
      { on: true, release: 0.5, press: 0.5 },
      { on: true, release: 0.8, press: 0.8 },
      { on: false, release: 0.5, press: 0.5 },
    ])
    // researcher 实测：index33 Q on=0/50/50；index80 LCtrl 1/80/80
    const q = pad([0x02, 0x96, 0x0e, 0, 0, 0, 0x21, 0x01, 0x00, ...be(50), ...be(50)])
    expect(parseRtBufferResponse(q, 33, 1).rts).toEqual([{ on: false, release: 0.5, press: 0.5 }])
    const ctrl = pad([0x02, 0x96, 0x0e, 0, 0, 0, 0x50, 0x01, 0x01, ...be(80), ...be(80)])
    expect(parseRtBufferResponse(ctrl, 80, 1).rts).toEqual([{ on: true, release: 0.8, press: 0.8 }])
    expect(() => parseRtBufferResponse(response, 0, 5)).toThrow(/回声不匹配/)
    expect(() => buildGetRtBufferReport(0, 5)).toThrow(/1–4 键/)
    // 非法 on 值
    const bad = pad([0x02, 0x96, 0x0e, 0, 0, 0, 0, 1, 0x02, ...be(50), ...be(50)])
    expect(() => parseRtBufferResponse(bad, 0, 1)).toThrow(/开关值非法/)
  })

  it('GET deadband：02 96 0b → top/bottom BE；解析 16/16 与 20/20', () => {
    expect(bytesToHex(buildGetDeadbandReport())).toMatch(/^02 96 0b 00 /)
    expect(parseDeadbandResponse(pad([0x02, 0x96, 0x0b, 0x00, 0x10, 0x00, 0x10]))).toEqual({ top: 0.16, bottom: 0.16 })
    expect(parseDeadbandResponse(pad([0x02, 0x96, 0x0b, 0x00, 0x14, 0x00, 0x14]))).toEqual({ top: 0.2, bottom: 0.2 })
    expect(() => parseDeadbandResponse(pad([0x02, 0x96, 0x03, 0x00, 0x10, 0x00, 0x10]))).toThrow(Rs7ProtocolError)
  })

  it('GET 单键 travel / RT：02 96 03/07 row col → 值；坐标回显校验', () => {
    expect(bytesToHex(buildGetOneTravelReport(0, 14))).toMatch(/^02 96 03 00 0e /)
    expect(parseOneTravelResponse(pad([0x02, 0x96, 0x03, 0x00, 0x0e, 0x00, 0x96]), 0, 14)).toBe(1.5)
    expect(parseOneTravelResponse(pad([0x02, 0x96, 0x03, 0x00, 0x0e, 0x00, 0xc8]), 0, 14)).toBe(2)
    expect(() => parseOneTravelResponse(pad([0x02, 0x96, 0x03, 0x00, 0x0d, 0x00, 0x96]), 0, 14)).toThrow(/坐标不匹配/)
    expect(() => parseOneTravelResponse(pad([0x02, 0x96, 0x07, 0x00, 0x0e, 0x01, 0x00, 0x96]), 0, 14)).toThrow(Rs7ProtocolError)
    expect(bytesToHex(buildGetOneRtReport(3, 1))).toMatch(/^02 96 07 03 01 /)
    expect(parseOneRtResponse(pad([0x02, 0x96, 0x07, 0x00, 0x0e, 0x01, 0x00, 0x3c, 0x00, 0x3c]), 0, 14)).toEqual({ on: true, release: 0.6, press: 0.6 })
    expect(parseOneRtResponse(pad([0x02, 0x96, 0x07, 0x02, 0x03, 0x00, 0x00, 0x32, 0x00, 0x32]), 2, 3)).toEqual({ on: false, release: 0.5, press: 0.5 })
    expect(() => parseOneRtResponse(pad([0x02, 0x96, 0x07, 0x00, 0x0d, 0x01, 0x00, 0x32, 0x00, 0x32]), 0, 14)).toThrow(/坐标不匹配/)
    expect(() => buildGetOneTravelReport(6, 0)).toThrow(/按键位置不合法/)
  })

  it('分块计划：travel 8×12 键；RT 24×4 键（覆盖 96 键）', () => {
    const travel = travelChunkPlan()
    expect(travel).toHaveLength(8)
    expect(travel[0]).toEqual({ offset: 0, size: 12 })
    expect(travel[7]).toEqual({ offset: 84, size: 12 })
    expect(travel.reduce((sum, c) => sum + c.size, 0)).toBe(96)
    const rt = rtChunkPlan()
    expect(rt).toHaveLength(24)
    expect(rt[0]).toEqual({ offset: 0, size: 4 })
    expect(rt[23]).toEqual({ offset: 92, size: 4 })
    expect(rt.reduce((sum, c) => sum + c.size, 0)).toBe(96)
  })

  it('值 ↔ 键列表转换：96 项 row-major；缺项补 0', () => {
    const travels: number[] = Array.from({ length: 96 }, () => 1.5)
    const rts = Array.from({ length: 96 }, () => ({ on: true, press: 0.5, release: 0.5 }))
    travels[49] = 0.3
    travels[51] = 0.3
    travels[80] = 0.8
    rts[80] = { on: true, press: 0.8, release: 0.8 }
    rts[33] = { on: false, press: 0.5, release: 0.5 }
    const keys = magneticValuesToKeys({ travels, rts, deadband: { top: 0.16, bottom: 0.16 } })
    expect(keys).toHaveLength(96)
    expect(keys[0]).toEqual({ row: 0, col: 0, point: 1.5, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
    // 49=(3,1) A；51=(3,3) D；80=(5,0) LCtrl；33=(2,1) Q
    expect(keys[49]).toEqual({ row: 3, col: 1, point: 0.3, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
    expect(keys[51]).toEqual({ row: 3, col: 3, point: 0.3, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
    expect(keys[80]).toEqual({ row: 5, col: 0, point: 0.8, pressRt: 0.8, releaseRt: 0.8, rtOn: true })
    expect(keys[33]).toEqual({ row: 2, col: 1, point: 1.5, pressRt: 0.5, releaseRt: 0.5, rtOn: false })
    expect(magneticCellIndex(5, 15)).toBe(95)
    const back = magneticKeysToValues(keys, { top: 0.16, bottom: 0.16 })
    expect(back.travels).toEqual(travels)
    expect(back.rts).toEqual(rts)
    expect(back.deadband).toEqual({ top: 0.16, bottom: 0.16 })
  })

  it('写入 ACK 匹配：回显整条 TX 前缀（忽略设备后续推送/噪声）', () => {
    const travel = buildSetOneTravelReport(0, 14, 2.0)
    const matchTravel = magneticAckMatcher(travel, 7)
    expect(matchTravel(pad(Array.from(travel.slice(0, 7))))).toBe(true)
    // 设备随后推送 02 96 03 ... 不属于 ACK
    expect(matchTravel(pad([0x02, 0x96, 0x03, 0x00, 0x0e, 0x00, 0xc8]))).toBe(false)
    expect(matchTravel(pad([0x03, 0x96, 0x03, 0x00, 0x0e, 0x00, 0x96]))).toBe(false)
    const rt = buildSetOneRtReport(0, 14, { on: true, press: 0.6, release: 0.6 })
    expect(magneticAckMatcher(rt, 10)(pad(Array.from(rt.slice(0, 10))))).toBe(true)
    expect(magneticAckMatcher(rt, 10)(pad([0x03, 0x96, 0x07, 0x00, 0x0e, 0x01, 0x00, 0x32, 0x00, 0x32]))).toBe(false)
    const db = buildSetDeadbandReport({ top: 0.2, bottom: 0.2 })
    expect(magneticAckMatcher(db, 7)(pad([0x03, 0x96, 0x0b, 0x00, 0x14, 0x00, 0x14]))).toBe(true)
  })
})

describe('RS7 高级动作槽（SOCD 管理键；只读 0x20）', () => {
  it('GET 帧 02 96 20 00 00 01 index；解析 SOCD_BALANCE / SOCD 槽与空槽', () => {
    expect(bytesToHex(buildGetAdvancedSlotReport(0))).toMatch(/^02 96 20 00 00 01 00 /)
    expect(() => buildGetAdvancedSlotReport(20)).toThrow(/0–19/)
    expect(RS7_ADVANCED_SLOT_COUNT).toBe(20)
    // 真机实测 slot0：02 96 20 00 00 01 00 05 00 00 1e 00 01 03 03 03 01 00
    const slot0 = parseAdvancedSlotResponse(pad([0x02, 0x96, 0x20, 0x00, 0x00, 0x01, 0x00, 0x05, 0x00, 0x00, 0x1e, 0x00, 0x01, 0x03, 0x03, 0x03, 0x01, 0x00]), 0)
    expect(slot0).toEqual({ index: 0, mode: 5, modeName: 'SOCD_BALANCE', id: 0, key1: { row: 3, col: 3 }, key2: { row: 3, col: 1 }, point: 0.3, withGlobal: false, rt: true, layer: 0 })
    // slot1：mode=2 SOCD id=1 point=150 rt=0 key1=(4,0) key2=(4,2)
    const slot1 = parseAdvancedSlotResponse(pad([0x02, 0x96, 0x20, 0x00, 0x00, 0x01, 0x01, 0x02, 0x01, 0x00, 0x96, 0x00, 0x00, 0x04, 0x00, 0x04, 0x02, 0x00]), 1)
    expect(slot1).toEqual({ index: 1, mode: 2, modeName: 'SOCD', id: 1, key1: { row: 4, col: 0 }, key2: { row: 4, col: 2 }, point: 1.5, withGlobal: false, rt: false, layer: 0 })
    const slot2 = parseAdvancedSlotResponse(pad([0x02, 0x96, 0x20, 0x00, 0x00, 0x01, 0x02, 0x02, 0x02, 0x00, 0x96, 0x00, 0x00, 0x02, 0x01, 0x02, 0x03, 0x00]), 2)
    expect(slot2?.key1).toEqual({ row: 2, col: 1 })
    expect(slot2?.key2).toEqual({ row: 2, col: 3 })
    // 空槽：mode=0 → null；索引不匹配 → 抛错；空槽 ff 键
    expect(parseAdvancedSlotResponse(pad([0x02, 0x96, 0x20, 0x00, 0x00, 0x01, 0x03, 0x00, 0xff, 0x00, 0x96, 0x01, 0x00, 0xff, 0xff, 0xff, 0xff, 0x00]), 3)).toBeNull()
    expect(() => parseAdvancedSlotResponse(pad([0x02, 0x96, 0x20, 0x00, 0x00, 0x01, 0x03, 0x00]), 2)).toThrow(/索引不匹配/)
    expect(() => parseAdvancedSlotResponse(pad([0x02, 0x96, 0x0d, 0x00, 0x00, 0x01, 0x00]), 0)).toThrow(Rs7ProtocolError)
    expect(advancedModeName(2)).toBe('SOCD')
    expect(advancedModeName(5)).toBe('SOCD_BALANCE')
    expect(advancedModeName(99)).toBe('UNKNOWN')
  })

  it('SOCD 管理键集合：仅 SOCD* 槽的 key1/key2；RS/OKS/AKS 槽不算', () => {
    const slots = [
      { index: 0, mode: 5, modeName: 'SOCD_BALANCE' as const, id: 0, key1: { row: 3, col: 3 }, key2: { row: 3, col: 1 }, point: 0.3, withGlobal: false, rt: true, layer: 0 },
      { index: 1, mode: 2, modeName: 'SOCD' as const, id: 1, key1: { row: 4, col: 0 }, key2: { row: 4, col: 2 }, point: 1.5, withGlobal: false, rt: false, layer: 0 },
      { index: 2, mode: 2, modeName: 'SOCD' as const, id: 2, key1: { row: 2, col: 1 }, key2: { row: 2, col: 3 }, point: 1.5, withGlobal: false, rt: false, layer: 0 },
      { index: 3, mode: 1, modeName: 'RS' as const, id: 3, key1: { row: 0, col: 0 }, key2: { row: 0, col: 1 }, point: 1.5, withGlobal: true, rt: false, layer: 0 },
      { index: 4, mode: 6, modeName: 'OKS' as const, id: 4, key1: null, key2: null, point: 1.5, withGlobal: false, rt: false, layer: 0 },
    ]
    const managed = socdManagedIndices(slots)
    // A(3,1)=49、D(3,3)=51、LShift(4,0)=64、Z(4,2)=66、Q(2,1)=33、E(2,3)=35
    expect([...managed].sort((a, b) => a - b)).toEqual([33, 35, 49, 51, 64, 66])
    expect(managed.has(0)).toBe(false)
    expect(socdManagedIndices([]).size).toBe(0)
  })
})
