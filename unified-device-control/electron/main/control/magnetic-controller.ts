/**
 * 磁轴控制器（RS7，task-11 第二阶段）：travel / RT / deadband 的读、事务写、基线恢复。
 * - 读：travel buffer（8×12 键）、RT buffer（24×4 键）、deadband；单位 ×0.01mm（mm 2 位小数）。
 * - 写：单键命令 `03 96 03`（travel）/`03 96 07`（RT）/`03 96 0b`（deadband）；全键（-all）逐键写；
 *   事务：读快照→写差异键→回读全量→与期望比较→不一致/失败写回快照并回读；
 * - 期望：travel-key/rt-key 只变目标键；travel-all/rt-all 全部 96 键变目标值（空位也写，保持设备 96 键一致）；
 *   deadband 只变死区；reset-all/reset-key 恢复首次读取基线（不覆盖基线）；
 * - 写入门禁：MAGNETIC_WRITE_E4_VERIFIED（--magnetic-e4 通过后置 true）或内部 force（仅 CLI harness）。
 */
import type { IdentityService } from '../identity/service'
import {
  buildGetAdvancedSlotReport,
  buildGetDeadbandReport,
  buildGetRtBufferReport,
  buildGetTravelBufferReport,
  buildSetDeadbandReport,
  buildSetOneRtReport,
  buildSetOneTravelReport,
  magneticAckMatcher,
  magneticCellIndex,
  magneticCellOfIndex,
  magneticKeysToValues,
  magneticMmToRaw,
  magneticValuesToKeys,
  parseAdvancedSlotResponse,
  parseDeadbandResponse,
  parseRtBufferResponse,
  parseTravelBufferResponse,
  RS7_ADVANCED_SLOT_COUNT,
  RS7_MAGNETIC_RANGES,
  socdManagedIndices,
  rtChunkPlan,
  travelChunkPlan,
  type Rs7AdvancedSlot,
  type Rs7MagneticDeadband,
  type Rs7MagneticRt,
  type Rs7MagneticValues,
} from '../adapters/atk/rs7-magnetic-protocol'
import { actionsToKeymapKeys, defaultKeymapKeys } from '../adapters/atk/rs7-keymap-protocol'
import { Rs7ProtocolError } from '../adapters/atk/rs7-keyboard-protocol'
import { MagneticBaselineStore } from '../keymap/store'
import type {
  KeyboardMagneticChangeInput,
  KeyboardMagneticChangeResult,
  KeyboardMagneticOperation,
  KeyboardMagneticSnapshot,
  KeyboardMagneticState,
  KeyboardKeymapErrorCode,
} from '../../shared/contracts'
import { KeymapControlError, MAGNETIC_WRITE_E4_VERIFIED, keymapErrorCodeOf, type KeymapTransport } from './keymap-controller'

export interface MagneticControllerOptions {
  identity: Pick<IdentityService, 'resolveOne'>
  openTransport: () => Promise<KeymapTransport>
  settleTimeoutMs?: number
  force?: boolean
  baselineStore?: MagneticBaselineStore
  resolveUserDataDir?: () => Promise<string | null>
}

const RS7_MODEL_ID = 'atk.aero-rs7-rgb'
const VERIFIED_KEYBOARD_MODELS: ReadonlySet<string> = new Set([RS7_MODEL_ID])
const KEYS_PER_LAYER = 96

const MAGNETIC_RANGES = {
  travel: { ...RS7_MAGNETIC_RANGES.travel },
  rt: { ...RS7_MAGNETIC_RANGES.rt },
  deadband: { ...RS7_MAGNETIC_RANGES.deadband },
}

const CHANGE_OPERATIONS: readonly KeyboardMagneticOperation[] = [
  'travel-all',
  'travel-key',
  'rt-all',
  'rt-key',
  'deadband',
  'reset-all',
  'reset-key',
]

