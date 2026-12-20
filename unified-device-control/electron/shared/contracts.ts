import { z } from 'zod'

// 隔离的 preload 世界禁用 new Function（CSP script-src 'self'）；zod 4 默认 JIT 编译 schema 会抛
// EvalError 并吞掉事件回调。zod 在 schema 创建时捕获 JIT 开关，因此必须在本文件定义任何 schema
// 之前关闭 JIT（main/renderer 同样受益；本文件只做一次配置，重复调用无副作用）。
z.config({ jitless: true })

/**
 * 跨进程共享契约（唯一事实源）。
 * Renderer / Preload / Main 只依赖本模块的 Zod schema 与推导类型；
 * 不得在此引入 node-hid、electron 或 Node API。
 */

export const hidInterfaceDescriptorSchema = z
  .object({
    vendorId: z.number().int().min(0).max(0xffff),
    productId: z.number().int().min(0).max(0xffff),
    usagePage: z.number().int().min(0).max(0xffff).optional(),
    usage: z.number().int().min(0).max(0xffff).optional(),
    interfaceNumber: z.number().int().min(-1).max(0xff).optional(),
    manufacturer: z.string().optional(),
    product: z.string().optional(),
    release: z.number().int().min(0).max(0xffff).optional(),
    serialNumber: z.string().optional(),
  })
  .strict()

export type HidInterfaceDescriptor = z.infer<typeof hidInterfaceDescriptorSchema>

export const hidDiagnosticsSnapshotSchema = z
  .object({
    capturedAt: z.string(),
    readOnly: z.literal(true),
    runtime: z.object({
      electron: z.string(),
      node: z.string(),
      platform: z.string(),
      arch: z.string(),
    }),
    transport: z.object({ name: z.literal('node-hid'), version: z.string() }),
    interfaceCount: z.number().int().min(0),
    interfaces: z.array(hidInterfaceDescriptorSchema),
    warnings: z.array(z.string()),
  })
  .strict()

export type HidDiagnosticsSnapshot = z.infer<typeof hidDiagnosticsSnapshotSchema>

export const appInfoSchema = z
  .object({ name: z.string(), version: z.string(), electron: z.string() })
  .strict()

export type AppInfo = z.infer<typeof appInfoSchema>

export const windowControlActionSchema = z.enum(['minimize', 'toggle-maximize', 'close'])

export type WindowControlAction = z.infer<typeof windowControlActionSchema>

/* ---------------- S3：设备与能力契约 ---------------- */

export const supportStatusSchema = z.enum([
  'discovered',
  'identified',
  'connected',
  'readable',
  'writable',
  'readback_verified',
  'onboard_saved',
])

export type SupportStatus = z.infer<typeof supportStatusSchema>

export const deviceKindSchema = z.enum(['mouse', 'keyboard'])

export const capabilityIdSchema = z.enum([
  'mouse.dpi',
  'mouse.polling_rate',
  'mouse.button_mapping',
  'keyboard.polling_rate',
  'keyboard.actuation',
  'keyboard.rapid_trigger',
  'keyboard.dks',
  'keyboard.socd',
  'keyboard.keymap',
  'keyboard.deadband',
])

export type CapabilityId = z.infer<typeof capabilityIdSchema>

export const capabilitySchema = z
  .object({
    id: capabilityIdSchema,
    label: z.string(),
    kind: z.enum(['numeric', 'boolean', 'mapping']),
    access: z.enum(['read-only', 'read-write']),
    unit: z.enum(['dpi', 'hz', 'mm', 'level', 'none']),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().optional(),
    options: z.array(z.number()).optional(),
    verified: z.boolean(),
  })
  .strict()

export type Capability = z.infer<typeof capabilitySchema>

export const capabilityValueSchema = z
  .object({
    capabilityId: capabilityIdSchema,
    kind: z.enum(['numeric', 'boolean', 'mapping']),
    value: z.union([z.number(), z.boolean(), z.string()]),
    readAt: z.string(),
    verified: z.boolean(),
  })
  .strict()

export type CapabilityValue = z.infer<typeof capabilityValueSchema>

export const deviceSummarySchema = z
  .object({
    deviceKey: z.string(),
    brand: z.string(),
    model: z.string(),
    kind: deviceKindSchema,
    connection: z.string(),
    supportStatus: supportStatusSchema,
    connected: z.boolean(),
    capabilities: z.array(capabilityIdSchema),
  })
  .strict()

export type DeviceSummary = z.infer<typeof deviceSummarySchema>

export const deviceDetailSchema = deviceSummarySchema
  .extend({
    firmware: z.string(),
    transport: z.literal('mock'),
    interfaces: z.array(hidInterfaceDescriptorSchema),
  })
  .strict()

export type DeviceDetail = z.infer<typeof deviceDetailSchema>

export const errorCodeSchema = z.enum([
  'DEVICE_NOT_FOUND',
  'DEVICE_AMBIGUOUS',
  'DEVICE_NOT_VERIFIED',
  'INTERFACE_BUSY',
  'PROTOCOL_TIMEOUT',
  'WRITE_REJECTED',
  'READBACK_MISMATCH',
])

export type ErrorCode = z.infer<typeof errorCodeSchema>

export const capabilityValuePayloadSchema = z.union([z.number(), z.boolean()])

export const readCapabilityInputSchema = z
  .object({ deviceKey: z.string().min(1), capabilityId: capabilityIdSchema })
  .strict()

export type ReadCapabilityInput = z.infer<typeof readCapabilityInputSchema>

export const writeCapabilityInputSchema = readCapabilityInputSchema
  .extend({ value: capabilityValuePayloadSchema })
  .strict()

export type WriteCapabilityInput = z.infer<typeof writeCapabilityInputSchema>

export const writeAndVerifyResultSchema = z
  .object({
    deviceKey: z.string(),
    capabilityId: capabilityIdSchema,
    status: z.enum(['verified', 'mismatch', 'rejected', 'error']),
    requestedValue: capabilityValuePayloadSchema,
    beforeValue: capabilityValuePayloadSchema.optional(),
    readbackValue: capabilityValuePayloadSchema.optional(),
    errorCode: errorCodeSchema.optional(),
    message: z.string(),
    verifiedAt: z.string().optional(),
  })
  .strict()

export type WriteAndVerifyResult = z.infer<typeof writeAndVerifyResultSchema>

export const deviceChangedEventSchema = z
  .object({
    deviceKey: z.string(),
    reason: z.enum(['value-changed', 'connected', 'disconnected', 'capabilities-changed']),
    capabilityId: capabilityIdSchema.optional(),
    value: capabilityValuePayloadSchema.optional(),
    at: z.string(),
  })
  .strict()

export type DeviceChangedEvent = z.infer<typeof deviceChangedEventSchema>

export const mockScenarioSchema = z.enum(['ok', 'mismatch', 'timeout'])

export type MockScenario = z.infer<typeof mockScenarioSchema>

export const setDeviceConnectedInputSchema = z
  .object({ deviceKey: z.string().min(1), connected: z.boolean() })
  .strict()

export type SetDeviceConnectedInput = z.infer<typeof setDeviceConnectedInputSchema>

export const getDeviceInputSchema = z.object({ deviceKey: z.string().min(1) }).strict()

/* ---------------- S4：真实 HID 只读发现契约 ---------------- */

export const hidInterfaceSummarySchema = z
  .object({
    usagePage: z.number().int().min(0).max(0xffff).optional(),
    usage: z.number().int().min(0).max(0xffff).optional(),
    interfaceNumber: z.number().int().min(-1).max(0xff).optional(),
  })
  .strict()

