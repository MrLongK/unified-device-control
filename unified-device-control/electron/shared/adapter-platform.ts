/**
 * 跨品牌设备适配平台（adapter-platform）共享契约 —— 与旧 S3/S6 契约正交的新增子系统。
 *
 * 设计边界：
 * - 不修改旧 contracts.ts 中的 capabilitySchema/deviceSummarySchema/IPC 行为，只在 IpcChannel 追加 5 个新通道；
 * - 数据（catalog / virtual profiles）与可执行适配器代码分离；
 * - 真实设备与虚拟设备共用同一 DeviceView/读写结果形状，但必须带 source/simulated 标记；
 * - 验证等级 L0–L4 与逐能力状态独立记录，虚拟/模拟成功不等于真机验证。
 */
import { z } from 'zod'
import { capabilityIdSchema } from './contracts'

export const ADAPTER_PLATFORM_SCHEMA_VERSION = 1 as const

/* ---------------- 证据与验证等级 ---------------- */

/** 来源可信等级：A 官方资料证明 / B 公开代码证明 / C 代码分析推测 / D 尚未获得证据。 */
export const evidenceGradeSchema = z.enum(['A', 'B', 'C', 'D'])
export type EvidenceGrade = z.infer<typeof evidenceGradeSchema>
export const EVIDENCE_GRADE_LABELS: Record<EvidenceGrade, string> = {
  A: '官方资料证明',
  B: '公开代码证明',
  C: '代码分析推测',
  D: '尚未获得证据',
}

/** 证据获取方法（与 S6 既有 E1–E4 口径对齐）：E1 静态/公开资料、E2 抓包、E3 真机只读、E4 受控写入恢复。 */
export const evidenceMethodSchema = z.enum(['E0', 'E1', 'E2', 'E3', 'E4'])
export type EvidenceMethod = z.infer<typeof evidenceMethodSchema>

/** 适配/验证等级：L0 已发现资料、L1 已建立设备识别、L2 协议已实现+虚拟测试通过（真实未验证）、L3 真实设备验证、L4 正式发布。 */
export const verificationLevelSchema = z.enum(['L0', 'L1', 'L2', 'L3', 'L4'])
export type VerificationLevel = z.infer<typeof verificationLevelSchema>
export const VERIFICATION_LEVEL_LABELS: Record<VerificationLevel, string> = {
  L0: 'L0 · 已发现资料',
  L1: 'L1 · 已建立设备识别',
  L2: 'L2 · 协议已实现/虚拟测试通过（真实未验证）',
  L3: 'L3 · 真实设备验证通过',
  L4: 'L4 · 正式发布',
}

const httpsUrlSchema = z.string().refine(
  (value) => {
    try {
      return new URL(value).protocol === 'https:'
    } catch {
      return false
    }
  },
  { message: '必须为 https URL' },
)

export const sourceRefSchema = z
  .object({
    id: z.string().min(1).max(64),
    grade: evidenceGradeSchema,
    method: evidenceMethodSchema,
    title: z.string().min(1).max(240),
    url: httpsUrlSchema.optional(),
    retrievedAt: z.string().min(1).max(40).optional(),
    artifactSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    note: z.string().max(600).optional(),
  })
  .strict()
export type SourceRef = z.infer<typeof sourceRefSchema>

/* ---------------- 统一能力与功能模型 ---------------- */

export const capabilityBindingSchema = z
  .object({
    id: capabilityIdSchema,
    access: z.enum(['read-only', 'read-write']),
    kind: z.enum(['numeric', 'boolean', 'mapping']),
    unit: z.enum(['dpi', 'hz', 'mm', 'level', 'none']).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().optional(),
    options: z.array(z.number()).optional(),
    level: verificationLevelSchema,
    /** 统一平台是否开放读/写（独立于 access 声明；未验证/未开放必须是 false）。 */
    read: z.boolean(),
    write: z.boolean(),
    /** true = 仅虚拟/模拟环境开放，永远不代表真机验证成功。 */
    simulatedOnly: z.boolean().optional(),
    /** false = 该能力存在但不在统一“标量读写”API 中暴露（如矩阵/结构化能力仍走专用功能页）；缺省视为 true。 */
    unifiedScalar: z.boolean().optional(),
    evidenceIds: z.array(z.string().min(1).max(64)).default([]),
    note: z.string().max(300).optional(),
  })
  .strict()
