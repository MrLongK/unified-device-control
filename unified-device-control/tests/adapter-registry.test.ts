import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { loadAdapterCatalogFromDir } from '../electron/main/adapter-platform/catalog'
import {
  AtkCompxAdapter,
  AtkRs7Adapter,
  GenericHidAdapter,
  QmkAdapter,
  ViaAdapter,
  VirtualAdapter,
  createDefaultAdapters,
  detectHidKind,
} from '../electron/main/adapter-platform/adapters'
import { AdapterRegistry } from '../electron/main/adapter-platform/registry'
import { AdapterRuntimeError } from '../electron/main/adapter-platform/types'
import type {
  AdapterContext,
  AdapterMatchInput,
  AdapterMatchResult,
  DeviceAdapter,
  VirtualIo,
} from '../electron/main/adapter-platform/types'
import {
  adapterRegistryEntrySchema,
  type ModelRecord,
  type VirtualProfile,
} from '../electron/shared/adapter-platform'
import type { CapabilityId } from '../electron/shared/contracts'

// 默认读取真实目录数据；KMHUB_TEST_CATALOG_DIR 仅用于隔离环境下的临时夹具验证。
const CATALOG_DIR = process.env.KMHUB_TEST_CATALOG_DIR ?? join(__dirname, '..', 'resources', 'adapter-catalog')
const { catalog, virtualProfiles } = loadAdapterCatalogFromDir(CATALOG_DIR)
const registry = new AdapterRegistry(createDefaultAdapters())

function modelOf(modelId: string): ModelRecord {
  const model = catalog.models.find((item) => item.modelId === modelId)
  if (model === undefined) throw new Error(`测试夹具缺少型号 ${modelId}`)
  return model
}

function profileOf(profileId: string): VirtualProfile {
  const profile = virtualProfiles.profiles.find((item) => item.profileId === profileId)
  if (profile === undefined) throw new Error(`测试夹具缺少虚拟档案 ${profileId}`)
  return profile
}

function realInput(overrides: Partial<AdapterMatchInput> = {}): AdapterMatchInput {
  return {
    deviceKey: 'real-1',
    source: 'real',
    modelId: null,
    protocolFamily: null,
    kind: 'keyboard',
    ...overrides,
  }
}

function virtualInput(profile: VirtualProfile, overrides: Partial<AdapterMatchInput> = {}): AdapterMatchInput {
  return {
    deviceKey: 'virtual-1',
    source: 'virtual',
    modelId: profile.modelId,
    protocolFamily: profile.protocolFamily,
    kind: profile.kind,
    virtualProfile: profile,
    ...overrides,
  }
}

function realContext(
  protocolFamily: string,
  modelId: string | null,
  overrides: Partial<AdapterContext> = {},
): AdapterContext {
  const model = modelId === null ? null : modelOf(modelId)
  return {
    deviceKey: 'real-1',
    source: 'real',
    modelId,
    protocolFamily: model?.protocolFamily ?? protocolFamily,
    catalogModel: model,
    virtualProfile: null,
    connected: true,
    ...overrides,
  }
}

function virtualContext(profile: VirtualProfile, overrides: Partial<AdapterContext> = {}): AdapterContext {
  return {
    deviceKey: 'virtual-1',
    source: 'virtual',
    modelId: profile.modelId,
    protocolFamily: profile.protocolFamily,
    catalogModel: null,
    virtualProfile: profile,
    connected: true,
    ...overrides,
  }
}

interface IoCall {
  op: 'read' | 'write'
  deviceKey: string
  capabilityId: CapabilityId
  value?: number | boolean
}

function makeVirtualIo(initial: Record<string, number | boolean | string> = {}): {
  io: VirtualIo
  calls: IoCall[]
} {
  const values = new Map<string, number | boolean | string>(Object.entries(initial))
  const calls: IoCall[] = []
  const io: VirtualIo = {
    read(deviceKey, capabilityId) {
      calls.push({ op: 'read', deviceKey, capabilityId })
      const value = values.get(capabilityId)
      if (value === undefined) return Promise.reject(new Error(`虚拟 IO 缺少能力值 ${capabilityId}`))
      return Promise.resolve(value)
    },
    write(deviceKey, capabilityId, value) {
      calls.push({ op: 'write', deviceKey, capabilityId, value })
      values.set(capabilityId, value)
      return Promise.resolve()
    },
  }
  return { io, calls }
}

async function rejectionOf(run: () => Promise<unknown>): Promise<AdapterRuntimeError> {
  try {
    await run()
  } catch (error) {
    if (error instanceof AdapterRuntimeError) return error
    throw error
  }
  throw new Error('预期抛出 AdapterRuntimeError，但调用成功')
}