export type HidInterfaceSummary = z.infer<typeof hidInterfaceSummarySchema>

export const hidDeviceSummarySchema = z
  .object({
    deviceKey: z.string(),
    vendorId: z.number().int().min(0).max(0xffff),
    productId: z.number().int().min(0).max(0xffff),
    product: z.string().optional(),
    manufacturer: z.string().optional(),
    release: z.number().int().min(0).max(0xffff).optional(),
    interfaceCount: z.number().int().min(1),
    interfaces: z.array(hidInterfaceSummarySchema),
  })
  .strict()

export type HidDeviceSummary = z.infer<typeof hidDeviceSummarySchema>

export const hidDiscoverySnapshotSchema = z
  .object({
    capturedAt: z.string(),
    readOnly: z.literal(true),
    deviceCount: z.number().int().min(0),
    interfaceCount: z.number().int().min(0),
    devices: z.array(hidDeviceSummarySchema),
    locks: z.array(z.object({ deviceKey: z.string(), owner: z.string(), acquiredAt: z.string() }).strict()),
    warnings: z.array(z.string()),
  })
  .strict()

export type HidDiscoverySnapshot = z.infer<typeof hidDiscoverySnapshotSchema>

export const hidChangedEventSchema = z
  .object({
    reason: z.enum(['added', 'removed']),
    deviceKeys: z.array(z.string()),
    at: z.string(),
  })
  .strict()

export type HidChangedEvent = z.infer<typeof hidChangedEventSchema>

/* ---------------- S5：型号身份与能力注册契约 ---------------- */

export const identityConfidenceSchema = z.enum(['low', 'medium', 'high', 'verified'])

export const identityCandidateSchema = z
  .object({
    modelId: z.string(),
    brand: z.string(),
    displayName: z.string(),
    kind: z.enum(['mouse', 'keyboard', 'other']),
    confidence: identityConfidenceSchema,
    evidence: z.array(z.string()),
    note: z.string().optional(),
  })
  .strict()

export type IdentityCandidate = z.infer<typeof identityCandidateSchema>

export const identityResultSchema = z
  .object({
    deviceKey: z.string(),
    status: z.enum(['unknown', 'identified', 'ambiguous', 'confirmed']),
    modelId: z.string().optional(),
    candidateCount: z.number().int().min(0),
    candidates: z.array(identityCandidateSchema),
    readOnly: z.literal(true),
    writeAllowed: z.boolean(),
    note: z.string(),
  })
  .strict()

export type IdentityResult = z.infer<typeof identityResultSchema>

export const identitySelectInputSchema = z
  .object({ deviceKey: z.string().min(1), modelId: z.string().min(1) })
  .strict()

export type IdentitySelectInput = z.infer<typeof identitySelectInputSchema>

/* ---------------- S7：原厂 Hub 注册表与隔离控制器契约 ---------------- */

export const hubEmbedStateSchema = z.enum(['verified', 'fallback-only'])
export type HubEmbedState = z.infer<typeof hubEmbedStateSchema>

export const hubModelSupportLevelSchema = z.enum(['webhid-filter-present', 'unconfirmed'])
export type HubModelSupportLevel = z.infer<typeof hubModelSupportLevelSchema>

export const hubLocalServiceStatusSchema = z.enum(['unconfirmed', 'required', 'not-required'])
export type HubLocalServiceStatus = z.infer<typeof hubLocalServiceStatusSchema>

export const hubWebHidFilterSchema = z
  .object({
    vendorId: z.number().int().min(0).max(0xffff),
    productId: z.number().int().min(0).max(0xffff),
    usagePage: z.number().int().min(0).max(0xffff).optional(),
    usage: z.number().int().min(0).max(0xffff).optional(),
  })
  .strict()

export type HubWebHidFilter = z.infer<typeof hubWebHidFilterSchema>

export const hubModelSupportSchema = z
  .object({
    modelId: z.string().min(1),
    displayName: z.string().min(1),
    connection: z.string().min(1),
    level: hubModelSupportLevelSchema,
    filters: z.array(hubWebHidFilterSchema),
    evidence: z.array(z.string()),
    note: z.string(),
  })
  .strict()

export type HubModelSupport = z.infer<typeof hubModelSupportSchema>

export const hubLocalServiceNoteSchema = z
  .object({
    name: z.string().min(1),
    status: hubLocalServiceStatusSchema,
    observation: z.string(),
  })
  .strict()

export type HubLocalServiceNote = z.infer<typeof hubLocalServiceNoteSchema>

export const hubVerificationSchema = z
  .object({
    checkedAt: z.string(),
    evidenceDoc: z.string(),
    summary: z.string(),
    evidence: z.array(z.string()),
  })
  .strict()

export const hubEntrySchema = z
  .object({
    id: z.string().min(1),
    brand: z.string().min(1),
    name: z.string().min(1),
    origin: z.string().min(1),
    url: z.string().min(1),
    clientVersionObserved: z.string().min(1),
    webhid: z
      .object({
        supported: z.boolean(),
        origins: z.array(z.string()),
        vendorIds: z.array(z.number().int().min(0).max(0xffff)),
        filterEvidence: z.array(z.string()),
      })
      .strict(),
    embed: z
      .object({
        state: hubEmbedStateSchema,
        partition: z.string().min(1),
        reason: z.string(),
      })
      .strict(),
    models: z.array(hubModelSupportSchema),
    localServices: z.array(hubLocalServiceNoteSchema),
    externalFallback: z
      .object({
        method: z.literal('system-browser'),
        notice: z.string(),
      })
      .strict(),
    verification: hubVerificationSchema,
  })
  .strict()

export type HubEntry = z.infer<typeof hubEntrySchema>

export const hubEntriesSchema = z.array(hubEntrySchema)

export const hubViewPhaseSchema = z.enum(['idle', 'loading', 'ready', 'fallback'])
export type HubViewPhase = z.infer<typeof hubViewPhaseSchema>

export const hubViewStateSchema = z
  .object({
    hubId: z.string().min(1).nullable(),
    phase: hubViewPhaseSchema,
    embedState: hubEmbedStateSchema.nullable(),
    url: z.string().nullable(),
    fallbackOpened: z.boolean(),
    message: z.string(),
    at: z.string(),
  })
  .strict()

export type HubViewState = z.infer<typeof hubViewStateSchema>

export const hubCommandInputSchema = z.object({ hubId: z.string().min(1) }).strict()
export type HubCommandInput = z.infer<typeof hubCommandInputSchema>

export const deviceShowcaseKindSchema = z.enum(['mouse', 'keyboard'])
export type DeviceShowcaseKind = z.infer<typeof deviceShowcaseKindSchema>

export const deviceConnectionStateSchema = z.enum(['connected', 'sleeping', 'disconnected'])
export type DeviceConnectionState = z.infer<typeof deviceConnectionStateSchema>

export const hubAssetStatusSchema = z.enum(['loaded', 'failed', 'missing'])
export type HubAssetStatus = z.infer<typeof hubAssetStatusSchema>

/** 官方 Hub 展示资源结果：Renderer 只消费 data URL 或占位标记，不直接访问网络。 */
export const hubAssetSchema = z
  .object({
    url: z.string().min(1).nullable(),
    status: hubAssetStatusSchema,
    dataUrl: z.string().min(1).nullable(),
    error: z.string().nullable(),
  })
  .strict()

export type HubAsset = z.infer<typeof hubAssetSchema>

