import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import {
  ADAPTER_CATALOG_DIR,
  CatalogValidationError,
  defaultCatalogDir,
  findModelById,
  findProtocolById,
  findVirtualProfile,
  findVirtualProfileByModel,
  loadAdapterCatalogFromDir,
  validateCatalogBundle,
  validateVirtualProfiles,
} from '../electron/main/adapter-platform/catalog'
import type {
  CatalogBundle,
  ModelRecord,
  ProtocolFamilyRecord,
  VirtualProfile,
  VirtualProfiles,
} from '../electron/shared/adapter-platform'

// 默认读取真实目录数据；KMHUB_TEST_CATALOG_DIR 仅用于隔离环境下的临时夹具验证。
const CATALOG_DIR = process.env.KMHUB_TEST_CATALOG_DIR ?? join(__dirname, '..', 'resources', 'adapter-catalog')
const { catalog, virtualProfiles } = loadAdapterCatalogFromDir(CATALOG_DIR)

function clone<T>(value: T): T {
  return structuredClone(value)
}

function modelOf(target: CatalogBundle, modelId: string): ModelRecord {
  const model = target.models.find((item) => item.modelId === modelId)
  if (model === undefined) throw new Error(`测试夹具缺少型号 ${modelId}`)
  return model
}

function protocolOf(target: CatalogBundle, protocolId: string): ProtocolFamilyRecord {
  const protocol = target.protocols.find((item) => item.id === protocolId)
  if (protocol === undefined) throw new Error(`测试夹具缺少协议族 ${protocolId}`)
  return protocol
}

function capabilityOf(model: ModelRecord, capabilityId: string): ModelRecord['capabilities'][number] {
  const capability = model.capabilities.find((item) => item.id === capabilityId)
  if (capability === undefined) throw new Error(`测试夹具缺少能力 ${capabilityId}`)
  return capability
}

function profileOf(target: VirtualProfiles, profileId: string): VirtualProfile {
  const profile = target.profiles.find((item) => item.profileId === profileId)
  if (profile === undefined) throw new Error(`测试夹具缺少虚拟档案 ${profileId}`)
  return profile
}

function captureCatalogError(run: () => unknown): CatalogValidationError {
  try {
    run()
  } catch (error) {
    if (error instanceof CatalogValidationError) return error
    throw error
  }
  throw new Error('预期抛出 CatalogValidationError，但调用未抛错')
}

function catalogIssues(mutate: (target: CatalogBundle) => void): string {
  const bad = clone(catalog)
  mutate(bad)
  return captureCatalogError(() => validateCatalogBundle(bad)).issues.join(' | ')
}

function profileIssues(mutate: (target: VirtualProfiles) => void): string {
  const bad = clone(virtualProfiles)
  mutate(bad)
  return captureCatalogError(() => validateVirtualProfiles(bad, catalog)).issues.join(' | ')
}

