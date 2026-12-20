/**
 * 资料库加载失败时的最小兜底（防止打包环境路径异常导致应用无法启动）。
 * 仅提供 Generic HID 两个参考型号；不冒充任何真实产品，等级 D/L0。
 * 正常路径应始终使用 resources/adapter-catalog 下的已校验数据。
 */
import {
  catalogBundleSchema,
  virtualProfilesSchema,
  type CatalogBundle,
  type VirtualProfiles,
} from '../../shared/adapter-platform'

export function fallbackCatalogBundle(now: string = new Date().toISOString()): CatalogBundle {
  const source = { id: 'fallback-catalog', grade: 'D' as const, method: 'E0' as const, title: '内置兜底资料（资源目录加载失败）' }
  const bundle: CatalogBundle = {
    schemaVersion: 1,
    catalogVersion: '0.0.0',
    generatedAt: now,
    brands: [{ id: 'generic-hid', name: 'Generic HID', note: '资料库加载失败时的内置兜底', sources: [source] }],
    protocols: [
      {
        id: 'generic.hid',
        name: 'Generic HID（USB HID 标准）',
        description: '标准 USB HID 键盘/鼠标：仅识别与只读展示，不开放任何配置写入。',
        transport: 'generic-hid',
        supportedModels: ['generic.hid-keyboard', 'generic.hid-mouse'],
        firmwareCompatibility: '任意标准 USB HID 键盘/鼠标',
        knownLimits: ['仅识别/只读；未识别设备回退到此适配器（0 能力）'],
        evidenceGrade: 'D',
        verificationLevel: 'L1',
        sources: [source],
        updatedAt: now,
      },
    ],
    models: [
      {
        schemaVersion: 1,
        modelId: 'generic.hid-keyboard',
        brandId: 'generic-hid',
        brand: 'Generic HID',
        displayName: '标准 HID 键盘（通用回退）',
        kind: 'keyboard',
        usb: { productIds: [], productNameIncludes: [], interfaces: [{ usagePage: 1, usage: 6, role: 'keyboard' }] },
        connectionModes: ['USB HID'],
        protocolFamily: 'generic.hid',
        hardwareRevisions: [],
        capabilities: [],
        functions: [{ id: 'device_info', level: 'L1', available: true }],
        sources: [source],
        evidenceGrade: 'D',
        verificationLevel: 'L1',
        notes: ['内置兜底型号'],
        updatedAt: now,
      },
      {
        schemaVersion: 1,
        modelId: 'generic.hid-mouse',
        brandId: 'generic-hid',
        brand: 'Generic HID',
        displayName: '标准 HID 鼠标（通用回退）',
        kind: 'mouse',
        usb: { productIds: [], productNameIncludes: [], interfaces: [{ usagePage: 1, usage: 2, role: 'mouse' }] },
        connectionModes: ['USB HID'],
        protocolFamily: 'generic.hid',
        hardwareRevisions: [],
        capabilities: [],
        functions: [{ id: 'device_info', level: 'L1', available: true }],
        sources: [source],
        evidenceGrade: 'D',
        verificationLevel: 'L1',
        notes: ['内置兜底型号'],
        updatedAt: now,
      },
    ],
  }
  return catalogBundleSchema.parse(bundle)
}

export function fallbackVirtualProfiles(): VirtualProfiles {
  return virtualProfilesSchema.parse({
    schemaVersion: 1,
    profiles: [
      {
        profileId: 'virtual.qmk-65',
        modelId: 'virtual.qmk-65',
        displayName: '虚拟机械键盘 · QMK 65%',
        kind: 'keyboard',
        protocolFamily: 'qmk.raw-hid',
        description: '兜底虚拟档案（资料库加载失败）',
        capabilities: [
          { id: 'keyboard.polling_rate', access: 'read-write', kind: 'numeric', unit: 'hz', options: [125, 250, 500, 1000], level: 'L2', read: true, write: true, simulatedOnly: true, unifiedScalar: true, evidenceIds: [] },
        ],
        functions: [],
        initialValues: { 'keyboard.polling_rate': 1000 },
      },
    ],
  })
}
