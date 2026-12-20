import type {
  CapabilityValue,
  ErrorCode,
  KeyboardFeatureSupport,
  KeyboardKeymap,
  KeyboardKeymapChangeInput,
  KeyboardKeymapChangeResult,
  KeyboardKeymapSetApplyInput,
  KeyboardKeymapSetApplyResult,
  KeyboardKeymapSetDeleteInput,
  KeyboardKeymapSetList,
  KeyboardKeymapSetMutationResult,
  KeyboardKeymapSetRenameInput,
  KeyboardKeymapSetSaveInput,
  KeyboardKeymapSetSaveResult,
  KeyboardLightingState,
  KeyboardMagneticChangeInput,
  KeyboardMagneticChangeResult,
  KeyboardMagneticState,
  WriteAndVerifyResult,
  WriteCapabilityInput,
} from '../../shared/contracts'
import { Rs7KeyboardAdapter, type Rs7KeyboardTransport } from '../adapters/atk/rs7-keyboard-adapter'
import { Rs7KeyboardHidTransport } from '../adapters/atk/rs7-keyboard-transport'
import {
  buildGetLightingReport,
  parseLightingReport,
  RS7_REPORT_RATES,
  type Rs7Lighting,
} from '../adapters/atk/rs7-keyboard-protocol'
import type { IdentityService } from '../identity/service'
import { KeymapController } from './keymap-controller'
import { MagneticController } from './magnetic-controller'
import type { KeymapBaselineStore, KeymapSetStore, MagneticBaselineStore } from '../keymap/store'

export const KEYBOARD_RATE_CAPABILITY_ID = 'keyboard.polling_rate' as const

/** S6-R1 已通过真实设备验证的键盘型号（仅回报率能力；其它能力未验证）。 */
const VERIFIED_KEYBOARD_MODELS: ReadonlySet<string> = new Set(['atk.aero-rs7-rgb'])

const KNOWN_CODES: readonly ErrorCode[] = [
  'DEVICE_NOT_FOUND',
  'DEVICE_AMBIGUOUS',
  'DEVICE_NOT_VERIFIED',
  'INTERFACE_BUSY',
  'PROTOCOL_TIMEOUT',
  'WRITE_REJECTED',
  'READBACK_MISMATCH',
]

export class KeyboardControlError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.name = 'KeyboardControlError'
    this.code = code
  }
}

export interface KeyboardRateTransport extends Rs7KeyboardTransport {
  close(): Promise<void>
}

/** 改键相关注入项：force 仅供 CLI E4 harness（--keymap-e4）传 true；IPC 永不传。 */
export interface KeyboardKeymapOptions {
  force?: boolean
  setStore?: KeymapSetStore
  baselineStore?: KeymapBaselineStore
  magneticBaselineStore?: MagneticBaselineStore
  resolveUserDataDir?: () => Promise<string | null>
}

export type KeyboardRateTransportFactory = () => Promise<KeyboardRateTransport>

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof KeyboardControlError) return error.code
  if (error !== null && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && (KNOWN_CODES as readonly string[]).includes(code)) {
      return code as ErrorCode
    }
  }
  return 'WRITE_REJECTED'
}

/**
 * 真实键盘控制服务（S6-R1）：
 * - 仅对已通过验证的型号/能力开放；身份由主进程重新解析，不由 Renderer 指定；
 * - 同一时间只允许一个操作（与 Mock 服务相同的串行化思路）；
 * - 写入后自动回读；回读不一致/失败时尝试恢复原值；
 * - 设备设置后会重枚举：回读在限定时间内反复重开协议接口直到成功。
 */
export class KeyboardControlService {
  private tail: Promise<unknown> = Promise.resolve()
  private keymapController: KeymapController | null = null
  private magneticController: MagneticController | null = null

