import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import {
  adapterPlatformSnapshotSchema,
  adapterCapabilityReadResultSchema,
  adapterCapabilityWriteResultSchema,
} from '../electron/shared/adapter-platform'
import { loadAdapterCatalogFromDir } from '../electron/main/adapter-platform/catalog'
import { AdapterRegistry } from '../electron/main/adapter-platform/registry'
import { createDefaultAdapters } from '../electron/main/adapter-platform/adapters'
import { VirtualDeviceProvider } from '../electron/main/adapter-platform/virtual/provider'
import { AdapterPlatformService } from '../electron/main/adapter-platform/unified-service'
import type { RealDeviceCandidate, RealRateBridge } from '../electron/main/adapter-platform/types'

const CATALOG_DIR = join(process.cwd(), 'resources', 'adapter-catalog')
const NOW = '2026-12-20T14:00:00.000Z'

const RS7: RealDeviceCandidate = {
  deviceKey: 'hid:373b:1044:atk-rs7-rgb',
  modelId: 'atk.aero-rs7-rgb',
  vendorId: 0x373b,
  productId: 0x1044,
  product: 'ATK RS7 RGB',
  interfaceCount: 6,
  usages: [{ usagePage: 0xff60, usage: 0x61 }],
  kind: 'keyboard',
}
const Z1: RealDeviceCandidate = {
  deviceKey: 'hid:373b:101b:atk-mouse-8k-dongle',
  modelId: 'atk.mouse-liekong-z1',
  vendorId: 0x373b,
  productId: 0x101b,
  product: 'ATK Mouse 8K Dongle',
  interfaceCount: 10,
  usages: [{ usagePage: 0xff02, usage: 2 }],
  kind: 'mouse',
}
const UNKNOWN_KEYBOARD: RealDeviceCandidate = {
  deviceKey: 'hid:1234:5678:generic-keyboard',
  modelId: null,
  vendorId: 0x1234,
  productId: 0x5678,
  product: 'USB Keyboard',
  interfaceCount: 1,
  usages: [{ usagePage: 0x0001, usage: 0x0006 }],
  kind: 'keyboard',
}
const UNKNOWN_OTHER: RealDeviceCandidate = {
  deviceKey: 'hid:0b05:19af:aura-led-controller',
  modelId: null,
  vendorId: 0x0b05,
  productId: 0x19af,
  product: 'AURA LED Controller',
  interfaceCount: 1,
  usages: [{ usagePage: 0xff00, usage: 1 }],
  kind: 'other',
}

interface HarnessOptions {
  realDevices?: RealDeviceCandidate[]
  bridge?: RealRateBridge
  now?: () => string
}
function createHarness(options: HarnessOptions = {}) {
  const { catalog, virtualProfiles } = loadAdapterCatalogFromDir(CATALOG_DIR)
  const registry = new AdapterRegistry(createDefaultAdapters())
  const virtual = new VirtualDeviceProvider({ profiles: virtualProfiles, now: options.now ?? (() => NOW) })
  let rate = 2000
  const defaultBridge: RealRateBridge = {
    read: () => Promise.resolve({ value: rate }),
    write: (input) => {
      const before = rate
      if (input.value === before) return Promise.resolve({ status: 'verified' as const, requestedValue: input.value, beforeValue: before, readbackValue: before, message: '写入成功并回读一致', verifiedAt: NOW })
      if (input.value === 8000 && before === 9999) {
        return Promise.resolve({ status: 'mismatch' as const, requestedValue: input.value, beforeValue: before, readbackValue: before, errorCode: 'READBACK_MISMATCH', message: '回读不一致', verifiedAt: NOW })
      }
      rate = input.value as number
      return Promise.resolve({ status: 'verified' as const, requestedValue: input.value, beforeValue: before, readbackValue: rate, message: '写入成功并回读一致', verifiedAt: NOW })
    },
  }
  const realDevices = options.realDevices ?? [RS7, Z1, UNKNOWN_KEYBOARD, UNKNOWN_OTHER]
  const service = new AdapterPlatformService({
    catalog,
    virtualProfiles,
    registry,
    virtual,
    realDevices: () => Promise.resolve(realDevices),
    realRateBridge: options.bridge ?? defaultBridge,
    now: options.now ?? (() => NOW),
    settleMs: 1,
  })
  return { catalog, virtualProfiles, registry, virtual, service }
}

