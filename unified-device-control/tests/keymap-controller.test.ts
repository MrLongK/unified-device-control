import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Rs7TransportError } from '../electron/main/adapters/atk/rs7-keyboard-transport'
import {
  defaultKeymapKeys,
  RS7_KEYMAP,
  RS7_KEYMAP_COMMAND,
  type Rs7KeyAction,
  type Rs7KeymapKey,
} from '../electron/main/adapters/atk/rs7-keymap-protocol'
import {
  KEYMAP_WRITE_E4_VERIFIED,
  MAGNETIC_WRITE_E4_VERIFIED,
  KeymapController,
  type KeymapTransport,
} from '../electron/main/control/keymap-controller'
import { KeymapBaselineStore, KeymapSetStore } from '../electron/main/keymap/store'
import type { IdentityResult, KeyboardFeatureSupport, KeyboardKeymapChangeInput, KeyboardKeymapChangeResult } from '../electron/shared/contracts'

const DEVICE_KEY = 'hid:373b:1044:atk-rs7-rgb'
const MODEL = 'atk.aero-rs7-rgb'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-keymap-ctrl-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

type WriteBehavior = 'normal' | 'wrongValueOnce' | 'otherKeyOnce' | 'ignoreOnce' | 'alwaysWrong'

function transparentLayer(): Rs7KeyAction[] {
  return Array.from({ length: 96 }, () => ({ keyClass: 0, keyId: 1 }))
}

function toKeymapKeys(actions: Rs7KeyAction[]): Rs7KeymapKey[] {
  return actions.map((action, index) => ({ row: Math.floor(index / 16), col: index % 16, keyClass: action.keyClass, keyId: action.keyId }))
}

function frameOf(prefix: number[]): Uint8Array {
  const frame = new Uint8Array(32)
  frame.set(prefix.slice(0, 32), 0)
  return frame
}

function frameHex(frame: Uint8Array): string {
  return Array.from(frame.slice(0, 6), (value) => value.toString(16).padStart(2, '0')).join(' ')
}

/** 伪 RS7：4 层 × 96 键；实现 0x11/0x04/0x12/0x05（ACK 回显），可注入失败/错误行为。 */
class FakeKeymapDevice {
  layers: Rs7KeyAction[][] = [defaultKeymapKeys(), transparentLayer(), transparentLayer(), transparentLayer()]
  openCount = 0
  writeFrames: Uint8Array[] = []
  failWrite = false
  writeBehavior: WriteBehavior = 'normal'
  private behaviorUsed = false

  /** 重新布置一次性写入行为（下一次写入生效一次后恢复 normal）。 */
  arm(behavior: WriteBehavior): void {
    this.writeBehavior = behavior
    this.behaviorUsed = false
  }

  open(): KeymapTransport {
    const transport: KeymapTransport = {
      send: (): Promise<void> => Promise.reject(new Error('FakeKeymapDevice 不使用 send')),
      exchange: (): Promise<Uint8Array> => Promise.reject(new Error('FakeKeymapDevice 不使用 exchange')),
      exchangeMatch: (report: Uint8Array, match: (raw: Uint8Array) => boolean): Promise<Uint8Array> => {
        const response = this.respond(report)
        if (match(response)) return Promise.resolve(response)
        return Promise.reject(new Rs7TransportError('PROTOCOL_TIMEOUT', '模拟响应未匹配'))
      },
      close: (): Promise<void> => Promise.resolve(),
    }
    return transport
  }

  /** 测试辅助：按键状态读写（row-major index）。 */
  key(layer: number, index: number): Rs7KeyAction | undefined {
    return this.layers[layer]?.[index]
  }

  put(layer: number, index: number, action: Rs7KeyAction): void {
    const target = this.layers[layer] ?? (this.layers[layer] = transparentLayer())
    target[index] = action
  }