export type CapabilityBinding = z.infer<typeof capabilityBindingSchema>

/** 统一键盘/鼠标功能模型（与具体协议解耦；装置级能力映射到 capabilityId 时一并声明）。 */
export const functionIdSchema = z.enum([
  'key_test',
  'keymap',
  'macro',
  'layers',
  'lighting',
  'polling_rate',
  'actuation',
  'rapid_trigger',
  'release_distance',
  'socd',
  'dynamic_keys',
  'analog',
  'dpi',
  'button_mapping',
  'device_info',
])
export type FunctionId = z.infer<typeof functionIdSchema>

export const functionSupportSchema = z
  .object({
    id: functionIdSchema,
    capabilityId: capabilityIdSchema.optional(),
    level: verificationLevelSchema,
    available: z.boolean(),
    simulatedOnly: z.boolean().optional(),
    note: z.string().max(200).optional(),
  })
  .strict()
export type FunctionSupport = z.infer<typeof functionSupportSchema>

/* ---------------- 品牌 / 型号资料库（独立数据文件） ---------------- */

export const brandRecordSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,31}$/),
    name: z.string().min(1).max(40),
    officialUrl: httpsUrlSchema.optional(),
    note: z.string().max(300).optional(),
    sources: z.array(sourceRefSchema).min(1),
  })
  .strict()
export type BrandRecord = z.infer<typeof brandRecordSchema>

export const interfaceHintSchema = z
  .object({
    interfaceNumber: z.number().int().min(-1).max(0xff).optional(),
    usagePage: z.number().int().min(0).max(0xffff).optional(),
    usage: z.number().int().min(0).max(0xffff).optional(),
    role: z.enum(['keyboard', 'mouse', 'raw-hid', 'vendor', 'control', 'unknown']).optional(),
  })
  .strict()

export const usbIdentitySchema = z
  .object({
    vendorId: z.number().int().min(0).max(0xffff).optional(),
    productIds: z.array(z.number().int().min(0).max(0xffff)).default([]),
    productNameIncludes: z.array(z.string().min(1).max(80)).default([]),
    minInterfaces: z.number().int().min(1).max(32).optional(),
    interfaces: z.array(interfaceHintSchema).default([]),
  })
  .strict()
export type UsbIdentity = z.infer<typeof usbIdentitySchema>

export const hardwareRevisionSchema = z
  .object({
    revision: z.string().min(1).max(40),
    note: z.string().max(200).optional(),
    firmwareRange: z
      .object({ min: z.string().max(40).optional(), max: z.string().max(40).optional() })
      .strict()
      .optional(),
    evidenceIds: z.array(z.string().min(1).max(64)).default([]),
  })
  .strict()

export const firmwareSupportSchema = z
  .object({
    /** 是否已获得固件版本证据；未知必须为 false。 */
    known: z.boolean(),
    range: z
      .object({ min: z.string().max(40).optional(), max: z.string().max(40).optional() })
      .strict()
      .optional(),
    note: z.string().max(300).optional(),
    evidenceIds: z.array(z.string().min(1).max(64)).default([]),
  })
  .strict()

export const modelRecordSchema = z
  .object({
    schemaVersion: z.literal(1),
    modelId: z.string().regex(/^[a-z0-9][a-z0-9._-]{2,63}$/),
    brandId: z.string().min(1).max(32),
    brand: z.string().min(1).max(40),
    displayName: z.string().min(1).max(80),
    kind: z.enum(['keyboard', 'mouse', 'other']),
    usb: usbIdentitySchema.optional(),
    connectionModes: z.array(z.string().min(1).max(80)).default([]),
    protocolFamily: z.string().min(1).max(64),
    hardwareRevisions: z.array(hardwareRevisionSchema).default([]),
    firmwareSupport: firmwareSupportSchema.optional(),
    capabilities: z.array(capabilityBindingSchema).default([]),
    functions: z.array(functionSupportSchema).default([]),
    officialProductUrl: httpsUrlSchema.optional(),
    officialHubId: z.string().max(64).optional(),
    /** 型号资料/证据来源；至少一条。 */
    sources: z.array(sourceRefSchema).min(1),
    /** 型号资料本身的来源可信等级（A–D；不代表设备已真机验证）。 */
    evidenceGrade: evidenceGradeSchema,
    /** 型号级验证等级；逐能力等级见 capabilities[].level（整体等级不自动推导能力状态）。 */
    verificationLevel: verificationLevelSchema,
    notes: z.array(z.string().max(400)).default([]),
    updatedAt: z.string().min(1).max(40),
  })
  .strict()