/** 首页键鼠设备展示的统一数据结构（名称、官方图片、品牌 Logo、HID 连接状态）。 */
export const deviceShowcaseItemSchema = z
  .object({
    key: z.string().min(1),
    hubId: z.string().min(1).nullable(),
    hubName: z.string().min(1).nullable(),
    hubEmbedState: hubEmbedStateSchema.nullable(),
    brand: z.string().min(1),
    brandLogo: hubAssetSchema,
    modelId: z.string().min(1).nullable(),
    displayName: z.string().min(1),
    kind: deviceShowcaseKindSchema,
    productImage: hubAssetSchema,
    connection: deviceConnectionStateSchema,
    deviceKey: z.string().nullable(),
    lastSeenAt: z.string().nullable(),
  })
  .strict()

export type DeviceShowcaseItem = z.infer<typeof deviceShowcaseItemSchema>
export const deviceShowcaseSchema = z.array(deviceShowcaseItemSchema)

/** S6-R1：键盘灯光只读状态（effect 名称与 speed/brightness 量纲未确认，仅透传设备回读值）。 */
export const keyboardLightingStateSchema = z
  .object({
    deviceKey: z.string().min(1),
    effect: z.number().int().min(0).max(255),
    speed: z.number().int().min(0).max(255),
    color: z
      .object({
        r: z.number().int().min(0).max(255),
        g: z.number().int().min(0).max(255),
        b: z.number().int().min(0).max(255),
      })
      .strict(),
    brightness: z.number().int().min(0).max(255),
    readAt: z.string(),
    readOnly: z.literal(true),
    note: z.string(),
  })
  .strict()

export type KeyboardLightingState = z.infer<typeof keyboardLightingStateSchema>

/** ---------------- 改键（keymap）/ 按键配置 sets / 功能支持（task-11） ---------------- */

export const keyboardKeyActionSchema = z
  .object({
    keyClass: z.number().int().min(0).max(255),
    keyId: z.number().int().min(0).max(255),
  })
  .strict()
export type KeyboardKeyAction = z.infer<typeof keyboardKeyActionSchema>

/** 矩阵单元：row 0–5 / col 0–15；`(0,0)`=未设置/禁用、`(0,1)`=透传。 */
export const keyboardKeymapKeySchema = z
  .object({
    row: z.number().int().min(0).max(5),
    col: z.number().int().min(0).max(15),
    keyClass: z.number().int().min(0).max(255),
    keyId: z.number().int().min(0).max(255),
  })
  .strict()
export type KeyboardKeymapKey = z.infer<typeof keyboardKeymapKeySchema>

/** 改键/按键配置错误码（独立枚举，不扩展现有 ErrorCode，避免破坏既有映射）。 */
export const keyboardKeymapErrorCodeSchema = z.enum([
  'KEYMAP_INVALID',
  'KEYMAP_UNSUPPORTED',
  'BASELINE_MISSING',
  'DEVICE_NOT_FOUND',
  'DEVICE_AMBIGUOUS',
  'DEVICE_NOT_VERIFIED',
  'INTERFACE_BUSY',
  'PROTOCOL_TIMEOUT',
  'WRITE_REJECTED',
  'READBACK_MISMATCH',
  'RESTORE_FAILED',
  'SET_NOT_FOUND',
  'SET_NAME_INVALID',
  'SET_NAME_DUPLICATE',
  'SET_LIMIT',
  'STORE_FAILED',
  /** 磁轴校验/门禁（沿用同一错误码枚举，UI 统一映射）。 */
  'MAGNETIC_INVALID',
  'MAGNETIC_UNSUPPORTED',
])
export type KeyboardKeymapErrorCode = z.infer<typeof keyboardKeymapErrorCodeSchema>

export const keyboardKeymapSchema = z
  .object({
    deviceKey: z.string().min(1),
    modelId: z.string().min(1),
    layer: z.number().int().min(0).max(3),
    layerCount: z.number().int().min(1).max(8),
    rows: z.number().int().min(1).max(16),
    cols: z.number().int().min(1).max(32),
    /** 请求层的当前矩阵：固定 rows*cols=96 格（row-major，含 NO/TRNS/特殊键）。 */
    keys: z.array(keyboardKeymapKeySchema),
    /** 内置出厂默认键位（层 0 标准布局；任意层均返回同一 96 格，供 UI 标键盘物理键名/层 0 恢复默认）。 */
    defaults: z.array(keyboardKeymapKeySchema),
    /** 层 1–3：首次读取时保存/返回的本层基线（用于本层 reset-key/reset-all 与“已修改”标记）。 */
    baseline: z.array(keyboardKeymapKeySchema).optional(),
    /** defaults 来源：`builtin`（RS7 固件不支持 0x1E get_default_buffer，回 0xFF）。 */
    defaultSource: z.literal('builtin'),
    readAt: z.string(),
  })
  .strict()
export type KeyboardKeymap = z.infer<typeof keyboardKeymapSchema>

export const keyboardKeymapReadInputSchema = z
  .object({ deviceKey: z.string().min(1), layer: z.number().int().min(0).max(3).optional() })
  .strict()
export type KeyboardKeymapReadInput = z.infer<typeof keyboardKeymapReadInputSchema>

export const keyboardKeymapChangeOperationSchema = z.enum(['set', 'swap', 'disable', 'reset-key', 'reset-all', 'apply-set'])
export type KeyboardKeymapChangeOperation = z.infer<typeof keyboardKeymapChangeOperationSchema>

export const keyboardKeymapTargetSchema = z
  .object({ row: z.number().int().min(0).max(5), col: z.number().int().min(0).max(15) })
  .strict()
export type KeyboardKeymapTarget = z.infer<typeof keyboardKeymapTargetSchema>

export const keyboardKeymapChangeInputSchema = z
  .object({
    deviceKey: z.string().min(1),
    /** 目标层（0–3；reset-all 也只作用于该层；不跨层写 Fn 层）。 */
    layer: z.number().int().min(0).max(3),
    operation: keyboardKeymapChangeOperationSchema,
    target: keyboardKeymapTargetSchema.optional(),
    target2: keyboardKeymapTargetSchema.optional(),
    action: keyboardKeyActionSchema.optional(),
  })
  .strict()
export type KeyboardKeymapChangeInput = z.infer<typeof keyboardKeymapChangeInputSchema>

export const keyboardKeymapLayerSnapshotSchema = z
  .object({
    layer: z.number().int().min(0).max(3),
    keys: z.array(keyboardKeymapKeySchema),
    readAt: z.string().optional(),
  })
  .strict()
export type KeyboardKeymapLayerSnapshot = z.infer<typeof keyboardKeymapLayerSnapshotSchema>

export const keyboardKeymapChangeResultSchema = z
  .object({
    deviceKey: z.string().min(1),
    layer: z.number().int().min(0).max(3),
    operation: keyboardKeymapChangeOperationSchema,
    ok: z.boolean(),
    /** verified=写入并回读一致；mismatch=回读不一致（可能已恢复）；error=读写失败（可能已恢复）；rejected=未写入（校验/权限/不支持）。 */
    status: z.enum(['verified', 'mismatch', 'error', 'rejected']),
    code: keyboardKeymapErrorCodeSchema.optional(),
    message: z.string(),
    /** 写入前快照（单层 1 项；rejected 时省略）。 */
    before: z.array(keyboardKeymapLayerSnapshotSchema).optional(),
    /** 写入后/恢复后的最后一次回读（与 before 同结构）。 */
    readback: z.array(keyboardKeymapLayerSnapshotSchema).optional(),
    /** 仅在实际写入过（或需恢复）时出现：true=已写回快照并回读确认；false=恢复未确认。 */
    restored: z.boolean().optional(),
    readAt: z.string().optional(),
  })
  .strict()
