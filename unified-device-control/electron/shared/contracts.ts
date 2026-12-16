import { z } from 'zod'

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
  'keyboard.actuation',
  'keyboard.rapid_trigger',
  'keyboard.dks',
  'keyboard.socd',
  'keyboard.keymap',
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
} as const

export type IpcChannelName = (typeof IpcChannel)[keyof typeof IpcChannel]