  private respond(report: Uint8Array): Uint8Array {
    const command = report[0]
    if (command === RS7_KEYMAP_COMMAND.GetLayerCount) return frameOf([0x11, 4])
    if (command === RS7_KEYMAP_COMMAND.GetKeycode) {
      const layer = report[1] ?? 0
      const row = report[2] ?? 0
      const col = report[3] ?? 0
      const action = this.layers[layer]?.[row * 16 + col] ?? { keyClass: 0, keyId: 0 }
      return frameOf([0x04, layer, row, col, action.keyClass, action.keyId])
    }
    if (command === RS7_KEYMAP_COMMAND.GetBuffer) {
      const offset = ((report[1] ?? 0) << 8) | (report[2] ?? 0)
      const length = report[3] ?? 0
      const layer = Math.floor(offset / RS7_KEYMAP.layerBytes)
      const within = offset % RS7_KEYMAP.layerBytes
      const start = within / 2
      const data: number[] = []
      for (let index = 0; index < length / 2; index += 1) {
        const action = this.layers[layer]?.[start + index] ?? { keyClass: 0, keyId: 0 }
        data.push(action.keyClass, action.keyId)
      }
      return frameOf([0x12, (offset >> 8) & 0xff, offset & 0xff, length, ...data])
    }
    if (command === RS7_KEYMAP_COMMAND.SetKeycode) {
      if (this.failWrite) throw new Rs7TransportError('WRITE_REJECTED', '模拟写入失败')
      this.writeFrames.push(report.slice())
      const layer = report[1] ?? 0
      const row = report[2] ?? 0
      const col = report[3] ?? 0
      const action: Rs7KeyAction = { keyClass: report[4] ?? 0, keyId: report[5] ?? 0 }
      const index = row * 16 + col
      const apply = this.writeBehavior === 'alwaysWrong' ? 'alwaysWrong' : this.behaviorUsed ? 'normal' : this.writeBehavior
      if (apply === 'normal') this.put(layer, index, action)
      else if (apply === 'wrongValueOnce') this.put(layer, index, { keyClass: 0, keyId: (action.keyId + 2) & 0xff })
      else if (apply === 'otherKeyOnce') {
        this.put(layer, index, action)
        this.put(layer, 15, { keyClass: 0, keyId: 0x4d })
      } else if (apply === 'ignoreOnce') {
        // 不写入（设备静默忽略）
      } else if (apply === 'alwaysWrong') {
        this.put(layer, index, { keyClass: 0, keyId: 0x99 })
      }
      this.behaviorUsed = true
      // ACK 回显请求 6 字节
      return frameOf(Array.from(report.slice(0, 6)))
    }
    throw new Error(`FakeKeymapDevice 不支持的请求命令: 0x${(command ?? 0).toString(16)}`)
  }
}

function identityWith(modelId: string | undefined): { resolveOne: (deviceKey: string) => Promise<IdentityResult | null> } {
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
  device: FakeKeymapDevice
  controller: KeymapController
  setStore: KeymapSetStore
  baselineStore: KeymapBaselineStore
  dir: string
}

function createHarness(options: { modelId?: string | null; force?: boolean; dir?: string; device?: FakeKeymapDevice } = {}): Harness {
  const device = options.device ?? new FakeKeymapDevice()
  const dir = options.dir ?? tempDir()
  const setStore = KeymapSetStore.forUserData(dir)
  const baselineStore = KeymapBaselineStore.forUserData(dir)
  const controller = new KeymapController({
    identity: identityWith(options.modelId === undefined ? MODEL : options.modelId ?? undefined),
    openTransport: () => {
      device.openCount += 1
      return Promise.resolve(device.open())
    },
    settleTimeoutMs: 200,
    setStore,
    baselineStore,
    ...(options.force === undefined ? {} : { force: options.force }),
  })
  return { device, controller, setStore, baselineStore, dir }
}

const F11 = { row: 0, col: 13 } as const
const F12 = { row: 0, col: 14 } as const
const DEL = { row: 0, col: 15 } as const
const ACT_F11: Rs7KeyAction = { keyClass: 0, keyId: 0x44 }
const ACT_F12: Rs7KeyAction = { keyClass: 0, keyId: 0x45 }

function setInput(target: { row: number; col: number }, action: Rs7KeyAction = ACT_F11): KeyboardKeymapChangeInput {
  return { deviceKey: DEVICE_KEY, layer: 0, operation: 'set', target, action }
}

