/**
 * 改键控制器（RS7，task-11 第一阶段）：
 * - 只读：层数(0x11)、按层 7 分块读当前矩阵(0x12，offset 大端)；
 * - 写入：仅用 set_keycode(0x05) 逐键（阶段 1 不使用 0x13 批量写）；
 * - 事务：写前快照 → 写 → 关接口重开回读整层 → 与期望逐键比较 → 不一致/失败写回快照并回读；
 * - 默认值：层 0 用内置出厂矩阵；层 1–3 用首次读取时保存的本地基线（绝不把层 0 默认写入 Fn 层）；
 * - 多套按键配置：keymaps.json（按 modelId）；层基线：keymap-baseline.json；
 * - 串行化由 KeyboardControlService.exclusive 负责（本控制器方法假定已在独占区运行）。
 */
import type { IdentityService } from '../identity/service'
import type { Rs7KeyboardTransport } from '../adapters/atk/rs7-keyboard-adapter'
import {
  actionsToKeymapKeys,
  buildGetKeymapBufferReport,
  buildGetLayerCountReport,
  buildSetKeycodeReport,
  defaultKeymapKeys,
  diffKeyActions,
  isValidKeyAction,
  keymapCellIndex,
  keymapKeysToActions,
  layerChunkPlan,
  mergeLayerChunks,
  parseBufferResponse,
  parseLayerCountResponse,
  RS7_KEYMAP,
  RS7_KEYMAP_COMMAND,
  type Rs7KeyAction,
  type Rs7KeymapKey,
} from '../adapters/atk/rs7-keymap-protocol'
import {
  KeymapBaselineStore,
  KeymapSetError,
  KeymapSetStore,
  type KeymapSet,
} from '../keymap/store'
import type {
  KeyboardFeatureSupport,
  KeyboardKeymap,
  KeyboardKeymapChangeInput,
  KeyboardKeymapChangeOperation,
  KeyboardKeymapChangeResult,
  KeyboardKeymapErrorCode,
  KeyboardKeymapLayerSnapshot,
  KeyboardKeymapSetApplyInput,
  KeyboardKeymapSetApplyResult,
  KeyboardKeymapSetDeleteInput,
  KeyboardKeymapSetList,
  KeyboardKeymapSetMutationResult,
  KeyboardKeymapSetRenameInput,
  KeyboardKeymapSetSaveInput,
  KeyboardKeymapSetSaveResult,
  KeyboardKeymapTarget,
} from '../../shared/contracts'

export interface KeymapTransport extends Rs7KeyboardTransport {
  close(): Promise<void>
}

export interface KeymapControllerOptions {
  identity: Pick<IdentityService, 'resolveOne'>
  openTransport: () => Promise<KeymapTransport>
  /** 写入后回读的等待/重试总时长（设备重枚举/EEPROM 写入期间）。 */
  settleTimeoutMs?: number
  setStore?: KeymapSetStore
  baselineStore?: KeymapBaselineStore
  resolveUserDataDir?: () => Promise<string | null>
  /** 仅供 CLI E4 harness 传入（IPC 永不传）：在 E4 常量置 true 前临时放行写入。 */
  force?: boolean
}

export class KeymapControlError extends Error {
  readonly code: KeyboardKeymapErrorCode

  constructor(code: KeyboardKeymapErrorCode, message: string) {
    super(message)
    this.name = 'KeymapControlError'
    this.code = code
  }
}

const RS7_MODEL_ID = 'atk.aero-rs7-rgb'
const VERIFIED_KEYBOARD_MODELS: ReadonlySet<string> = new Set([RS7_MODEL_ID])

/**
 * 写入 E4 真机验证开关：RS7 改键写入在 lead 批准并完成真机 E4（set/回读/恢复）后置 true，
 * 用于 getKeyboardFeatureSupport 的 UI 门控；读取（E3 只读）不依赖该开关。
 */
/**
 * 写入门禁：应用层 E4（--keymap-e4 --confirm-write，服务层 force 路径）已通过（2026-12-20；F12↔F11 set/reset-key/
 * save + change + apply + delete，整层回读 diff=0）→ true。
 * changeKeymap/applyKeymapSet/reapplyActiveKeymap 在 false 且未传内部 force 时一律拒绝（KEYMAP_UNSUPPORTED）。
 */
export const KEYMAP_WRITE_E4_VERIFIED = true
/** 磁轴只读已实现并经真机只读核对（travel 49/51/80、RT 33/35/64/66/80、deadband 16/16）。 */
export const MAGNETIC_READ_VERIFIED = true
/**
 * 磁轴写入 E4：--magnetic-e4 --confirm-write（服务层 force）已通过（2026-12-20；F12 travel 1.50→2.00→1.50、
 * RT 0.50→0.60→0.50、deadband 0.16→0.20→0.16，全量回读 diff=0，设备已恢复）→ true。
 */