function stubAdapter(adapterId: string, result: AdapterMatchResult): DeviceAdapter {
  return {
    adapterId,
    protocolFamily: `proto.${adapterId}`,
    virtualOnly: false,
    modelIds: [],
    match: () => result,
    capabilities: () => [],
    functions: () => [],
    read: () => Promise.reject(new Error('stub adapter')),
    write: () => Promise.reject(new Error('stub adapter')),
  }
}

describe('AdapterRegistry：默认适配器列表与设备解析', () => {
  it('createDefaultAdapters / list()：6 个适配器、顺序稳定、字段形状符合契约且 modelIds 为副本', () => {
    const expectedIds = [
      'atk.rs7-rgb.keyboard',
      'atk.compx.mouse-8k-dongle',
      'generic.hid',
      'qmk.raw-hid',
      'via.raw-hid',
      'virtual.hid',
    ]
    expect(createDefaultAdapters().map((adapter) => adapter.adapterId)).toEqual(expectedIds)
    const entries = registry.list()
    expect(entries.map((entry) => entry.adapterId)).toEqual(expectedIds)
    for (const entry of entries) {
      expect(adapterRegistryEntrySchema.safeParse(entry).success).toBe(true)
      expect(Object.keys(entry).sort()).toEqual(['adapterId', 'modelIds', 'protocolFamily', 'virtualOnly'])
    }
    expect(entries[0]).toEqual({
      adapterId: 'atk.rs7-rgb.keyboard',
      protocolFamily: 'atk.rs7-hid',
      modelIds: ['atk.aero-rs7-rgb'],
      virtualOnly: false,
    })
    expect(entries[1]).toEqual({
      adapterId: 'atk.compx.mouse-8k-dongle',
      protocolFamily: 'atk.compx-hid',
      modelIds: ['atk.mouse-liekong-z1'],
      virtualOnly: false,
    })
    expect(entries[2]).toEqual({
      adapterId: 'generic.hid',
      protocolFamily: 'generic.hid',
      modelIds: ['generic.hid-keyboard', 'generic.hid-mouse'],
      virtualOnly: false,
    })
    expect(entries[3]).toEqual({
      adapterId: 'qmk.raw-hid',
      protocolFamily: 'qmk.raw-hid',
      modelIds: ['qmk.generic-keyboard', 'virtual.qmk-65'],
      virtualOnly: false,
    })
    expect(entries[4]).toEqual({
      adapterId: 'via.raw-hid',
      protocolFamily: 'via.raw-hid',
      modelIds: ['via.generic-keyboard', 'virtual.via-65'],
      virtualOnly: false,
    })
    expect(entries[5]).toEqual({
      adapterId: 'virtual.hid',
      protocolFamily: 'virtual.hid',
      modelIds: ['virtual.magnetic-75', 'virtual.keyboard-wireless', 'virtual.mouse-gaming'],
      virtualOnly: true,
    })

    // list() 返回副本：外部修改不影响注册表内部元数据
    const copy = registry.list()
    const first = copy[0]
    if (first !== undefined) first.modelIds.push('injected.model')
    expect(registry.list()[0]?.modelIds).toEqual(['atk.aero-rs7-rgb'])
  })

  it('RS7 真实设备：目录型号 → AtkRs7（100）；USB 身份（VID 0x373b / PID 0x1044 / 产品名）→ AtkRs7（90）', () => {
    const byModel = registry.resolve(realInput({ modelId: 'atk.aero-rs7-rgb', protocolFamily: 'atk.rs7-hid' }))
    expect(byModel?.adapter.adapterId).toBe('atk.rs7-rgb.keyboard')
    expect(byModel?.adapter).toBeInstanceOf(AtkRs7Adapter)
    expect(byModel?.match).toMatchObject({ matched: true, score: 100 })

    const byUsb = registry.resolve(
      realInput({ vendorId: 0x373b, productId: 0x1044, product: 'ATK RS7 RGB', kind: 'keyboard' }),
    )
    expect(byUsb?.adapter.adapterId).toBe('atk.rs7-rgb.keyboard')
    expect(byUsb?.match.score).toBe(90)

    // 产品名大小写不敏感
    const lowerCase = registry.resolve(
      realInput({ vendorId: 0x373b, productId: 0x1044, product: 'ATK RS7 RGB Gaming Keyboard' }),
    )
    expect(lowerCase?.adapter.adapterId).toBe('atk.rs7-rgb.keyboard')
    expect(lowerCase?.match.score).toBe(90)

    // 产品名不含 'atk rs7 rgb' 时不走 USB 身份匹配，未知键盘回退 Generic HID
    const mismatchedName = registry.resolve(realInput({ vendorId: 0x373b, productId: 0x1044, product: 'ATK Keyboard' }))
    expect(mismatchedName?.adapter.adapterId).toBe('generic.hid')
    expect(mismatchedName?.match.score).toBe(10)
  })

  it('COMPX 鼠标：目录型号 → AtkCompx（100）；USB 身份（VID 0x373b / PID 0x101b / 产品名）→ AtkCompx（90）', () => {
    const byModel = registry.resolve(
      realInput({ modelId: 'atk.mouse-liekong-z1', protocolFamily: 'atk.compx-hid', kind: 'mouse' }),
    )
    expect(byModel?.adapter.adapterId).toBe('atk.compx.mouse-8k-dongle')
    expect(byModel?.adapter).toBeInstanceOf(AtkCompxAdapter)
    expect(byModel?.match).toMatchObject({ matched: true, score: 100 })

    const byUsb = registry.resolve(
      realInput({ vendorId: 0x373b, productId: 0x101b, product: 'ATK Mouse 8K Dongle', kind: 'mouse' }),
    )
    expect(byUsb?.adapter.adapterId).toBe('atk.compx.mouse-8k-dongle')
    expect(byUsb?.match.score).toBe(90)

    // 仅 PID 命中但产品名不符：不匹配 COMPX，未知鼠标回退 Generic HID
    const mismatchedName = registry.resolve(
      realInput({ vendorId: 0x373b, productId: 0x101b, product: 'ATK Mouse', kind: 'mouse' }),
    )
    expect(mismatchedName?.adapter.adapterId).toBe('generic.hid')
    expect(mismatchedName?.match.score).toBe(10)
  })

  it('未知真实键盘/鼠标 → GenericHid（10）；Generic 目录型号 → GenericHid（80）；缺 kind 时按 usages 推断', () => {
    const unknownKeyboard = registry.resolve(realInput({ kind: 'keyboard' }))
    expect(unknownKeyboard?.adapter.adapterId).toBe('generic.hid')
    expect(unknownKeyboard?.adapter).toBeInstanceOf(GenericHidAdapter)
    expect(unknownKeyboard?.match).toMatchObject({ matched: true, score: 10 })

    const unknownMouse = registry.resolve(realInput({ kind: 'mouse' }))
    expect(unknownMouse?.adapter.adapterId).toBe('generic.hid')
    expect(unknownMouse?.match.score).toBe(10)

    // 未给 kind 时按 HID usage 推断（0x0001/0x0006 keyboard、0x0001/0x0002 mouse）
    const byUsages = registry.resolve({
      deviceKey: 'real-usage',
      source: 'real',
      modelId: null,
      protocolFamily: null,
      usages: [{ usagePage: 0x0001, usage: 0x0006 }],
    })
    expect(byUsages?.adapter.adapterId).toBe('generic.hid')
    expect(byUsages?.match.score).toBe(10)

    const genericKeyboard = registry.resolve(
      realInput({ modelId: 'generic.hid-keyboard', protocolFamily: 'generic.hid', kind: 'other' }),
    )
    expect(genericKeyboard?.adapter.adapterId).toBe('generic.hid')
    expect(genericKeyboard?.match).toMatchObject({ matched: true, score: 80 })

    const genericMouse = registry.resolve(
      realInput({ modelId: 'generic.hid-mouse', protocolFamily: 'generic.hid', kind: 'mouse' }),
    )
    expect(genericMouse?.adapter.adapterId).toBe('generic.hid')
    expect(genericMouse?.match.score).toBe(80)
  })

  it('未知 other 设备 → null（不回退 Generic HID）；未登记型号且非 Generic 的 other 也不匹配', () => {
    expect(registry.resolve(realInput({ kind: 'other' }))).toBeNull()
    expect(
      registry.resolve(
        realInput({ modelId: 'atk.horizon', protocolFamily: 'generic.hid', kind: 'other' }),
      ),
    ).toBeNull()
    // 无 kind、无 usages 的未知设备视为 other
    expect(
      registry.resolve({ deviceKey: 'real-unknown', source: 'real', modelId: null, protocolFamily: null }),
    ).toBeNull()
    // 只有鼠标 usage、没有键盘 usage 时仍可推断为 mouse 并回退 Generic HID
    expect(
      registry.resolve({
        deviceKey: 'real-mouse-usage',
        source: 'real',
        modelId: null,
        protocolFamily: null,
        usages: [{ usagePage: 0x0001, usage: 0x0002 }],
      })?.adapter.adapterId,
    ).toBe('generic.hid')
  })

  it('虚拟档案解析：virtual.qmk-65→Qmk、virtual.via-65→Via、三个 virtual.hid 档案→Virtual（均 100）', () => {
    const expectations: Array<[string, string]> = [
      ['virtual.qmk-65', 'qmk.raw-hid'],
      ['virtual.via-65', 'via.raw-hid'],
      ['virtual.magnetic-75', 'virtual.hid'],
      ['virtual.keyboard-wireless', 'virtual.hid'],
      ['virtual.mouse-gaming', 'virtual.hid'],
    ]
    for (const [profileId, expectedAdapterId] of expectations) {
      const resolved = registry.resolve(virtualInput(profileOf(profileId)))
      expect(resolved?.adapter.adapterId).toBe(expectedAdapterId)
      expect(resolved?.match).toMatchObject({ matched: true, score: 100 })
    }
    // 仅提供 protocolFamily（无 virtualProfile 对象）时仍按协议族解析
    expect(
      registry.resolve({
        deviceKey: 'virtual-family-qmk',
        source: 'virtual',
        modelId: 'virtual.qmk-65',
        protocolFamily: 'qmk.raw-hid',
        kind: 'keyboard',
        virtualProfile: null,
      })?.adapter.adapterId,
    ).toBe('qmk.raw-hid')
    expect(
      registry.resolve({
        deviceKey: 'virtual-family-hid',
        source: 'virtual',
        modelId: 'virtual.magnetic-75',
        protocolFamily: 'virtual.hid',
        kind: 'keyboard',
        virtualProfile: null,
      })?.adapter.adapterId,
    ).toBe('virtual.hid')
  })

  it('QMK / VIA 真实参考型号 → Qmk / Via（90）', () => {
    const qmkReal = registry.resolve(realInput({ modelId: 'qmk.generic-keyboard', protocolFamily: 'qmk.raw-hid' }))
    expect(qmkReal?.adapter.adapterId).toBe('qmk.raw-hid')
    expect(qmkReal?.adapter).toBeInstanceOf(QmkAdapter)
    expect(qmkReal?.match).toMatchObject({ matched: true, score: 90 })

    const viaReal = registry.resolve(realInput({ modelId: 'via.generic-keyboard', protocolFamily: 'via.raw-hid' }))
    expect(viaReal?.adapter.adapterId).toBe('via.raw-hid')
    expect(viaReal?.adapter).toBeInstanceOf(ViaAdapter)
    expect(viaReal?.match).toMatchObject({ matched: true, score: 90 })

    // QMK/VIA 虚拟档案不会被真实设备身份误匹配
    const qmkProfile = profileOf('virtual.qmk-65')
    expect(
      registry.resolve(
        realInput({
          modelId: qmkProfile.modelId,
          protocolFamily: qmkProfile.protocolFamily,
          virtualProfile: qmkProfile,
        }),
      ),
    ).toBeNull()
  })

  it('virtualOnly 适配器不匹配真实设备（即使带 virtualProfile 或协议族为 virtual.hid）', () => {
    const virtualAdapter = registry.findByAdapterId('virtual.hid')
    expect(virtualAdapter?.virtualOnly).toBe(true)
    expect(registry.findByAdapterId('atk.rs7-rgb.keyboard')?.virtualOnly).toBe(false)
    expect(registry.findByAdapterId('qmk.raw-hid')?.virtualOnly).toBe(false)

    const magnetic = profileOf('virtual.magnetic-75')
    const realVirtualFamily = realInput({
      modelId: magnetic.modelId,
      protocolFamily: magnetic.protocolFamily,
      virtualProfile: magnetic,
    })
    expect(virtualAdapter?.match(realVirtualFamily)).toMatchObject({ matched: false })
    expect(registry.resolve(realVirtualFamily)).toBeNull()
    // 仅协议族为 virtual.hid 的真实设备同样不匹配
    expect(virtualAdapter?.match(realInput({ protocolFamily: 'virtual.hid', kind: 'keyboard' }))).toMatchObject({
      matched: false,
    })
  })

  it('resolve 优先级：取最高分；同分按构造顺序；忽略 matched=false 与负分；无匹配返回 null', () => {
    const low = stubAdapter('low', { matched: true, score: 50, reason: 'low' })
    const high = stubAdapter('high', { matched: true, score: 90, reason: 'high' })
    const byScore = new AdapterRegistry([low, high])
    expect(byScore.resolve(realInput())?.adapter.adapterId).toBe('high')
    expect(byScore.resolve(realInput())?.match.score).toBe(90)

    const first = stubAdapter('first', { matched: true, score: 80, reason: 'tie-first' })
    const second = stubAdapter('second', { matched: true, score: 80, reason: 'tie-second' })
    const tie = new AdapterRegistry([first, second])
    expect(tie.resolve(realInput())?.adapter.adapterId).toBe('first')
    expect(tie.resolve(realInput())?.match.reason).toBe('tie-first')

    const unmatchedHigh = stubAdapter('unmatched-high', { matched: false, score: 999, reason: 'unmatched' })
    const negative = stubAdapter('negative', { matched: true, score: -1, reason: 'negative' })
    const zero = stubAdapter('zero', { matched: true, score: 0, reason: 'zero' })
    const mixed = new AdapterRegistry([unmatchedHigh, negative, zero])
    expect(mixed.resolve(realInput())?.adapter.adapterId).toBe('zero')
    expect(mixed.resolve(realInput())?.match.score).toBe(0)

    expect(new AdapterRegistry([unmatchedHigh, negative]).resolve(realInput())).toBeNull()
    expect(new AdapterRegistry([]).resolve(realInput())).toBeNull()
  })

  it('findByAdapterId / findByProtocolFamily：命中返回实例，未知返回 undefined', () => {
    expect(registry.findByAdapterId('atk.rs7-rgb.keyboard')).toBeInstanceOf(AtkRs7Adapter)
    expect(registry.findByAdapterId('atk.compx.mouse-8k-dongle')).toBeInstanceOf(AtkCompxAdapter)
    expect(registry.findByAdapterId('generic.hid')).toBeInstanceOf(GenericHidAdapter)
    expect(registry.findByAdapterId('qmk.raw-hid')).toBeInstanceOf(QmkAdapter)
    expect(registry.findByAdapterId('via.raw-hid')).toBeInstanceOf(ViaAdapter)
    expect(registry.findByAdapterId('virtual.hid')).toBeInstanceOf(VirtualAdapter)
    expect(registry.findByAdapterId('no.such-adapter')).toBeUndefined()

    expect(registry.findByProtocolFamily('atk.rs7-hid')).toBeInstanceOf(AtkRs7Adapter)
    expect(registry.findByProtocolFamily('atk.compx-hid')).toBeInstanceOf(AtkCompxAdapter)
    expect(registry.findByProtocolFamily('generic.hid')).toBeInstanceOf(GenericHidAdapter)
    expect(registry.findByProtocolFamily('qmk.raw-hid')).toBeInstanceOf(QmkAdapter)
    expect(registry.findByProtocolFamily('via.raw-hid')).toBeInstanceOf(ViaAdapter)
    expect(registry.findByProtocolFamily('virtual.hid')).toBeInstanceOf(VirtualAdapter)
    expect(registry.findByProtocolFamily('no.such-protocol')).toBeUndefined()
  })
})