export type KeyboardKeymapChangeResult = z.infer<typeof keyboardKeymapChangeResultSchema>

export const keyboardKeymapSetSummarySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    layer: z.number().int().min(0).max(3),
    keyCount: z.number().int().min(1),
    updatedAt: z.string(),
  })
  .strict()
export type KeyboardKeymapSetSummary = z.infer<typeof keyboardKeymapSetSummarySchema>

export const keyboardKeymapSetListSchema = z
  .object({
    deviceKey: z.string().min(1),
    modelId: z.string().min(1),
    sets: z.array(keyboardKeymapSetSummarySchema),
    activeSetId: z.string().min(1).nullable(),
  })
  .strict()
export type KeyboardKeymapSetList = z.infer<typeof keyboardKeymapSetListSchema>

export const keyboardKeymapSetSaveInputSchema = z
  .object({
    deviceKey: z.string().min(1),
    name: z.string().min(1).max(200),
    layer: z.number().int().min(0).max(3).optional(),
  })
  .strict()
export type KeyboardKeymapSetSaveInput = z.infer<typeof keyboardKeymapSetSaveInputSchema>

export const keyboardKeymapSetSaveResultSchema = z
  .object({
    ok: z.boolean(),
    code: keyboardKeymapErrorCodeSchema.optional(),
    message: z.string(),
    set: keyboardKeymapSetSummarySchema.optional(),
    sets: keyboardKeymapSetListSchema,
  })
  .strict()
export type KeyboardKeymapSetSaveResult = z.infer<typeof keyboardKeymapSetSaveResultSchema>

export const keyboardKeymapSetApplyInputSchema = z
  .object({ deviceKey: z.string().min(1), setId: z.string().min(1) })
  .strict()
export type KeyboardKeymapSetApplyInput = z.infer<typeof keyboardKeymapSetApplyInputSchema>

export const keyboardKeymapSetApplyResultSchema = keyboardKeymapChangeResultSchema.extend({
  sets: keyboardKeymapSetListSchema,
})
export type KeyboardKeymapSetApplyResult = z.infer<typeof keyboardKeymapSetApplyResultSchema>

export const keyboardKeymapSetRenameInputSchema = z
  .object({ deviceKey: z.string().min(1), setId: z.string().min(1), name: z.string().min(1).max(200) })
  .strict()
export type KeyboardKeymapSetRenameInput = z.infer<typeof keyboardKeymapSetRenameInputSchema>

export const keyboardKeymapSetDeleteInputSchema = z
  .object({ deviceKey: z.string().min(1), setId: z.string().min(1) })
  .strict()
export type KeyboardKeymapSetDeleteInput = z.infer<typeof keyboardKeymapSetDeleteInputSchema>

export const keyboardKeymapSetMutationResultSchema = z
  .object({
    ok: z.boolean(),
    code: keyboardKeymapErrorCodeSchema.optional(),
    message: z.string(),
    set: keyboardKeymapSetSummarySchema.optional(),
    sets: keyboardKeymapSetListSchema,
  })
  .strict()
export type KeyboardKeymapSetMutationResult = z.infer<typeof keyboardKeymapSetMutationResultSchema>

export const keyboardKeymapReapplyResultSchema = keyboardKeymapSetApplyResultSchema.nullable()
export type KeyboardKeymapReapplyResult = z.infer<typeof keyboardKeymapReapplyResultSchema>


/** ---------------- 磁轴（travel / RT / deadband）（task-11 第二阶段） ---------------- */

export const keyboardMagneticKeySchema = z
  .object({
    row: z.number().int().min(0).max(5),
    col: z.number().int().min(0).max(15),
    /** 触发点 mm（2 位小数）。 */
    point: z.number().min(0).max(100),
    pressRt: z.number().min(0).max(100),
    releaseRt: z.number().min(0).max(100),
    rtOn: z.boolean(),
  })
  .strict()
export type KeyboardMagneticKey = z.infer<typeof keyboardMagneticKeySchema>

export const keyboardMagneticRangeSchema = z
  .object({ min: z.number(), max: z.number(), step: z.number(), unit: z.literal('mm') })
  .strict()
export type KeyboardMagneticRange = z.infer<typeof keyboardMagneticRangeSchema>

export const keyboardMagneticDeadbandSchema = z.object({ top: z.number(), bottom: z.number() }).strict()
export type KeyboardMagneticDeadband = z.infer<typeof keyboardMagneticDeadbandSchema>

export const keyboardMagneticRangesSchema = z
  .object({
    travel: keyboardMagneticRangeSchema,
    rt: keyboardMagneticRangeSchema,
    deadband: keyboardMagneticRangeSchema,
  })
  .strict()
export type KeyboardMagneticRanges = z.infer<typeof keyboardMagneticRangesSchema>

export const keyboardMagneticFeaturesSchema = z
  .object({ travel: z.boolean(), rt: z.boolean(), deadband: z.boolean(), socd: z.boolean() })
  .strict()
export type KeyboardMagneticFeatures = z.infer<typeof keyboardMagneticFeaturesSchema>

export const keyboardMagneticBaselineSchema = z
  .object({ keys: z.array(keyboardMagneticKeySchema), deadband: keyboardMagneticDeadbandSchema })
  .strict()
export type KeyboardMagneticBaseline = z.infer<typeof keyboardMagneticBaselineSchema>

export const keyboardMagneticAdvancedSlotSchema = z
  .object({
    index: z.number().int().min(0).max(19),
    mode: z.number().int().min(0).max(255),
    modeName: z.enum(['NONE', 'RS', 'SOCD', 'SOCD_KEY1', 'SOCD_KEY2', 'SOCD_BALANCE', 'OKS', 'AKS_KEY1', 'AKS_KEY2', 'AKS_BALANCE', 'UNKNOWN']),
    id: z.number().int().min(0).max(255),
    key1: keyboardKeymapTargetSchema.nullable(),
    key2: keyboardKeymapTargetSchema.nullable(),
    point: z.number().min(0).max(100),
    rt: z.boolean(),
    withGlobal: z.boolean(),
    layer: z.number().int().min(0).max(3),
  })
  .strict()
export type KeyboardMagneticAdvancedSlot = z.infer<typeof keyboardMagneticAdvancedSlotSchema>

export const keyboardMagneticStateSchema = z
  .object({
    deviceKey: z.string().min(1),
    modelId: z.string().min(1),
    rows: z.number().int().min(1).max(16),
    cols: z.number().int().min(1).max(32),
    /** 96 格全矩阵（row-major，含空位）；mm 保留 2 位小数。 */
    keys: z.array(keyboardMagneticKeySchema),
    /** 内置层 0 默认键位（用于键名/物理键位映射；非当前层、非出厂磁轴值）。 */
    defaults: z.array(keyboardKeymapKeySchema),
    ranges: keyboardMagneticRangesSchema,
    deadband: keyboardMagneticDeadbandSchema,
    features: keyboardMagneticFeaturesSchema,
    /** 已配置的高级动作槽（SOCD/RS/OKS/AKS 等；空槽不返回）；SOCD 槽的 key1/key2 为“SOCD 管理键”。 */
    advancedSlots: z.array(keyboardMagneticAdvancedSlotSchema),
    /** 首次读取保存的磁轴基线快照（travel/RT/deadband；用于“恢复基线”）。 */
    baseline: keyboardMagneticBaselineSchema.optional(),
    readAt: z.string(),
  })
  .strict()
