/**
 * 跨品牌适配器平台：目录数据（catalog + virtual profiles）加载与严格校验。
 *
 * 数据与可执行代码分离：本模块只读取 resources/adapter-catalog 下的 JSON 数据文件，
 * 做 schema 校验 + 交叉引用校验，不做任何网络/HID 访问，也不依赖 Electron。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  catalogBundleSchema,
  virtualProfilesSchema,
  type CapabilityBinding,
  type CatalogBundle,
  type ModelRecord,
  type ProtocolFamilyRecord,
  type VirtualProfile,
  type VirtualProfiles,
} from '../../shared/adapter-platform'

/** 相对应用根目录的适配器目录数据位置（resources/adapter-catalog）。 */
export const ADAPTER_CATALOG_DIR = 'resources/adapter-catalog'

/** 目录数据校验失败：issues 为逐条可读问题（schema 问题 + 交叉引用问题）。 */
export class CatalogValidationError extends Error {
  readonly issues: readonly string[]

  constructor(issues: string[]) {
    super(`适配器目录校验失败：${issues.join('；')}`)
    this.name = 'CatalogValidationError'
    this.issues = issues
  }
}

function formatIssues(
  prefix: string,
  issues: ReadonlyArray<{ readonly path: readonly PropertyKey[]; readonly message: string }>,
): string[] {
  return issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map((segment) => String(segment)).join('.') : '(root)'
    return `${prefix}.${path}: ${issue.message}`
  })
}

function validateCapabilityConstraints(issues: string[], scope: string, capability: CapabilityBinding): void {
  if (capability.min !== undefined && capability.max !== undefined && capability.min > capability.max) {
    issues.push(`${scope}: min(${capability.min}) 不能大于 max(${capability.max})`)
  }
  for (const [field, value] of [
    ['min', capability.min],
    ['max', capability.max],
    ['step', capability.step],
  ] as const) {
    if (value !== undefined && !Number.isFinite(value)) {
      issues.push(`${scope}: ${field} 必须为有限数值，实际 ${String(value)}`)
    }
  }
  if (capability.step !== undefined && !(capability.step > 0)) {
    issues.push(`${scope}: step 必须大于 0，实际 ${capability.step}`)
  }
  if (capability.options !== undefined) {
    for (const option of capability.options) {
      if (!Number.isFinite(option)) {
        issues.push(`${scope}: options 非空时必须全部为有效数字，发现 ${String(option)}`)
      }
    }
  }
}

function validateEvidenceRefs(
  issues: string[],
  modelId: string,
  scope: string,
  evidenceIds: readonly string[],
  sourceIds: ReadonlySet<string>,
): void {
  for (const evidenceId of evidenceIds) {
    if (!sourceIds.has(evidenceId)) {
      issues.push(`型号 ${modelId}: ${scope} 的 evidenceIds 引用了不存在的来源 ${evidenceId}`)
    }
  }
}

/**
 * 严格校验目录数据（schema + 交叉引用）。
 * 校验失败抛 CatalogValidationError（附带逐条 issues），成功返回解析后的 CatalogBundle。
 */