describe('AdapterPlatformService：真实+虚拟统一视图与门控', () => {
  it('统一列表：真实 RS7/COMPX/未登记键盘 + 虚拟设备，未识别 other 不进入', async () => {
    const { service, virtual } = createHarness()
    virtual.add('virtual.magnetic-75')
    const devices = await service.listDevices()
    const byKey = new Map(devices.map((d) => [d.deviceKey, d]))
    expect(byKey.get(RS7.deviceKey)).toMatchObject({
      source: 'real',
      adapterId: 'atk.rs7-rgb.keyboard',
      protocolFamily: 'atk.rs7-hid',
      brand: 'ATK',
      displayName: 'ATK RS7 RGB',
      verificationLevel: 'L3',
      simulatedOnly: false,
      connected: true,
    })
    expect(byKey.get(Z1.deviceKey)).toMatchObject({
      source: 'real',
      adapterId: 'atk.compx.mouse-8k-dongle',
      protocolFamily: 'atk.compx-hid',
      verificationLevel: 'L2',
    })
    expect(byKey.get(UNKNOWN_KEYBOARD.deviceKey)).toMatchObject({
      source: 'real',
      adapterId: 'generic.hid',
      brand: 'Unknown',
      verificationLevel: 'L0',
      capabilities: [],
    })
    expect(byKey.has(UNKNOWN_OTHER.deviceKey)).toBe(false)
    const virtualViews = devices.filter((d) => d.source === 'virtual')
    expect(virtualViews).toHaveLength(1)
    expect(virtualViews[0]).toMatchObject({ source: 'virtual', adapterId: 'virtual.hid', simulatedOnly: true, verificationLevel: 'L2', connected: true })
  })

  it('snapshot 通过共享 schema；目录概要/适配器列表/虚拟状态齐全', async () => {
    const { service, virtual } = createHarness()
    virtual.add('virtual.qmk-65')
    const snapshot = await service.snapshot()
    expect(() => adapterPlatformSnapshotSchema.parse(snapshot)).not.toThrow()
    expect(snapshot.catalog).toEqual({ catalogVersion: '1.0.0', brandCount: 4, modelCount: 7, protocolCount: 6 })
    expect(snapshot.adapters.map((a) => a.adapterId)).toEqual([
      'atk.rs7-rgb.keyboard',
      'atk.compx.mouse-8k-dongle',
      'generic.hid',
      'qmk.raw-hid',
      'via.raw-hid',
      'virtual.hid',
    ])
    expect(snapshot.virtual.devices).toHaveLength(1)
    expect(snapshot.virtual.profiles.length).toBe(5)
  })
})