export type KeyboardMagneticState = z.infer<typeof keyboardMagneticStateSchema>

export const keyboardMagneticReadInputSchema = z.object({ deviceKey: z.string().min(1) }).strict()
export type KeyboardMagneticReadInput = z.infer<typeof keyboardMagneticReadInputSchema>

export const keyboardMagneticOperationSchema = z.enum([
  'travel-all',
  'travel-key',
  'rt-all',
  'rt-key',
  'deadband',
  /** 恢复基线（首次读取快照）：全部键 travel/RT + deadband；单键用 reset-key。 */
  'reset-all',
  'reset-key',
])
export type KeyboardMagneticOperation = z.infer<typeof keyboardMagneticOperationSchema>

export const keyboardMagneticRtInputSchema = z
  .object({ on: z.boolean(), press: z.number(), release: z.number() })
  .strict()
export type KeyboardMagneticRtInput = z.infer<typeof keyboardMagneticRtInputSchema>

export const keyboardMagneticChangeInputSchema = z
  .object({
    deviceKey: z.string().min(1),
    operation: keyboardMagneticOperationSchema,
    target: keyboardKeymapTargetSchema.optional(),
    /** travel-key / travel-all 的目标触发点（mm）。 */
    travel: z.number().optional(),
    rt: keyboardMagneticRtInputSchema.optional(),
    deadband: keyboardMagneticDeadbandSchema.optional(),
  })
  .strict()
export type KeyboardMagneticChangeInput = z.infer<typeof keyboardMagneticChangeInputSchema>

/** 磁轴快照（before/readback）：travel 96 项 + RT 96 项 + deadband，单位 mm。 */
export const keyboardMagneticSnapshotSchema = z
  .object({
    travels: z.array(z.number()),
    rts: z.array(z.object({ on: z.boolean(), press: z.number(), release: z.number() }).strict()),
    deadband: keyboardMagneticDeadbandSchema,
    readAt: z.string().optional(),
  })
  .strict()
export type KeyboardMagneticSnapshot = z.infer<typeof keyboardMagneticSnapshotSchema>

export const keyboardMagneticChangeResultSchema = z
  .object({
    deviceKey: z.string().min(1),
    operation: keyboardMagneticOperationSchema,
    ok: z.boolean(),
    status: z.enum(['verified', 'mismatch', 'error', 'rejected']),
    code: keyboardKeymapErrorCodeSchema.optional(),
    message: z.string(),
    before: keyboardMagneticSnapshotSchema.optional(),
    readback: keyboardMagneticSnapshotSchema.optional(),
    restored: z.boolean().optional(),
    readAt: z.string().optional(),
  })
  .strict()
export type KeyboardMagneticChangeResult = z.infer<typeof keyboardMagneticChangeResultSchema>

/**
 * 键盘功能支持（只读；读取仅依赖身份解析，不打开设备）：
 * - 非 RS7/未验证：全部 false、layers=0；
 * - RS7：keymapRead=true（只读 E3 已通）；keymapWrite 由服务内写入门禁（E4）决定；
 *   magneticRead 在磁轴只读实现后为 true；magneticWrite 由磁轴 E4 决定。
 */
export const keyboardFeatureSupportSchema = z
  .object({
    deviceKey: z.string().min(1),
    modelId: z.string().min(1).nullable(),
    layers: z.number().int().min(0).max(8),
    keymapRead: z.boolean(),
    keymapWrite: z.boolean(),
    magneticRead: z.boolean(),
    magneticWrite: z.boolean(),
  })
  .strict()
export type KeyboardFeatureSupport = z.infer<typeof keyboardFeatureSupportSchema>

/** ---------------- D1：设备目录（自定义名称 / 分组 / 排序 / 搜索）契约 ---------------- */

export const catalogGroupIconSchema = z.enum([
  'folder',
  'star',
  'gamepad',
  'briefcase',
  'home',
  'mouse',
  'keyboard',
  'headphones',
  'zap',
  'layers',
])

export type CatalogGroupIcon = z.infer<typeof catalogGroupIconSchema>

export const catalogGroupSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(16),
    icon: catalogGroupIconSchema,
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    /** null = 自动（空分组折叠、非空展开）；true/false = 用户手动覆盖 */
    collapsed: z.boolean().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict()

export type CatalogGroup = z.infer<typeof catalogGroupSchema>

export const catalogDeviceSchema = z
  .object({
    modelId: z.string().min(1),
    deviceKey: z.string().min(1).nullable(),
    customName: z.string().min(1).nullable(),
    groupId: z.string().min(1).nullable(),
    order: z.number().int().min(0),
    updatedAt: z.string(),
  })
  .strict()

export type CatalogDevice = z.infer<typeof catalogDeviceSchema>

export const catalogSearchSettingsSchema = z
  .object({ autoExpand: z.boolean(), autoOpen: z.boolean() })
  .strict()

export type CatalogSearchSettings = z.infer<typeof catalogSearchSettingsSchema>

export const catalogSnapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    groups: z.array(catalogGroupSchema),
    devices: z.array(catalogDeviceSchema),
    ungroupedCollapsed: z.boolean().nullable(),
    search: catalogSearchSettingsSchema,
    updatedAt: z.string(),
  })
  .strict()

export type CatalogSnapshot = z.infer<typeof catalogSnapshotSchema>

export const catalogActionResultSchema = z
  .object({ ok: z.boolean(), message: z.string(), snapshot: catalogSnapshotSchema })
  .strict()

export type CatalogActionResult = z.infer<typeof catalogActionResultSchema>

export const catalogCreateGroupInputSchema = z
  .object({
    name: z.string().min(1).max(40),
    icon: catalogGroupIconSchema.optional(),
    color: z.string().max(16).optional(),
  })
  .strict()

export type CatalogCreateGroupInput = z.infer<typeof catalogCreateGroupInputSchema>

export const catalogUpdateGroupInputSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(40).optional(),
    icon: catalogGroupIconSchema.optional(),
    color: z.string().max(16).optional(),
  })
  .strict()

export type CatalogUpdateGroupInput = z.infer<typeof catalogUpdateGroupInputSchema>

export const catalogGroupIdInputSchema = z.object({ id: z.string().min(1) }).strict()

export const catalogReorderGroupsInputSchema = z
  .object({ ids: z.array(z.string().min(1)).max(100) })
  .strict()

export const catalogCollapseInputSchema = z
  .object({ id: z.string().min(1), collapsed: z.boolean().nullable() })
  .strict()

export type CatalogCollapseInput = z.infer<typeof catalogCollapseInputSchema>

export const catalogSetDeviceNameInputSchema = z
  .object({
    modelId: z.string().min(1),
    deviceKey: z.string().min(1).nullable().optional(),
    name: z.string().max(40),
  })
  .strict()

export type CatalogSetDeviceNameInput = z.infer<typeof catalogSetDeviceNameInputSchema>

export const catalogMoveDeviceInputSchema = z
  .object({
    modelId: z.string().min(1),
    deviceKey: z.string().min(1).nullable().optional(),
    groupId: z.string().min(1).nullable(),
    beforeModelId: z.string().min(1).nullable().optional(),
  })
  .strict()

export type CatalogMoveDeviceInput = z.infer<typeof catalogMoveDeviceInputSchema>

export const catalogReorderDevicesInputSchema = z
  .object({ groupId: z.string().min(1).nullable(), orderedModelIds: z.array(z.string().min(1)).max(200) })
  .strict()