export type ModelRecord = z.infer<typeof modelRecordSchema>

export const protocolFamilyRecordSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,63}$/),
    name: z.string().min(1).max(60),
    description: z.string().min(1).max(400),
    /** 传输/协议类别：generic-hid 标准 HID；raw-hid 厂商自定义 Raw HID；vendor-hid 厂商协议；virtual 虚拟模拟协议。 */
    transport: z.enum(['generic-hid', 'raw-hid', 'vendor-hid', 'virtual']),
    reportSizeBytes: z.number().int().min(1).max(1024).optional(),
    reportId: z.number().int().min(0).max(255).optional(),
    usagePage: z.number().int().min(0).max(0xffff).optional(),
    usage: z.number().int().min(0).max(0xffff).optional(),
    supportedModels: z.array(z.string().min(1).max(64)).default([]),
    firmwareCompatibility: z.string().min(1).max(400),
    knownLimits: z.array(z.string().max(400)).default([]),
    evidenceGrade: evidenceGradeSchema,
    verificationLevel: verificationLevelSchema,
    sources: z.array(sourceRefSchema).min(1),
    updatedAt: z.string().min(1).max(40),
  })
  .strict()
export type ProtocolFamilyRecord = z.infer<typeof protocolFamilyRecordSchema>

export const catalogBundleSchema = z
  .object({
    schemaVersion: z.literal(1),
    catalogVersion: z.string().min(1).max(40),
    generatedAt: z.string().min(1).max(40),
    brands: z.array(brandRecordSchema).min(1),
    protocols: z.array(protocolFamilyRecordSchema).min(1),
    models: z.array(modelRecordSchema).min(1),
  })
  .strict()
export type CatalogBundle = z.infer<typeof catalogBundleSchema>

/* ---------------- 虚拟设备档案（仅开发/测试，不代表真实产品） ---------------- */

export const virtualProfileSchema = z
  .object({
    profileId: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,63}$/),
    modelId: z.string().regex(/^[a-z0-9][a-z0-9._-]{2,63}$/),
    displayName: z.string().min(1).max(80),
    kind: z.enum(['keyboard', 'mouse']),
    protocolFamily: z.string().min(1).max(64),
    description: z.string().max(300).optional(),
    capabilities: z.array(capabilityBindingSchema).min(1),
    functions: z.array(functionSupportSchema).default([]),
    /** 虚拟设备初始值（键必须为该档案 capabilities 中的 capability id；加载时校验）。 */
    initialValues: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
  })
  .strict()
export type VirtualProfile = z.infer<typeof virtualProfileSchema>

export const virtualProfilesSchema = z
  .object({
    schemaVersion: z.literal(1),
    profiles: z.array(virtualProfileSchema).min(1),
  })
  .strict()
export type VirtualProfiles = z.infer<typeof virtualProfilesSchema>

/* ---------------- 故障注入 ---------------- */

export const faultKindSchema = z.enum([
  'none',
  'write-rejected',
  'write-ignored',
  'read-timeout',
  'write-timeout',
  'device-busy',
  'invalid-data',
  'disconnect',
])
export type FaultKind = z.infer<typeof faultKindSchema>

export const faultConfigSchema = z
  .object({
    kind: faultKindSchema,
    capabilityId: capabilityIdSchema.optional(),
    /** 剩余生效次数；null = 持续生效直到清除/恢复。 */
    remaining: z.number().int().min(1).max(1000).nullable().default(1),
  })
  .strict()