const SUCCESS_MESSAGES: Record<KeyboardMagneticOperation, string> = {
  'travel-all': '已设置全部触发点并回读一致',
  'travel-key': '已更新该按键触发点并回读一致',
  'rt-all': '已设置全部快速触发并回读一致',
  'rt-key': '已更新该按键快速触发并回读一致',
  deadband: '已更新死区并回读一致',
  'reset-all': '已恢复磁轴基线参数并回读一致',
  'reset-key': '已恢复该按键磁轴基线参数并回读一致',
}

const NO_WRITE_MESSAGES: Record<KeyboardMagneticOperation, string> = {
  'travel-all': '全部触发点已是目标值，未发送写入',
  'travel-key': '该按键触发点已是目标值，未发送写入',
  'rt-all': '全部快速触发已是目标值，未发送写入',
  'rt-key': '该按键快速触发已是目标值，未发送写入',
  deadband: '死区已是目标值，未发送写入',
  'reset-all': '磁轴参数已是基线值，未发送写入',
  'reset-key': '该按键磁轴参数已是基线值，未发送写入',
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function nowIso(): string {
  return new Date().toISOString()
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isValidTarget(target: unknown): target is { row: number; col: number } {
  if (target === null || typeof target !== 'object') return false
  const { row, col } = target as { row?: unknown; col?: unknown }
  return (
    typeof row === 'number' && Number.isInteger(row) && row >= 0 && row <= 5 &&
    typeof col === 'number' && Number.isInteger(col) && col >= 0 && col <= 15
  )
}

function cloneValues(values: Rs7MagneticValues): Rs7MagneticValues {
  return {
    travels: [...values.travels],
    rts: values.rts.map((rt) => ({ ...rt })),
    deadband: { ...values.deadband },
  }
}

function snapshotOf(values: Rs7MagneticValues, readAt?: string): KeyboardMagneticSnapshot {
  return {
    travels: [...values.travels],
    rts: values.rts.map((rt) => ({ on: rt.on, press: rt.press, release: rt.release })),
    deadband: { top: values.deadband.top, bottom: values.deadband.bottom },
    ...(readAt ? { readAt } : {}),
  }
}

function sameTravel(a: number, b: number): boolean {
  return magneticMmToRaw(a) === magneticMmToRaw(b)
}

function sameRt(a: { on: boolean; press: number; release: number }, b: { on: boolean; press: number; release: number }): boolean {
  return a.on === b.on && magneticMmToRaw(a.press) === magneticMmToRaw(b.press) && magneticMmToRaw(a.release) === magneticMmToRaw(b.release)
}

function sameDeadband(a: Rs7MagneticDeadband, b: Rs7MagneticDeadband): boolean {
  return sameTravel(a.top, b.top) && sameTravel(a.bottom, b.bottom)
}

function diffValues(expected: Rs7MagneticValues, actual: Rs7MagneticValues): { travels: number[]; rts: number[]; deadband: boolean } {
  const travels: number[] = []
  const rts: number[] = []
  for (let index = 0; index < KEYS_PER_LAYER; index += 1) {
    if (!sameTravel(expected.travels[index] ?? 0, actual.travels[index] ?? 0)) travels.push(index)
    if (!sameRt(expected.rts[index] ?? { on: false, press: 0, release: 0 }, actual.rts[index] ?? { on: false, press: 0, release: 0 })) rts.push(index)
  }
  return { travels, rts, deadband: !sameDeadband(expected.deadband, actual.deadband) }
}

function noDiff(diff: { travels: number[]; rts: number[]; deadband: boolean }): boolean {
  return diff.travels.length === 0 && diff.rts.length === 0 && !diff.deadband
}

function travelFrameFor(index: number, point: number): Uint8Array {
  const cell = magneticCellOfIndex(index)
  return buildSetOneTravelReport(cell.row, cell.col, point)
}

function rtFrameFor(index: number, rt: Rs7MagneticRt): Uint8Array {
  const cell = magneticCellOfIndex(index)
  return buildSetOneRtReport(cell.row, cell.col, rt)
}

interface MagneticWrite {
  frame: Uint8Array
  ackLength: number
  kind: 'travel' | 'rt' | 'deadband'
  index?: number
}

function writesFor(before: Rs7MagneticValues, expected: Rs7MagneticValues): MagneticWrite[] {
  const writes: MagneticWrite[] = []
  for (let index = 0; index < KEYS_PER_LAYER; index += 1) {
    if (!sameTravel(before.travels[index] ?? 0, expected.travels[index] ?? 0)) {
      writes.push({ frame: travelFrameFor(index, expected.travels[index] ?? 0), ackLength: 7, kind: 'travel', index })
    }
  }
  for (let index = 0; index < KEYS_PER_LAYER; index += 1) {
    const target = expected.rts[index] ?? { on: false, press: 0, release: 0 }
    if (!sameRt(before.rts[index] ?? { on: false, press: 0, release: 0 }, target)) {
      writes.push({ frame: rtFrameFor(index, target), ackLength: 10, kind: 'rt', index })
    }
  }
  if (!sameDeadband(before.deadband, expected.deadband)) {
    writes.push({ frame: buildSetDeadbandReport(expected.deadband), ackLength: 7, kind: 'deadband' })
  }
  return writes
}

async function defaultUserDataDir(): Promise<string | null> {
  try {
    const electron = (await import('electron')) as unknown as { app?: { getPath?: (name: string) => string } }
    return electron.app?.getPath?.('userData') ?? null
  } catch {
    return null
  }
}

export class MagneticController {
  private baselineStore: MagneticBaselineStore | null = null
  private readonly settleTimeoutMs: number

  constructor(private readonly options: MagneticControllerOptions) {
    this.settleTimeoutMs = options.settleTimeoutMs ?? 12000
  }

  private async requireRs7(deviceKey: string): Promise<string> {
    const resolved = await this.options.identity.resolveOne(deviceKey)
    if (!resolved) throw new KeymapControlError('DEVICE_NOT_FOUND', '当前 HID 枚举中未找到该设备')
    const modelId =
      resolved.modelId ??
      (resolved.status === 'identified' && resolved.candidates.length === 1 ? resolved.candidates[0]?.modelId : undefined)
    if (!modelId) throw new KeymapControlError('DEVICE_NOT_VERIFIED', '该设备尚未完成型号识别；改键仅支持已验证型号')
    if (!VERIFIED_KEYBOARD_MODELS.has(modelId)) {
      throw new KeymapControlError('DEVICE_NOT_VERIFIED', `该设备尚未通过真实设备能力验证（型号 ${modelId}）；未验证设备保持只读`)
    }
    return modelId
  }

  private writeAllowed(): boolean {
    return MAGNETIC_WRITE_E4_VERIFIED || this.options.force === true
  }

  private async ensureBaselineStore(): Promise<MagneticBaselineStore> {
    if (this.options.baselineStore) return this.options.baselineStore
    if (this.baselineStore) return this.baselineStore
    const dir = this.options.resolveUserDataDir ? await this.options.resolveUserDataDir() : await defaultUserDataDir()
    if (!dir) throw new KeymapControlError('STORE_FAILED', '无法解析用户数据目录')
    this.baselineStore = MagneticBaselineStore.forUserData(dir)
    return this.baselineStore
  }

  private async openTransportWithSettle(maxWaitMs: number): Promise<KeymapTransport> {
    const deadline = Date.now() + maxWaitMs
    let lastError: unknown
    for (;;) {
      try {
        return await this.options.openTransport()
      } catch (error) {
        lastError = error
      }
      if (Date.now() >= deadline) break
      await sleep(250)
    }
    throw lastError instanceof Error ? lastError : new KeymapControlError('PROTOCOL_TIMEOUT', '打开键盘接口超时')
  }

  /** 读取全量磁轴状态（travel/RT/deadband + 高级动作槽；带重开重试；返回的 transport 已关闭）。 */
  private async readStateWithSettle(maxWaitMs: number): Promise<{ values: Rs7MagneticValues; slots: Rs7AdvancedSlot[]; readAt: string }> {
    const deadline = Date.now() + maxWaitMs
    let lastError: unknown
    for (;;) {
      let transport: KeymapTransport | null = null
      try {
        transport = await this.openTransportWithSettle(Math.max(300, deadline - Date.now()))
        const travels: number[] = []
        for (const chunk of travelChunkPlan()) {
          const report = buildGetTravelBufferReport(chunk.offset, chunk.size)
          const raw = await transport.exchangeMatch(
            report,
            (response) =>
              response[0] === 0x02 &&
              response[1] === 0x96 &&
              response[2] === 0x0d &&
              response[5] === ((chunk.offset >> 8) & 0xff) &&
              response[6] === (chunk.offset & 0xff) &&
              response[7] === chunk.size,
            1500,
          )
          travels.push(...parseTravelBufferResponse(raw, chunk.offset, chunk.size).points)
        }
        const rts: { on: boolean; press: number; release: number }[] = []
        for (const chunk of rtChunkPlan()) {
          const report = buildGetRtBufferReport(chunk.offset, chunk.size)
          const raw = await transport.exchangeMatch(
            report,
            (response) =>
              response[0] === 0x02 &&
              response[1] === 0x96 &&
              response[2] === 0x0e &&
              response[5] === ((chunk.offset >> 8) & 0xff) &&
              response[6] === (chunk.offset & 0xff) &&
              response[7] === chunk.size,
            1500,
          )
          rts.push(...parseRtBufferResponse(raw, chunk.offset, chunk.size).rts.map((item) => ({ on: item.on, press: item.press, release: item.release })))
        }
        const dbRaw = await transport.exchangeMatch(buildGetDeadbandReport(), (response) => response[0] === 0x02 && response[1] === 0x96 && response[2] === 0x0b, 1500)
        const deadband = parseDeadbandResponse(dbRaw)
        // 高级动作槽（SOCD 管理键；空槽返回 null）：用于跳过/拒绝受槽管理的键
        const slots: Rs7AdvancedSlot[] = []
        for (let index = 0; index < RS7_ADVANCED_SLOT_COUNT; index += 1) {
          const report = buildGetAdvancedSlotReport(index)
          const raw = await transport.exchangeMatch(
            report,
            (response) =>
              response[0] === 0x02 &&
              response[1] === 0x96 &&
              response[2] === 0x20 &&
              response[5] === 0x01 &&
              response[6] === index,
            1500,
          )
          const slot = parseAdvancedSlotResponse(raw, index)
          if (slot) slots.push(slot)
        }
        await transport.close().catch(() => undefined)
        if (travels.length !== KEYS_PER_LAYER || rts.length !== KEYS_PER_LAYER) {
          throw new Rs7ProtocolError('MAGNETIC_INVALID', `磁轴全量读取不完整：travel=${travels.length} rt=${rts.length}`)
        }
        return { values: { travels, rts, deadband }, slots, readAt: nowIso() }
      } catch (error) {
        lastError = error
        if (transport) await transport.close().catch(() => undefined)
      }
      if (Date.now() >= deadline) break
      await sleep(300)
    }
    throw lastError instanceof Error ? lastError : new KeymapControlError('PROTOCOL_TIMEOUT', '读取磁轴参数超时')
  }

  /** 逐帧写单键命令并等待 ACK（回显整条 TX 前缀）；不重试。 */
  private async writeFrames(writes: MagneticWrite[]): Promise<{ ok: true } | { ok: false; error: unknown }> {
    let transport: KeymapTransport | null = null
    try {
      transport = await this.openTransportWithSettle(800)
      for (const write of writes) {
        await transport.exchangeMatch(write.frame, magneticAckMatcher(write.frame, write.ackLength), 1500)
      }
      await transport.close().catch(() => undefined)
      return { ok: true }
    } catch (error) {
      if (transport) await transport.close().catch(() => undefined)
      return { ok: false, error }
    }
  }

  /** 写回快照并回读确认；只写与 before 不同的键/死区。 */
  private async restoreToBefore(
    before: Rs7MagneticValues,
    fallback: { travelIndices: number[]; rtIndices: number[]; deadband: boolean },
    observed?: Rs7MagneticValues,
  ): Promise<{ restored: boolean; values: Rs7MagneticValues | null }> {
    let current: Rs7MagneticValues | null = observed ?? null
    if (!current) {
      try {
        current = (await this.readStateWithSettle(4000)).values
      } catch {
        current = null
      }
    }
    let travelIndices: number[]
    let rtIndices: number[]
    let deadband: boolean
    if (current) {
      const diff = diffValues(before, current)
      travelIndices = diff.travels
      rtIndices = diff.rts
      deadband = diff.deadband
    } else {
      travelIndices = fallback.travelIndices
      rtIndices = fallback.rtIndices
      deadband = fallback.deadband
    }
    const writes: MagneticWrite[] = []
    for (const index of travelIndices) {
      writes.push({ frame: travelFrameFor(index, before.travels[index] ?? 0), ackLength: 7, kind: 'travel', index })
    }
    for (const index of rtIndices) {
      const rt = before.rts[index] ?? { on: false, press: 0, release: 0 }
      writes.push({ frame: rtFrameFor(index, rt), ackLength: 10, kind: 'rt', index })
    }
    if (deadband) writes.push({ frame: buildSetDeadbandReport(before.deadband), ackLength: 7, kind: 'deadband' })
    let writeOk = true
    if (writes.length > 0) {
      const result = await this.writeFrames(writes)
      writeOk = result.ok
    }
    if (writeOk) {
      try {
        const read = await this.readStateWithSettle(4000)
        return { restored: noDiff(diffValues(before, read.values)), values: read.values }
      } catch {
        return { restored: false, values: null }
      }
    }
    try {
      const read = await this.readStateWithSettle(4000)
      return { restored: noDiff(diffValues(before, read.values)), values: read.values }
    } catch {
      return { restored: false, values: null }
    }
  }

  private async runTransaction(input: {
    deviceKey: string
    operation: KeyboardMagneticOperation
    before: Rs7MagneticValues
    expected: Rs7MagneticValues
    writes: MagneticWrite[]
    beforeReadAt: string
  }): Promise<KeyboardMagneticChangeResult> {
    const { deviceKey, operation } = input
    const base = { deviceKey, operation }
    const beforeSnapshot = snapshotOf(input.before, input.beforeReadAt)
    const fallback = {
      travelIndices: input.writes.filter((write) => write.kind === 'travel' && write.index !== undefined).map((write) => write.index as number),
      rtIndices: input.writes.filter((write) => write.kind === 'rt' && write.index !== undefined).map((write) => write.index as number),
      deadband: input.writes.some((write) => write.kind === 'deadband'),
    }
    if (input.writes.length === 0) {
      return {
        ...base,
        ok: true,
        status: 'verified',
        message: NO_WRITE_MESSAGES[operation],
        before: beforeSnapshot,
        readback: snapshotOf(input.before),
        readAt: nowIso(),
      }
    }

    const writeResult = await this.writeFrames(input.writes)
    if (!writeResult.ok) {
      const cause = keymapErrorCodeOf(writeResult.error)
      const restoredResult = await this.restoreToBefore(input.before, fallback)
      return {
        ...base,
        ok: false,
        status: 'error',
        code: restoredResult.restored ? cause : 'RESTORE_FAILED',
        message: `写入失败：${messageOf(writeResult.error)}；${restoredResult.restored ? '已恢复原值并回读确认' : '恢复原值未确认，请重新读取确认'}`,
        before: beforeSnapshot,
        ...(restoredResult.values ? { readback: snapshotOf(restoredResult.values) } : {}),
        restored: restoredResult.restored,
        readAt: nowIso(),
      }
    }

    let readback: { values: Rs7MagneticValues; readAt: string }
    try {
      readback = await this.readStateWithSettle(this.settleTimeoutMs)
    } catch (error) {
      const cause = keymapErrorCodeOf(error)
      const restoredResult = await this.restoreToBefore(input.before, fallback)
      return {
        ...base,
        ok: false,
        status: 'error',
        code: restoredResult.restored ? cause : 'RESTORE_FAILED',
        message: `写入后回读失败：${messageOf(error)}；${restoredResult.restored ? '已恢复原值并回读确认' : '恢复原值未确认，请重新读取确认'}`,
        before: beforeSnapshot,
        ...(restoredResult.values ? { readback: snapshotOf(restoredResult.values) } : {}),
        restored: restoredResult.restored,
        readAt: nowIso(),
      }
    }

    if (noDiff(diffValues(input.expected, readback.values))) {
      return {
        ...base,
        ok: true,
        status: 'verified',
        message: SUCCESS_MESSAGES[operation],
        before: beforeSnapshot,
        readback: snapshotOf(readback.values, readback.readAt),
        readAt: readback.readAt,
      }
    }

    const restoredResult = await this.restoreToBefore(input.before, fallback, readback.values)
    return {
      ...base,
      ok: false,
      status: 'mismatch',
      code: restoredResult.restored ? 'READBACK_MISMATCH' : 'RESTORE_FAILED',
      message: restoredResult.restored
        ? '写入后回读不一致，已恢复原值并回读确认'
        : '写入后回读不一致，恢复原值未确认，请重新读取确认',
      before: beforeSnapshot,
      readback: snapshotOf(restoredResult.values ?? readback.values, readback.readAt),
      restored: restoredResult.restored,
      readAt: nowIso(),
    }
  }

  /* ---------------- 只读 ---------------- */

  async readMagnetic(deviceKey: string): Promise<KeyboardMagneticState> {
    const modelId = await this.requireRs7(deviceKey)
    const read = await this.readStateWithSettle(6000)
    const keys = magneticValuesToKeys(read.values)
    const baselineStore = await this.ensureBaselineStore()
    const ensured = baselineStore.ensure(modelId, { keys, deadband: { ...read.values.deadband } })
    return {
      deviceKey,
      modelId,
      rows: 6,
      cols: 16,
      keys,
      defaults: actionsToKeymapKeys(defaultKeymapKeys()),
      ranges: MAGNETIC_RANGES,
      deadband: { ...read.values.deadband },
      features: { travel: true, rt: true, deadband: true, socd: true },
      advancedSlots: read.slots,
      baseline: { keys: ensured.baseline.keys, deadband: { ...ensured.baseline.deadband } },
      readAt: read.readAt,
    }
  }

  /* ---------------- 写入事务 ---------------- */

  async changeMagnetic(input: KeyboardMagneticChangeInput): Promise<KeyboardMagneticChangeResult> {
    const base = { deviceKey: input.deviceKey, operation: input.operation }
    const rejected = (code: KeyboardKeymapErrorCode, message: string): KeyboardMagneticChangeResult => ({
      ...base,
      ok: false,
      status: 'rejected',
      code,
      message,
    })
    let modelId: string
    try {
      modelId = await this.requireRs7(input.deviceKey)
    } catch (error) {
      return rejected(keymapErrorCodeOf(error), messageOf(error))
    }
    if (!this.writeAllowed()) return rejected('MAGNETIC_UNSUPPORTED', '磁轴写入尚未通过真机验证，暂不可用')
    if (!CHANGE_OPERATIONS.includes(input.operation)) return rejected('MAGNETIC_INVALID', '不支持的磁轴操作')
    const operation = input.operation
    const target = input.target
    const needsTarget = operation === 'travel-key' || operation === 'rt-key' || operation === 'reset-key'
    if (needsTarget && !isValidTarget(target)) {
      return rejected('MAGNETIC_INVALID', '按键位置不合法（row 0–5, col 0–15）')
    }
    // 输入值校验（复用协议帧构造校验；错误消息带范围/步进）
    if (operation === 'travel-all' || operation === 'travel-key') {
      if (typeof input.travel !== 'number') return rejected('MAGNETIC_INVALID', '缺少触发点取值（mm）')
      try { buildSetOneTravelReport(0, 0, input.travel) } catch (error) { return rejected('MAGNETIC_INVALID', messageOf(error)) }
    }
    if (operation === 'rt-all' || operation === 'rt-key') {
      if (input.rt === undefined) return rejected('MAGNETIC_INVALID', '缺少快速触发取值')
      try { buildSetOneRtReport(0, 0, input.rt) } catch (error) { return rejected('MAGNETIC_INVALID', messageOf(error)) }
    }
    if (operation === 'deadband') {
      if (input.deadband === undefined) return rejected('MAGNETIC_INVALID', '缺少死区取值')
      try { buildSetDeadbandReport(input.deadband) } catch (error) { return rejected('MAGNETIC_INVALID', messageOf(error)) }
    }

    // 基线（仅恢复操作需要）
    let baselineValues: Rs7MagneticValues | null = null
    if (operation === 'reset-all' || operation === 'reset-key') {
      try {
        const baselineStore = await this.ensureBaselineStore()
        const baseline = baselineStore.get(modelId)
        if (!baseline) return rejected('BASELINE_MISSING', '该设备尚未采集磁轴基线；请先读取一次后再恢复默认')
        baselineValues = magneticKeysToValues(baseline.keys, baseline.deadband)
      } catch (error) {
        return rejected(keymapErrorCodeOf(error), messageOf(error))
      }
    }

    let before: { values: Rs7MagneticValues; slots: Rs7AdvancedSlot[]; readAt: string }
    try {
      before = await this.readStateWithSettle(4000)
    } catch (error) {
      return { ...base, ok: false, status: 'error', code: keymapErrorCodeOf(error), message: `读取当前磁轴参数失败：${messageOf(error)}` }
    }
    const beforeValues = before.values
    // SOCD 管理键：由高级动作槽的 point/rt 决定；单键写/重置拒绝，全键写/重置跳过（保持当前值，避免槽覆盖造成不一致）
    const managed = socdManagedIndices(before.slots)
    const targetIndex = target ? magneticCellIndex(target.row, target.col) : -1
    if ((operation === 'travel-key' || operation === 'rt-key' || operation === 'reset-key') && target && managed.has(targetIndex)) {
      return rejected('MAGNETIC_INVALID', '该按键由 SOCD 设置管理，暂不能单独调整')
    }
    const expected = cloneValues(beforeValues)
    if (operation === 'travel-all') {
      for (let index = 0; index < KEYS_PER_LAYER; index += 1) {
        if (managed.has(index)) continue
        expected.travels[index] = input.travel ?? 0
      }
    } else if (operation === 'travel-key' && target && typeof input.travel === 'number') {
      expected.travels[magneticCellIndex(target.row, target.col)] = input.travel
    } else if (operation === 'rt-all' && input.rt) {
      for (let index = 0; index < KEYS_PER_LAYER; index += 1) {
        if (managed.has(index)) continue
        expected.rts[index] = { on: input.rt.on, press: input.rt.press, release: input.rt.release }
      }
    } else if (operation === 'rt-key' && target && input.rt) {
      expected.rts[magneticCellIndex(target.row, target.col)] = { on: input.rt.on, press: input.rt.press, release: input.rt.release }
    } else if (operation === 'deadband' && input.deadband) {
      expected.deadband = { top: input.deadband.top, bottom: input.deadband.bottom }
    } else if (operation === 'reset-all' && baselineValues) {
      expected.travels = [...baselineValues.travels]
      expected.rts = baselineValues.rts.map((rt) => ({ ...rt }))
      expected.deadband = { ...baselineValues.deadband }
      // SOCD 管理键以当前读回值为期望（槽管理；不写这些键，避免槽覆盖/误报 mismatch）
      for (const index of managed) {
        expected.travels[index] = beforeValues.travels[index] ?? 0
        expected.rts[index] = { ...(beforeValues.rts[index] ?? { on: false, press: 0, release: 0 }) }
      }
    } else if (operation === 'reset-key' && target && baselineValues) {
      const index = magneticCellIndex(target.row, target.col)
      expected.travels[index] = baselineValues.travels[index] ?? 0
      expected.rts[index] = { ...(baselineValues.rts[index] ?? { on: false, press: 0, release: 0 }) }
    } else {
      return rejected('MAGNETIC_INVALID', '不支持的磁轴操作')
    }

    const writes = writesFor(beforeValues, expected)
    return this.runTransaction({ deviceKey: input.deviceKey, operation, before: beforeValues, expected, writes, beforeReadAt: before.readAt })
  }
}