describe('适配器能力声明来源与读写行为', () => {
  it('detectHidKind：modelKind > kind > usages；keyboard/mouse usage 与 other 回退', () => {
    expect(detectHidKind({ modelKind: 'mouse', kind: 'keyboard' })).toBe('mouse')
    expect(detectHidKind({ modelKind: 'other', kind: 'keyboard' })).toBe('other')
    expect(detectHidKind({ kind: 'keyboard' })).toBe('keyboard')
    expect(detectHidKind({ kind: 'other', usages: [{ usagePage: 0x0001, usage: 0x0006 }] })).toBe('other')
    expect(detectHidKind({ usages: [{ usagePage: 0x0001, usage: 0x0006 }] })).toBe('keyboard')
    expect(detectHidKind({ usages: [{ usagePage: 0x0001, usage: 0x0002 }] })).toBe('mouse')
    expect(
      detectHidKind({
        usages: [
          { usagePage: 0x0001, usage: 0x0002 },
          { usagePage: 0x0001, usage: 0x0006 },
        ],
      }),
    ).toBe('keyboard')
    expect(detectHidKind({ usages: [{ usagePage: 0x000c, usage: 0x0001 }] })).toBe('other')
    expect(detectHidKind({})).toBe('other')
  })

  it('RS7 / COMPX：capabilities/functions 仅在 catalogModel.modelId 与 context.modelId 一致时返回，否则 []', () => {
    const rs7 = new AtkRs7Adapter()
    const rs7Ctx = realContext('atk.rs7-hid', 'atk.aero-rs7-rgb')
    expect(rs7.capabilities(rs7Ctx).map((capability) => capability.id)).toEqual([
      'keyboard.polling_rate',
      'keyboard.keymap',
      'keyboard.actuation',
      'keyboard.rapid_trigger',
      'keyboard.deadband',
      'keyboard.socd',
      'keyboard.dks',
    ])
    expect(rs7.functions(rs7Ctx)).toHaveLength(13)
    expect(rs7.functions(rs7Ctx).map((fn) => fn.id)).toContain('polling_rate')
    // 型号错配：context.modelId 与 catalogModel.modelId 不一致
    expect(
      rs7.capabilities(realContext('atk.rs7-hid', 'atk.aero-rs7-rgb', { catalogModel: modelOf('qmk.generic-keyboard') })),
    ).toEqual([])
    expect(
      rs7.capabilities(realContext('atk.rs7-hid', 'qmk.generic-keyboard', { catalogModel: modelOf('atk.aero-rs7-rgb') })),
    ).toEqual([])
    expect(rs7.capabilities(realContext('atk.rs7-hid', 'atk.aero-rs7-rgb', { catalogModel: null }))).toEqual([])
    expect(rs7.functions(realContext('atk.rs7-hid', 'atk.aero-rs7-rgb', { catalogModel: null }))).toEqual([])

    const compx = new AtkCompxAdapter()
    const compxCtx = realContext('atk.compx-hid', 'atk.mouse-liekong-z1')
    expect(compx.capabilities(compxCtx).map((capability) => capability.id)).toEqual([
      'mouse.polling_rate',
      'mouse.button_mapping',
      'mouse.dpi',
    ])
    expect(compx.functions(compxCtx).map((fn) => fn.id)).toEqual([
      'polling_rate',
      'button_mapping',
      'dpi',
      'lighting',
      'macro',
      'device_info',
    ])
    expect(
      compx.capabilities(
        realContext('atk.compx-hid', 'qmk.generic-keyboard', { catalogModel: modelOf('atk.mouse-liekong-z1') }),
      ),
    ).toEqual([])
    expect(compx.functions(realContext('atk.compx-hid', 'atk.mouse-liekong-z1', { catalogModel: null }))).toEqual([])
  })

  it('RS7 read/write → UNSUPPORTED_CAPABILITY（回报率代理/专用功能页）；COMPX → DEVICE_NOT_VERIFIED', async () => {
    const rs7 = new AtkRs7Adapter()
    const rs7Ctx = realContext('atk.rs7-hid', 'atk.aero-rs7-rgb')
    const rs7Read = await rejectionOf(() => rs7.read(rs7Ctx, 'keyboard.polling_rate'))
    expect(rs7Read.code).toBe('UNSUPPORTED_CAPABILITY')
    expect(rs7Read.message).toBe('RS7 标量回报率由既有 KeyboardControlService 代理；其余能力走专用功能页')
    const rs7Write = await rejectionOf(() => rs7.write(rs7Ctx, 'keyboard.polling_rate', 1000))
    expect(rs7Write.code).toBe('UNSUPPORTED_CAPABILITY')
    expect(rs7Write.message).toBe('RS7 标量回报率由既有 KeyboardControlService 代理；其余能力走专用功能页')

    const compx = new AtkCompxAdapter()
    const compxCtx = realContext('atk.compx-hid', 'atk.mouse-liekong-z1')
    const compxRead = await rejectionOf(() => compx.read(compxCtx, 'mouse.polling_rate'))
    expect(compxRead.code).toBe('DEVICE_NOT_VERIFIED')
    const compxWrite = await rejectionOf(() => compx.write(compxCtx, 'mouse.polling_rate', 1000))
    expect(compxWrite.code).toBe('DEVICE_NOT_VERIFIED')
  })

  it('GenericHid：目录型号存在时声明其 functions（无 capabilities）；否则 []；read/write → UNSUPPORTED_CAPABILITY', async () => {
    const generic = new GenericHidAdapter()
    const genericCtx = realContext('generic.hid', 'generic.hid-keyboard')
    expect(generic.capabilities(genericCtx)).toEqual([])
    expect(generic.functions(genericCtx).map((fn) => fn.id)).toEqual([
      'key_test',
      'keymap',
      'macro',
      'lighting',
      'polling_rate',
      'device_info',
    ])
    // 未登记/未识别设备（catalogModel 为 null）不声明能力与功能
    expect(generic.capabilities(realContext('generic.hid', null))).toEqual([])
    expect(generic.functions(realContext('generic.hid', null))).toEqual([])
    // 错配型号
    expect(
      generic.functions(realContext('generic.hid', 'generic.hid-keyboard', { catalogModel: modelOf('atk.aero-rs7-rgb') })),
    ).toEqual([])

    const readError = await rejectionOf(() => generic.read(genericCtx, 'keyboard.polling_rate'))
    expect(readError.code).toBe('UNSUPPORTED_CAPABILITY')
    const writeError = await rejectionOf(() => generic.write(genericCtx, 'keyboard.polling_rate', 1000))
    expect(writeError.code).toBe('UNSUPPORTED_CAPABILITY')
  })

  it('QmkAdapter：虚拟取 profile 并委托 virtual IO；真实取 catalogModel 且读写 → DEVICE_NOT_VERIFIED', async () => {
    const qmk = new QmkAdapter()
    const qmkProfile = profileOf('virtual.qmk-65')
    const virtualCtx = virtualContext(qmkProfile)
    expect(qmk.capabilities(virtualCtx).map((capability) => capability.id)).toEqual([
      'keyboard.polling_rate',
      'keyboard.keymap',
    ])
    expect(qmk.functions(virtualCtx).map((fn) => fn.id)).toEqual([
      'key_test',
      'keymap',
      'layers',
      'macro',
      'lighting',
      'polling_rate',
      'device_info',
    ])
    // 错配：虚拟上下文为 VIA 档案 / modelId 不一致
    expect(qmk.capabilities(virtualContext(profileOf('virtual.via-65')))).toEqual([])
    expect(qmk.capabilities({ ...virtualCtx, modelId: 'virtual.other' })).toEqual([])
    expect(qmk.functions({ ...virtualCtx, modelId: 'virtual.other' })).toEqual([])

    // 真实参考型号：取 catalogModel
    const realCtx = realContext('qmk.raw-hid', 'qmk.generic-keyboard')
    expect(qmk.capabilities(realCtx).map((capability) => capability.id)).toEqual(['keyboard.keymap'])
    expect(qmk.functions(realCtx).map((fn) => fn.id)).toEqual([
      'keymap',
      'layers',
      'macro',
      'lighting',
      'key_test',
      'device_info',
    ])
    expect(qmk.capabilities(realContext('qmk.raw-hid', 'qmk.generic-keyboard', { catalogModel: null }))).toEqual([])

    // 虚拟读写委托 context.virtual
    const { io, calls } = makeVirtualIo({ 'keyboard.polling_rate': 500, 'keyboard.keymap': 'layer0: qmk' })
    const withIo = { ...virtualCtx, virtual: io }
    expect(await qmk.read(withIo, 'keyboard.polling_rate')).toBe(500)
    await qmk.write(withIo, 'keyboard.polling_rate', 1000)
    expect(await qmk.read(withIo, 'keyboard.polling_rate')).toBe(1000)
    expect(await qmk.read(withIo, 'keyboard.keymap')).toBe('layer0: qmk')
    expect(calls).toEqual([
      { op: 'read', deviceKey: 'virtual-1', capabilityId: 'keyboard.polling_rate' },
      { op: 'write', deviceKey: 'virtual-1', capabilityId: 'keyboard.polling_rate', value: 1000 },
      { op: 'read', deviceKey: 'virtual-1', capabilityId: 'keyboard.polling_rate' },
      { op: 'read', deviceKey: 'virtual-1', capabilityId: 'keyboard.keymap' },
    ])
    // 虚拟但缺少 virtual IO → DEVICE_NOT_VERIFIED
    const noIo = await rejectionOf(() => qmk.read(virtualCtx, 'keyboard.polling_rate'))
    expect(noIo.code).toBe('DEVICE_NOT_VERIFIED')

    // 真实读写不开放
    const realRead = await rejectionOf(() => qmk.read(realCtx, 'keyboard.keymap'))
    expect(realRead.code).toBe('DEVICE_NOT_VERIFIED')
    const realWrite = await rejectionOf(() => qmk.write(realCtx, 'keyboard.keymap', 0))
    expect(realWrite.code).toBe('DEVICE_NOT_VERIFIED')
  })

  it('ViaAdapter：虚拟取 profile 并委托 virtual IO；真实参考型号取 catalogModel 且读写 → DEVICE_NOT_VERIFIED', async () => {
    const via = new ViaAdapter()
    const viaProfile = profileOf('virtual.via-65')
    const virtualCtx = virtualContext(viaProfile)
    expect(via.capabilities(virtualCtx).map((capability) => capability.id)).toEqual(['keyboard.keymap'])
    expect(via.functions(virtualCtx).map((fn) => fn.id)).toEqual([
      'key_test',
      'keymap',
      'layers',
      'macro',
      'lighting',
      'device_info',
    ])
    expect(via.capabilities(virtualContext(profileOf('virtual.qmk-65')))).toEqual([])
    expect(via.capabilities({ ...virtualCtx, modelId: 'virtual.other' })).toEqual([])

    const realCtx = realContext('via.raw-hid', 'via.generic-keyboard')
    expect(via.capabilities(realCtx).map((capability) => capability.id)).toEqual(['keyboard.keymap'])
    expect(via.functions(realCtx).map((fn) => fn.id)).toEqual([
      'keymap',
      'layers',
      'macro',
      'lighting',
      'key_test',
      'device_info',
    ])
    expect(via.capabilities(realContext('via.raw-hid', 'via.generic-keyboard', { catalogModel: null }))).toEqual([])

    const { io, calls } = makeVirtualIo({ 'keyboard.keymap': 'via-layer0' })
    const withIo = { ...virtualCtx, virtual: io }
    expect(await via.read(withIo, 'keyboard.keymap')).toBe('via-layer0')
    await via.write(withIo, 'keyboard.keymap', 1)
    expect(await via.read(withIo, 'keyboard.keymap')).toBe(1)
    expect(calls).toHaveLength(3)
    expect(calls[1]).toEqual({
      op: 'write',
      deviceKey: 'virtual-1',
      capabilityId: 'keyboard.keymap',
      value: 1,
    })

    const noIo = await rejectionOf(() => via.read(virtualCtx, 'keyboard.keymap'))
    expect(noIo.code).toBe('DEVICE_NOT_VERIFIED')
    const realRead = await rejectionOf(() => via.read(realCtx, 'keyboard.keymap'))
    expect(realRead.code).toBe('DEVICE_NOT_VERIFIED')
    const realWrite = await rejectionOf(() => via.write(realCtx, 'keyboard.keymap', 0))
    expect(realWrite.code).toBe('DEVICE_NOT_VERIFIED')
  })

  it('VirtualAdapter：capabilities/functions 取匹配 profile；缺 context.virtual 时读写 → DEVICE_NOT_FOUND；否则委托', async () => {
    const virtual = new VirtualAdapter()
    const magnetic = profileOf('virtual.magnetic-75')
    const magneticCtx = virtualContext(magnetic)
    expect(virtual.capabilities(magneticCtx).map((capability) => capability.id)).toEqual([
      'keyboard.actuation',
      'keyboard.rapid_trigger',
      'keyboard.deadband',
      'keyboard.polling_rate',
      'keyboard.keymap',
      'keyboard.socd',
      'keyboard.dks',
    ])
    expect(virtual.functions(magneticCtx).map((fn) => fn.id)).toEqual([
      'key_test',
      'keymap',
      'layers',
      'lighting',
      'polling_rate',
      'actuation',
      'rapid_trigger',
      'release_distance',
      'socd',
      'dynamic_keys',
      'analog',
      'device_info',
    ])
    // 鼠标档案
    const mouse = profileOf('virtual.mouse-gaming')
    const mouseCtx = virtualContext(mouse)
    expect(virtual.capabilities(mouseCtx).map((capability) => capability.id)).toEqual([
      'mouse.dpi',
      'mouse.polling_rate',
      'mouse.button_mapping',
    ])
    // 错配：modelId 不一致 / 非虚拟 source / catalogModel 而非 virtualProfile
    expect(virtual.capabilities({ ...magneticCtx, modelId: 'virtual.other' })).toEqual([])
    expect(virtual.capabilities({ ...magneticCtx, source: 'real' })).toEqual([])
    expect(virtual.functions({ ...magneticCtx, source: 'real' })).toEqual([])
    expect(virtual.capabilities({ ...magneticCtx, virtualProfile: null })).toEqual([])

    // 缺 virtual IO → DEVICE_NOT_FOUND
    const missingRead = await rejectionOf(() => virtual.read(magneticCtx, 'keyboard.polling_rate'))
    expect(missingRead.code).toBe('DEVICE_NOT_FOUND')
    const missingWrite = await rejectionOf(() => virtual.write(magneticCtx, 'keyboard.polling_rate', 1000))
    expect(missingWrite.code).toBe('DEVICE_NOT_FOUND')

    // 有 virtual IO → 委托并保持读写语义
    const { io, calls } = makeVirtualIo({ 'keyboard.polling_rate': 1000, 'keyboard.actuation': 1.5 })
    const withIo = { ...magneticCtx, virtual: io }
    expect(await virtual.read(withIo, 'keyboard.polling_rate')).toBe(1000)
    await virtual.write(withIo, 'keyboard.polling_rate', 4000)
    expect(await virtual.read(withIo, 'keyboard.polling_rate')).toBe(4000)
    expect(await virtual.read(withIo, 'keyboard.actuation')).toBe(1.5)
    expect(calls).toEqual([
      { op: 'read', deviceKey: 'virtual-1', capabilityId: 'keyboard.polling_rate' },
      { op: 'write', deviceKey: 'virtual-1', capabilityId: 'keyboard.polling_rate', value: 4000 },
      { op: 'read', deviceKey: 'virtual-1', capabilityId: 'keyboard.polling_rate' },
      { op: 'read', deviceKey: 'virtual-1', capabilityId: 'keyboard.actuation' },
    ])
  })
})