export type FaultConfig = z.infer<typeof faultConfigSchema>

/* ---------------- 统一设备视图 / 读写结果 ---------------- */

export const deviceSourceSchema = z.enum(['real', 'virtual'])
export type DeviceSource = z.infer<typeof deviceSourceSchema>

export const virtualDeviceViewSchema = z
  .object({
    deviceKey: z.string().min(1),
    profileId: z.string().min(1),
    modelId: z.string().min(1),
    displayName: z.string().min(1),
    kind: z.enum(['keyboard', 'mouse']),
    protocolFamily: z.string().min(1),
    connected: z.boolean(),
    capabilities: z.array(capabilityBindingSchema),
    functions: z.array(functionSupportSchema).default([]),
    /** 当前值（标量能力为 number/boolean；mapping 为字符串）；用于 dev console 展示。 */
    values: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
    faults: z.array(faultConfigSchema).default([]),
    createdAt: z.string().min(1),
  })
  .strict()
export type VirtualDeviceView = z.infer<typeof virtualDeviceViewSchema>

export const adapterDeviceViewSchema = z
  .object({
    deviceKey: z.string().min(1),
    source: deviceSourceSchema,
    kind: z.enum(['keyboard', 'mouse']),
    brand: z.string().min(1),
    modelId: z.string().nullable(),
    displayName: z.string().min(1),
    protocolFamily: z.string().min(1),
    adapterId: z.string().min(1),
    connected: z.boolean(),
    verificationLevel: verificationLevelSchema,
    simulatedOnly: z.boolean(),
    capabilities: z.array(capabilityBindingSchema),
    functions: z.array(functionSupportSchema).default([]),
    fault: z.boolean().optional(),
  })
  .strict()
export type AdapterDeviceView = z.infer<typeof adapterDeviceViewSchema>

export const platformLogEntrySchema = z
  .object({
    at: z.string().min(1),
    deviceKey: z.string().min(1),
    source: deviceSourceSchema,
    operation: z.enum(['read', 'write', 'connect', 'disconnect', 'fault', 'model', 'reset']),
    capabilityId: capabilityIdSchema.optional(),
    ok: z.boolean(),
    errorCode: z.string().max(64).optional(),
    message: z.string().max(300),
    value: z.union([z.number(), z.boolean(), z.string()]).optional(),
  })
  .strict()
export type PlatformLogEntry = z.infer<typeof platformLogEntrySchema>

export const virtualLabStateSchema = z
  .object({
    profiles: z.array(virtualProfileSchema),
    devices: z.array(virtualDeviceViewSchema),
    logs: z.array(platformLogEntrySchema),
  })
  .strict()
export type VirtualLabState = z.infer<typeof virtualLabStateSchema>

export const adapterRegistryEntrySchema = z
  .object({
    adapterId: z.string().min(1),
    protocolFamily: z.string().min(1),
    modelIds: z.array(z.string()),
    virtualOnly: z.boolean(),
  })
  .strict()

export const adapterPlatformSnapshotSchema = z
  .object({
    catalog: z
      .object({
        catalogVersion: z.string(),
        brandCount: z.number().int().min(0),
        modelCount: z.number().int().min(0),
        protocolCount: z.number().int().min(0),
      })
      .strict(),
    adapters: z.array(adapterRegistryEntrySchema),
    devices: z.array(adapterDeviceViewSchema),
    virtual: virtualLabStateSchema,
    catalogUpdate: z.lazy(() => catalogUpdateStatusSchema).optional(),
  })
  .strict()
export type AdapterPlatformSnapshot = z.infer<typeof adapterPlatformSnapshotSchema>

export const adapterCapabilityReadInputSchema = z
  .object({ deviceKey: z.string().min(1), capabilityId: capabilityIdSchema })
  .strict()
export type AdapterCapabilityReadInput = z.infer<typeof adapterCapabilityReadInputSchema>