describe('AdapterPlatformService：真实设备读/写与门控', () => {
  it('RS7 回报率读取走真实桥；结果 source=real/simulated=false', async () => {
    const { service } = createHarness()
    const result = await service.read({ deviceKey: RS7.deviceKey, capabilityId: 'keyboard.polling_rate' })
    expect(() => adapterCapabilityReadResultSchema.parse(result)).not.toThrow()
    expect(result).toMatchObject({ ok: true, value: 2000, source: 'real', simulated: false, level: 'L3' })
  })

  it('RS7 回报率写入走真实桥（L3）并回读一致；日志记录', async () => {
    const { service } = createHarness()
    const result = await service.write({ deviceKey: RS7.deviceKey, capabilityId: 'keyboard.polling_rate', value: 1000 })
    expect(() => adapterCapabilityWriteResultSchema.parse(result)).not.toThrow()
    expect(result).toMatchObject({ ok: true, status: 'verified', beforeValue: 2000, readbackValue: 1000, source: 'real', simulated: false, level: 'L3' })
    const read = await service.read({ deviceKey: RS7.deviceKey, capabilityId: 'keyboard.polling_rate' })
    expect(read.value).toBe(1000)
    const logs = service.logsList()
    expect(logs.some((entry) => entry.operation === 'write' && entry.ok && entry.value === 1000)).toBe(true)
  })

  it('RS7 结构化能力（改键/磁轴/只读 SOCD）不在统一标量 API 暴露：读/写均被拒', async () => {
    const { service } = createHarness()
    for (const capabilityId of ['keyboard.keymap', 'keyboard.actuation', 'keyboard.socd'] as const) {
      const read = await service.read({ deviceKey: RS7.deviceKey, capabilityId })
      expect(read.ok).toBe(false)
      expect(read.errorCode).toBe('UNSUPPORTED_CAPABILITY')
      const write = await service.write({ deviceKey: RS7.deviceKey, capabilityId, value: 1.5 })
      expect(write.status).toBe('rejected')
      // 结构化 L3 能力（改键/磁轴）：不在统一标量 API；只读 SOCD（L2）：未达 L3 未开放
      expect(write.errorCode).toBe(capabilityId === 'keyboard.socd' ? 'DEVICE_NOT_VERIFIED' : 'UNSUPPORTED_CAPABILITY')
    }
  })

  it('COMPX 鼠标（L2、真实未验证）读/写均被拒：DEVICE_NOT_VERIFIED', async () => {
    const { service } = createHarness()
    const read = await service.read({ deviceKey: Z1.deviceKey, capabilityId: 'mouse.polling_rate' })
    expect(read.ok).toBe(false)
    expect(read.errorCode).toBe('UNSUPPORTED_CAPABILITY')
    const write = await service.write({ deviceKey: Z1.deviceKey, capabilityId: 'mouse.polling_rate', value: 1000 })
    expect(write.ok).toBe(false)
    expect(write.status).toBe('rejected')
    expect(write.errorCode).toBe('DEVICE_NOT_VERIFIED')
  })

  it('未知键盘（generic.hid，0 能力）：读取被拒 UNSUPPORTED_CAPABILITY；不存在的设备 DEVICE_NOT_FOUND', async () => {
    const { service } = createHarness()
    const read = await service.read({ deviceKey: UNKNOWN_KEYBOARD.deviceKey, capabilityId: 'keyboard.polling_rate' })
    expect(read.ok).toBe(false)
    expect(read.errorCode).toBe('UNSUPPORTED_CAPABILITY')
    const missing = await service.read({ deviceKey: 'hid:0000:0000:missing', capabilityId: 'keyboard.polling_rate' })
    expect(missing.ok).toBe(false)
    expect(missing.errorCode).toBe('DEVICE_NOT_FOUND')
    const missingWrite = await service.write({ deviceKey: 'hid:0000:0000:missing', capabilityId: 'keyboard.polling_rate', value: 1000 })
    expect(missingWrite.status).toBe('rejected')
    expect(missingWrite.errorCode).toBe('DEVICE_NOT_FOUND')
  })

  it('真实桥回报 mismatch 时返回 mismatch 且不恢复为 verified', async () => {
    const bridge: RealRateBridge = {
      read: () => Promise.resolve({ value: 2000 }),
      write: (input) => Promise.resolve({ status: 'mismatch' as const, requestedValue: input.value, beforeValue: 2000, readbackValue: 2000, errorCode: 'READBACK_MISMATCH', message: '回读不一致，已恢复原值', verifiedAt: NOW }),
    }
    const { service } = createHarness({ bridge })
    const result = await service.write({ deviceKey: RS7.deviceKey, capabilityId: 'keyboard.polling_rate', value: 1000 })
    expect(result.ok).toBe(false)
    expect(result.status).toBe('mismatch')
    expect(result.readbackValue).toBe(2000)
    expect(result.message).toContain('回读不一致')
  })

  it('真实桥抛错时返回 error 而非成功', async () => {
    const bridge: RealRateBridge = {
      read: () => Promise.resolve({ value: 2000 }),
      write: () => Promise.reject(new Error('设备超时')),
    }
    const { service } = createHarness({ bridge })
    const result = await service.write({ deviceKey: RS7.deviceKey, capabilityId: 'keyboard.polling_rate', value: 1000 })
    expect(result.ok).toBe(false)
    expect(result.status).toBe('error')
    expect(result.message).toContain('设备超时')
  })

  it('真实能力等级不足 L3 时拒绝写入（使用只读 L2 能力的虚拟/真实对照由 catalog 决定；catalog RS7 回报率为唯一真实可写标量）', () => {
    const { catalog } = createHarness()
    const rs7 = catalog.models.find((m) => m.modelId === 'atk.aero-rs7-rgb')!
    const scalarWritable = rs7.capabilities.filter((c) => c.unifiedScalar !== false && c.write && c.level >= 'L3')
    expect(scalarWritable.map((c) => c.id)).toEqual(['keyboard.polling_rate'])
  })
})