export const MAGNETIC_WRITE_E4_VERIFIED = true

const CHANGE_OPERATIONS: readonly KeyboardKeymapChangeOperation[] = ['set', 'swap', 'disable', 'reset-key', 'reset-all']

const DEFAULT_KEY_NONE: Rs7KeyAction = { keyClass: 0, keyId: 0 }

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function nowIso(): string {
  return new Date().toISOString()
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function keymapErrorCodeOf(error: unknown): KeyboardKeymapErrorCode {
  if (error instanceof KeymapControlError) return error.code
  if (error instanceof KeymapSetError) return error.code
  const rawCode = error !== null && typeof error === 'object' && 'code' in error ? (error as { code?: unknown }).code : undefined
  const code = typeof rawCode === 'string' ? rawCode : ''
  switch (code) {
    case 'KEYMAP_INVALID':
    case 'KEYMAP_UNEXPECTED_COMMAND':
    case 'REPORT_LENGTH':
      return 'KEYMAP_INVALID'
    case 'MAGNETIC_INVALID':
    case 'MAGNETIC_UNEXPECTED_COMMAND':
      return 'MAGNETIC_INVALID'
    case 'DEVICE_NOT_FOUND':
      return 'DEVICE_NOT_FOUND'
    case 'DEVICE_AMBIGUOUS':
      return 'DEVICE_AMBIGUOUS'
    case 'DEVICE_NOT_VERIFIED':
      return 'DEVICE_NOT_VERIFIED'
    case 'INTERFACE_BUSY':
      return 'INTERFACE_BUSY'
    case 'PROTOCOL_TIMEOUT':
      return 'PROTOCOL_TIMEOUT'
    case 'WRITE_REJECTED':
      return 'WRITE_REJECTED'
    default:
      return 'WRITE_REJECTED'
  }
}

function isValidTarget(target: unknown): target is KeyboardKeymapTarget {
  if (target === null || typeof target !== 'object') return false
  const { row, col } = target as { row?: unknown; col?: unknown }
  return (
    typeof row === 'number' &&
    Number.isInteger(row) &&
    row >= 0 &&
    row < RS7_KEYMAP.rows &&
    typeof col === 'number' &&
    Number.isInteger(col) &&
    col >= 0 &&
    col < RS7_KEYMAP.cols
  )
}

async function defaultUserDataDir(): Promise<string | null> {
  try {
    const electron = (await import('electron')) as unknown as { app?: { getPath?: (name: string) => string } }
    return electron.app?.getPath?.('userData') ?? null
  } catch {
    return null
  }
}

function snapshot(layer: number, keys: Rs7KeymapKey[], readAt = nowIso()): KeyboardKeymapLayerSnapshot {
  return { layer, keys: keys.map((key) => ({ row: key.row, col: key.col, keyClass: key.keyClass, keyId: key.keyId })), readAt }
}

function cellOfIndex(index: number): KeyboardKeymapTarget {
  return { row: Math.floor(index / RS7_KEYMAP.cols), col: index % RS7_KEYMAP.cols }
}

export class KeymapController {
  private stores: { setStore: KeymapSetStore; baselineStore: KeymapBaselineStore } | null = null
  private readonly settleTimeoutMs: number

  constructor(private readonly options: KeymapControllerOptions) {
    this.settleTimeoutMs = options.settleTimeoutMs ?? 12000
  }

  /* ---------------- 内部：身份 / 存储 / 传输 ---------------- */

  private async resolveModel(deviceKey: string): Promise<{ modelId: string; verified: boolean }> {
    const resolved = await this.options.identity.resolveOne(deviceKey)
    if (!resolved) throw new KeymapControlError('DEVICE_NOT_FOUND', '当前 HID 枚举中未找到该设备')
    const modelId =
      resolved.modelId ??
      (resolved.status === 'identified' && resolved.candidates.length === 1 ? resolved.candidates[0]?.modelId : undefined)
    if (!modelId) throw new KeymapControlError('DEVICE_NOT_VERIFIED', '该设备尚未完成型号识别；改键仅支持已验证型号')
    return { modelId, verified: VERIFIED_KEYBOARD_MODELS.has(modelId) }
  }

  private async requireRs7(deviceKey: string): Promise<string> {
    const { modelId, verified } = await this.resolveModel(deviceKey)
    if (!verified) {
      throw new KeymapControlError('DEVICE_NOT_VERIFIED', `该设备尚未通过真实设备能力验证（型号 ${modelId}）；未验证设备保持只读`)
    }
    return modelId
  }

  /** 写入门禁：E4 常量或内部 force（仅 CLI E4 harness）。 */
  private writeAllowed(): boolean {
    return KEYMAP_WRITE_E4_VERIFIED || this.options.force === true
  }

  private async ensureStores(): Promise<{ setStore: KeymapSetStore; baselineStore: KeymapBaselineStore }> {
    if (this.options.setStore && this.options.baselineStore) {
      return { setStore: this.options.setStore, baselineStore: this.options.baselineStore }
    }
    if (this.stores) return this.stores
    const dir = this.options.resolveUserDataDir ? await this.options.resolveUserDataDir() : await defaultUserDataDir()
    if (!dir) throw new KeymapControlError('STORE_FAILED', '无法解析用户数据目录')
    this.stores = { setStore: KeymapSetStore.forUserData(dir), baselineStore: KeymapBaselineStore.forUserData(dir) }
    return this.stores
  }

  /** 读取某层当前矩阵（带重开重试；返回的 transport 已关闭）。 */
  private async readLayerWithSettle(layer: number, maxWaitMs: number): Promise<{ keys: Rs7KeymapKey[]; readAt: string }> {
    const deadline = Date.now() + maxWaitMs
    let lastError: unknown
    for (;;) {
      let transport: KeymapTransport | null = null
      try {
        transport = await this.openTransportWithSettle(Math.max(300, deadline - Date.now()))
        const responses = []
        for (const chunk of layerChunkPlan(layer)) {
          const report = buildGetKeymapBufferReport(chunk.offset, chunk.length)
          const raw = await transport.exchangeMatch(
            report,
            (response) =>
              response[0] === RS7_KEYMAP_COMMAND.GetBuffer &&
              response[1] === ((chunk.offset >> 8) & 0xff) &&
              response[2] === (chunk.offset & 0xff) &&
              response[3] === chunk.length,
            1500,
          )
          responses.push(parseBufferResponse(raw))
        }
        const actions = mergeLayerChunks(layer, responses)
        await transport.close().catch(() => undefined)
        return { keys: actionsToKeymapKeys(actions), readAt: nowIso() }
      } catch (error) {
        lastError = error
        if (transport) await transport.close().catch(() => undefined)
      }
      if (Date.now() >= deadline) break
      await sleep(300)
    }
    throw lastError instanceof Error ? lastError : new KeymapControlError('PROTOCOL_TIMEOUT', '读取按键矩阵超时')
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

  private async readLayerCountWithSettle(maxWaitMs = 3000): Promise<number> {
    const deadline = Date.now() + maxWaitMs
    let lastError: unknown
    for (;;) {
      let transport: KeymapTransport | null = null
      try {
        transport = await this.openTransportWithSettle(Math.max(300, deadline - Date.now()))
        const raw = await transport.exchangeMatch(
          buildGetLayerCountReport(),
          (response) => response[0] === RS7_KEYMAP_COMMAND.GetLayerCount && (response[1] ?? 0) >= 1 && (response[1] ?? 0) <= 8,
          1200,
        )
        await transport.close().catch(() => undefined)
        return parseLayerCountResponse(raw)
      } catch (error) {
        lastError = error
        if (transport) await transport.close().catch(() => undefined)
      }
      if (Date.now() >= deadline) break
      await sleep(250)
    }
    throw lastError instanceof Error ? lastError : new KeymapControlError('PROTOCOL_TIMEOUT', '读取按键层数超时')
  }

  /** 逐键写入（0x05），每键等待同命令 ACK；不重试（避免重复写入）。 */
  private async writeKeyActions(layer: number, writes: { row: number; col: number; action: Rs7KeyAction }[]): Promise<{ ok: true } | { ok: false; error: unknown }> {
    let transport: KeymapTransport | null = null
    try {
      transport = await this.openTransportWithSettle(800)
      for (const write of writes) {
        const report = buildSetKeycodeReport(layer, write.row, write.col, write.action)
        // 严格匹配 ACK 回显 `05 layer row col keyClass keyId`（多读者共享接口，避免误取其它会话响应）
        await transport.exchangeMatch(
          report,
          (response) =>
            response[0] === RS7_KEYMAP_COMMAND.SetKeycode &&
            response[1] === layer &&
            response[2] === write.row &&
            response[3] === write.col &&
            response[4] === write.action.keyClass &&
            response[5] === write.action.keyId,
          1500,
        )
      }
      await transport.close().catch(() => undefined)
      return { ok: true }
    } catch (error) {
      if (transport) await transport.close().catch(() => undefined)
      return { ok: false, error }
    }
  }

  /**
   * 写回快照并回读确认：
   * - observed 给出时以它为当前状态，否则先尝试读取一次；
   * - 仅写回与 before 不同的单元；随后回读整层并与 before 逐键比较；
   * - 返回 restored（是否已回读确认等于 before）与最后一次回读的 keys。
   */
  private async restoreToBefore(
    layer: number,
    beforeActions: Rs7KeyAction[],
    fallbackCells: KeyboardKeymapTarget[],
    observed?: Rs7KeyAction[],
  ): Promise<{ restored: boolean; keys: Rs7KeymapKey[] | null }> {
    let current: Rs7KeyAction[] | null = observed ?? null
    if (!current) {
      try {
        const read = await this.readLayerWithSettle(layer, 4000)
        current = keymapKeysToActions(read.keys)
      } catch {
        current = null
      }
    }
    let cells: KeyboardKeymapTarget[]
    if (current) {
      cells = diffKeyActions(beforeActions, current).map(cellOfIndex)
    } else {
      cells = fallbackCells
    }
    if (cells.length > 0) {
      const writes = cells.map((cell) => ({
        row: cell.row,
        col: cell.col,
        action: beforeActions[keymapCellIndex(cell.row, cell.col)] ?? DEFAULT_KEY_NONE,
      }))
      const writeResult = await this.writeKeyActions(layer, writes)
      if (!writeResult.ok) {
        // 写回失败：再尝试读一次，若恰好等于 before 仍视为已恢复
        try {
          const read = await this.readLayerWithSettle(layer, 4000)
          const after = keymapKeysToActions(read.keys)
          return { restored: diffKeyActions(beforeActions, after).length === 0, keys: actionsToKeymapKeys(after) }
        } catch {
          return { restored: false, keys: null }
        }
      }
    }
    try {
      const read = await this.readLayerWithSettle(layer, 4000)
      const after = keymapKeysToActions(read.keys)
      return { restored: diffKeyActions(beforeActions, after).length === 0, keys: actionsToKeymapKeys(after) }
    } catch {
      return { restored: false, keys: null }
    }
  }

  /** 事务核心：写 → 回读 → 比较 → 失败/不一致恢复；返回统一结果。 */
  private async runTransaction(input: {
    deviceKey: string
    layer: number
    operation: KeyboardKeymapChangeOperation
    beforeKeys: Rs7KeymapKey[]
    expected: Rs7KeyAction[]
    writes: { row: number; col: number; action: Rs7KeyAction }[]
    successMessage: string
    noWriteMessage: string
  }): Promise<KeyboardKeymapChangeResult> {
    const { deviceKey, layer, operation } = input
    const base = { deviceKey, layer, operation }
    const beforeActions = keymapKeysToActions(input.beforeKeys)
    const beforeReadAt = nowIso()
    const fallbackCells = input.writes.map((write) => ({ row: write.row, col: write.col }))
    if (input.writes.length === 0) {
      return {
        ...base,
        ok: true,
        status: 'verified',
        message: input.noWriteMessage,
        before: [snapshot(layer, input.beforeKeys, beforeReadAt)],
        readback: [snapshot(layer, input.beforeKeys)],
        readAt: nowIso(),
      }
    }

    const writeResult = await this.writeKeyActions(layer, input.writes)
    if (!writeResult.ok) {
      const cause = keymapErrorCodeOf(writeResult.error)
      const restoredResult = await this.restoreToBefore(layer, beforeActions, fallbackCells)
      return {
        ...base,
        ok: false,
        status: 'error',
        code: restoredResult.restored ? cause : 'RESTORE_FAILED',
        message: `写入失败：${messageOf(writeResult.error)}；${
          restoredResult.restored ? '已恢复原值并回读确认' : '恢复原值未确认，请重新读取确认'
        }`,
        before: [snapshot(layer, input.beforeKeys, beforeReadAt)],
        ...(restoredResult.keys ? { readback: [snapshot(layer, restoredResult.keys)] } : {}),
        restored: restoredResult.restored,
        readAt: nowIso(),
      }
    }

    let readback: { keys: Rs7KeymapKey[]; readAt: string }
    try {
      readback = await this.readLayerWithSettle(layer, this.settleTimeoutMs)
    } catch (error) {
      const cause = keymapErrorCodeOf(error)
      const restoredResult = await this.restoreToBefore(layer, beforeActions, fallbackCells)
      return {
        ...base,
        ok: false,
        status: 'error',
        code: restoredResult.restored ? cause : 'RESTORE_FAILED',
        message: `写入后回读失败：${messageOf(error)}；${
          restoredResult.restored ? '已恢复原值并回读确认' : '恢复原值未确认，请重新读取确认'
        }`,
        before: [snapshot(layer, input.beforeKeys, beforeReadAt)],
        ...(restoredResult.keys ? { readback: [snapshot(layer, restoredResult.keys)] } : {}),
        restored: restoredResult.restored,
        readAt: nowIso(),
      }
    }

    const readbackActions = keymapKeysToActions(readback.keys)
    const mismatch = diffKeyActions(input.expected, readbackActions)
    if (mismatch.length === 0) {
      return {
        ...base,
        ok: true,
        status: 'verified',
        message: input.successMessage,
        before: [snapshot(layer, input.beforeKeys, beforeReadAt)],
        readback: [snapshot(layer, readback.keys, readback.readAt)],
        readAt: readback.readAt,
      }
    }

    // 回读不一致（含非目标键变化）：写回快照并回读确认
    const restoredResult = await this.restoreToBefore(layer, beforeActions, fallbackCells, readbackActions)
    return {
      ...base,
      ok: false,
      status: 'mismatch',
      code: restoredResult.restored ? 'READBACK_MISMATCH' : 'RESTORE_FAILED',
      message: restoredResult.restored
        ? '写入后回读不一致，已恢复原值并回读确认'
        : '写入后回读不一致，恢复原值未确认，请重新读取确认',
      before: [snapshot(layer, input.beforeKeys, beforeReadAt)],
      readback: [snapshot(layer, restoredResult.keys ?? readback.keys, readback.readAt)],
      restored: restoredResult.restored,
      readAt: nowIso(),
    }
  }

  /* ---------------- 只读 ---------------- */

  /** 读取按键矩阵（层 0–3）：当前层 96 格 + 内置默认 96 格；层 1–3 首次读取时保存基线。 */
  async readKeymap(deviceKey: string, layerInput?: number): Promise<KeyboardKeymap> {
    const layer = layerInput ?? 0
    if (!Number.isInteger(layer) || layer < 0 || layer >= RS7_KEYMAP.layers) {
      throw new KeymapControlError('KEYMAP_INVALID', `按键层必须是 0–${RS7_KEYMAP.layers - 1} 的整数`)
    }
    const modelId = await this.requireRs7(deviceKey)
    const layerCount = await this.readLayerCountWithSettle(3000)
    if (layer >= layerCount) {
      throw new KeymapControlError('KEYMAP_INVALID', `按键层必须是 0–${layerCount - 1} 的整数（设备报告 ${layerCount} 层）`)
    }
    const read = await this.readLayerWithSettle(layer, 4000)
    const defaults = actionsToKeymapKeys(defaultKeymapKeys())
    let baseline: Rs7KeymapKey[] | undefined
    if (layer > 0) {
      const { baselineStore } = await this.ensureStores()
      const ensured = baselineStore.ensureLayer(modelId, layer, keymapKeysToActions(read.keys))
      baseline = actionsToKeymapKeys(ensured.keys)
    }
    return {
      deviceKey,
      modelId,
      layer,
      layerCount,
      rows: RS7_KEYMAP.rows,
      cols: RS7_KEYMAP.cols,
      keys: read.keys,
      defaults,
      ...(baseline ? { baseline } : {}),
      defaultSource: 'builtin',
      readAt: read.readAt,
    }
  }

  /**
   * 键盘功能支持（只读身份解析，不打开设备；不抛错：未识别返回全 false）。
   * 形状：{deviceKey, modelId, layers, keymapRead, keymapWrite, magneticRead, magneticWrite}。
   */
  async featureSupport(deviceKey: string): Promise<KeyboardFeatureSupport> {
    let modelId: string | null = null
    try {
      const resolved = await this.options.identity.resolveOne(deviceKey)
      modelId =
        resolved?.modelId ??
        (resolved && resolved.status === 'identified' && resolved.candidates.length === 1 ? resolved.candidates[0]?.modelId ?? null : null)
    } catch {
      modelId = null
    }
    const verified = modelId !== null && VERIFIED_KEYBOARD_MODELS.has(modelId)
    const isRs7 = verified && modelId === RS7_MODEL_ID
    return {
      deviceKey,
      modelId,
      layers: isRs7 ? RS7_KEYMAP.layers : 0,
      keymapRead: isRs7,
      keymapWrite: isRs7 && this.writeAllowed(),
      magneticRead: isRs7 && MAGNETIC_READ_VERIFIED,
      magneticWrite: isRs7 && (MAGNETIC_WRITE_E4_VERIFIED || this.options.force === true),
    }
  }

  /* ---------------- 改键事务 ---------------- */

  async changeKeymap(input: KeyboardKeymapChangeInput): Promise<KeyboardKeymapChangeResult> {
    const base = { deviceKey: input.deviceKey, layer: input.layer, operation: input.operation }
    const rejected = (code: KeyboardKeymapErrorCode, message: string): KeyboardKeymapChangeResult => ({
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
    if (!this.writeAllowed()) {
      return rejected('KEYMAP_UNSUPPORTED', '改键写入尚未通过真机验证，暂不可用')
    }
    if (!Number.isInteger(input.layer) || input.layer < 0 || input.layer >= RS7_KEYMAP.layers) {
      return rejected('KEYMAP_INVALID', `按键层必须是 0–${RS7_KEYMAP.layers - 1} 的整数`)
    }
    if (!CHANGE_OPERATIONS.includes(input.operation)) {
      return rejected('KEYMAP_INVALID', '不支持的改键操作')
    }
    const operation = input.operation
    const target = input.target
    const target2 = input.target2
    const needsTarget = operation !== 'reset-all'
    if (needsTarget && !isValidTarget(target)) {
      return rejected('KEYMAP_INVALID', `按键位置不合法（row 0–${RS7_KEYMAP.rows - 1}, col 0–${RS7_KEYMAP.cols - 1}）`)
    }
    if (operation === 'swap' && !isValidTarget(target2)) {
      return rejected('KEYMAP_INVALID', `按键位置不合法（row 0–${RS7_KEYMAP.rows - 1}, col 0–${RS7_KEYMAP.cols - 1}）`)
    }
    if (operation === 'swap' && target && target2 && target.row === target2.row && target.col === target2.col) {
      return rejected('KEYMAP_INVALID', '交换的两个按键不能相同')
    }
    if (operation === 'set' && !isValidKeyAction(input.action)) {
      return rejected('KEYMAP_INVALID', `按键动作不合法（keyClass/keyId 超出允许范围）：${JSON.stringify(input.action)}`)
    }

    let beforeKeys: Rs7KeymapKey[]
    try {
      beforeKeys = (await this.readLayerWithSettle(input.layer, 4000)).keys
    } catch (error) {
      return { ...base, ok: false, status: 'error', code: keymapErrorCodeOf(error), message: `读取当前按键失败：${messageOf(error)}` }
    }
    const beforeActions = keymapKeysToActions(beforeKeys)
    const needsDefault = operation === 'reset-key' || operation === 'reset-all'
    let defaultActions: Rs7KeyAction[] = []
    if (needsDefault) {
      if (input.layer === 0) {
        defaultActions = defaultKeymapKeys()
      } else {
        try {
          const { baselineStore } = await this.ensureStores()
          const baseline = baselineStore.getLayer(modelId, input.layer)
          if (!baseline) {
            return rejected('BASELINE_MISSING', '该层尚未采集基线；请先读取一次该层后再恢复默认')
          }
          defaultActions = baseline
        } catch (error) {
          return rejected(keymapErrorCodeOf(error), messageOf(error))
        }
      }
    }

    const expected: Rs7KeyAction[] = beforeActions.map((action) => ({ ...action }))
    let successMessage = ''
    let noWriteMessage = ''
    if (operation === 'set' && target && input.action) {
      const index = keymapCellIndex(target.row, target.col)
      expected[index] = { keyClass: input.action.keyClass, keyId: input.action.keyId }
      successMessage = '按键已更新并回读一致'
      noWriteMessage = '当前按键已是目标值，未发送写入'
    } else if (operation === 'swap' && target && target2) {
      const a = keymapCellIndex(target.row, target.col)
      const b = keymapCellIndex(target2.row, target2.col)
      expected[a] = { ...(beforeActions[b] ?? DEFAULT_KEY_NONE) }
      expected[b] = { ...(beforeActions[a] ?? DEFAULT_KEY_NONE) }
      successMessage = '已交换两个按键并回读一致'
      noWriteMessage = '两个按键内容相同，未发送写入'
    } else if (operation === 'disable' && target) {
      const index = keymapCellIndex(target.row, target.col)
      expected[index] = { ...DEFAULT_KEY_NONE }
      successMessage = '已禁用该按键并回读一致'
      noWriteMessage = '该按键已是禁用状态，未发送写入'
    } else if (operation === 'reset-key' && target) {
      const index = keymapCellIndex(target.row, target.col)
      expected[index] = { ...(defaultActions[index] ?? DEFAULT_KEY_NONE) }
      successMessage = '已恢复该按键默认值并回读一致'
      noWriteMessage = '该按键已是默认值，未发送写入'
    } else if (operation === 'reset-all') {
      for (let index = 0; index < RS7_KEYMAP.keysPerLayer; index += 1) {
        expected[index] = { ...(defaultActions[index] ?? DEFAULT_KEY_NONE) }
      }
      successMessage = '已恢复该层默认按键并回读一致'
      noWriteMessage = '该层按键已是默认值，未发送写入'
    } else {
      return rejected('KEYMAP_INVALID', '不支持的改键操作')
    }

    // 仅写与当前快照不同的单元（set 目标值等于现值时即不写）
    const writes = diffKeyActions(expected, beforeActions).map((index) => {
      const cell = cellOfIndex(index)
      return { row: cell.row, col: cell.col, action: expected[index] ?? DEFAULT_KEY_NONE }
    })
    return this.runTransaction({ deviceKey: input.deviceKey, layer: input.layer, operation, beforeKeys, expected, writes, successMessage, noWriteMessage })
  }

  /* ---------------- 多套按键配置 ---------------- */

  private emptySetList(deviceKey: string, modelId: string | null): KeyboardKeymapSetList {
    return { deviceKey, modelId: modelId ?? 'unknown', sets: [], activeSetId: null }
  }

  private async listFor(deviceKey: string, modelId: string): Promise<KeyboardKeymapSetList> {
    try {
      const { setStore } = await this.ensureStores()
      return { deviceKey, modelId, sets: setStore.list(modelId), activeSetId: setStore.activeSetId(modelId) }
    } catch (error) {
      throw new KeymapControlError(keymapErrorCodeOf(error), messageOf(error))
    }
  }

  async listSets(deviceKey: string): Promise<KeyboardKeymapSetList> {
    let modelId: string | null = null
    try {
      const resolved = await this.resolveModel(deviceKey)
      modelId = resolved.modelId
      if (!resolved.verified) return this.emptySetList(deviceKey, modelId)
      return await this.listFor(deviceKey, modelId)
    } catch {
      return this.emptySetList(deviceKey, modelId)
    }
  }

  async saveSet(input: KeyboardKeymapSetSaveInput): Promise<KeyboardKeymapSetSaveResult> {
    let modelId: string | null = null
    try {
      modelId = await this.requireRs7(input.deviceKey)
    } catch (error) {
      return { ok: false, code: keymapErrorCodeOf(error), message: messageOf(error), sets: this.emptySetList(input.deviceKey, null) }
    }
    const layer = input.layer ?? 0
    if (!Number.isInteger(layer) || layer < 0 || layer >= RS7_KEYMAP.layers) {
      return {
        ok: false,
        code: 'KEYMAP_INVALID',
        message: `按键层必须是 0–${RS7_KEYMAP.layers - 1} 的整数`,
        sets: await this.listFor(input.deviceKey, modelId),
      }
    }
    try {
      const read = await this.readLayerWithSettle(layer, 4000)
      const { setStore } = await this.ensureStores()
      const saved = setStore.save(modelId, { name: input.name, layer, keys: keymapKeysToActions(read.keys) })
      return { ok: true, message: '已保存按键配置', set: saved.set, sets: await this.listFor(input.deviceKey, modelId) }
    } catch (error) {
      return { ok: false, code: keymapErrorCodeOf(error), message: messageOf(error), sets: await this.listFor(input.deviceKey, modelId).catch(() => this.emptySetList(input.deviceKey, modelId)) }
    }
  }

  async renameSet(input: KeyboardKeymapSetRenameInput): Promise<KeyboardKeymapSetMutationResult> {
    let modelId: string | null = null
    try {
      modelId = await this.requireRs7(input.deviceKey)
    } catch (error) {
      return { ok: false, code: keymapErrorCodeOf(error), message: messageOf(error), sets: this.emptySetList(input.deviceKey, null) }
    }
    try {
      const { setStore } = await this.ensureStores()
      const result = setStore.rename(modelId, input.setId, input.name)
      return { ok: true, message: '已重命名按键配置', set: result.set, sets: await this.listFor(input.deviceKey, modelId) }
    } catch (error) {
      return { ok: false, code: keymapErrorCodeOf(error), message: messageOf(error), sets: await this.listFor(input.deviceKey, modelId).catch(() => this.emptySetList(input.deviceKey, modelId)) }
    }
  }

  async deleteSet(input: KeyboardKeymapSetDeleteInput): Promise<KeyboardKeymapSetMutationResult> {
    let modelId: string | null = null
    try {
      modelId = await this.requireRs7(input.deviceKey)
    } catch (error) {
      return { ok: false, code: keymapErrorCodeOf(error), message: messageOf(error), sets: this.emptySetList(input.deviceKey, null) }
    }
    try {
      const { setStore } = await this.ensureStores()
      setStore.remove(modelId, input.setId)
      return { ok: true, message: '已删除按键配置', sets: await this.listFor(input.deviceKey, modelId) }
    } catch (error) {
      return { ok: false, code: keymapErrorCodeOf(error), message: messageOf(error), sets: await this.listFor(input.deviceKey, modelId).catch(() => this.emptySetList(input.deviceKey, modelId)) }
    }
  }

  /** 应用某套按键配置（写 set.layer，事务化；成功才更新 activeSetId）。 */
  async applySet(input: KeyboardKeymapSetApplyInput): Promise<KeyboardKeymapSetApplyResult> {
    let modelId: string | null = null
    try {
      modelId = await this.requireRs7(input.deviceKey)
    } catch (error) {
      return {
        deviceKey: input.deviceKey,
        layer: 0,
        operation: 'apply-set',
        ok: false,
        status: 'rejected',
        code: keymapErrorCodeOf(error),
        message: messageOf(error),
        sets: this.emptySetList(input.deviceKey, null),
      }
    }
    return this.applySetInternal(input.deviceKey, modelId, input.setId)
  }

  /** 重连恢复 / 手动重应用：应用当前 activeSet（无 active 返回 null）。 */
  async reapplyActiveKeymap(deviceKey: string): Promise<KeyboardKeymapSetApplyResult | null> {
    /** 未验证/不支持型号不抛错：返回 rejected 结果（index 侧重连恢复可安全 catch/忽略）。 */
    const rejected = (code: KeyboardKeymapErrorCode, message: string): KeyboardKeymapSetApplyResult => ({
      deviceKey,
      layer: 0,
      operation: 'apply-set',
      ok: false,
      status: 'rejected',
      code,
      message,
      sets: this.emptySetList(deviceKey, null),
    })
    let modelId: string
    try {
      modelId = await this.requireRs7(deviceKey)
    } catch (error) {
      return rejected(keymapErrorCodeOf(error), messageOf(error))
    }
    if (!this.writeAllowed()) return rejected('KEYMAP_UNSUPPORTED', '改键写入尚未通过真机验证，暂不可用')
    let activeId: string | null
    try {
      const { setStore } = await this.ensureStores()
      activeId = setStore.activeSetId(modelId)
    } catch (error) {
      return rejected(keymapErrorCodeOf(error), messageOf(error))
    }
    if (!activeId) return null
    return this.applySetInternal(deviceKey, modelId, activeId)
  }

  private async applySetInternal(deviceKey: string, modelId: string, setId: string): Promise<KeyboardKeymapSetApplyResult> {
    const setsBase = (): Promise<KeyboardKeymapSetList> => this.listFor(deviceKey, modelId).catch(() => this.emptySetList(deviceKey, modelId))
    let set: KeymapSet | null = null
    try {
      const { setStore } = await this.ensureStores()
      set = setStore.get(modelId, setId)
    } catch (error) {
      return {
        deviceKey,
        layer: 0,
        operation: 'apply-set',
        ok: false,
        status: 'rejected',
        code: keymapErrorCodeOf(error),
        message: messageOf(error),
        sets: await setsBase(),
      }
    }
    if (!set) {
      return {
        deviceKey,
        layer: 0,
        operation: 'apply-set',
        ok: false,
        status: 'rejected',
        code: 'SET_NOT_FOUND',
        message: '按键配置不存在',
        sets: await setsBase(),
      }
    }
    if (!this.writeAllowed()) {
      return {
        deviceKey,
        layer: set.layer,
        operation: 'apply-set',
        ok: false,
        status: 'rejected',
        code: 'KEYMAP_UNSUPPORTED',
        message: '改键写入尚未通过真机验证，暂不可用',
        sets: await setsBase(),
      }
    }
    const layer = set.layer
    const base = { deviceKey, layer, operation: 'apply-set' as const }
    let beforeKeys: Rs7KeymapKey[]
    try {
      beforeKeys = (await this.readLayerWithSettle(layer, 4000)).keys
    } catch (error) {
      return {
        ...base,
        ok: false,
        status: 'error',
        code: keymapErrorCodeOf(error),
        message: `读取当前按键失败：${messageOf(error)}`,
        sets: await setsBase(),
      }
    }
    const beforeActions = keymapKeysToActions(beforeKeys)
    const expected = set.keys
    const writes = diffKeyActions(expected, beforeActions).map((index) => {
      const cell = cellOfIndex(index)
      return { row: cell.row, col: cell.col, action: expected[index] ?? DEFAULT_KEY_NONE }
    })
    const result = await this.runTransaction({
      deviceKey,
      layer,
      operation: 'apply-set',
      beforeKeys,
      expected,
      writes,
      successMessage: `已应用按键配置「${set.name}」并回读一致`,
      noWriteMessage: `当前按键已与按键配置「${set.name}」一致，未发送写入`,
    })
    if (result.ok && result.status === 'verified') {
      try {
        const { setStore } = await this.ensureStores()
        setStore.setActive(modelId, setId)
      } catch {
        // 激活标记保存失败不影响已成功的设备写入；list 会回退显示未激活
      }
    }
    return { ...result, sets: await setsBase() }
  }
}