export const adapterCapabilityReadResultSchema = z
  .object({
    ok: z.boolean(),
    deviceKey: z.string(),
    capabilityId: capabilityIdSchema,
    value: z.union([z.number(), z.boolean(), z.string()]).optional(),
    kind: z.enum(['numeric', 'boolean', 'mapping']).optional(),
    source: deviceSourceSchema,
    simulated: z.boolean(),
    level: verificationLevelSchema.optional(),
    errorCode: z.string().max(64).optional(),
    message: z.string(),
    readAt: z.string(),
  })
  .strict()
export type AdapterCapabilityReadResult = z.infer<typeof adapterCapabilityReadResultSchema>

export const scalarValueSchema = z.union([z.number(), z.boolean()])

export const adapterCapabilityWriteInputSchema = z
  .object({ deviceKey: z.string().min(1), capabilityId: capabilityIdSchema, value: scalarValueSchema })
  .strict()
export type AdapterCapabilityWriteInput = z.infer<typeof adapterCapabilityWriteInputSchema>

export const adapterCapabilityWriteResultSchema = z
  .object({
    ok: z.boolean(),
    deviceKey: z.string(),
    capabilityId: capabilityIdSchema,
    status: z.enum(['verified', 'mismatch', 'rejected', 'error']),
    requestedValue: scalarValueSchema,
    beforeValue: scalarValueSchema.optional(),
    readbackValue: scalarValueSchema.optional(),
    restored: z.boolean().optional(),
    errorCode: z.string().max(64).optional(),
    message: z.string(),
    source: deviceSourceSchema,
    simulated: z.boolean(),
    level: verificationLevelSchema.optional(),
    at: z.string(),
  })
  .strict()
export type AdapterCapabilityWriteResult = z.infer<typeof adapterCapabilityWriteResultSchema>

/* ---------------- 虚拟设备控制动作（dev console） ---------------- */

export const virtualActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), profileId: z.string().min(1).max(64), displayName: z.string().min(1).max(60).optional() }).strict(),
  z.object({ action: z.literal('remove'), deviceKey: z.string().min(1) }).strict(),
  z.object({ action: z.literal('set-connected'), deviceKey: z.string().min(1), connected: z.boolean() }).strict(),
  z.object({ action: z.literal('switch-profile'), deviceKey: z.string().min(1), profileId: z.string().min(1).max(64) }).strict(),
  z.object({ action: z.literal('set-capability-enabled'), deviceKey: z.string().min(1), capabilityId: capabilityIdSchema, enabled: z.boolean() }).strict(),
  z
    .object({
      action: z.literal('set-capability-range'),
      deviceKey: z.string().min(1),
      capabilityId: capabilityIdSchema,
      min: z.number().optional(),
      max: z.number().optional(),
      step: z.number().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('set-fault'),
      deviceKey: z.string().min(1),
      kind: faultKindSchema,
      capabilityId: capabilityIdSchema.optional(),
      remaining: z.number().int().min(1).max(1000).nullable().optional(),
    })
    .strict(),
  z.object({ action: z.literal('clear-fault'), deviceKey: z.string().min(1) }).strict(),
  z.object({ action: z.literal('clear-logs') }).strict(),
  z.object({ action: z.literal('reset') }).strict(),
])
export type VirtualAction = z.infer<typeof virtualActionSchema>

/* ---------------- 目录安全更新（签名 + 回滚 + 审计） ---------------- */

export const catalogReleaseManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    catalogVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    publishedAt: z.string().min(1).max(40),
    notes: z.string().max(2000),
    minAppVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    bundle: z
      .object({
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        size: z.number().int().min(1).max(8 * 1024 * 1024),
      })
      .strict(),
    signature: z
      .object({
        algorithm: z.literal('ed25519'),
        keyId: z.string().min(1).max(40),
        /** base64 Ed25519 签名，签署对象为去掉 signature 字段后的规范化清单 JSON。 */
        value: z.string().min(1).max(256),
      })
      .strict(),
  })
  .strict()
export type CatalogReleaseManifest = z.infer<typeof catalogReleaseManifestSchema>

export const catalogUpdateStateSchema = z.enum([
  'not-configured',
  'up-to-date',
  'available',
  'incompatible',
  'invalid-signature',
  'invalid-bundle',
  'offline',
  'error',
])
export type CatalogUpdateState = z.infer<typeof catalogUpdateStateSchema>