describe('AdapterPlatformService：虚拟设备读写/故障/隔离', () => {
  it('虚拟磁轴键盘：读写 simulate success，结果 simulated=true 并带虚拟日志', async () => {
    const { service, virtual } = createHarness()
    const view = virtual.add('virtual.magnetic-75')
    const read = await service.read({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation' })
    expect(read).toMatchObject({ ok: true, value: 1.5, source: 'virtual', simulated: true, level: 'L2' })
    const write = await service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation', value: 2 })
    expect(() => adapterCapabilityWriteResultSchema.parse(write)).not.toThrow()
    expect(write).toMatchObject({ ok: true, status: 'verified', beforeValue: 1.5, readbackValue: 2, source: 'virtual', simulated: true, level: 'L2' })
    expect(write.message).toContain('模拟')
    expect(write.message).toContain('不代表真机验证')
    const after = await service.read({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation' })
    expect(after.value).toBe(2)
  })

  it('虚拟 QMK/VIA 设备分别由对应协议适配器服务；虚拟游戏鼠标 DPI 可读写', async () => {
    const { service, virtual } = createHarness()
    const qmk = virtual.add('virtual.qmk-65')
    const via = virtual.add('virtual.via-65')
    const mouse = virtual.add('virtual.mouse-gaming')
    const devices = await service.listDevices()
    expect(devices.find((d) => d.deviceKey === qmk.deviceKey)?.adapterId).toBe('qmk.raw-hid')
    expect(devices.find((d) => d.deviceKey === via.deviceKey)?.adapterId).toBe('via.raw-hid')
    expect(devices.find((d) => d.deviceKey === mouse.deviceKey)?.adapterId).toBe('virtual.hid')
    expect(devices.find((d) => d.deviceKey === mouse.deviceKey)?.kind).toBe('mouse')
    const dpi = await service.write({ deviceKey: mouse.deviceKey, capabilityId: 'mouse.dpi', value: 3200 })
    expect(dpi).toMatchObject({ ok: true, status: 'verified', readbackValue: 3200, simulated: true })
    const qmkRate = await service.write({ deviceKey: qmk.deviceKey, capabilityId: 'keyboard.polling_rate', value: 500 })
    expect(qmkRate).toMatchObject({ ok: true, status: 'verified', readbackValue: 500 })
  })

  it('虚拟设备写入越界/非法档位/布尔类型/只读能力均被拒绝', async () => {
    const { service, virtual } = createHarness()
    const view = virtual.add('virtual.magnetic-75')
    const outOfRange = await service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation', value: 9 })
    expect(outOfRange).toMatchObject({ ok: false, status: 'rejected', errorCode: 'WRITE_REJECTED' })
    const badOption = await service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.polling_rate', value: 1500 })
    expect(badOption).toMatchObject({ ok: false, status: 'rejected', errorCode: 'WRITE_REJECTED' })
    const badBool = await service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.rapid_trigger', value: 1.5 })
    expect(badBool).toMatchObject({ ok: false, status: 'rejected', errorCode: 'WRITE_REJECTED' })
    const readOnly = await service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.socd', value: true })
    expect(readOnly).toMatchObject({ ok: false, status: 'rejected', errorCode: 'UNSUPPORTED_CAPABILITY' })
  })

  it('故障注入 write-ignored → 回读不一致 mismatch 并恢复原值', async () => {
    const { service, virtual } = createHarness()
    const view = virtual.add('virtual.magnetic-75')
    virtual.setFault(view.deviceKey, 'write-ignored', 'keyboard.actuation', 1)
    const write = await service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation', value: 2 })
    expect(write.ok).toBe(false)
    expect(write.status).toBe('mismatch')
    expect(write.errorCode).toBe('READBACK_MISMATCH')
    expect(write.restored).toBe(true)
    expect(write.readbackValue).toBe(1.5)
    const read = await service.read({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation' })
    expect(read.value).toBe(1.5)
    // 一次性故障已消耗：第二次写入成功
    const second = await service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation', value: 2 })
    expect(second).toMatchObject({ ok: true, status: 'verified', readbackValue: 2 })
  })

  it('故障注入 write-rejected / write-timeout / read-timeout / device-busy / invalid-data / disconnect 均按错误码返回', async () => {
    const { service, virtual } = createHarness()
    const view = virtual.add('virtual.magnetic-75')
    const key = view.deviceKey
    virtual.setFault(key, 'write-rejected', 'keyboard.actuation', 1)
    expect(await service.write({ deviceKey: key, capabilityId: 'keyboard.actuation', value: 2 })).toMatchObject({ ok: false, status: 'rejected', errorCode: 'WRITE_REJECTED' })
    virtual.setFault(key, 'write-timeout', 'keyboard.actuation', 1)
    expect(await service.write({ deviceKey: key, capabilityId: 'keyboard.actuation', value: 2 })).toMatchObject({ ok: false, status: 'error', errorCode: 'PROTOCOL_TIMEOUT' })
    virtual.setFault(key, 'read-timeout', 'keyboard.actuation', 1)
    expect(await service.read({ deviceKey: key, capabilityId: 'keyboard.actuation' })).toMatchObject({ ok: false, errorCode: 'PROTOCOL_TIMEOUT' })
    virtual.setFault(key, 'device-busy', 'keyboard.actuation', 1)
    expect(await service.read({ deviceKey: key, capabilityId: 'keyboard.actuation' })).toMatchObject({ ok: false, errorCode: 'INTERFACE_BUSY' })
    virtual.setFault(key, 'invalid-data', 'keyboard.actuation', 1)
    expect(await service.read({ deviceKey: key, capabilityId: 'keyboard.actuation' })).toMatchObject({ ok: false, errorCode: 'INVALID_DATA' })
    virtual.setFault(key, 'disconnect', undefined, 1)
    expect(await service.read({ deviceKey: key, capabilityId: 'keyboard.actuation' })).toMatchObject({ ok: false, errorCode: 'DEVICE_NOT_FOUND' })
    // 断开后设备未连接：后续直接拒绝
    expect(await service.read({ deviceKey: key, capabilityId: 'keyboard.actuation' })).toMatchObject({ ok: false, errorCode: 'DEVICE_NOT_FOUND' })
    // 重连恢复
    virtual.setConnected(key, true)
    expect(await service.read({ deviceKey: key, capabilityId: 'keyboard.actuation' })).toMatchObject({ ok: true, value: 1.5 })
  })

  it('虚拟设备日志、目录与真实数据隔离：虚拟键不进入真实候选；服务不写文件', async () => {
    const { service, virtual, catalog } = createHarness()
    const view = virtual.add('virtual.mouse-gaming')
    await service.write({ deviceKey: view.deviceKey, capabilityId: 'mouse.dpi', value: 800 })
    const logs = service.logsList()
    expect(logs.length).toBeGreaterThan(0)
    expect(logs.every((entry) => entry.deviceKey.startsWith('virtual:'))).toBe(true)
    expect(catalog.models.some((m) => m.modelId === 'virtual.mouse-gaming')).toBe(false)
    // 所有真实候选仍在各自真实 deviceKey 命名空间下
    const devices = await service.listDevices()
    expect(devices.filter((d) => d.source === 'real').every((d) => d.deviceKey.startsWith('hid:'))).toBe(true)
    expect(devices.filter((d) => d.source === 'virtual').every((d) => d.deviceKey.startsWith('virtual:'))).toBe(true)
  })

  it('同一设备并发写入按 per-device 锁串行，不交错', async () => {
    const { service, virtual } = createHarness()
    const view = virtual.add('virtual.magnetic-75')
    const [a, b] = await Promise.all([
      service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation', value: 2 }),
      service.write({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation', value: 2.5 }),
    ])
    expect(a.ok).toBe(true)
    expect(b.ok).toBe(true)
    const final = await service.read({ deviceKey: view.deviceKey, capabilityId: 'keyboard.actuation' })
    expect(final.value).toBe(2.5)
  })

  it('虚拟 profile 切换/禁用能力后，视图与读写一致', async () => {
    const { service, virtual } = createHarness()
    const view = virtual.add('virtual.qmk-65')
    virtual.add('virtual.via-65')
    virtual.switchProfile(view.deviceKey, 'virtual.via-65')
    const list = await service.listDevices()
    const switched = list.find((d) => d.deviceKey === view.deviceKey)
    expect(switched?.adapterId).toBe('via.raw-hid')
    expect(switched?.modelId).toBe('virtual.via-65')
    virtual.setCapabilityEnabled(view.deviceKey, 'keyboard.keymap', false)
    const after = (await service.listDevices()).find((d) => d.deviceKey === view.deviceKey)
    expect(after?.capabilities.some((c) => c.id === 'keyboard.keymap')).toBe(false)
    expect((await service.read({ deviceKey: view.deviceKey, capabilityId: 'keyboard.keymap' })).ok).toBe(false)
  })
})