export type CatalogReorderDevicesInput = z.infer<typeof catalogReorderDevicesInputSchema>

export const catalogSearchSettingsInputSchema = z
  .object({ autoExpand: z.boolean().optional(), autoOpen: z.boolean().optional() })
  .strict()

export type CatalogSearchSettingsInput = z.infer<typeof catalogSearchSettingsInputSchema>

export const catalogChangedEventSchema = z.object({ at: z.string() }).strict()

export type CatalogChangedEvent = z.infer<typeof catalogChangedEventSchema>

/** ---------------- C1：配置档案契约 ---------------- */

export const profileSyncStateSchema = z.enum(['local-only', 'pending', 'applied', 'failed'])
export type ProfileSyncState = z.infer<typeof profileSyncStateSchema>

export const profileStatusSchema = z.enum(['local-only', 'pending', 'applied', 'failed'])
export type ProfileStatus = z.infer<typeof profileStatusSchema>

export const profileValueSchema = z
  .object({
    capabilityId: capabilityIdSchema,
    value: z.union([z.number(), z.boolean()]),
    sync: profileSyncStateSchema,
    updatedAt: z.string(),
    appliedAt: z.string().optional(),
    error: z.string().optional(),
  })
  .strict()

export type ProfileValue = z.infer<typeof profileValueSchema>

export const profileViewSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    isDefault: z.boolean(),
    isActive: z.boolean(),
    values: z.array(profileValueSchema),
    status: profileStatusSchema,
    updatedAt: z.string(),
  })
  .strict()

export type ProfileView = z.infer<typeof profileViewSchema>

export const profileCapabilitySchema = z
  .object({
    id: capabilityIdSchema,
    label: z.string().min(1),
    options: z.array(z.number()),
    unit: z.enum(['dpi', 'hz', 'mm', 'level', 'none']),
  })
  .strict()

export const profileDeviceSchema = z
  .object({
    deviceKey: z.string().min(1),
    modelId: z.string().min(1),
    displayName: z.string().min(1),
    brand: z.string().min(1),
    kind: z.enum(['mouse', 'keyboard']),
    connected: z.boolean(),
    capability: profileCapabilitySchema,
    activeProfileId: z.string().min(1),
    profiles: z.array(profileViewSchema),
  })
  .strict()

export type ProfileDevice = z.infer<typeof profileDeviceSchema>

export const profileBackupSettingsSchema = z
  .object({
    onChange: z.boolean(),
    periodic: z.boolean(),
    intervalMinutes: z.number().int().min(1).max(1440),
    retain: z.number().int().min(1).max(50),
  })
  .strict()

export type ProfileBackupSettings = z.infer<typeof profileBackupSettingsSchema>

export const profileBackupEntrySchema = z
  .object({
    id: z.string().min(1),
    at: z.string(),
    reason: z.enum(['change', 'periodic', 'manual', 'restore']),
    profileCount: z.number().int().min(0),
  })
  .strict()

export type ProfileBackupEntry = z.infer<typeof profileBackupEntrySchema>

export const profilesSnapshotSchema = z
  .object({
    devices: z.array(profileDeviceSchema),
    backupSettings: profileBackupSettingsSchema,
    backups: z.array(profileBackupEntrySchema),
  })
  .strict()

export type ProfilesSnapshot = z.infer<typeof profilesSnapshotSchema>

export const profileSetValueInputSchema = z
  .object({
    deviceKey: z.string().min(1),
    capabilityId: capabilityIdSchema,
    value: z.union([z.number(), z.boolean()]),
  })
  .strict()

export type ProfileSetValueInput = z.infer<typeof profileSetValueInputSchema>

export const profileCreateInputSchema = z
  .object({ deviceKey: z.string().min(1), name: z.string().min(1).max(40) })
  .strict()

export type ProfileCreateInput = z.infer<typeof profileCreateInputSchema>

export const profileProfileInputSchema = z
  .object({ deviceKey: z.string().min(1), profileId: z.string().min(1) })
  .strict()

export type ProfileProfileInput = z.infer<typeof profileProfileInputSchema>

export const profileRenameInputSchema = profileProfileInputSchema
  .extend({ name: z.string().min(1).max(40) })
  .strict()

export type ProfileRenameInput = z.infer<typeof profileRenameInputSchema>

export const profileDuplicateInputSchema = profileProfileInputSchema
  .extend({ name: z.string().min(1).max(40).optional() })
  .strict()

export type ProfileDuplicateInput = z.infer<typeof profileDuplicateInputSchema>

export const profileExportInputSchema = z
  .object({ deviceKey: z.string().min(1), profileId: z.string().min(1).optional() })
  .strict()

export type ProfileExportInput = z.infer<typeof profileExportInputSchema>

export const profileRestoreInputSchema = z.object({ backupId: z.string().min(1) }).strict()

export const profileBackupSettingsInputSchema = profileBackupSettingsSchema.partial().strict()

export const profileActionResultSchema = z
  .object({
    ok: z.boolean(),
    message: z.string(),
    snapshot: profilesSnapshotSchema,
    result: writeAndVerifyResultSchema.nullable(),
  })
  .strict()

export type ProfileActionResult = z.infer<typeof profileActionResultSchema>

export const profileChangedEventSchema = z
  .object({ deviceKey: z.string().min(1), at: z.string() })
  .strict()

export type ProfileChangedEvent = z.infer<typeof profileChangedEventSchema>

/** ---------------- P1/C2：平台设置与自动切换契约 ---------------- */