describe('适配器目录加载与严格校验', () => {
  it('加载真实目录数据：brands 4 / models 7 / protocols 6 / virtual profiles 5', () => {
    expect(catalog.catalogVersion).toBe('1.0.0')
    expect(catalog.brands).toHaveLength(4)
    expect(catalog.models).toHaveLength(7)
    expect(catalog.protocols).toHaveLength(6)
    expect(virtualProfiles.profiles).toHaveLength(5)
    expect(catalog.brands.map((brand) => brand.id)).toEqual(['atk', 'qmk', 'via', 'generic-hid'])
    expect(catalog.models.map((model) => model.modelId)).toEqual([
      'atk.aero-rs7-rgb',
      'atk.mouse-liekong-z1',
      'atk.horizon',
      'qmk.generic-keyboard',
      'via.generic-keyboard',
      'generic.hid-keyboard',
      'generic.hid-mouse',
    ])
    expect(catalog.protocols.map((protocol) => protocol.id)).toEqual([
      'atk.rs7-hid',
      'atk.compx-hid',
      'qmk.raw-hid',
      'via.raw-hid',
      'generic.hid',
      'virtual.hid',
    ])
    expect(virtualProfiles.profiles.map((profile) => profile.profileId)).toEqual([
      'virtual.qmk-65',
      'virtual.via-65',
      'virtual.magnetic-75',
      'virtual.keyboard-wireless',
      'virtual.mouse-gaming',
    ])
    // 已加载的结果再次校验应保持通过（校验器幂等）
    expect(validateCatalogBundle(catalog)).toEqual(catalog)
    expect(validateVirtualProfiles(virtualProfiles, catalog)).toEqual(virtualProfiles)
  })

  it('常量与路径辅助：ADAPTER_CATALOG_DIR / defaultCatalogDir', () => {
    expect(ADAPTER_CATALOG_DIR).toBe('resources/adapter-catalog')
    expect(defaultCatalogDir('E:/KMHub')).toBe(join('E:/KMHub', 'resources', 'adapter-catalog'))
    expect(defaultCatalogDir('E:/KMHub').endsWith(join('resources', 'adapter-catalog'))).toBe(true)
  })

  it('查询辅助：findModelById / findProtocolById / findVirtualProfile / findVirtualProfileByModel', () => {
    const rs7 = findModelById(catalog, 'atk.aero-rs7-rgb')
    expect(rs7?.displayName).toBe('ATK RS7 RGB')
    expect(rs7?.usb?.vendorId).toBe(0x373b)
    expect(findModelById(catalog, 'no.such-model')).toBeUndefined()
    expect(findModelById(catalog, null)).toBeUndefined()
    expect(findModelById(catalog, '')).toBeUndefined()

    expect(findProtocolById(catalog, 'qmk.raw-hid')?.transport).toBe('raw-hid')
    expect(findProtocolById(catalog, 'qmk.raw-hid')?.supportedModels).toContain('virtual.qmk-65')
    expect(findProtocolById(catalog, 'no.such-protocol')).toBeUndefined()
    expect(findProtocolById(catalog, null)).toBeUndefined()

    expect(findVirtualProfile(virtualProfiles, 'virtual.magnetic-75')?.kind).toBe('keyboard')
    expect(findVirtualProfile(virtualProfiles, 'virtual.nope')).toBeUndefined()
    expect(findVirtualProfileByModel(virtualProfiles, 'virtual.mouse-gaming')?.profileId).toBe('virtual.mouse-gaming')
    expect(findVirtualProfileByModel(virtualProfiles, 'no.such-model')).toBeUndefined()
    expect(findVirtualProfileByModel(virtualProfiles, null)).toBeUndefined()
  })

  it('加载失败：目录不存在时抛出带路径的明确错误', () => {
    const missingDir = join(CATALOG_DIR, 'definitely-not-exists')
    expect(() => loadAdapterCatalogFromDir(missingDir)).toThrow(/无法读取适配器目录文件/)
    expect(() => loadAdapterCatalogFromDir(missingDir)).toThrow(/catalog\.json/)
  })

  it('拒绝未知字段（schema strict）', () => {
    const issues = catalogIssues((target) => {
      ;(target as unknown as Record<string, unknown>).extraField = true
    })
    expect(issues).toMatch(/Unrecognized key/)
    expect(issues).toContain('extraField')
    // 嵌套未知字段同样被拒绝
    const nestedIssues = catalogIssues((target) => {
      ;(modelOf(target, 'atk.aero-rs7-rgb') as unknown as Record<string, unknown>).unknownFlag = 1
    })
    expect(nestedIssues).toMatch(/Unrecognized key/)
    expect(nestedIssues).toContain('unknownFlag')
  })

  it('拒绝缺少 sources 的型号', () => {
    const issues = catalogIssues((target) => {
      delete (modelOf(target, 'atk.aero-rs7-rgb') as unknown as Record<string, unknown>).sources
    })
    expect(issues).toContain('models.0.sources')
  })

  it('拒绝 brandId 不存在于 brands', () => {
    const issues = catalogIssues((target) => {
      modelOf(target, 'atk.aero-rs7-rgb').brandId = 'atk-unknown'
    })
    expect(issues).toContain('brandId atk-unknown 不存在于 brands')
  })

  it('拒绝 protocolFamily 不存在于 protocols', () => {
    const issues = catalogIssues((target) => {
      modelOf(target, 'atk.aero-rs7-rgb').protocolFamily = 'no.such-protocol'
    })
    expect(issues).toContain('protocolFamily no.such-protocol 不存在于 protocols')
  })

  it('拒绝 protocol.supportedModels 未包含型号', () => {
    const issues = catalogIssues((target) => {
      protocolOf(target, 'atk.rs7-hid').supportedModels = []
    })
    expect(issues).toContain('协议族 atk.rs7-hid 的 supportedModels 未包含该型号')
  })

  it('拒绝重复的协议族 id 与型号 id', () => {
    const issues = catalogIssues((target) => {
      target.protocols.push(clone(protocolOf(target, 'qmk.raw-hid')))
      target.models.push(clone(modelOf(target, 'generic.hid-keyboard')))
    })
    expect(issues).toContain('协议族 id 重复：qmk.raw-hid')
    expect(issues).toContain('型号 id 重复：generic.hid-keyboard')
  })

  it('拒绝型号内重复的 capability id', () => {
    const issues = catalogIssues((target) => {
      const model = modelOf(target, 'atk.aero-rs7-rgb')
      model.capabilities.push(clone(capabilityOf(model, 'keyboard.polling_rate')))
    })
    expect(issues).toContain('capability id 重复：keyboard.polling_rate')
  })

  it('拒绝 capability 的 min > max、step <= 0 与 options 非数字', () => {
    const minMaxIssues = catalogIssues((target) => {
      const capability = capabilityOf(modelOf(target, 'atk.aero-rs7-rgb'), 'keyboard.actuation')
      capability.min = 5
      capability.max = 1
    })
    expect(minMaxIssues).toContain('min(5) 不能大于 max(1)')

    const stepIssues = catalogIssues((target) => {
      const capability = capabilityOf(modelOf(target, 'atk.aero-rs7-rgb'), 'keyboard.actuation')
      capability.step = 0
    })
    expect(stepIssues).toContain('step 必须大于 0')

    const optionsIssues = catalogIssues((target) => {
      const capability = capabilityOf(modelOf(target, 'atk.aero-rs7-rgb'), 'keyboard.polling_rate')
      capability.options = [1000, '2000'] as unknown as number[]
    })
    expect(optionsIssues).toMatch(/options 非空时必须全部为有效数字|Invalid input/)
  })

  it('拒绝 capability evidenceIds 悬空', () => {
    const issues = catalogIssues((target) => {
      capabilityOf(modelOf(target, 'atk.aero-rs7-rgb'), 'keyboard.polling_rate').evidenceIds = ['rs7-missing']
    })
    expect(issues).toContain('evidenceIds 引用了不存在的来源 rs7-missing')
  })

  it('拒绝 hardwareRevisions / firmwareSupport 的 evidenceIds 悬空', () => {
    const issues = catalogIssues((target) => {
      const model = modelOf(target, 'atk.aero-rs7-rgb')
      model.hardwareRevisions.push({ revision: 'rev-A', evidenceIds: ['hw-missing'] })
      model.firmwareSupport = {
        known: false,
        evidenceIds: ['fw-missing'],
      }
    })
    expect(issues).toContain('hardwareRevisions[0](rev-A) 的 evidenceIds 引用了不存在的来源 hw-missing')
    expect(issues).toContain('firmwareSupport 的 evidenceIds 引用了不存在的来源 fw-missing')
  })

  it('拒绝 functions[].capabilityId 指向不存在的 capability', () => {
    const issues = catalogIssues((target) => {
      modelOf(target, 'atk.aero-rs7-rgb').functions.push({
        id: 'dpi',
        capabilityId: 'mouse.dpi',
        level: 'L0',
        available: false,
      })
    })
    expect(issues).toContain('(dpi) 引用了不存在的 capabilityId mouse.dpi')
  })

  it('unifiedScalar 标记：RS7 仅 keyboard.polling_rate 为统一标量能力', () => {
    const rs7 = modelOf(clone(catalog), 'atk.aero-rs7-rgb')
    const unifiedScalarIds = rs7.capabilities
      .filter(
        (capability) =>
          capability.unifiedScalar !== false &&
          capability.kind !== 'mapping' &&
          capability.read &&
          capability.write,
      )
      .map((capability) => capability.id)
    expect(unifiedScalarIds).toEqual(['keyboard.polling_rate'])
    // 矩阵/磁轴/RT/deadband 显式标注 unifiedScalar: false（仍由专用功能页承载）
    for (const id of ['keyboard.keymap', 'keyboard.actuation', 'keyboard.rapid_trigger', 'keyboard.deadband']) {
      expect(capabilityOf(rs7, id).unifiedScalar).toBe(false)
    }
    // polling_rate 未显式标记 false，且读写均开放
    expect(capabilityOf(rs7, 'keyboard.polling_rate').unifiedScalar).not.toBe(false)
    expect(capabilityOf(rs7, 'keyboard.polling_rate').write).toBe(true)
  })
})

