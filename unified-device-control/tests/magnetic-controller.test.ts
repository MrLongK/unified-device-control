import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Rs7TransportError } from '../electron/main/adapters/atk/rs7-keyboard-transport'
import { magneticCellIndex } from '../electron/main/adapters/atk/rs7-magnetic-protocol'
import { MAGNETIC_WRITE_E4_VERIFIED, type KeymapTransport } from '../electron/main/control/keymap-controller'
import { MagneticController } from '../electron/main/control/magnetic-controller'
import { MagneticBaselineStore } from '../electron/main/keymap/store'
import type { IdentityResult, KeyboardMagneticChangeInput, KeyboardMagneticChangeResult } from '../electron/shared/contracts'

const DEVICE_KEY = 'hid:373b:1044:atk-rs7-rgb'
const MODEL = 'atk.aero-rs7-rgb'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-magnetic-ctrl-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function frameOf(values: number[]): Uint8Array {
  const frame = new Uint8Array(32)
  frame.set(values.slice(0, 32), 0)
  return frame
}

function frameHex(frame: Uint8Array): string {
  return Array.from(frame.slice(0, 10), (value) => value.toString(16).padStart(2, '0')).join(' ').replace(/( 00)+$/, '')
}

type MagneticBehavior = 'normal' | 'wrongTravelOnce' | 'wrongRtOnce' | 'wrongDeadbandOnce' | 'alwaysWrong' | 'ignoreTravelOnce'

interface RawRt { on: number; release: number; press: number }

interface FakeSlot {
  index: number
  mode: number
  id: number
  point: number
  rt: number
  withGlobal: number
  key1: { row: number; col: number } | null
  key2: { row: number; col: number } | null
  layer: number
}

/** 伪 RS7 磁轴：96 键 travel/RT + deadband + 高级槽；SOCD 槽的 key1/key2 值由槽决定（直接写被覆盖）。 */
class FakeMagneticDevice {
  travels: number[] = Array.from({ length: 96 }, () => 150)
  rts: RawRt[] = Array.from({ length: 96 }, () => ({ on: 1, release: 50, press: 50 }))
  deadband = { top: 16, bottom: 16 }
  slots: FakeSlot[] = []
  writeFrames: Uint8Array[] = []
  openCount = 0
  private behaviorUsed = false
  writeBehavior: MagneticBehavior = 'normal'

  constructor() {
    // 当前设备状态（researcher 只读 + lead 复核）：
    // travel: 49(A)=30、51(D)=30（slot0 SOCD_BALANCE point=30）、80(LCtrl)=80；其余 150
    // RT: 33(Q)/35(E)/64(LShift)/66(Z) on=0（slot rt=0）、80 on=1/80/80；其余 1/50/50
    this.travels[80] = 80
    this.rts[80] = { on: 1, release: 80, press: 80 }
    for (const index of [33, 35, 64, 66]) this.rts[index] = { on: 0, release: 50, press: 50 }
    this.slots = [
      { index: 0, mode: 5, id: 0, point: 30, rt: 1, withGlobal: 0, key1: { row: 3, col: 3 }, key2: { row: 3, col: 1 }, layer: 0 },
      { index: 1, mode: 2, id: 1, point: 150, rt: 0, withGlobal: 0, key1: { row: 4, col: 0 }, key2: { row: 4, col: 2 }, layer: 0 },
      { index: 2, mode: 2, id: 2, point: 150, rt: 0, withGlobal: 0, key1: { row: 2, col: 1 }, key2: { row: 2, col: 3 }, layer: 0 },
    ]
  }

  arm(behavior: MagneticBehavior): void {
    this.writeBehavior = behavior
    this.behaviorUsed = false
  }

  /** SOCD 管理键 → 槽（模拟槽覆盖：这些键的 travel/RT 由槽 point/rt 决定）。 */
  private slotFor(index: number): FakeSlot | undefined {
    function matches(key: { row: number; col: number } | null): boolean {
      return key !== null && key.row === Math.floor(index / 16) && key.col === index % 16
    }
    return this.slots.find((slot) => slot.mode >= 2 && slot.mode <= 5 && (matches(slot.key1) || matches(slot.key2)))
  }

  effectiveTravel(index: number): number {
    const slot = this.slotFor(index)
    return slot ? slot.point : (this.travels[index] ?? 150)
  }

  effectiveRt(index: number): RawRt {
    // 槽 rt 只控制 on/off；press/release 保持设备当前值（真机：A/D on=1、Q/E/LShift/Z on=0，press/release 均 50）
    const base = this.rts[index] ?? { on: 1, release: 50, press: 50 }
    const slot = this.slotFor(index)
    return slot ? { on: slot.rt, release: base.release, press: base.press } : base
  }