export function validateCatalogBundle(data: unknown): CatalogBundle {
  const parsed = catalogBundleSchema.safeParse(data)
  if (!parsed.success) {
    throw new CatalogValidationError(formatIssues('catalog', parsed.error.issues))
  }
  const catalog = parsed.data
  const issues: string[] = []

  /* 品牌 id 唯一 */
  const brandIds = new Set<string>()
  catalog.brands.forEach((brand, index) => {
    if (brandIds.has(brand.id)) {
      issues.push(`brands[${index}].id: 品牌 id 重复：${brand.id}`)
    }
    brandIds.add(brand.id)
  })

  /* 协议族 id 唯一 */
  const protocolById = new Map<string, ProtocolFamilyRecord>()
  catalog.protocols.forEach((protocol, index) => {
    if (protocolById.has(protocol.id)) {
      issues.push(`protocols[${index}].id: 协议族 id 重复：${protocol.id}`)
    } else {
      protocolById.set(protocol.id, protocol)
    }
  })

  /* 型号 id 唯一 + 型号级交叉引用 */
  const modelIds = new Set<string>()
  catalog.models.forEach((model, index) => {
    if (modelIds.has(model.modelId)) {
      issues.push(`models[${index}].modelId: 型号 id 重复：${model.modelId}`)
    }
    modelIds.add(model.modelId)

    if (!brandIds.has(model.brandId)) {
      issues.push(`型号 ${model.modelId}: brandId ${model.brandId} 不存在于 brands`)
    }

    const protocol = protocolById.get(model.protocolFamily)
    if (protocol === undefined) {
      issues.push(`型号 ${model.modelId}: protocolFamily ${model.protocolFamily} 不存在于 protocols`)
    } else if (!protocol.supportedModels.includes(model.modelId)) {
      issues.push(`型号 ${model.modelId}: 协议族 ${model.protocolFamily} 的 supportedModels 未包含该型号`)
    }

    const sourceIds = new Set(model.sources.map((source) => source.id))

    const capabilityIds = new Set<string>()
    model.capabilities.forEach((capability, capabilityIndex) => {
      if (capabilityIds.has(capability.id)) {
        issues.push(`型号 ${model.modelId}: capability id 重复：${capability.id}`)
      }
      capabilityIds.add(capability.id)
      const scope = `型号 ${model.modelId} 的 capabilities[${capabilityIndex}](${capability.id})`
      validateCapabilityConstraints(issues, scope, capability)
      validateEvidenceRefs(issues, model.modelId, `capabilities[${capabilityIndex}](${capability.id})`, capability.evidenceIds, sourceIds)
    })

    model.hardwareRevisions.forEach((revision, revisionIndex) => {
      validateEvidenceRefs(
        issues,
        model.modelId,
        `hardwareRevisions[${revisionIndex}](${revision.revision})`,
        revision.evidenceIds,
        sourceIds,
      )
    })

    if (model.firmwareSupport !== undefined) {
      validateEvidenceRefs(issues, model.modelId, 'firmwareSupport', model.firmwareSupport.evidenceIds, sourceIds)
    }

    model.functions.forEach((fn, functionIndex) => {
      if (fn.capabilityId !== undefined && !capabilityIds.has(fn.capabilityId)) {
        issues.push(`型号 ${model.modelId}: functions[${functionIndex}](${fn.id}) 引用了不存在的 capabilityId ${fn.capabilityId}`)
      }
    })
  })

  if (issues.length > 0) {
    throw new CatalogValidationError(issues)
  }
  return catalog
}

/**
 * 严格校验虚拟测试档案（schema + 与 catalog 的交叉引用）。
 * 虚拟档案不对应真实产品：modelId 必须以 'virtual.' 开头，且其协议族 supportedModels 必须登记该虚拟型号。
 */
export function validateVirtualProfiles(data: unknown, catalog: CatalogBundle): VirtualProfiles {
  const parsed = virtualProfilesSchema.safeParse(data)
  if (!parsed.success) {
    throw new CatalogValidationError(formatIssues('virtual-profiles', parsed.error.issues))
  }
  const profiles = parsed.data
  const issues: string[] = []
  const protocolById = new Map(catalog.protocols.map((protocol) => [protocol.id, protocol]))
  const seenProfileIds = new Set<string>()
  const seenModelIds = new Set<string>()

  profiles.profiles.forEach((profile, index) => {
    const scope = `虚拟档案 ${profile.profileId}`
    if (seenProfileIds.has(profile.profileId)) {
      issues.push(`profiles[${index}].profileId: 虚拟档案 id 重复：${profile.profileId}`)
    }
    seenProfileIds.add(profile.profileId)
    if (seenModelIds.has(profile.modelId)) {
      issues.push(`profiles[${index}].modelId: 虚拟型号 id 重复：${profile.modelId}`)
    }
    seenModelIds.add(profile.modelId)

    if (!profile.modelId.startsWith('virtual.')) {
      issues.push(`${scope}: modelId 必须以 "virtual." 开头（仅测试档案），实际 ${profile.modelId}`)
    }

    const protocol = protocolById.get(profile.protocolFamily)
    if (protocol === undefined) {
      issues.push(`${scope}: protocolFamily ${profile.protocolFamily} 不存在于 protocols`)
    } else if (!protocol.supportedModels.includes(profile.modelId)) {
      issues.push(`${scope}: 协议族 ${profile.protocolFamily} 的 supportedModels 未包含虚拟型号 ${profile.modelId}`)
    }

    const capabilityKinds = new Map<string, CapabilityBinding['kind']>()
    profile.capabilities.forEach((capability, capabilityIndex) => {
      if (capabilityKinds.has(capability.id)) {
        issues.push(`${scope}: capability id 重复：${capability.id}`)
      }
      capabilityKinds.set(capability.id, capability.kind)
      validateCapabilityConstraints(issues, `${scope} 的 capabilities[${capabilityIndex}](${capability.id})`, capability)
    })
    if (profile.capabilities.length === 0) {
      issues.push(`${scope}: capabilities 至少需要 1 项`)
    }

    profile.functions.forEach((fn, functionIndex) => {
      if (fn.capabilityId !== undefined && !capabilityKinds.has(fn.capabilityId)) {
        issues.push(`${scope}: functions[${functionIndex}](${fn.id}) 引用了不存在的 capabilityId ${fn.capabilityId}`)
      }
    })

    for (const [capabilityId, value] of Object.entries(profile.initialValues)) {
      const kind = capabilityKinds.get(capabilityId)
      if (kind === undefined) {
        issues.push(`${scope}: initialValues 键 ${capabilityId} 不在 capabilities 中`)
        continue
      }
      if (kind === 'numeric') {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          issues.push(`${scope}: initialValues.${capabilityId} 必须为有效 number（numeric 能力），实际 ${typeof value}`)
        }
      } else if (kind === 'boolean') {
        if (typeof value !== 'boolean') {
          issues.push(`${scope}: initialValues.${capabilityId} 必须为 boolean（boolean 能力），实际 ${typeof value}`)
        }
      } else if (typeof value !== 'string') {
        issues.push(`${scope}: initialValues.${capabilityId} 必须为 string（mapping 能力），实际 ${typeof value}`)
      }
    }
  })

  if (issues.length > 0) {
    throw new CatalogValidationError(issues)
  }
  return profiles
}