export const catalogUpdateStatusSchema = z
  .object({
    state: catalogUpdateStateSchema,
    currentVersion: z.string(),
    availableVersion: z.string().nullable().optional(),
    notes: z.string().optional(),
    message: z.string(),
    checkedAt: z.string(),
    signature: z.enum(['valid', 'invalid', 'missing', 'not-checked']),
    auditLogPath: z.string().optional(),
  })
  .strict()
export type CatalogUpdateStatus = z.infer<typeof catalogUpdateStatusSchema>

export const catalogUpdateInputSchema = z
  .object({ action: z.enum(['status', 'check', 'apply', 'rollback']) })
  .strict()
export type CatalogUpdateInput = z.infer<typeof catalogUpdateInputSchema>

/* ---------------- 官方 Hub 研究工具（只读静态分析，不执行远程代码） ---------------- */

export const hubResearchTargetSchema = z
  .object({
    brand: z.string().min(1).max(40),
    modelName: z.string().min(1).max(80),
    productUrl: httpsUrlSchema.optional(),
    hubUrl: httpsUrlSchema,
    downloadUrls: z.array(httpsUrlSchema).max(8).default([]),
  })
  .strict()
export type HubResearchTarget = z.infer<typeof hubResearchTargetSchema>

export const hubResearchArtifactSchema = z
  .object({
    url: httpsUrlSchema,
    kind: z.enum(['html', 'script', 'stylesheet', 'wasm', 'image', 'json', 'other']),
    status: z.enum(['fetched', 'skipped', 'blocked', 'failed']),
    bytes: z.number().int().min(0).optional(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    note: z.string().max(300).optional(),
  })
  .strict()
export type HubResearchArtifact = z.infer<typeof hubResearchArtifactSchema>

export const researchFilterFindingSchema = z
  .object({
    vendorId: z.number().int().min(0).max(0xffff).nullable(),
    productId: z.number().int().min(0).max(0xffff).nullable(),
    usagePage: z.number().int().min(0).max(0xffff).nullable(),
    usage: z.number().int().min(0).max(0xffff).nullable(),
    source: z.string().min(1).max(200),
    grade: evidenceGradeSchema,
  })
  .strict()

export const researchParamFindingSchema = z
  .object({
    name: z.string().min(1).max(120),
    min: z.number().nullable(),
    max: z.number().nullable(),
    source: z.string().min(1).max(200),
    grade: evidenceGradeSchema,
  })
  .strict()

export const hubResearchReportSchema = z
  .object({
    schemaVersion: z.literal(1),
    engineVersion: z.string().min(1).max(40),
    generatedAt: z.string().min(1).max(40),
    target: hubResearchTargetSchema,
    artifacts: z.array(hubResearchArtifactSchema),
    findings: z
      .object({
        mechanisms: z.array(z.string().max(80)),
        webhidFilters: z.array(researchFilterFindingSchema),
        modelHints: z.array(z.string().max(120)),
        paramHints: z.array(researchParamFindingSchema),
        endpoints: z.array(z.string().max(200)),
        /** 其他 Web 设备 API 线索命中：Web Bluetooth / Web Serial / Web NFC 等非 HID/USB/WASM 的 navigator.* 设备 API 命中字符串（无命中为空数组）。 */
        webApiHits: z.array(z.string().max(120)),
        webusbMentions: z.boolean(),
        wasmRefs: z.array(z.string().max(200)),
        scriptCount: z.number().int().min(0),
        wasmCount: z.number().int().min(0),
      })
      .strict(),
    evidence: z
      .object({
        grade: evidenceGradeSchema,
        summary: z.string().min(1).max(1000),
        proven: z.array(z.string().max(400)),
        inferred: z.array(z.string().max(400)),
        unknowns: z.array(z.string().max(400)),
        nextSteps: z.array(z.string().max(400)),
      })
      .strict(),
    sources: z.array(sourceRefSchema),
  })
  .strict()
export type HubResearchReport = z.infer<typeof hubResearchReportSchema>