  open(): KeymapTransport {
    const transport: KeymapTransport = {
      send: (): Promise<void> => Promise.reject(new Error('FakeMagneticDevice 不使用 send')),
      exchange: (): Promise<Uint8Array> => Promise.reject(new Error('FakeMagneticDevice 不使用 exchange')),
      exchangeMatch: (report: Uint8Array, match: (raw: Uint8Array) => boolean): Promise<Uint8Array> => {
        try {
          const response = this.respond(report)
          if (match(response)) return Promise.resolve(response)
          return Promise.reject(new Rs7TransportError('PROTOCOL_TIMEOUT', '模拟响应未匹配'))
        } catch (error) {
          return Promise.reject(error instanceof Error ? error : new Error(String(error)))
        }
      },
      close: (): Promise<void> => Promise.resolve(),
    }
    return transport
  }

  private respond(report: Uint8Array): Uint8Array {
    const command = report[0]
    if (command === 0x02 && report[1] === 0x96) {
      const sub = report[2]
      if (sub === 0x0d) {
        const offset = ((report[5] ?? 0) << 8) | (report[6] ?? 0)
        const size = report[7] ?? 0
        const data: number[] = []
        for (let i = 0; i < size; i += 1) {
          const raw = this.effectiveTravel(offset + i)
          data.push((raw >> 8) & 0xff, raw & 0xff)
        }
        return frameOf([0x02, 0x96, 0x0d, 0x00, 0x00, (offset >> 8) & 0xff, offset & 0xff, size, ...data])
      }
      if (sub === 0x0e) {
        const offset = ((report[5] ?? 0) << 8) | (report[6] ?? 0)
        const size = report[7] ?? 0
        const data: number[] = []
        for (let i = 0; i < size; i += 1) {
          const rt = this.effectiveRt(offset + i)
          data.push(rt.on, (rt.release >> 8) & 0xff, rt.release & 0xff, (rt.press >> 8) & 0xff, rt.press & 0xff)
        }
        return frameOf([0x02, 0x96, 0x0e, 0x00, 0x00, (offset >> 8) & 0xff, offset & 0xff, size, ...data])
      }
      if (sub === 0x0b) return frameOf([0x02, 0x96, 0x0b, (this.deadband.top >> 8) & 0xff, this.deadband.top & 0xff, (this.deadband.bottom >> 8) & 0xff, this.deadband.bottom & 0xff])
      if (sub === 0x03) {
        const index = magneticCellIndex(report[3] ?? 0, report[4] ?? 0)
        const raw = this.effectiveTravel(index)
        return frameOf([0x02, 0x96, 0x03, report[3] ?? 0, report[4] ?? 0, (raw >> 8) & 0xff, raw & 0xff])
      }
      if (sub === 0x07) {
        const index = magneticCellIndex(report[3] ?? 0, report[4] ?? 0)
        const rt = this.effectiveRt(index)
        return frameOf([0x02, 0x96, 0x07, report[3] ?? 0, report[4] ?? 0, rt.on, (rt.release >> 8) & 0xff, rt.release & 0xff, (rt.press >> 8) & 0xff, rt.press & 0xff])
      }
      if (sub === 0x20 && report[5] === 0x01) {
        const index = report[6] ?? 0
        const slot = this.slots.find((item) => item.index === index)
        if (!slot) {
          return frameOf([0x02, 0x96, 0x20, 0x00, 0x00, 0x01, index, 0x00, 0xff, 0x00, 0x96, 0x01, 0x00, 0xff, 0xff, 0xff, 0xff, 0x00])
        }
        const k1: { row: number; col: number } = slot.key1 ?? { row: 0xff, col: 0xff }
        const k2: { row: number; col: number } = slot.key2 ?? { row: 0xff, col: 0xff }
        return frameOf([
          0x02, 0x96, 0x20, 0x00, 0x00, 0x01, index, slot.mode, slot.id,
          (slot.point >> 8) & 0xff, slot.point & 0xff, slot.withGlobal, slot.rt,
          k1.row, k1.col, k2.row, k2.col, slot.layer,
        ])
      }
    }
    if (command === 0x03 && report[1] === 0x96) {
      const sub = report[2]
      const ackLength = sub === 0x07 ? 10 : 7
      const ack = frameOf(Array.from(report.slice(0, ackLength)))
      const apply = this.writeBehavior === 'alwaysWrong' ? 'alwaysWrong' : this.behaviorUsed ? 'normal' : this.writeBehavior
      if (sub === 0x03) {
        this.writeFrames.push(report.slice())
        const index = magneticCellIndex(report[3] ?? 0, report[4] ?? 0)
        const raw = ((report[5] ?? 0) << 8) | (report[6] ?? 0)
        if (!this.slotFor(index)) {
          if (apply === 'normal') this.travels[index] = raw
          else if (apply === 'wrongTravelOnce') this.travels[index] = raw + 2
          else if (apply === 'ignoreTravelOnce') { /* 不写 */ }
          else if (apply === 'alwaysWrong') this.travels[index] = raw + 2
        }
        this.behaviorUsed = true
        return ack
      }
      if (sub === 0x07) {
        this.writeFrames.push(report.slice())
        const index = magneticCellIndex(report[3] ?? 0, report[4] ?? 0)
        const rt: RawRt = {
          on: report[5] ?? 0,
          release: ((report[6] ?? 0) << 8) | (report[7] ?? 0),
          press: ((report[8] ?? 0) << 8) | (report[9] ?? 0),
        }
        if (!this.slotFor(index)) {
          if (apply === 'normal') this.rts[index] = rt
          else if (apply === 'wrongRtOnce') this.rts[index] = { ...rt, press: rt.press + 2 }
          else if (apply === 'alwaysWrong') this.rts[index] = { ...rt, press: rt.press + 2 }
        }
        this.behaviorUsed = true
        return ack
      }
      if (sub === 0x0b) {
        this.writeFrames.push(report.slice())
        const top = ((report[3] ?? 0) << 8) | (report[4] ?? 0)
        const bottom = ((report[5] ?? 0) << 8) | (report[6] ?? 0)
        if (apply === 'normal' || apply === 'wrongTravelOnce') this.deadband = { top, bottom }
        else if (apply === 'wrongDeadbandOnce') this.deadband = { top, bottom: bottom + 2 }
        else if (apply === 'alwaysWrong') this.deadband = { top, bottom: bottom + 2 }
        this.behaviorUsed = true
        return ack
      }
    }
    throw new Error(`FakeMagneticDevice 不支持的请求: ${frameHex(report)}`)
  }