function readJsonFile(path: string): unknown {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`无法读取适配器目录文件 ${path}：${reason}`, { cause: error })
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, '')) as unknown
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`适配器目录文件不是合法 JSON：${path}（${reason}）`, { cause: error })
  }
}

/**
 * 从指定目录读取并校验 catalog.json + virtual-profiles.json。
 * 读文件失败 / JSON 非法 / 校验失败都会抛出带明确路径与原因的 Error。
 */
export function loadAdapterCatalogFromDir(dir: string): { catalog: CatalogBundle; virtualProfiles: VirtualProfiles } {
  const catalogPath = join(dir, 'catalog.json')
  const virtualProfilesPath = join(dir, 'virtual-profiles.json')
  const catalog = validateCatalogBundle(readJsonFile(catalogPath))
  const virtualProfiles = validateVirtualProfiles(readJsonFile(virtualProfilesPath), catalog)
  return { catalog, virtualProfiles }
}

/** 按 modelId 查找目录型号；未找到返回 undefined。 */
export function findModelById(catalog: CatalogBundle, modelId: string | null | undefined): ModelRecord | undefined {
  if (modelId === null || modelId === undefined || modelId === '') return undefined
  return catalog.models.find((model) => model.modelId === modelId)
}

/** 按协议族 id 查找协议记录；未找到返回 undefined。 */
export function findProtocolById(
  catalog: CatalogBundle,
  protocolId: string | null | undefined,
): ProtocolFamilyRecord | undefined {
  if (protocolId === null || protocolId === undefined || protocolId === '') return undefined
  return catalog.protocols.find((protocol) => protocol.id === protocolId)
}

/** 按 profileId 查找虚拟档案；未找到返回 undefined。 */
export function findVirtualProfile(profiles: VirtualProfiles, profileId: string | null | undefined): VirtualProfile | undefined {
  if (profileId === null || profileId === undefined || profileId === '') return undefined
  return profiles.profiles.find((profile) => profile.profileId === profileId)
}

/** 按虚拟 modelId 查找虚拟档案；未找到返回 undefined。 */
export function findVirtualProfileByModel(profiles: VirtualProfiles, modelId: string | null | undefined): VirtualProfile | undefined {
  if (modelId === null || modelId === undefined || modelId === '') return undefined
  return profiles.profiles.find((profile) => profile.modelId === modelId)
}

/** 预置适配器目录相对应用根目录的绝对路径（join(appPath, 'resources', 'adapter-catalog')）。 */
export function defaultCatalogDir(appPath: string): string {
  return join(appPath, 'resources', 'adapter-catalog')
}