export const AUTOMATION_DEVICE_KEY_PATTERN = /^[A-Za-z0-9:._#-]+$/
export const AUTOMATION_PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/
export const AUTOMATION_LINK_ID_PATTERN = /^[A-Za-z0-9._-]+$/
export const AUTOMATION_LIMITS = {
  maxDevices: 64,
  maxDeviceKeyLength: 160,
  maxLinksPerDevice: 64,
  maxLabelLength: 48,
  maxProfileIdLength: 80,
  maxLinkIdLength: 64,
  maxProcessNameLength: 128,
  maxExecutablePathLength: 1024,
} as const

export const languageSchema = z.enum(['zh-Hans', 'zh-Hant', 'en', 'ja'])
export type Language = z.infer<typeof languageSchema>

export const automationExitBehaviorSchema = z.enum(['desktop', 'keep', 'restore'])
export type AutomationExitBehavior = z.infer<typeof automationExitBehaviorSchema>

export const automationAppLinkSchema = z
  .object({
    id: z.string().min(1).max(AUTOMATION_LIMITS.maxLinkIdLength).regex(AUTOMATION_LINK_ID_PATTERN).optional(),
    processName: z.string().min(1).max(AUTOMATION_LIMITS.maxProcessNameLength),
    executablePath: z.string().max(AUTOMATION_LIMITS.maxExecutablePathLength).optional(),
    profileId: z.string().min(1).max(AUTOMATION_LIMITS.maxProfileIdLength).regex(AUTOMATION_PROFILE_ID_PATTERN),
    label: z.string().max(AUTOMATION_LIMITS.maxLabelLength).optional(),
  })
  .strict()

export type AutomationAppLink = z.infer<typeof automationAppLinkSchema>

export const automationDeviceSchema = z
  .object({
    desktopProfileId: z
      .string()
      .min(1)
      .max(AUTOMATION_LIMITS.maxProfileIdLength)
      .regex(AUTOMATION_PROFILE_ID_PATTERN)
      .optional(),
    appLinks: z.array(automationAppLinkSchema).max(AUTOMATION_LIMITS.maxLinksPerDevice).default([]),
  })
  .strict()

export type AutomationDeviceConfig = z.infer<typeof automationDeviceSchema>

/** 原型污染键检测（z.record 的输出会静默丢弃 __proto__ 键，故在解析前检查原始输入）。 */
const FORBIDDEN_DEVICE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function sanitizeDeviceKeys(input: unknown): unknown {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return input
  const record = input as Record<string, unknown>
  const devices = record['devices']
  if (devices === null || typeof devices !== 'object' || Array.isArray(devices)) return input
  const source = devices as Record<string, unknown>
  const keys = Object.keys(source)
  if (!keys.some((key) => FORBIDDEN_DEVICE_KEYS.has(key))) return input
  const copy: Record<string, unknown> = {}
  for (const key of keys) {
    // 将危险键替换为必然不匹配设备键正则的标记键，让 z.record 的键校验报错
    copy[FORBIDDEN_DEVICE_KEYS.has(key) ? `!invalid-${key}` : key] = source[key]
  }
  return { ...record, devices: copy }
}

const automationConfigBaseSchema = z
  .object({
    enabled: z.boolean(),
    exitBehavior: automationExitBehaviorSchema,
    devices: z.record(
      z.string().min(1).max(AUTOMATION_LIMITS.maxDeviceKeyLength).regex(AUTOMATION_DEVICE_KEY_PATTERN),
      automationDeviceSchema,
    ),
  })
  .strict()
  .refine((value) => Object.keys(value.devices).length <= AUTOMATION_LIMITS.maxDevices, {
    message: `最多 ${AUTOMATION_LIMITS.maxDevices} 台设备`,
    path: ['devices'],
  })

export const automationConfigSchema = z.preprocess(sanitizeDeviceKeys, automationConfigBaseSchema)

export type AutomationConfig = z.infer<typeof automationConfigSchema>

export const appSettingsSchema = z
  .object({
    language: languageSchema,
    autoStart: z.boolean(),
    minimizeToTray: z.boolean(),
    closeToTray: z.boolean(),
    foregroundPollMs: z.number().int().min(500).max(5000),
    automation: automationConfigSchema,
  })
  .strict()

export type AppSettings = z.infer<typeof appSettingsSchema>

export const settingsPatchSchema = z
  .object({
    language: languageSchema.optional(),
    autoStart: z.boolean().optional(),
    minimizeToTray: z.boolean().optional(),
    closeToTray: z.boolean().optional(),
    foregroundPollMs: z.number().int().min(500).max(5000).optional(),
    automation: automationConfigSchema.optional(),
  })
  .strict()

export type SettingsPatch = z.infer<typeof settingsPatchSchema>

export const settingsUpdateIssueSchema = z.object({ path: z.string(), message: z.string() }).strict()
export type SettingsUpdateIssue = z.infer<typeof settingsUpdateIssueSchema>

export const settingsUpdateResultSchema = z
  .object({
    ok: z.boolean(),
    message: z.string(),
    issues: z.array(settingsUpdateIssueSchema),
    settings: appSettingsSchema,
  })
  .strict()

export type SettingsUpdateResult = z.infer<typeof settingsUpdateResultSchema>

export const settingsChangedEventSchema = z.object({ settings: appSettingsSchema }).strict()
export type SettingsChangedEvent = z.infer<typeof settingsChangedEventSchema>

/** “选择程序”返回的条目：系统文件对话框中选中的可执行文件（仅路径与派生名称）。 */
export const pickedExecutableSchema = z
  .object({
    executablePath: z.string().min(1).max(1024),
    processName: z.string().min(1).max(128),
    label: z.string().min(1).max(48),
  })
  .strict()

export type PickedExecutable = z.infer<typeof pickedExecutableSchema>

/* ---------------- 资源中心 / 更新 / 适配器授权（task-9 接线） ---------------- */

export const resourcePermissionSchema = z.enum(['identity', 'display', 'read', 'write'])
export type ResourcePermission = z.infer<typeof resourcePermissionSchema>

export const resourceHubResourcesSchema = z
  .object({
    checkedAt: z.string().nullable(),
    online: z.boolean(),
    cached: z.boolean(),
    indexSha256: z.string().nullable(),
    adaptersAvailable: z.number().int().min(0),
    error: z.string().nullable(),
  })
  .strict()

export type ResourceHubResources = z.infer<typeof resourceHubResourcesSchema>

export const updateReleaseViewSchema = z
  .object({
    version: z.string().min(1),
    size: z.number().int().min(1),
    sha256: z.string(),
    notes: z.string(),
    minAppVersion: z.string().min(1),
  })
  .strict()

export type UpdateReleaseView = z.infer<typeof updateReleaseViewSchema>

export const updateDownloadedViewSchema = z
  .object({
    version: z.string().min(1),
    size: z.number().int().min(1),
    sha256: z.string(),
    downloadedAt: z.string(),
  })
  .strict()

export type UpdateDownloadedView = z.infer<typeof updateDownloadedViewSchema>

export const updateViewSchema = z
  .object({
    currentVersion: z.string().min(1),
    status: z.enum(['idle', 'available', 'up-to-date', 'incompatible', 'offline', 'error']),
    lastCheckedAt: z.string().nullable(),
    release: updateReleaseViewSchema.nullable(),
    downloaded: updateDownloadedViewSchema.nullable(),
    lastOpenedAt: z.string().nullable(),
    error: z.string().nullable(),
  })
  .strict()

export type UpdateView = z.infer<typeof updateViewSchema>

export const adapterModelViewSchema = z
  .object({
    modelId: z.string(),
    displayName: z.string(),
    vendorId: z.number().int(),
    productId: z.number().int(),
  })
  .strict()

export const adapterCapabilityViewSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    access: z.enum(['read-only', 'read-write']),
  })
  .strict()

export const adapterAuthorizationViewSchema = z
  .object({
    adapterId: z.string().min(1),
    name: z.string().min(1),
    brand: z.string().min(1),
    version: z.string().min(1),
    status: z.enum(['authorized', 'revoked']),
    permissions: z.array(resourcePermissionSchema),
    authorizedAt: z.string(),
    revokedAt: z.string().nullable(),
    sourceUrl: z.string().nullable(),
    manifestSha256: z.string(),
    models: z.array(adapterModelViewSchema),
  })
  .strict()

export type AdapterAuthorizationView = z.infer<typeof adapterAuthorizationViewSchema>

export const adapterUpdateInfoSchema = z
  .object({
    adapterId: z.string().min(1),
    fromVersion: z.string().min(1),
    toVersion: z.string().min(1),
    permissionChanged: z.boolean(),
    addedPermissions: z.array(resourcePermissionSchema),
    removedPermissions: z.array(resourcePermissionSchema),
    manifestSha256: z.string(),
  })
  .strict()

export type AdapterUpdateInfo = z.infer<typeof adapterUpdateInfoSchema>

export const adapterListViewSchema = z
  .object({
    adapters: z.array(adapterAuthorizationViewSchema),
    updates: z.array(adapterUpdateInfoSchema),
  })
  .strict()

export type AdapterListView = z.infer<typeof adapterListViewSchema>

export const resourceHubSnapshotSchema = z
  .object({
    resources: resourceHubResourcesSchema,
    updates: updateViewSchema,
    adapters: adapterListViewSchema,
  })
  .strict()

export type ResourceHubSnapshot = z.infer<typeof resourceHubSnapshotSchema>