  keyTraval(index: number): number {
    return this.effectiveTravel(index)
  }

  keyRt(index: number): RawRt {
    return this.effectiveRt(index)
  }
}

function identityWith(modelId: string | null): { resolveOne: (deviceKey: string) => Promise<IdentityResult | null> } {
  return {
    resolveOne: (deviceKey: string): Promise<IdentityResult | null> =>
      Promise.resolve(
        modelId
          ? { deviceKey, status: 'identified', modelId, candidateCount: 1, candidates: [], readOnly: true, writeAllowed: true, note: 'fake' }
          : null,
      ),
  }
}

interface Harness {
  device: FakeMagneticDevice
  controller: MagneticController
  baselineStore: MagneticBaselineStore
  dir: string
}

function createHarness(options: { modelId?: string | null; force?: boolean; dir?: string; device?: FakeMagneticDevice } = {}): Harness {
  const device = options.device ?? new FakeMagneticDevice()
  const dir = options.dir ?? tempDir()
  const baselineStore = MagneticBaselineStore.forUserData(dir)
  const controller = new MagneticController({
    identity: identityWith(options.modelId === undefined ? MODEL : options.modelId ?? null),
    openTransport: () => {
      device.openCount += 1
      return Promise.resolve(device.open())
    },
    settleTimeoutMs: 200,
    baselineStore,
    ...(options.force === undefined ? {} : { force: options.force }),
  })
  return { device, controller, baselineStore, dir }
}

const F12 = { row: 0, col: 14 } as const
const A_KEY = { row: 3, col: 1 } as const
const Q_KEY = { row: 2, col: 1 } as const
const F12_INDEX = magneticCellIndex(0, 14)
const A_INDEX = magneticCellIndex(3, 1)
const Q_INDEX = magneticCellIndex(2, 1)

function input(patch: Partial<KeyboardMagneticChangeInput>): KeyboardMagneticChangeInput {
  return { deviceKey: DEVICE_KEY, operation: 'travel-key', ...patch }
}

function snapshotKey(result: KeyboardMagneticChangeResult, which: 'before' | 'readback'): { point: number; rt: number } | undefined {
  const snap = result[which]
  if (!snap) return undefined
  const rt = snap.rts[F12_INDEX]
  return { point: snap.travels[F12_INDEX] ?? -1, rt: rt?.press ?? -1 }
}