describe('虚拟档案校验（仅测试档案）', () => {
  it('拒绝重复的 profileId / modelId', () => {
    const issues = profileIssues((target) => {
      target.profiles.push(clone(profileOf(target, 'virtual.qmk-65')))
    })
    expect(issues).toContain('虚拟档案 id 重复：virtual.qmk-65')
    expect(issues).toContain('虚拟型号 id 重复：virtual.qmk-65')
  })

  it('拒绝 virtual modelId 不以 virtual. 开头', () => {
    const issues = profileIssues((target) => {
      profileOf(target, 'virtual.magnetic-75').modelId = 'atk.aero-rs7-rgb'
    })
    expect(issues).toContain('modelId 必须以 "virtual." 开头（仅测试档案）')
  })

  it('拒绝 profile.protocolFamily 不存在', () => {
    const issues = profileIssues((target) => {
      profileOf(target, 'virtual.magnetic-75').protocolFamily = 'no.such-protocol'
    })
    expect(issues).toContain('protocolFamily no.such-protocol 不存在于 protocols')
  })

  it('拒绝 protocol.supportedModels 漏掉虚拟型号', () => {
    // 合法数据不报错；再直接改 catalog 的协议族 supportedModels 验证交叉引用
    expect(() => validateVirtualProfiles(virtualProfiles, catalog)).not.toThrow()
    const badCatalog = clone(catalog)
    protocolOf(badCatalog, 'virtual.hid').supportedModels = protocolOf(badCatalog, 'virtual.hid').supportedModels.filter(
      (modelId) => modelId !== 'virtual.magnetic-75',
    )
    const error = captureCatalogError(() => validateVirtualProfiles(virtualProfiles, badCatalog))
    expect(error.issues.join(' | ')).toContain(
      '协议族 virtual.hid 的 supportedModels 未包含虚拟型号 virtual.magnetic-75',
    )
  })

  it('拒绝虚拟档案内重复的 capability id 与空 capabilities', () => {
    const duplicateIssues = profileIssues((target) => {
      const profile = profileOf(target, 'virtual.magnetic-75')
      const first = profile.capabilities[0]
      if (first === undefined) throw new Error('夹具缺少 capability')
      profile.capabilities.push(clone(first))
    })
    expect(duplicateIssues).toContain('capability id 重复：keyboard.actuation')

    const emptyIssues = profileIssues((target) => {
      profileOf(target, 'virtual.magnetic-75').capabilities = []
    })
    expect(emptyIssues).toContain('profiles.2.capabilities')
  })

  it('拒绝 functions[].capabilityId 指向虚拟档案中不存在的 capability', () => {
    const issues = profileIssues((target) => {
      profileOf(target, 'virtual.via-65').functions.push({
        id: 'macro',
        capabilityId: 'mouse.dpi',
        level: 'L2',
        available: false,
      })
    })
    expect(issues).toContain('(macro) 引用了不存在的 capabilityId mouse.dpi')
  })

  it('拒绝 initialValues 键不在 capabilities 中', () => {
    const issues = profileIssues((target) => {
      profileOf(target, 'virtual.via-65').initialValues['mouse.dpi'] = 1600
    })
    expect(issues).toContain('initialValues 键 mouse.dpi 不在 capabilities 中')
  })

  it('拒绝 initialValues 值类型与 kind 不符（numeric/boolean/mapping）', () => {
    const numericIssues = profileIssues((target) => {
      profileOf(target, 'virtual.magnetic-75').initialValues['keyboard.actuation'] = 'fast'
    })
    expect(numericIssues).toContain('initialValues.keyboard.actuation 必须为有效 number（numeric 能力）')

    const booleanIssues = profileIssues((target) => {
      profileOf(target, 'virtual.magnetic-75').initialValues['keyboard.rapid_trigger'] = 1
    })
    expect(booleanIssues).toContain('initialValues.keyboard.rapid_trigger 必须为 boolean（boolean 能力）')

    const mappingIssues = profileIssues((target) => {
      profileOf(target, 'virtual.via-65').initialValues['keyboard.keymap'] = 42
    })
    expect(mappingIssues).toContain('initialValues.keyboard.keymap 必须为 string（mapping 能力）')
  })
})