describe('KeymapController 只读（层矩阵 / 内置默认 / 层基线 / 功能支持）', () => {
  it('读层 0：96 格当前矩阵 + 内置默认；layer/layerCount/rows/cols 正确', async () => {
    const { controller } = createHarness()
    const keymap = await controller.readKeymap(DEVICE_KEY)
    expect(keymap).toMatchObject({ deviceKey: DEVICE_KEY, modelId: MODEL, layer: 0, layerCount: 4, rows: 6, cols: 16, defaultSource: 'builtin' })
    expect(keymap.keys).toHaveLength(96)
    expect(keymap.defaults).toHaveLength(96)
    expect(keymap.keys[0]).toEqual({ row: 0, col: 0, keyClass: 0, keyId: 0x29 })
    expect(keymap.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x45 })
    expect(keymap.keys[91]).toEqual({ row: 5, col: 11, keyClass: 82, keyId: 33 })
    expect(keymap.defaults).toEqual(keymap.keys)
    expect(keymap.baseline).toBeUndefined()
    expect(keymap.readAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('层 1–3：首次读取保存基线；再次读取返回首读基线（不覆盖）；defaults 始终为内置层 0 键位', async () => {
    const { controller, device, baselineStore } = createHarness()
    const layer2 = transparentLayer()
    layer2[5] = { keyClass: 0, keyId: 0xe6 }
    layer2[91] = { keyClass: 82, keyId: 33 }
    device.layers[2] = layer2
    const first = await controller.readKeymap(DEVICE_KEY, 2)
    expect(first.layer).toBe(2)
    expect(first.keys[5]).toEqual({ row: 0, col: 5, keyClass: 0, keyId: 0xe6 })
    expect(first.keys[91]).toEqual({ row: 5, col: 11, keyClass: 82, keyId: 33 })
    expect(first.defaults[0]).toEqual({ row: 0, col: 0, keyClass: 0, keyId: 0x29 })
    expect(first.defaults).toHaveLength(96)
    expect(first.baseline).toEqual(first.keys)
    expect(baselineStore.getLayer(MODEL, 2)?.[5]).toEqual({ keyClass: 0, keyId: 0xe6 })
    // 设备状态变化后再次读取：baseline 仍为首读基线，keys 为新状态
    device.put(2, 5, { keyClass: 0, keyId: 0x04 })
    const second = await controller.readKeymap(DEVICE_KEY, 2)
    expect(second.keys[5]).toEqual({ row: 0, col: 5, keyClass: 0, keyId: 0x04 })
    expect(second.baseline?.[5]).toEqual({ row: 0, col: 5, keyClass: 0, keyId: 0xe6 })
  })

  it('非法层 / 未验证型号 / 未知设备：读取拒绝并给出稳定错误', async () => {
    const { controller } = createHarness()
    await expect(controller.readKeymap(DEVICE_KEY, 4)).rejects.toThrow(/按键层必须是 0–3/)
    await expect(controller.readKeymap(DEVICE_KEY, -1)).rejects.toThrow(/按键层必须是 0–3/)
    await expect(createHarness({ modelId: 'atk.horizon' }).controller.readKeymap(DEVICE_KEY)).rejects.toThrow(/尚未通过真实设备能力验证/)
    await expect(createHarness({ modelId: null }).controller.readKeymap(DEVICE_KEY)).rejects.toThrow(/未找到该设备/)
  })

  it('featureSupport 形状：RS7 read=true、write 由门禁；非 RS7/未知全 false、layers=0', async () => {
    const rs7 = await createHarness({ force: false }).controller.featureSupport(DEVICE_KEY)
    expect(rs7).toEqual({
      deviceKey: DEVICE_KEY,
      modelId: MODEL,
      layers: 4,
      keymapRead: true,
      keymapWrite: KEYMAP_WRITE_E4_VERIFIED,
      magneticRead: true,
      magneticWrite: MAGNETIC_WRITE_E4_VERIFIED,
    } satisfies KeyboardFeatureSupport)
    const forced = await createHarness({ force: true }).controller.featureSupport(DEVICE_KEY)
    expect(forced.keymapWrite).toBe(true)
    const other = await createHarness({ modelId: 'atk.horizon' }).controller.featureSupport(DEVICE_KEY)
    expect(other).toEqual({ deviceKey: DEVICE_KEY, modelId: 'atk.horizon', layers: 0, keymapRead: false, keymapWrite: false, magneticRead: false, magneticWrite: false })
    const unknown = await createHarness({ modelId: null }).controller.featureSupport(DEVICE_KEY)
    expect(unknown).toEqual({ deviceKey: DEVICE_KEY, modelId: null, layers: 0, keymapRead: false, keymapWrite: false, magneticRead: false, magneticWrite: false })
  })
})

describe('KeymapController 改键事务（写→回读→比较→失败/不一致恢复；force 用于测试/E4）', () => {
  it('写入门禁：默认（E4 常量 false 且未 force）拒绝 KEYMAP_UNSUPPORTED 且不发写入；读取仍允许', async () => {
    const { controller, device } = createHarness({ force: false })
    const result = await controller.changeKeymap(setInput(F12))
    if (KEYMAP_WRITE_E4_VERIFIED) {
      expect(result.status).toBe('verified')
    } else {
      expect(result).toMatchObject({ ok: false, status: 'rejected', code: 'KEYMAP_UNSUPPORTED', message: '改键写入尚未通过真机验证，暂不可用' })
      expect(device.writeFrames).toHaveLength(0)
      expect(device.key(0, 14)).toEqual(ACT_F12)
      const read = await controller.readKeymap(DEVICE_KEY)
      expect(read.keys).toHaveLength(96)
    }
  })

  it('set：写 05 layer row col class id，回读一致 → verified；before/readback 单层快照；restored 省略', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeKeymap(setInput(F12, ACT_F11))
    expect(result).toMatchObject({ ok: true, status: 'verified', layer: 0, operation: 'set', message: '按键已更新并回读一致' })
    expect(result.code).toBeUndefined()
    expect(result.restored).toBeUndefined()
    expect(result.before).toHaveLength(1)
    expect(result.readback).toHaveLength(1)
    expect(result.before?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x45 })
    expect(result.readback?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x44 })
    expect(result.before?.[0]?.keys[13]).toEqual({ row: 0, col: 13, keyClass: 0, keyId: 0x44 })
    expect(device.key(0, 14)).toEqual(ACT_F11)
    expect(device.key(0, 13)).toEqual(ACT_F11)
    expect(device.writeFrames).toHaveLength(1)
    expect(frameHex(device.writeFrames[0]!)).toBe('05 00 00 0e 00 44')
    expect(result.readAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('set 目标值等于当前值：不发送写入，verified + 未发送提示', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeKeymap(setInput(F12, ACT_F12))
    expect(result).toMatchObject({ ok: true, status: 'verified', message: '当前按键已是目标值，未发送写入' })
    expect(device.writeFrames).toHaveLength(0)
    expect(result.before?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x45 })
    expect(result.readback?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x45 })
  })

  it('swap：交换 F11/F12 两个键；只写两个单元；目标相同拒绝', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 0, operation: 'swap', target: F11, target2: F12 })
    expect(result).toMatchObject({ ok: true, status: 'verified', message: '已交换两个按键并回读一致' })
    expect(device.key(0, 13)).toEqual(ACT_F12)
    expect(device.key(0, 14)).toEqual(ACT_F11)
    expect(device.writeFrames).toHaveLength(2)
    expect(result.readback?.[0]?.keys[13]).toEqual({ row: 0, col: 13, keyClass: 0, keyId: 0x45 })
    expect(result.readback?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x44 })
    const same = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 0, operation: 'swap', target: F12, target2: F12 })
    expect(same).toMatchObject({ ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '交换的两个按键不能相同' })
    expect(device.writeFrames).toHaveLength(2)
  })

  it('disable：写 (0,0)；已是禁用则不写', async () => {
    const { controller, device } = createHarness({ force: true })
    const result = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 0, operation: 'disable', target: DEL })
    expect(result).toMatchObject({ ok: true, status: 'verified', message: '已禁用该按键并回读一致' })
    expect(device.key(0, 15)).toEqual({ keyClass: 0, keyId: 0 })
    expect(result.readback?.[0]?.keys[15]).toEqual({ row: 0, col: 15, keyClass: 0, keyId: 0 })
    const again = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 0, operation: 'disable', target: DEL })
    expect(again).toMatchObject({ ok: true, status: 'verified', message: '该按键已是禁用状态，未发送写入' })
    expect(device.writeFrames).toHaveLength(1)
  })

  it('reset-key（层 0）：写内置默认值（F12→0x45）；已是默认则不写', async () => {
    const { controller, device } = createHarness({ force: true })
    await controller.changeKeymap(setInput(F12, ACT_F11))
    const reset = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 0, operation: 'reset-key', target: F12 })
    expect(reset).toMatchObject({ ok: true, status: 'verified', message: '已恢复该按键默认值并回读一致' })
    expect(device.key(0, 14)).toEqual(ACT_F12)
    expect(reset.readback?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x45 })
    const again = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 0, operation: 'reset-key', target: F12 })
    expect(again).toMatchObject({ ok: true, status: 'verified', message: '该按键已是默认值，未发送写入' })
    expect(device.writeFrames).toHaveLength(2)
  })

  it('reset-all（层 0）：仅写与内置默认不同的单元；特殊键类也恢复（index 91 = 82,33）', async () => {
    const { controller, device } = createHarness({ force: true })
    device.put(0, 14, { keyClass: 0, keyId: 0x44 })
    device.put(0, 15, { keyClass: 0, keyId: 0 })
    device.put(0, 91, { keyClass: 0, keyId: 0x01 })
    const result = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 0, operation: 'reset-all' })
    expect(result).toMatchObject({ ok: true, status: 'verified', message: '已恢复该层默认按键并回读一致' })
    expect(device.writeFrames).toHaveLength(3)
    expect(device.key(0, 14)).toEqual(ACT_F12)
    expect(device.key(0, 15)).toEqual({ keyClass: 0, keyId: 0x4c })
    expect(device.key(0, 91)).toEqual({ keyClass: 82, keyId: 33 })
    // 再次 reset-all：已全为默认 → 不写
    const again = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 0, operation: 'reset-all' })
    expect(again).toMatchObject({ ok: true, status: 'verified', message: '该层按键已是默认值，未发送写入' })
    expect(device.writeFrames).toHaveLength(3)
  })

  it('reset-key / reset-all（层 2）：无基线拒绝 BASELINE_MISSING；先读取后按本层基线恢复（绝不写层 0 默认）', async () => {
    const { controller, device } = createHarness({ force: true })
    const before = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 2, operation: 'reset-key', target: F12 })
    expect(before).toMatchObject({ ok: false, status: 'rejected', code: 'BASELINE_MISSING', layer: 2, message: '该层尚未采集基线；请先读取一次该层后再恢复默认' })
    expect(device.writeFrames).toHaveLength(0)
    const read = await controller.readKeymap(DEVICE_KEY, 2)
    expect(read.baseline).toHaveLength(96)
    device.put(2, 14, { keyClass: 0, keyId: 0x44 })
    const reset = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 2, operation: 'reset-key', target: F12 })
    expect(reset).toMatchObject({ ok: true, status: 'verified', layer: 2, message: '已恢复该按键默认值并回读一致' })
    // 层 2 基线为 (0,1)=TRNS，而不是层 0 的 0x45
    expect(device.key(2, 14)).toEqual({ keyClass: 0, keyId: 1 })
    expect(device.key(0, 14)).toEqual(ACT_F12)
    // reset-all 层 2 同样只写本层基线差异
    device.put(2, 13, { keyClass: 0, keyId: 0x44 })
    const resetAll = await controller.changeKeymap({ deviceKey: DEVICE_KEY, layer: 2, operation: 'reset-all' })
    expect(resetAll).toMatchObject({ ok: true, status: 'verified', layer: 2 })
    expect(device.key(2, 13)).toEqual({ keyClass: 0, keyId: 1 })
  })

  it('回读不一致（目标被写错）：写回快照并回读确认 → mismatch + restored:true + READBACK_MISMATCH', async () => {
    const { controller, device } = createHarness({ force: true })
    device.arm('wrongValueOnce')
    const result = await controller.changeKeymap(setInput(F12, ACT_F11))
    expect(result).toMatchObject({ ok: false, status: 'mismatch', code: 'READBACK_MISMATCH', restored: true, message: '写入后回读不一致，已恢复原值并回读确认' })
    expect(device.key(0, 14)).toEqual(ACT_F12)
    expect(result.before?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x45 })
    expect(result.readback?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x45 })
    // 首写 + 恢复写 = 2 帧；恢复写为 before 值
    expect(device.writeFrames).toHaveLength(2)
    expect(frameHex(device.writeFrames[1]!)).toBe('05 00 00 0e 00 45')
  })

  it('非目标键被意外修改：即使目标正确也判 mismatch 并恢复全部差异（含非目标键）', async () => {
    const { controller, device } = createHarness({ force: true })
    device.arm('otherKeyOnce')
    const result = await controller.changeKeymap(setInput(F12, ACT_F11))
    expect(result).toMatchObject({ ok: false, status: 'mismatch', code: 'READBACK_MISMATCH', restored: true })
    expect(device.key(0, 14)).toEqual(ACT_F12)
    expect(device.key(0, 15)).toEqual({ keyClass: 0, keyId: 0x4c })
    expect(device.key(0, 13)).toEqual(ACT_F11)
    // 恢复写：目标键与第 15 键各一帧（共 3 帧）
    expect(device.writeFrames).toHaveLength(3)
    expect(result.readback?.[0]?.keys[15]).toEqual({ row: 0, col: 15, keyClass: 0, keyId: 0x4c })
  })

  it('回读不一致且恢复未确认：mismatch + restored:false + RESTORE_FAILED', async () => {
    const { controller, device } = createHarness({ force: true })
    device.arm('alwaysWrong')
    const result = await controller.changeKeymap(setInput(F12, ACT_F11))
    expect(result).toMatchObject({ ok: false, status: 'mismatch', code: 'RESTORE_FAILED', restored: false, message: '写入后回读不一致，恢复原值未确认，请重新读取确认' })
    expect(device.key(0, 14)).toEqual({ keyClass: 0, keyId: 0x99 })
  })

  it('写入失败：状态 error + 原值已确认（未改变）→ restored:true；不谎报成功', async () => {
    const { controller, device } = createHarness({ force: true })
    device.failWrite = true
    const result = await controller.changeKeymap(setInput(F12, ACT_F11))
    expect(result).toMatchObject({ ok: false, status: 'error', code: 'WRITE_REJECTED', restored: true })
    expect(result.message).toContain('写入失败')
    expect(result.message).toContain('已恢复原值并回读确认')
    expect(device.key(0, 14)).toEqual(ACT_F12)
    expect(result.before?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x45 })
  })

  it('输入校验：非法 action/keyClass、目标越界、层越界、未验证型号 → rejected 且不写入', async () => {
    const { device } = createHarness({ force: true })
    const badClass = await createHarness({ force: true }).controller.changeKeymap(setInput(F12, { keyClass: 1, keyId: 0 }))
    expect(badClass).toMatchObject({ ok: false, status: 'rejected', code: 'KEYMAP_INVALID' })
    expect(badClass.message).toMatch(/按键动作不合法/)
    const badKey = await createHarness({ force: true }).controller.changeKeymap(setInput(F12, { keyClass: 0, keyId: 0xe8 }))
    expect(badKey).toMatchObject({ ok: false, status: 'rejected', code: 'KEYMAP_INVALID' })
    const badTarget = await createHarness({ force: true }).controller.changeKeymap(setInput({ row: 6, col: 0 }))
    expect(badTarget).toMatchObject({ ok: false, status: 'rejected', code: 'KEYMAP_INVALID' })
    expect(badTarget.message).toMatch(/按键位置不合法/)
    const badLayer = await createHarness({ force: true }).controller.changeKeymap({ ...setInput(F12), layer: 4 })
    expect(badLayer).toMatchObject({ ok: false, status: 'rejected', code: 'KEYMAP_INVALID' })
    const unverified = await createHarness({ modelId: 'atk.horizon', force: true }).controller.changeKeymap(setInput(F12))
    expect(unverified).toMatchObject({ ok: false, status: 'rejected', code: 'DEVICE_NOT_VERIFIED' })
    expect(unverified.message).toMatch(/尚未通过真实设备能力验证/)
    const unknown = await createHarness({ modelId: null, force: true }).controller.changeKeymap(setInput(F12))
    expect(unknown).toMatchObject({ ok: false, status: 'rejected', code: 'DEVICE_NOT_FOUND' })
    expect(device.writeFrames).toHaveLength(0)
  })
})