export const resourceHubActionSchema = z
  .object({
    ok: z.boolean(),
    message: z.string(),
    snapshot: resourceHubSnapshotSchema,
  })
  .strict()

export type ResourceHubAction = z.infer<typeof resourceHubActionSchema>

export const adapterPreviewViewSchema = z
  .object({
    adapterId: z.string().min(1),
    name: z.string().min(1),
    brand: z.string().min(1),
    version: z.string().min(1),
    description: z.string(),
    sourceUrl: z.string().nullable(),
    driverId: z.string().min(1),
    models: z.array(adapterModelViewSchema),
    capabilities: z.array(adapterCapabilityViewSchema),
    permissions: z.array(resourcePermissionSchema),
    manifestSha256: z.string(),
    contentSha256: z.string(),
    size: z.number().int().min(1),
    warnings: z.array(z.string()),
  })
  .strict()

export type AdapterPreviewView = z.infer<typeof adapterPreviewViewSchema>

export const adapterImportErrorViewSchema = z
  .object({ code: z.string(), message: z.string() })
  .strict()

export const adapterPreviewResultSchema = z
  .object({
    ok: z.boolean(),
    canceled: z.boolean(),
    error: adapterImportErrorViewSchema.nullable(),
    preview: adapterPreviewViewSchema.nullable(),
  })
  .strict()

export type AdapterPreviewResult = z.infer<typeof adapterPreviewResultSchema>

export const adapterConfirmInputSchema = z
  .object({ adapterId: z.string().min(1), manifestSha256: z.string().min(1) })
  .strict()

export type AdapterConfirmInput = z.infer<typeof adapterConfirmInputSchema>

export const adapterIdInputSchema = z.object({ adapterId: z.string().min(1) }).strict()

export const adapterApplyInputSchema = z
  .object({
    adapterId: z.string().min(1),
    version: z.string().min(1),
    sha256: z.string().min(1),
    confirmPermissions: z.boolean().optional(),
  })
  .strict()

export type AdapterApplyInput = z.infer<typeof adapterApplyInputSchema>

export const adapterApplyResultSchema = z
  .object({
    ok: z.boolean(),
    status: z.enum(['applied', 'requires-confirmation', 'failed', 'up-to-date', 'unauthorized']),
    message: z.string(),
    permissionChanged: z.boolean(),
    addedPermissions: z.array(resourcePermissionSchema),
    removedPermissions: z.array(resourcePermissionSchema),
    snapshot: resourceHubSnapshotSchema,
  })
  .strict()

export type AdapterApplyResult = z.infer<typeof adapterApplyResultSchema>

export const updateVersionInputSchema = z.object({ version: z.string().min(1) }).strict()

export type UpdateVersionInput = z.infer<typeof updateVersionInputSchema>

export const resourceChangedEventSchema = z.object({ at: z.string() }).strict()
export type ResourceChangedEvent = z.infer<typeof resourceChangedEventSchema>

/** IPC 通道常量集中定义；Renderer 不得拼接任意 channel 字符串。 */
export const IpcChannel = {
  appInfo: 'app:info',
  hidSnapshot: 'diagnostics:hid-snapshot',
  windowControl: 'window:control',
  devicesList: 'devices:list',
  deviceGet: 'devices:get',
  capabilitiesList: 'capabilities:list',
  capabilityRead: 'capability:read',
  capabilityWrite: 'capability:write',
  deviceChangedEvent: 'events:device-changed',
  mockSetScenario: 'mock:set-scenario',
  mockGetScenario: 'mock:get-scenario',
  mockSetConnected: 'mock:set-connected',
  hidDiscovery: 'hid:discovery',
  hidRefresh: 'hid:refresh',
  hidChangedEvent: 'events:hid-changed',
  identityMap: 'identity:map',
  identitySelect: 'identity:select',
  hubEntries: 'hub:entries',
  hubShowcase: 'hub:showcase',
  hubState: 'hub:state',
  hubOpen: 'hub:open',
  hubOpenExternal: 'hub:open-external',
  hubClose: 'hub:close',
  hubStateChangedEvent: 'events:hub-state-changed',
  keyboardRateRead: 'keyboard:rate-read',
  keyboardRateWrite: 'keyboard:rate-write',
  keyboardLightingRead: 'keyboard:lighting-read',
  keyboardKeymapRead: 'keyboard:keymap-read',
  keyboardKeymapChange: 'keyboard:keymap-change',
  keyboardKeymapSetsList: 'keyboard:keymap-sets-list',
  keyboardKeymapSetSave: 'keyboard:keymap-set-save',
  keyboardKeymapSetApply: 'keyboard:keymap-set-apply',
  keyboardKeymapSetRename: 'keyboard:keymap-set-rename',
  keyboardKeymapSetDelete: 'keyboard:keymap-set-delete',
  keyboardKeymapReapply: 'keyboard:keymap-reapply',
  keyboardFeatureSupport: 'keyboard:feature-support',
  keyboardMagneticRead: 'keyboard:magnetic-read',
  keyboardMagneticWrite: 'keyboard:magnetic-write',
  profileSnapshot: 'profile:snapshot',
  profileSetValue: 'profile:set-value',
  profileCreate: 'profile:create',
  profileRename: 'profile:rename',
  profileDuplicate: 'profile:duplicate',
  profileDelete: 'profile:delete',
  profileSetDefault: 'profile:set-default',
  profileActivate: 'profile:activate',
  profileSync: 'profile:sync',
  profileImport: 'profile:import',
  profileExport: 'profile:export',
  profileRestore: 'profile:restore',
  profileBackupSettings: 'profile:backup-settings',
  profileChangedEvent: 'events:profile-changed',
  catalogSnapshot: 'catalog:snapshot',
  catalogCreateGroup: 'catalog:create-group',
  catalogUpdateGroup: 'catalog:update-group',
  catalogDeleteGroup: 'catalog:delete-group',
  catalogReorderGroups: 'catalog:reorder-groups',
  catalogSetGroupCollapsed: 'catalog:set-group-collapsed',
  catalogSetDeviceName: 'catalog:set-device-name',
  catalogMoveDevice: 'catalog:move-device',
  catalogReorderDevices: 'catalog:reorder-devices',
  catalogUpdateSearch: 'catalog:update-search',
  catalogChangedEvent: 'events:catalog-changed',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsChangedEvent: 'events:settings-changed',
  automationPickExecutable: 'automation:pick-executable',
  resourceHubStatus: 'resources:status',
  resourceHubCheck: 'resources:check',
  resourceHubChangedEvent: 'events:resources-changed',
  updateStatus: 'updates:status',
  updateCheck: 'updates:check',
  updateDownload: 'updates:download',
  updateOpen: 'updates:open',
  adapterList: 'adapters:list',
  adapterPreviewImport: 'adapters:preview-import',
  adapterConfirmImport: 'adapters:confirm-import',
  adapterRevoke: 'adapters:revoke',
  adapterCheckUpdates: 'adapters:check-updates',
  adapterApplyUpdate: 'adapters:apply-update',
  /* 跨品牌适配平台（新增旁路子系统；不改变旧通道语义） */
  adapterPlatformSnapshot: 'adapter-platform:snapshot',
  adapterPlatformRead: 'adapter-platform:read',
  adapterPlatformWrite: 'adapter-platform:write',
  adapterPlatformVirtual: 'adapter-platform:virtual',
  adapterPlatformCatalogUpdate: 'adapter-platform:catalog-update',
} as const

export type IpcChannelName = (typeof IpcChannel)[keyof typeof IpcChannel]