describe('MagneticController 只读（travel/RT/deadband + 高级槽 + 基线）', () => {
  it('readMagnetic：96 键；researcher 特殊值（49/51=0.30、80=0.80；RT 33/35/64/66 on=0、80=0.80）；deadband 0.16/0.16', async () => {
    const { controller } = createHarness({ force: true })
    const state = await controller.readMagnetic(DEVICE_KEY)
    expect(state).toMatchObject({ deviceKey: DEVICE_KEY, modelId: MODEL, rows: 6, cols: 16 })
    expect(state.keys).toHaveLength(96)
    expect(state.defaults).toHaveLength(96)
    expect(state.defaults[0]).toEqual({ row: 0, col: 0, keyClass: 0, keyId: 0x29 })
    expect(state.ranges).toEqual({
      travel: { min: 0.1, max: 3.4, step: 0.02, unit: 'mm' },
      rt: { min: 0.02, max: 3.4, step: 0.02, unit: 'mm' },
      deadband: { min: 0.02, max: 0.5, step: 0.02, unit: 'mm' },
    })
    expect(state.deadband).toEqual({ top: 0.16, bottom: 0.16 })
    expect(state.features).toEqual({ travel: true, rt: true, deadband: true, socd: true })
    const at = (row: number, col: number) => state.keys.find((key) => key.row === row && key.col === col)
    expect(at(0, 14)).toMatchObject({ point: 1.5, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
    // A(3,1)、D(3,3) travel 0.30 由 slot0 point 决定；RT on=1（槽 rt），press/release 保持 0.50
    expect(at(3, 1)).toMatchObject({ point: 0.3, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
    expect(at(3, 3)).toMatchObject({ point: 0.3, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
    // LCtrl(5,0)：travel 0.80、RT 1/0.80/0.80（无槽）
    expect(at(5, 0)).toMatchObject({ point: 0.8, pressRt: 0.8, releaseRt: 0.8, rtOn: true })
    // Q(2,1)/E(2,3)/LShift(4,0)/Z(4,2)：RT on=0（slot rt=0）
    for (const [row, col] of [[2, 1], [2, 3], [4, 0], [4, 2]] as const) {
      expect(at(row, col)).toMatchObject({ point: 1.5, pressRt: 0.5, releaseRt: 0.5, rtOn: false })
    }
    // 高级槽：仅已配置 3 个；slot0 SOCD_BALANCE key1=D(3,3) key2=A(3,1) point 0.30 rt=true
    expect(state.advancedSlots).toHaveLength(3)
    expect(state.advancedSlots[0]).toEqual({
      index: 0, mode: 5, modeName: 'SOCD_BALANCE', id: 0,
      key1: { row: 3, col: 3 }, key2: { row: 3, col: 1 }, point: 0.3, withGlobal: false, rt: true, layer: 0,
    })
    expect(state.advancedSlots[1]).toMatchObject({ index: 1, modeName: 'SOCD', key1: { row: 4, col: 0 }, key2: { row: 4, col: 2 }, point: 1.5, rt: false })
    expect(state.advancedSlots[2]).toMatchObject({ index: 2, modeName: 'SOCD', key1: { row: 2, col: 1 }, key2: { row: 2, col: 3 } })
    // 基线 = 首读快照（含特殊值）；落盘
    expect(state.baseline?.keys).toHaveLength(96)
    expect(state.baseline?.deadband).toEqual({ top: 0.16, bottom: 0.16 })
    expect(state.baseline?.keys[A_INDEX]).toMatchObject({ point: 0.3, rtOn: true })
    expect(state.readAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('基线不覆盖：设备后续变化后 readMagnetic 的 baseline 仍为首读；reset-all 按首读恢复', async () => {
    const { controller, device, baselineStore } = createHarness({ force: true })
    const first = await controller.readMagnetic(DEVICE_KEY)
    device.travels[F12_INDEX] = 250
    device.rts[F12_INDEX] = { on: 1, release: 60, press: 60 }
    device.deadband = { top: 20, bottom: 20 }
    const second = await controller.readMagnetic(DEVICE_KEY)
    expect(second.keys[F12_INDEX]).toMatchObject({ point: 2.5, pressRt: 0.6, rtOn: true })
    expect(second.baseline?.keys[F12_INDEX]).toMatchObject({ point: 1.5, pressRt: 0.5, releaseRt: 0.5, rtOn: true })
    expect(second.baseline?.deadband).toEqual({ top: 0.16, bottom: 0.16 })
    expect(baselineStore.get(MODEL)?.keys[F12_INDEX]).toMatchObject({ point: 1.5 })
    expect(first.baseline?.keys[F12_INDEX]).toMatchObject({ point: 1.5 })
    // 设备再改：reset-all 恢复到首读基线（F12 1.50、deadband 0.16/0.16、A/D 与特殊值保持基线）
    device.travels[F12_INDEX] = 340
    const reset = await controller.changeMagnetic(input({ operation: 'reset-all' }))
    expect(reset).toMatchObject({ ok: true, status: 'verified', message: '已恢复磁轴基线参数并回读一致' })
    expect(device.travels[F12_INDEX]).toBe(150)
    expect(device.rts[F12_INDEX]).toEqual({ on: 1, release: 50, press: 50 })
    expect(device.deadband).toEqual({ top: 16, bottom: 16 })
    expect(device.effectiveTravel(80)).toBe(80)
    expect(device.effectiveTravel(A_INDEX)).toBe(30)
  })

  it('未验证 / 未知设备 / 层基线缺失：read 拒绝；reset-all 无基线拒绝 BASELINE_MISSING', async () => {
    await expect(createHarness({ modelId: 'atk.horizon', force: true }).controller.readMagnetic(DEVICE_KEY)).rejects.toThrow(/尚未通过真实设备能力验证/)
    await expect(createHarness({ modelId: null, force: true }).controller.readMagnetic(DEVICE_KEY)).rejects.toThrow(/未找到该设备/)
    const fresh = createHarness({ force: true })
    const reset = await fresh.controller.changeMagnetic(input({ operation: 'reset-all' }))
    expect(reset).toMatchObject({ ok: false, status: 'rejected', code: 'BASELINE_MISSING', message: '该设备尚未采集磁轴基线；请先读取一次后再恢复默认' })
    expect(fresh.device.writeFrames).toHaveLength(0)
  })
})

describe('MagneticController 写入门禁（MAGNETIC_WRITE_E4_VERIFIED / force）', () => {
  it('force=false 且未过 E4：写操作 rejected MAGNETIC_UNSUPPORTED 且不写；读仍允许', async () => {
    const { controller, device } = createHarness({ force: false })
    if (MAGNETIC_WRITE_E4_VERIFIED) return
    const result = await controller.changeMagnetic(input({ operation: 'travel-key', target: F12, travel: 2.0 }))
    expect(result).toMatchObject({ ok: false, status: 'rejected', code: 'MAGNETIC_UNSUPPORTED', message: '磁轴写入尚未通过真机验证，暂不可用' })
    expect(device.writeFrames).toHaveLength(0)
    expect(device.travels[F12_INDEX]).toBe(150)
    const read = await controller.readMagnetic(DEVICE_KEY)
    expect(read.keys).toHaveLength(96)
  })
})

describe('MagneticController 事务（单键/全键/死区/基线/失败恢复；force 用于测试/E4）', () => {
  it('travel-key：写 03 96 03 00 0e 00 c8；回读一致 → verified；before/readback 为磁轴快照', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeMagnetic(input({ operation: 'travel-key', target: F12, travel: 2.0 }))
    expect(result).toMatchObject({ ok: true, status: 'verified', operation: 'travel-key', message: '已更新该按键触发点并回读一致' })
    expect(result.restored).toBeUndefined()
    expect(result.before).toBeDefined()
    expect(result.readback).toBeDefined()
    expect(snapshotKey(result, 'before')).toEqual({ point: 1.5, rt: 0.5 })
    expect(snapshotKey(result, 'readback')).toEqual({ point: 2, rt: 0.5 })
    expect(result.before?.travels).toHaveLength(96)
    expect(result.before?.rts).toHaveLength(96)
    expect(result.before?.deadband).toEqual({ top: 0.16, bottom: 0.16 })
    expect(device.writeFrames).toHaveLength(1)
    expect(frameHex(device.writeFrames[0]!)).toBe('03 96 03 00 0e 00 c8')
    expect(device.effectiveTravel(F12_INDEX)).toBe(200)
    expect(result.readAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('travel-key 目标值等于当前：不写，verified + 未发送提示', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeMagnetic(input({ operation: 'travel-key', target: F12, travel: 1.5 }))
    expect(result).toMatchObject({ ok: true, status: 'verified', message: '该按键触发点已是目标值，未发送写入' })
    expect(device.writeFrames).toHaveLength(0)
    expect(snapshotKey(result, 'before')).toEqual({ point: 1.5, rt: 0.5 })
    expect(snapshotKey(result, 'readback')).toEqual({ point: 1.5, rt: 0.5 })
  })

  it('rt-key：写 03 96 07 00 0e 01 00 3c 00 3c；回读一致 → verified', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeMagnetic(input({ operation: 'rt-key', target: F12, rt: { on: true, press: 0.6, release: 0.6 } }))
    expect(result).toMatchObject({ ok: true, status: 'verified', operation: 'rt-key', message: '已更新该按键快速触发并回读一致' })
    expect(device.writeFrames).toHaveLength(1)
    expect(frameHex(device.writeFrames[0]!)).toBe('03 96 07 00 0e 01 00 3c 00 3c')
    expect(device.effectiveRt(F12_INDEX)).toEqual({ on: 1, release: 60, press: 60 })
    expect(device.keyRt(F12_INDEX)).toEqual({ on: 1, release: 60, press: 60 })
    const snap = result.readback?.rts[F12_INDEX]
    expect(snap).toEqual({ on: true, press: 0.6, release: 0.6 })
    // rt-key 关闭 RT：on=false
    const off = await controller.changeMagnetic(input({ operation: 'rt-key', target: F12, rt: { on: false, press: 0.5, release: 0.5 } }))
    expect(off).toMatchObject({ ok: true, status: 'verified' })
    expect(device.effectiveRt(F12_INDEX)).toEqual({ on: 0, release: 50, press: 50 })
    expect(off.readback?.rts[F12_INDEX]).toEqual({ on: false, press: 0.5, release: 0.5 })
  })

  it('deadband：写 03 96 0b 00 14 00 14；回读一致 → verified；已是目标不写', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeMagnetic(input({ operation: 'deadband', deadband: { top: 0.2, bottom: 0.2 } }))
    expect(result).toMatchObject({ ok: true, status: 'verified', operation: 'deadband', message: '已更新死区并回读一致' })
    expect(device.writeFrames).toHaveLength(1)
    expect(frameHex(device.writeFrames[0]!)).toBe('03 96 0b 00 14 00 14')
    expect(device.deadband).toEqual({ top: 20, bottom: 20 })
    expect(result.before?.deadband).toEqual({ top: 0.16, bottom: 0.16 })
    expect(result.readback?.deadband).toEqual({ top: 0.2, bottom: 0.2 })
    const again = await controller.changeMagnetic(input({ operation: 'deadband', deadband: { top: 0.2, bottom: 0.2 } }))
    expect(again).toMatchObject({ ok: true, status: 'verified', message: '死区已是目标值，未发送写入' })
    expect(device.writeFrames).toHaveLength(1)
  })

  it('travel-all：写除 SOCD 管理键外的 90 键；A/D/Q/E/LShift/Z 保持（期望只对非管理键）', async () => {
    const { controller, device } = createHarness({ force: true })
    // 目标 1.60mm：F12 1.50→1.60、80 0.80→1.60；A/D(0.30)、Q/E/LShift/Z(1.50→跳过，不变)
    const result = await controller.changeMagnetic(input({ operation: 'travel-all', travel: 1.6 }))
    expect(result).toMatchObject({ ok: true, status: 'verified', operation: 'travel-all', message: '已设置全部触发点并回读一致' })
    expect(result.restored).toBeUndefined()
    // 96 - 6 管理键 = 90 键；80 也在其中
    expect(device.writeFrames).toHaveLength(90)
    expect(device.effectiveTravel(F12_INDEX)).toBe(160)
    expect(device.effectiveTravel(0)).toBe(160)
    expect(device.effectiveTravel(80)).toBe(160)
    // SOCD 管理键保持：A/D 仍 0.30；Q/E/LShift/Z 保持 1.50
    expect(device.effectiveTravel(A_INDEX)).toBe(30)
    expect(device.effectiveTravel(51)).toBe(30)
    expect(device.effectiveTravel(Q_INDEX)).toBe(150)
    expect(device.effectiveTravel(35)).toBe(150)
    expect(device.effectiveTravel(64)).toBe(150)
    expect(device.effectiveTravel(66)).toBe(150)
    // 回读：非管理键全部 1.60；快照全量
    const travels = result.readback?.travels ?? []
    expect(travels).toHaveLength(96)
    for (const index of [0, 14, 80, 95]) expect(travels[index]).toBe(1.6)
    expect(travels[A_INDEX]).toBe(0.3)
    expect(travels[Q_INDEX]).toBe(1.5)
    // 再次 travel-all：非管理键已全为目标 → 不写
    const again = await controller.changeMagnetic(input({ operation: 'travel-all', travel: 1.6 }))
    expect(again).toMatchObject({ ok: true, status: 'verified', message: '全部触发点已是目标值，未发送写入' })
    expect(device.writeFrames).toHaveLength(90)
  })

  it('rt-all：写除 SOCD 管理键外的 90 键；管理键 RT 保持（A/D on=1/0.30、其他 on=0/0.50）；80 变 0.60', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeMagnetic(input({ operation: 'rt-all', rt: { on: true, press: 0.6, release: 0.6 } }))
    expect(result).toMatchObject({ ok: true, status: 'verified', operation: 'rt-all', message: '已设置全部快速触发并回读一致' })
    expect(device.writeFrames).toHaveLength(90)
    expect(device.effectiveRt(F12_INDEX)).toEqual({ on: 1, release: 60, press: 60 })
    expect(device.effectiveRt(80)).toEqual({ on: 1, release: 60, press: 60 })
    // 管理键保持
    expect(device.effectiveRt(A_INDEX)).toEqual({ on: 1, release: 50, press: 50 })
    expect(device.effectiveRt(51)).toEqual({ on: 1, release: 50, press: 50 })
    expect(device.effectiveRt(Q_INDEX)).toEqual({ on: 0, release: 50, press: 50 })
    expect(device.effectiveRt(35)).toEqual({ on: 0, release: 50, press: 50 })
    expect(device.effectiveRt(64)).toEqual({ on: 0, release: 50, press: 50 })
    expect(device.effectiveRt(66)).toEqual({ on: 0, release: 50, press: 50 })
    const rts = result.readback?.rts ?? []
    expect(rts[F12_INDEX]).toEqual({ on: true, press: 0.6, release: 0.6 })
    expect(rts[A_INDEX]).toEqual({ on: true, press: 0.5, release: 0.5 })
    expect(rts[Q_INDEX]).toEqual({ on: false, press: 0.5, release: 0.5 })
  })

  it('SOCD 管理键单键写/重置拒绝：travel-key/rt-key/reset-key → MAGNETIC_INVALID；不写', async () => {
    const { controller, device } = createHarness({ force: true })
    await controller.readMagnetic(DEVICE_KEY)
    const cases: KeyboardMagneticChangeInput[] = [
      input({ operation: 'travel-key', target: A_KEY, travel: 2.0 }),
      input({ operation: 'rt-key', target: Q_KEY, rt: { on: true, press: 0.6, release: 0.6 } }),
      input({ operation: 'reset-key', target: A_KEY }),
      input({ operation: 'reset-key', target: Q_KEY }),
    ]
    for (const item of cases) {
      const result = await controller.changeMagnetic(item)
      expect(result).toMatchObject({ ok: false, status: 'rejected', code: 'MAGNETIC_INVALID', message: '该按键由 SOCD 设置管理，暂不能单独调整' })
      expect(result.before).toBeUndefined()
      expect(result.readback).toBeUndefined()
    }
    expect(device.writeFrames).toHaveLength(0)
  })

  it('reset-key（非管理键）：恢复该键基线（F12：travel 1.50 + RT 1/0.50/0.50）', async () => {
    const { controller, device } = createHarness({ force: true })
    await controller.readMagnetic(DEVICE_KEY)
    await controller.changeMagnetic(input({ operation: 'travel-key', target: F12, travel: 2.6 }))
    await controller.changeMagnetic(input({ operation: 'rt-key', target: F12, rt: { on: true, press: 0.8, release: 0.8 } }))
    expect(device.effectiveTravel(F12_INDEX)).toBe(260)
    const reset = await controller.changeMagnetic(input({ operation: 'reset-key', target: F12 }))
    expect(reset).toMatchObject({ ok: true, status: 'verified', message: '已恢复该按键磁轴基线参数并回读一致' })
    expect(device.effectiveTravel(F12_INDEX)).toBe(150)
    expect(device.effectiveRt(F12_INDEX)).toEqual({ on: 1, release: 50, press: 50 })
    expect(reset.readback?.travels[F12_INDEX]).toBe(1.5)
    expect(reset.readback?.rts[F12_INDEX]).toEqual({ on: true, press: 0.5, release: 0.5 })
    // 已是基线 → 不写
    const writes = device.writeFrames.length
    const again = await controller.changeMagnetic(input({ operation: 'reset-key', target: F12 }))
    expect(again).toMatchObject({ ok: true, status: 'verified', message: '该按键磁轴参数已是基线值，未发送写入' })
    expect(device.writeFrames).toHaveLength(writes)
  })

  it('回读不一致（目标被写错）：写回快照并回读确认 → mismatch + READBACK_MISMATCH + restored:true', async () => {
    const { controller, device } = createHarness({ force: true })
    device.arm('wrongTravelOnce')
    const result = await controller.changeMagnetic(input({ operation: 'travel-key', target: F12, travel: 2.0 }))
    expect(result).toMatchObject({ ok: false, status: 'mismatch', code: 'READBACK_MISMATCH', restored: true, message: '写入后回读不一致，已恢复原值并回读确认' })
    expect(device.effectiveTravel(F12_INDEX)).toBe(150)
    expect(snapshotKey(result, 'before')).toEqual({ point: 1.5, rt: 0.5 })
    expect(snapshotKey(result, 'readback')).toEqual({ point: 1.5, rt: 0.5 })
    // 首写 + 恢复写（共 2 帧）；恢复写 1.50 = 00 96
    expect(device.writeFrames).toHaveLength(2)
    expect(frameHex(device.writeFrames[1]!)).toBe('03 96 03 00 0e 00 96')
  })

  it('回读不一致且恢复未确认：mismatch + restored:false + RESTORE_FAILED', async () => {
    const { controller, device } = createHarness({ force: true })
    device.arm('alwaysWrong')
    const result = await controller.changeMagnetic(input({ operation: 'travel-key', target: F12, travel: 2.0 }))
    expect(result).toMatchObject({ ok: false, status: 'mismatch', code: 'RESTORE_FAILED', restored: false, message: '写入后回读不一致，恢复原值未确认，请重新读取确认' })
    expect(device.effectiveTravel(F12_INDEX)).toBe(152)
  })

  it('写入失败：状态 error + 原值未变 → restored:true；不谎报成功', async () => {
    const { controller, device } = createHarness({ force: true })
    device.arm('ignoreTravelOnce')
    const result = await controller.changeMagnetic(input({ operation: 'travel-key', target: F12, travel: 2.0 }))
    expect(result).toMatchObject({ ok: false, status: 'mismatch', code: 'READBACK_MISMATCH', restored: true })
    expect(device.effectiveTravel(F12_INDEX)).toBe(150)
  })

  it('rt 回读不一致：恢复原值并回读确认', async () => {
    const { controller, device } = createHarness({ force: true })
    device.arm('wrongRtOnce')
    const result = await controller.changeMagnetic(input({ operation: 'rt-key', target: F12, rt: { on: true, press: 0.6, release: 0.6 } }))
    expect(result).toMatchObject({ ok: false, status: 'mismatch', code: 'READBACK_MISMATCH', restored: true })
    expect(device.effectiveRt(F12_INDEX)).toEqual({ on: 1, release: 50, press: 50 })
    expect(result.readback?.rts[F12_INDEX]).toEqual({ on: true, press: 0.5, release: 0.5 })
  })

  it('deadband 回读不一致：恢复原值', async () => {
    const { controller, device } = createHarness({ force: true })
    device.arm('wrongDeadbandOnce')
    const result = await controller.changeMagnetic(input({ operation: 'deadband', deadband: { top: 0.2, bottom: 0.2 } }))
    expect(result).toMatchObject({ ok: false, status: 'mismatch', code: 'READBACK_MISMATCH', restored: true })
    expect(device.deadband).toEqual({ top: 16, bottom: 16 })
    expect(result.readback?.deadband).toEqual({ top: 0.16, bottom: 0.16 })
  })

  it('输入校验：范围/步进/缺失字段/越界/非法操作 → rejected MAGNETIC_INVALID 且不写', async () => {
    const { controller, device } = createHarness({ force: true })
    const cases: Array<[KeyboardMagneticChangeInput, RegExp]> = [
      [input({ operation: 'travel-key', target: F12, travel: 3.42 }), /触发点 取值必须是 0.10–3.40 mm/],
      [input({ operation: 'travel-key', target: F12, travel: 1.51 }), /触发点 步进必须是 0.02 mm/],
      [input({ operation: 'travel-key', target: F12 }), /缺少触发点取值/],
      [input({ operation: 'travel-key', target: { row: 6, col: 0 }, travel: 2.0 }), /按键位置不合法/],
      [input({ operation: 'travel-key', travel: 2.0 }), /按键位置不合法/],
      [input({ operation: 'rt-key', target: F12, rt: { on: true, press: 0.0, release: 0.5 } }), /快速触发按下值 取值必须是 0.02–3.40 mm/],
      [input({ operation: 'rt-key', target: F12, rt: { on: true, press: 0.51, release: 0.5 } }), /步进/],
      [input({ operation: 'rt-key', target: F12 }), /缺少快速触发取值/],
      [input({ operation: 'deadband', deadband: { top: 0.52, bottom: 0.2 } }), /死区顶部 取值必须是 0.02–0.50 mm/],
      [input({ operation: 'deadband' }), /缺少死区取值/],
      [input({ operation: 'bogus' as never }), /不支持的磁轴操作/],
    ]
    for (const [item, pattern] of cases) {
      const result = await controller.changeMagnetic(item)
      expect(result.ok, JSON.stringify(item)).toBe(false)
      expect(result.status, JSON.stringify(item)).toBe('rejected')
      expect(result.code, JSON.stringify(item)).toBe('MAGNETIC_INVALID')
      expect(result.message, JSON.stringify(item)).toMatch(pattern)
    }
    expect(device.writeFrames).toHaveLength(0)
  })
})