describe('KeymapController 多套按键配置（save/apply/rename/delete/reapply）', () => {
  it('save 读取设备当前层快照保存；list/active；重名/空名/过长/上限错误码与消息', async () => {
    const { controller, device, setStore } = createHarness({ force: true })
    await controller.changeKeymap(setInput(F12, ACT_F11))
    const saved = await controller.saveSet({ deviceKey: DEVICE_KEY, name: '  我的配置  ' })
    expect(saved.ok).toBe(true)
    expect(saved.message).toBe('已保存按键配置')
    expect(saved.set).toMatchObject({ name: '我的配置', layer: 0, keyCount: 96 })
    expect(saved.sets.sets).toHaveLength(1)
    expect(saved.sets.activeSetId).toBeNull()
    expect(setStore.get(MODEL, saved.set!.id)?.keys[14]).toEqual(ACT_F11)
    const list = await controller.listSets(DEVICE_KEY)
    expect(list).toMatchObject({ deviceKey: DEVICE_KEY, modelId: MODEL, activeSetId: null })
    expect(list.sets.map((s) => s.name)).toEqual(['我的配置'])
    const duplicate = await controller.saveSet({ deviceKey: DEVICE_KEY, name: '我的配置' })
    expect(duplicate).toMatchObject({ ok: false, code: 'SET_NAME_DUPLICATE', message: '已存在同名按键配置' })
    const empty = await controller.saveSet({ deviceKey: DEVICE_KEY, name: '   ' })
    expect(empty).toMatchObject({ ok: false, code: 'SET_NAME_INVALID', message: '按键配置名称不能为空' })
    const tooLong = await controller.saveSet({ deviceKey: DEVICE_KEY, name: 'x'.repeat(25) })
    expect(tooLong).toMatchObject({ ok: false, code: 'SET_NAME_INVALID', message: '按键配置名称不能超过 24 个字符' })
    const badLayer = await controller.saveSet({ deviceKey: DEVICE_KEY, name: '层 9', layer: 4 })
    expect(badLayer).toMatchObject({ ok: false, code: 'KEYMAP_INVALID' })
    // 上限 20 套
    for (let index = list.sets.length; index < 20; index += 1) {
      const result = await controller.saveSet({ deviceKey: DEVICE_KEY, name: `配置 ${index}` })
      expect(result.ok).toBe(true)
    }
    const over = await controller.saveSet({ deviceKey: DEVICE_KEY, name: '第 21 套' })
    expect(over).toMatchObject({ ok: false, code: 'SET_LIMIT', message: '按键配置数量已达上限（20 套）' })
    expect(over.sets.sets).toHaveLength(20)
    expect(device.writeFrames).toHaveLength(1)
  })

  it('apply：事务写入 set.layer、回读确认、成功才更新 activeSetId；重复 apply 不写；找不到 set 拒绝', async () => {
    const { controller, device } = createHarness({ force: true })
    await controller.changeKeymap(setInput(F12, ACT_F11))
    const saved = await controller.saveSet({ deviceKey: DEVICE_KEY, name: 'F12=F11' })
    const setId = saved.set!.id
    // 保存后改回默认（F12=0x45）
    await controller.changeKeymap(reloadF12())
    expect(device.key(0, 14)).toEqual(ACT_F12)
    const writesBeforeApply = device.writeFrames.length
    const applied = await controller.applySet({ deviceKey: DEVICE_KEY, setId })
    expect(applied).toMatchObject({ ok: true, status: 'verified', layer: 0, operation: 'apply-set', message: '已应用按键配置「F12=F11」并回读一致' })
    expect(applied.sets.activeSetId).toBe(setId)
    expect(device.key(0, 14)).toEqual(ACT_F11)
    expect(device.writeFrames.length).toBe(writesBeforeApply + 1)
    expect(applied.readback?.[0]?.keys[14]).toEqual({ row: 0, col: 14, keyClass: 0, keyId: 0x44 })
    expect((await controller.listSets(DEVICE_KEY)).activeSetId).toBe(setId)
    // 再次 apply：已一致 → 不写
    const again = await controller.applySet({ deviceKey: DEVICE_KEY, setId })
    expect(again).toMatchObject({ ok: true, status: 'verified', message: '当前按键已与按键配置「F12=F11」一致，未发送写入' })
    expect(device.writeFrames.length).toBe(writesBeforeApply + 1)
    // 不存在的 set
    const missing = await controller.applySet({ deviceKey: DEVICE_KEY, setId: 'missing' })
    expect(missing).toMatchObject({ ok: false, status: 'rejected', code: 'SET_NOT_FOUND', message: '按键配置不存在' })
    expect(missing.sets.activeSetId).toBe(setId)
  })

  it('apply 回读不一致：恢复原值且不更新 activeSetId', async () => {
    const { controller, device } = createHarness({ force: true })
    await controller.changeKeymap(setInput(F12, ACT_F11))
    const saved = await controller.saveSet({ deviceKey: DEVICE_KEY, name: 'F12=F11' })
    const setId = saved.set!.id
    await controller.changeKeymap(reloadF12())
    device.arm('wrongValueOnce')
    const applied = await controller.applySet({ deviceKey: DEVICE_KEY, setId })
    expect(applied).toMatchObject({ ok: false, status: 'mismatch', code: 'READBACK_MISMATCH', restored: true })
    expect(device.key(0, 14)).toEqual(ACT_F12)
    expect(applied.sets.activeSetId).toBeNull()
  })

  it('rename/delete：成功消息、重名/空名/不存在错误、删除 active 清空 activeSetId', async () => {
    const { controller } = createHarness({ force: true })
    const a = await controller.saveSet({ deviceKey: DEVICE_KEY, name: 'A' })
    const b = await controller.saveSet({ deviceKey: DEVICE_KEY, name: 'B' })
    await controller.applySet({ deviceKey: DEVICE_KEY, setId: a.set!.id })
    expect((await controller.listSets(DEVICE_KEY)).activeSetId).toBe(a.set!.id)
    const renamed = await controller.renameSet({ deviceKey: DEVICE_KEY, setId: a.set!.id, name: ' 新名字 ' })
    expect(renamed).toMatchObject({ ok: true, message: '已重命名按键配置' })
    expect(renamed.set?.name).toBe('新名字')
    expect(renamed.sets.sets.map((s) => s.name)).toEqual(['新名字', 'B'])
    expect(renamed.sets.activeSetId).toBe(a.set!.id)
    const dup = await controller.renameSet({ deviceKey: DEVICE_KEY, setId: a.set!.id, name: 'B' })
    expect(dup).toMatchObject({ ok: false, code: 'SET_NAME_DUPLICATE', message: '已存在同名按键配置' })
    expect(dup.sets.sets.map((s) => s.name)).toEqual(['新名字', 'B'])
    const empty = await controller.renameSet({ deviceKey: DEVICE_KEY, setId: a.set!.id, name: '  ' })
    expect(empty).toMatchObject({ ok: false, code: 'SET_NAME_INVALID', message: '按键配置名称不能为空' })
    const missing = await controller.renameSet({ deviceKey: DEVICE_KEY, setId: 'missing', name: 'X' })
    expect(missing).toMatchObject({ ok: false, code: 'SET_NOT_FOUND', message: '按键配置不存在' })
    const deleted = await controller.deleteSet({ deviceKey: DEVICE_KEY, setId: a.set!.id })
    expect(deleted).toMatchObject({ ok: true, message: '已删除按键配置' })
    expect(deleted.sets.sets.map((s) => s.name)).toEqual(['B'])
    expect(deleted.sets.activeSetId).toBeNull()
    const deletedMissing = await controller.deleteSet({ deviceKey: DEVICE_KEY, setId: 'missing' })
    expect(deletedMissing).toMatchObject({ ok: false, code: 'SET_NOT_FOUND', message: '按键配置不存在' })
    // B 仍可读取
    expect(b.set?.id).toBeTruthy()
  })

  it('reapplyActiveKeymap：无 active 返回 null；有 active 时重应用（无变化不写）；未验证型号返回 rejected 不抛', async () => {
    const { controller, device } = createHarness({ force: true })
    expect(await controller.reapplyActiveKeymap(DEVICE_KEY)).toBeNull()
    await controller.changeKeymap(setInput(F12, ACT_F11))
    const saved = await controller.saveSet({ deviceKey: DEVICE_KEY, name: 'F12=F11' })
    await controller.applySet({ deviceKey: DEVICE_KEY, setId: saved.set!.id })
    const writes = device.writeFrames.length
    const reapply = await controller.reapplyActiveKeymap(DEVICE_KEY)
    expect(reapply).toMatchObject({ ok: true, status: 'verified', operation: 'apply-set', message: '当前按键已与按键配置「F12=F11」一致，未发送写入' })
    expect(device.writeFrames.length).toBe(writes)
    // 设备被改回默认后重应用 → 恢复配置
    await controller.changeKeymap(reloadF12())
    const reapplied = await controller.reapplyActiveKeymap(DEVICE_KEY)
    expect(reapplied).toMatchObject({ ok: true, status: 'verified', message: '已应用按键配置「F12=F11」并回读一致' })
    expect(device.key(0, 14)).toEqual(ACT_F11)
    // 未验证/未知型号不抛错
    const horizon = await createHarness({ modelId: 'atk.horizon', force: true }).controller.reapplyActiveKeymap(DEVICE_KEY)
    expect(horizon).toMatchObject({ ok: false, status: 'rejected', code: 'DEVICE_NOT_VERIFIED', sets: { sets: [], activeSetId: null } })
    const unknown = await createHarness({ modelId: null, force: true }).controller.reapplyActiveKeymap(DEVICE_KEY)
    expect(unknown).toMatchObject({ ok: false, status: 'rejected', code: 'DEVICE_NOT_FOUND' })
  })

  it('list/save 对未验证/未知型号：list 返回空列表；save 拒绝且 sets 为空', async () => {
    const horizon = createHarness({ modelId: 'atk.horizon', force: true })
    expect(await horizon.controller.listSets(DEVICE_KEY)).toEqual({ deviceKey: DEVICE_KEY, modelId: 'atk.horizon', sets: [], activeSetId: null })
    const saved = await horizon.controller.saveSet({ deviceKey: DEVICE_KEY, name: 'X' })
    expect(saved).toMatchObject({ ok: false, code: 'DEVICE_NOT_VERIFIED', sets: { sets: [], activeSetId: null } })
    const unknown = createHarness({ modelId: null, force: true })
    expect(await unknown.controller.listSets(DEVICE_KEY)).toEqual({ deviceKey: DEVICE_KEY, modelId: 'unknown', sets: [], activeSetId: null })
    const savedUnknown = await unknown.controller.saveSet({ deviceKey: DEVICE_KEY, name: 'X' })
    expect(savedUnknown).toMatchObject({ ok: false, code: 'DEVICE_NOT_FOUND' })
  })

  it('apply 写入门禁：force=false 且未通过 E4 时拒绝 KEYMAP_UNSUPPORTED 且不写设备', async () => {
    const harness = createHarness({ force: true })
    const { controller, device } = harness
    const saved = await controller.saveSet({ deviceKey: DEVICE_KEY, name: 'X' })
    await controller.changeKeymap(setInput(F12, ACT_F11))
    if (KEYMAP_WRITE_E4_VERIFIED) return
    const gated = createHarness({ force: false, device, dir: harness.dir }).controller
    const applied = await gated.applySet({ deviceKey: DEVICE_KEY, setId: saved.set!.id })
    expect(applied).toMatchObject({ ok: false, status: 'rejected', code: 'KEYMAP_UNSUPPORTED', layer: 0, message: '改键写入尚未通过真机验证，暂不可用' })
    expect(device.key(0, 14)).toEqual(ACT_F11)
  })
})

/** 把 F12 写回默认（0x45）的输入：set 到 0x45，用于测试 apply/reapply 恢复路径。 */
function reloadF12(): KeyboardKeymapChangeInput {
  return { deviceKey: DEVICE_KEY, layer: 0, operation: 'set', target: F12, action: ACT_F12 }
}

// 避免未使用告警（类型导入用于测试意图说明）
const _typeCheck: { key?: Rs7KeymapKey; result?: KeyboardKeymapChangeResult } = {}
void _typeCheck
void toKeymapKeys