  constructor(
    private readonly identity: Pick<IdentityService, 'resolveOne'>,
    private readonly openTransport: KeyboardRateTransportFactory = () => Rs7KeyboardHidTransport.openDefault(),
    private readonly settleTimeoutMs = 12000,
    /** 第四参：改键 { force } 与可选 store 注入（默认按 userData/keymaps.json、keymap-baseline.json）。 */
    private readonly keymapOptions: KeyboardKeymapOptions = {},
  ) {}

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task)
    this.tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async requireVerifiedKeyboard(deviceKey: string): Promise<void> {
    const resolved = await this.identity.resolveOne(deviceKey)
    if (!resolved) throw new KeyboardControlError('DEVICE_NOT_FOUND', '当前 HID 枚举中未找到该设备')
    const modelId =
      resolved.modelId ??
      (resolved.status === 'identified' && resolved.candidates.length === 1
        ? resolved.candidates[0]?.modelId
        : undefined)
    if (!modelId || !VERIFIED_KEYBOARD_MODELS.has(modelId)) {
      throw new KeyboardControlError(
        'DEVICE_NOT_VERIFIED',
        `该设备尚未通过真实设备能力验证（型号 ${modelId ?? '未知'}）；未验证设备保持只读`,
      )
    }
  }

  /** 打开协议接口并读取回报率；失败（如重枚举中）时按间隔重开重试，直到超时。成功时返回的 transport 由调用方关闭。 */
  private async readWithSettle(maxWaitMs: number): Promise<{ value: number; transport: KeyboardRateTransport }> {
    const deadline = Date.now() + maxWaitMs
    let lastError: unknown
    for (;;) {
      let transport: KeyboardRateTransport | null = null
      try {
        transport = await this.openTransport()
        const value = await new Rs7KeyboardAdapter(transport).readReportRate()
        return { value, transport }
      } catch (error) {
        lastError = error
        if (transport) {
          await transport.close().catch(() => undefined)
        }
      }
      if (Date.now() >= deadline) break
      await sleep(300)
    }
    throw lastError instanceof Error
      ? lastError
      : new KeyboardControlError('PROTOCOL_TIMEOUT', '读取键盘回报率超时')
  }

  private async readLightingWithSettle(maxWaitMs: number): Promise<{ value: Rs7Lighting; transport: KeyboardRateTransport }> {
    const deadline = Date.now() + maxWaitMs
    let lastError: unknown
    for (;;) {
      let transport: KeyboardRateTransport | null = null
      try {
        transport = await this.openTransport()
        const raw = await transport.exchange(buildGetLightingReport(), 'lighting', 1500)
        const value = parseLightingReport(raw)
        return { value, transport }
      } catch (error) {
        lastError = error
        if (transport) {
          await transport.close().catch(() => undefined)
        }
      }
      if (Date.now() >= deadline) break
      await sleep(300)
    }
    throw lastError instanceof Error
      ? lastError
      : new KeyboardControlError('PROTOCOL_TIMEOUT', '读取键盘灯光状态超时')
  }

  /** 只读：读取主灯光当前值（effect 名称与量纲未确认，仅透传设备回读）。 */
  async readLighting(deviceKey: string): Promise<KeyboardLightingState> {
    return this.exclusive(async () => {
      await this.requireVerifiedKeyboard(deviceKey)
      const result = await this.readLightingWithSettle(3000)
      await result.transport.close().catch(() => undefined)
      return {
        deviceKey,
        effect: result.value.effect,
        speed: result.value.speed,
        color: result.value.color,
        brightness: result.value.brightness,
        readAt: new Date().toISOString(),
        readOnly: true,
        note: '只读：effect 名称与 speed/brightness 量纲未确认，未开放灯光写入',
      }
    })
  }

  /** 发送一次写入，随后重开接口回读；sent=false 表示写入报告未发送成功。 */
  private async writeAndRead(
    target: number,
    settleMs: number,
  ): Promise<{ sent: boolean; ok: boolean; readback?: number; error?: unknown }> {
    let transport: KeyboardRateTransport | null = null
    try {
      transport = await this.openTransport()
      await new Rs7KeyboardAdapter(transport).writeReportRate(target)
    } catch (error) {
      if (transport) await transport.close().catch(() => undefined)
      return { sent: false, ok: false, error }
    }
    await transport.close().catch(() => undefined)
    try {
      const result = await this.readWithSettle(settleMs)
      await result.transport.close().catch(() => undefined)
      return { sent: true, ok: result.value === target, readback: result.value }
    } catch (error) {
      return { sent: true, ok: false, error }
    }
  }

  /** 失败后恢复原值（最多两次尝试）；返回是否回读确认。 */
  private async tryRestore(value: number): Promise<{ restored: boolean; readback?: number }> {
    let readback: number | undefined
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await this.writeAndRead(value, 8000)
      readback = result.readback
      if (result.ok) return { restored: true, readback }
      await sleep(400)
    }
    return { restored: false, ...(readback !== undefined ? { readback } : {}) }
  }

  async readReportRate(deviceKey: string): Promise<CapabilityValue> {
    return this.exclusive(async () => {
      await this.requireVerifiedKeyboard(deviceKey)
      const result = await this.readWithSettle(3000)
      await result.transport.close().catch(() => undefined)
      return {
        capabilityId: KEYBOARD_RATE_CAPABILITY_ID,
        kind: 'numeric',
        value: result.value,
        readAt: new Date().toISOString(),
        verified: true,
      }
    })
  }

  async writeReportRate(input: WriteCapabilityInput): Promise<WriteAndVerifyResult> {
    return this.exclusive(async () => {
      const requested = input.value
      const rejected = (
        code: ErrorCode,
        message: string,
        extra: Partial<WriteAndVerifyResult> = {},
      ): WriteAndVerifyResult => ({
        deviceKey: input.deviceKey,
        capabilityId: KEYBOARD_RATE_CAPABILITY_ID,
        status: 'rejected',
        requestedValue: requested,
        errorCode: code,
        message,
        ...extra,
      })
      try {
        await this.requireVerifiedKeyboard(input.deviceKey)
      } catch (error) {
        return rejected(errorCodeOf(error), messageOf(error))
      }
      if (input.capabilityId !== KEYBOARD_RATE_CAPABILITY_ID) {
        return rejected('WRITE_REJECTED', `键盘控制只接受能力 ${KEYBOARD_RATE_CAPABILITY_ID}`)
      }
      // 四档 1000/2000/4000/8000 均经真机 E4 验证后开放写入（证据 §7.2.1）
      if (typeof requested !== 'number' || !(RS7_REPORT_RATES as readonly number[]).includes(requested)) {
        return rejected(
          'WRITE_REJECTED',
          `回报率取值必须是 ${RS7_REPORT_RATES.join(' / ')} Hz 之一`,
        )
      }
      const target = requested

      let before: number
      try {
        const beforeResult = await this.readWithSettle(4000)
        before = beforeResult.value
        await beforeResult.transport.close().catch(() => undefined)
      } catch (error) {
        return rejected(errorCodeOf(error), `读取当前回报率失败：${messageOf(error)}`)
      }

      if (before === target) {
        return {
          deviceKey: input.deviceKey,
          capabilityId: KEYBOARD_RATE_CAPABILITY_ID,
          status: 'verified',
          requestedValue: target,
          beforeValue: before,
          readbackValue: before,
          message: `当前已是 ${target} Hz，未发送写入`,
          verifiedAt: new Date().toISOString(),
        }
      }

      const writeResult = await this.writeAndRead(target, this.settleTimeoutMs)
      if (!writeResult.sent) {
        return {
          deviceKey: input.deviceKey,
          capabilityId: KEYBOARD_RATE_CAPABILITY_ID,
          status: 'error',
          requestedValue: target,
          beforeValue: before,
          errorCode: errorCodeOf(writeResult.error),
          message: `写入报告发送失败：${messageOf(writeResult.error)}`,
        }
      }
      if (writeResult.ok && writeResult.readback === target) {
        return {
          deviceKey: input.deviceKey,
          capabilityId: KEYBOARD_RATE_CAPABILITY_ID,
          status: 'verified',
          requestedValue: target,
          beforeValue: before,
          readbackValue: target,
          message: '写入成功并回读一致',
          verifiedAt: new Date().toISOString(),
        }
      }

      const restore = await this.tryRestore(before)
      const restoreNote = restore.restored
        ? `已恢复原值 ${before} Hz 并回读确认`
        : `恢复原值 ${before} Hz 未确认${
            restore.readback !== undefined ? `（当前回读 ${restore.readback} Hz）` : ''
          }，请重新读取确认`
      const mismatch = writeResult.readback !== undefined
      return mismatch
        ? {
            deviceKey: input.deviceKey,
            capabilityId: KEYBOARD_RATE_CAPABILITY_ID,
            status: 'mismatch',
            requestedValue: target,
            beforeValue: before,
            readbackValue: writeResult.readback,
            errorCode: 'READBACK_MISMATCH',
            message: `写入后回读为 ${writeResult.readback ?? '未知'} Hz，与目标 ${target} Hz 不一致；${restoreNote}`,
          }
        : {
            deviceKey: input.deviceKey,
            capabilityId: KEYBOARD_RATE_CAPABILITY_ID,
            status: 'error',
            requestedValue: target,
            beforeValue: before,
            readbackValue: restore.readback,
            errorCode: errorCodeOf(writeResult.error),
            message: `写入后回读失败：${messageOf(writeResult.error)}；${restoreNote}`,
          }
    })
  }

  /* ---------------- 改键（keymap）与多套按键配置（task-11） ---------------- */

  private getKeymap(): KeymapController {
    if (!this.keymapController) {
      this.keymapController = new KeymapController({
        identity: this.identity,
        openTransport: () => this.openTransport(),
        settleTimeoutMs: this.settleTimeoutMs,
        force: this.keymapOptions.force,
        ...(this.keymapOptions.setStore ? { setStore: this.keymapOptions.setStore } : {}),
        ...(this.keymapOptions.baselineStore ? { baselineStore: this.keymapOptions.baselineStore } : {}),
        ...(this.keymapOptions.resolveUserDataDir ? { resolveUserDataDir: this.keymapOptions.resolveUserDataDir } : {}),
      })
    }
    return this.keymapController
  }

  /** 只读：层数、层矩阵、内置默认（层 1–3 首次读取时保存基线）；未验证型号抛错。 */
  async readKeymap(deviceKey: string, layer?: number): Promise<KeyboardKeymap> {
    return this.exclusive(() => this.getKeymap().readKeymap(deviceKey, layer))
  }

  /** 改键事务（set/swap/disable/reset-key/reset-all，仅作用于指定层）：写→回读→比较→失败/不一致恢复。 */
  async changeKeymap(input: KeyboardKeymapChangeInput): Promise<KeyboardKeymapChangeResult> {
    return this.exclusive(() => this.getKeymap().changeKeymap(input))
  }

  async listKeymapSets(deviceKey: string): Promise<KeyboardKeymapSetList> {
    return this.exclusive(() => this.getKeymap().listSets(deviceKey))
  }

  async saveKeymapSet(input: KeyboardKeymapSetSaveInput): Promise<KeyboardKeymapSetSaveResult> {
    return this.exclusive(() => this.getKeymap().saveSet(input))
  }

  async applyKeymapSet(input: KeyboardKeymapSetApplyInput): Promise<KeyboardKeymapSetApplyResult> {
    return this.exclusive(() => this.getKeymap().applySet(input))
  }

  async renameKeymapSet(input: KeyboardKeymapSetRenameInput): Promise<KeyboardKeymapSetMutationResult> {
    return this.exclusive(() => this.getKeymap().renameSet(input))
  }

  async deleteKeymapSet(input: KeyboardKeymapSetDeleteInput): Promise<KeyboardKeymapSetMutationResult> {
    return this.exclusive(() => this.getKeymap().deleteSet(input))
  }

  /** 重连恢复预留：应用 activeSet（无 active 返回 null）；index.ts 接线由 exec-platform 负责。 */
  async reapplyActiveKeymap(deviceKey: string): Promise<KeyboardKeymapSetApplyResult | null> {
    return this.exclusive(() => this.getKeymap().reapplyActiveKeymap(deviceKey))
  }

  /* ---------------- 磁轴（travel / RT / deadband）（task-11 第二阶段） ---------------- */

  private getMagnetic(): MagneticController {
    if (!this.magneticController) {
      this.magneticController = new MagneticController({
        identity: this.identity,
        openTransport: () => this.openTransport(),
        settleTimeoutMs: this.settleTimeoutMs,
        force: this.keymapOptions.force,
        ...(this.keymapOptions.magneticBaselineStore ? { baselineStore: this.keymapOptions.magneticBaselineStore } : {}),
        ...(this.keymapOptions.resolveUserDataDir ? { resolveUserDataDir: this.keymapOptions.resolveUserDataDir } : {}),
      })
    }
    return this.magneticController
  }

  /** 只读：travel/RT/deadband 全量（mm 2 位小数）+ ranges/features + 内置层 0 默认键位 + 基线快照。 */
  async readMagnetic(deviceKey: string): Promise<KeyboardMagneticState> {
    return this.exclusive(() => this.getMagnetic().readMagnetic(deviceKey))
  }

  /** 磁轴事务（travel-key/travel-all/rt-key/rt-all/deadband/reset-all/reset-key）：写→回读→比较→失败/不一致恢复。 */
  async changeMagnetic(input: KeyboardMagneticChangeInput): Promise<KeyboardMagneticChangeResult> {
    return this.exclusive(() => this.getMagnetic().changeMagnetic(input))
  }

  /** 功能支持（只读；不打开设备；UI 门控用；不抛错）。 */
  async getKeyboardFeatureSupport(deviceKey: string): Promise<KeyboardFeatureSupport> {
    return this.getKeymap().featureSupport(deviceKey)
  }
}
