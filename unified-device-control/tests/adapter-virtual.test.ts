import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { AdapterRuntimeError } from '../electron/main/adapter-platform/types'
import { VirtualDeviceProvider } from '../electron/main/adapter-platform/virtual/provider'
import {
  platformLogEntrySchema,
  virtualDeviceViewSchema,
  virtualLabStateSchema,
  virtualProfilesSchema,
} from '../electron/shared/adapter-platform'
import type { VirtualProfiles } from '../electron/shared/adapter-platform'

const CATALOG_DIR = join(__dirname, '..', 'resources', 'adapter-catalog')
const PROFILES_PATH = join(CATALOG_DIR, 'virtual-profiles.json')
const RAW_PROFILES = readFileSync(PROFILES_PATH, 'utf8')
const PROFILES: VirtualProfiles = virtualProfilesSchema.parse(JSON.parse(RAW_PROFILES))

const QMK = 'virtual.qmk-65'
const MAG = 'virtual.magnetic-75'
const MOUSE = 'virtual.mouse-gaming'

const QMK_KEY = `virtual:${QMK}:1`
const QMK_DISPLAY = '虚拟机械键盘 · QMK 65%'
const MAG_DISPLAY = '虚拟磁轴键盘 · 75%'
const MOUSE_DISPLAY = '虚拟游戏鼠标 · 8K'

/** 测试用：一个有部分缺省 initialValues 的合法档案，覆盖 numeric/boolean/mapping 的默认值回落。 */
const FALLBACK_PROFILES: VirtualProfiles = virtualProfilesSchema.parse({
  schemaVersion: 1,
  profiles: [
    {
      profileId: 'virtual.fallback-1',
      modelId: 'virtual.fallback-1',
      displayName: '虚拟默认值键盘',
      kind: 'keyboard',
      protocolFamily: 'virtual.hid',
      capabilities: [
        {
          id: 'keyboard.polling_rate',
          access: 'read-write',
          kind: 'numeric',
          options: [250, 500],
          level: 'L2',
          read: true,
          write: true,
        },
        {
          id: 'keyboard.actuation',
          access: 'read-write',
          kind: 'numeric',
          min: 0.2,
          max: 3,
          step: 0.1,
          level: 'L2',
          read: true,
          write: true,
        },
        { id: 'keyboard.deadband', access: 'read-write', kind: 'numeric', level: 'L2', read: true, write: true },
        { id: 'keyboard.rapid_trigger', access: 'read-write', kind: 'boolean', level: 'L2', read: true, write: true },
        { id: 'keyboard.keymap', access: 'read-only', kind: 'mapping', level: 'L2', read: true, write: false },
      ],
      functions: [],
    },
  ],
})

function makeClock(): () => string {
  let tick = Date.parse('2026-12-20T00:00:00.000Z')
  return () => new Date((tick += 1000)).toISOString()
}

function expectThrowCode(fn: () => unknown, code: string): void {
  let caught: unknown
  try {
    fn()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(AdapterRuntimeError)
  expect((caught as AdapterRuntimeError).code).toBe(code)
}

async function expectRejectCode(promise: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown
  try {
    await promise
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(AdapterRuntimeError)
  expect((caught as AdapterRuntimeError).code).toBe(code)
}

let provider: VirtualDeviceProvider

beforeEach(() => {
  provider = new VirtualDeviceProvider({ profiles: PROFILES, now: makeClock(), maxLogs: 200 })
})

describe('VirtualDeviceProvider · 设备生命周期与档案', () => {
  it('启动时无虚拟设备；add 两种 profile 生成 virtual:<profileId>:1 设备键与带序号的默认 displayName', () => {
    expect(provider.list()).toEqual([])
    expect(provider.logs()).toEqual([])

    const qmk = provider.add(QMK)
    const mouse = provider.add(MOUSE)

    expect(qmk.deviceKey).toBe(QMK_KEY)
    expect(qmk.profileId).toBe(QMK)
    expect(qmk.modelId).toBe('virtual.qmk-65')
    expect(qmk.displayName).toBe(`${QMK_DISPLAY} #1`)
    expect(qmk.kind).toBe('keyboard')
    expect(qmk.protocolFamily).toBe('qmk.raw-hid')
    expect(qmk.connected).toBe(true)
    expect(qmk.createdAt).toBe('2026-12-20T00:00:01.000Z')
    expect(qmk.faults).toEqual([])
    // 初始值来自 profile.initialValues
    expect(qmk.values['keyboard.polling_rate']).toBe(1000)
    expect(qmk.values['keyboard.keymap']).toBe('layer0: 65% QMK 布局（模拟）')

    expect(mouse.deviceKey).toBe('virtual:virtual.mouse-gaming:1')
    expect(mouse.profileId).toBe(MOUSE)
    expect(mouse.kind).toBe('mouse')
    expect(mouse.displayName).toBe(`${MOUSE_DISPLAY} #1`)
    expect(mouse.values['mouse.dpi']).toBe(1600)
    expect(mouse.values['mouse.button_mapping']).toContain('left=primary')

    expect(provider.list().map((d) => d.deviceKey)).toEqual([qmk.deviceKey, mouse.deviceKey])
    expect(provider.has(qmk.deviceKey)).toBe(true)
    expect(provider.has('virtual:virtual.qmk-65:9')).toBe(false)
  })

  it('add：同 profile 多次添加时序号递增（移除后不回收），自定义 displayName 生效，不同 profile 各自从 1 计数', () => {
    const first = provider.add(QMK)
    const second = provider.add(QMK)
    const custom = provider.add(MAG, '我的磁轴键盘')

    expect(first.deviceKey).toBe('virtual:virtual.qmk-65:1')
    expect(second.deviceKey).toBe('virtual:virtual.qmk-65:2')
    expect(second.displayName).toBe(`${QMK_DISPLAY} #2`)
    expect(custom.deviceKey).toBe('virtual:virtual.magnetic-75:1')
    expect(custom.displayName).toBe('我的磁轴键盘')

    provider.remove(first.deviceKey)
    provider.remove(second.deviceKey)
    const third = provider.add(QMK)
    expect(third.deviceKey).toBe('virtual:virtual.qmk-65:3')
    expect(third.displayName).toBe(`${QMK_DISPLAY} #3`)

    const wireless = provider.add('virtual.keyboard-wireless')
    expect(wireless.deviceKey).toBe('virtual:virtual.keyboard-wireless:1')
    expect(wireless.displayName).toBe('虚拟无线键盘 · 2.4G #1')
  })

  it('add：未知 profileId 抛 PROFILE_NOT_FOUND 且不创建设备', () => {
    expectThrowCode(() => provider.add('virtual.unknown-99'), 'PROFILE_NOT_FOUND')
    expect(provider.list()).toEqual([])
    expect(provider.logs()).toEqual([])
  })

  it('remove：移除设备并记录 disconnect 日志（ok=true、已移除虚拟设备）；重复移除抛 DEVICE_NOT_FOUND', () => {
    const dev = provider.add(QMK)
    provider.remove(dev.deviceKey)

    expect(provider.has(dev.deviceKey)).toBe(false)
    expect(provider.get(dev.deviceKey)).toBeUndefined()
    expect(provider.profileOf(dev.deviceKey)).toBeUndefined()

    const disconnect = provider.logs().at(-1)!
    expect(disconnect).toMatchObject({
      deviceKey: dev.deviceKey,
      source: 'virtual',
      operation: 'disconnect',
      ok: true,
      message: '已移除虚拟设备',
    })

    expectThrowCode(() => provider.remove(dev.deviceKey), 'DEVICE_NOT_FOUND')
    const failed = provider.logs().at(-1)!
    expect(failed).toMatchObject({ operation: 'disconnect', ok: false, errorCode: 'DEVICE_NOT_FOUND' })
  })

  it('profiles/profileOf：返回校验后的档案；修改返回值不影响 provider', () => {
    expect(provider.profiles().map((p) => p.profileId)).toEqual([
      'virtual.qmk-65',
      'virtual.via-65',
      'virtual.magnetic-75',
      'virtual.keyboard-wireless',
      'virtual.mouse-gaming',
    ])

    const dev = provider.add(MAG)
    const profile = provider.profileOf(dev.deviceKey)!
    expect(profile.profileId).toBe(MAG)
    expect(profile.capabilities.map((c) => c.id)).toContain('keyboard.actuation')
    const capabilityCount = profile.capabilities.length

    profile.displayName = '被外部改坏'
    profile.capabilities.splice(0, 1)
    provider.profiles()[0]!.displayName = '被外部改坏'

    expect(provider.profileOf(dev.deviceKey)!.displayName).toBe(MAG_DISPLAY)
    expect(provider.profileOf(dev.deviceKey)!.capabilities).toHaveLength(capabilityCount)
    expect(provider.get(dev.deviceKey)!.displayName).toBe(`${MAG_DISPLAY} #1`)
    expect(provider.profiles()[0]!.displayName).toBe(QMK_DISPLAY)
    expect(provider.profileOf('virtual:missing:1')).toBeUndefined()
  })

  it('初始化默认值：initialValues 缺省时 numeric 取 options[0] / min / 0，boolean=false，mapping 为空串', async () => {
    const fallback = new VirtualDeviceProvider({ profiles: FALLBACK_PROFILES, now: makeClock() })
    const dev = fallback.add('virtual.fallback-1')

    expect(dev.deviceKey).toBe('virtual:virtual.fallback-1:1')
    expect(dev.displayName).toBe('虚拟默认值键盘 #1')
    expect(dev.values).toEqual({
      'keyboard.polling_rate': 250,
      'keyboard.actuation': 0.2,
      'keyboard.deadband': 0,
      'keyboard.rapid_trigger': false,
      'keyboard.keymap': '',
    })
    expect(await fallback.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(250)
    expect(await fallback.read(dev.deviceKey, 'keyboard.actuation')).toBe(0.2)
    expect(await fallback.read(dev.deviceKey, 'keyboard.deadband')).toBe(0)
    expect(await fallback.read(dev.deviceKey, 'keyboard.rapid_trigger')).toBe(false)
    expect(await fallback.read(dev.deviceKey, 'keyboard.keymap')).toBe('')

    await fallback.write(dev.deviceKey, 'keyboard.deadband', 0.5)
    expect(await fallback.read(dev.deviceKey, 'keyboard.deadband')).toBe(0.5)
  })
})

describe('VirtualDeviceProvider · 连接状态与档案切换', () => {
  it('setConnected：断开后 read/write 均抛 DEVICE_NOT_FOUND 并记失败日志，重连后恢复读写', async () => {
    const dev = provider.add(QMK)
    provider.setConnected(dev.deviceKey, false)
    expect(provider.get(dev.deviceKey)!.connected).toBe(false)

    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'DEVICE_NOT_FOUND')
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500), 'DEVICE_NOT_FOUND')

    const failed = provider.logs().slice(-2)
    expect(failed.map((l) => l.operation)).toEqual(['read', 'write'])
    expect(failed.every((l) => l.ok === false && l.errorCode === 'DEVICE_NOT_FOUND')).toBe(true)
    // 断开期间写入没有生效
    expect(provider.get(dev.deviceKey)!.values['keyboard.polling_rate']).toBe(1000)

    provider.setConnected(dev.deviceKey, true)
    expect(provider.get(dev.deviceKey)!.connected).toBe(true)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(1000)
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)

    const lifecycle = provider.logs().filter((l) => l.operation === 'connect' || l.operation === 'disconnect')
    expect(lifecycle.map((l) => l.operation)).toEqual(['connect', 'disconnect', 'connect'])
    expect(lifecycle.every((l) => l.ok)).toBe(true)
  })

  it('read/write：不存在的设备抛 DEVICE_NOT_FOUND 并记录 ok=false 日志', async () => {
    const ghostKey = 'virtual:virtual.qmk-65:9'
    await expectRejectCode(provider.read(ghostKey, 'keyboard.polling_rate'), 'DEVICE_NOT_FOUND')
    await expectRejectCode(provider.write(ghostKey, 'keyboard.polling_rate', 500), 'DEVICE_NOT_FOUND')

    const logs = provider.logs()
    expect(logs).toHaveLength(2)
    expect(logs[0]).toMatchObject({
      deviceKey: ghostKey,
      source: 'virtual',
      operation: 'read',
      capabilityId: 'keyboard.polling_rate',
      ok: false,
      errorCode: 'DEVICE_NOT_FOUND',
    })
    expect(logs[1]).toMatchObject({ operation: 'write', ok: false, errorCode: 'DEVICE_NOT_FOUND' })
  })

  it('switchProfile：保留 deviceKey/序号与 createdAt，重置值、故障、禁用与范围，并更新型号/显示名/能力/功能', async () => {
    const dev = provider.add(QMK)
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    provider.setCapabilityEnabled(dev.deviceKey, 'keyboard.keymap', false)
    provider.setCapabilityRange(dev.deviceKey, 'keyboard.polling_rate', { min: 125, max: 250 })
    provider.setFault(dev.deviceKey, 'write-rejected', 'keyboard.polling_rate', 5)

    provider.switchProfile(dev.deviceKey, MAG)
    let switched = provider.get(dev.deviceKey)!
    expect(switched.deviceKey).toBe(dev.deviceKey)
    expect(switched.profileId).toBe(MAG)
    expect(switched.modelId).toBe('virtual.magnetic-75')
    expect(switched.kind).toBe('keyboard')
    expect(switched.protocolFamily).toBe('virtual.hid')
    expect(switched.displayName).toBe(`${MAG_DISPLAY} #1`)
    expect(switched.connected).toBe(true)
    expect(switched.createdAt).toBe(dev.createdAt)
    expect(switched.faults).toEqual([])
    expect(switched.values).toEqual({
      'keyboard.actuation': 1.5,
      'keyboard.rapid_trigger': true,
      'keyboard.deadband': 0.16,
      'keyboard.polling_rate': 1000,
      'keyboard.keymap': 'layer0: 75% 磁轴布局（模拟）',
      'keyboard.socd': true,
      'keyboard.dks': 0,
    })
    expect(switched.capabilities.map((c) => c.id)).toEqual([
      'keyboard.actuation',
      'keyboard.rapid_trigger',
      'keyboard.deadband',
      'keyboard.polling_rate',
      'keyboard.keymap',
      'keyboard.socd',
      'keyboard.dks',
    ])
    // 原禁用与范围覆盖没有带过来
    expect(switched.capabilities.find((c) => c.id === 'keyboard.keymap')).toBeDefined()
    const polling = switched.capabilities.find((c) => c.id === 'keyboard.polling_rate')!
    expect(polling.options).toEqual([1000, 2000, 4000, 8000])
    expect(polling.min).toBeUndefined()
    expect(polling.max).toBeUndefined()
    // 新档案初始值可读，旧值 500 已丢弃
    expect(await provider.read(dev.deviceKey, 'keyboard.actuation')).toBe(1.5)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(1000)

    // 再切到鼠标档案：键盘能力消失、设备键/后缀保留
    provider.switchProfile(dev.deviceKey, MOUSE)
    switched = provider.get(dev.deviceKey)!
    expect(switched.deviceKey).toBe(dev.deviceKey)
    expect(switched.profileId).toBe(MOUSE)
    expect(switched.modelId).toBe('virtual.mouse-gaming')
    expect(switched.kind).toBe('mouse')
    expect(switched.displayName).toBe(`${MOUSE_DISPLAY} #1`)
    expect(Object.keys(switched.values).sort()).toEqual(['mouse.button_mapping', 'mouse.dpi', 'mouse.polling_rate'])
    expect(await provider.read(dev.deviceKey, 'mouse.dpi')).toBe(1600)
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.actuation'), 'UNSUPPORTED_CAPABILITY')

    const modelLogs = provider.logs().filter((l) => l.operation === 'model')
    expect(modelLogs.at(-1)).toMatchObject({ deviceKey: dev.deviceKey, ok: true, source: 'virtual' })
    expect(modelLogs.at(-1)!.message).toContain('切换虚拟档案')
  })

  it('switchProfile：未知 profileId 抛 PROFILE_NOT_FOUND 且保持设备原状态', async () => {
    const dev = provider.add(MAG)
    await provider.write(dev.deviceKey, 'keyboard.actuation', 2)

    expectThrowCode(() => provider.switchProfile(dev.deviceKey, 'virtual.missing'), 'PROFILE_NOT_FOUND')
    const unchanged = provider.get(dev.deviceKey)!
    expect(unchanged.profileId).toBe(MAG)
    expect(unchanged.values['keyboard.actuation']).toBe(2)
    expect(unchanged.displayName).toBe(`${MAG_DISPLAY} #1`)
    expect(unchanged.faults).toEqual([])

    const failed = provider.logs().at(-1)!
    expect(failed).toMatchObject({ operation: 'model', ok: false, errorCode: 'PROFILE_NOT_FOUND' })

    expectThrowCode(() => provider.switchProfile('virtual:none:1', MAG), 'DEVICE_NOT_FOUND')
  })
})

describe('VirtualDeviceProvider · 能力开关与范围', () => {
  it('setCapabilityEnabled：禁用后 read/write 抛 UNSUPPORTED_CAPABILITY、view 不再列出，重新启用恢复', async () => {
    const dev = provider.add(MAG)
    provider.setCapabilityEnabled(dev.deviceKey, 'keyboard.actuation', false)

    let view = provider.get(dev.deviceKey)!
    expect(view.capabilities.map((c) => c.id)).not.toContain('keyboard.actuation')
    expect(view.capabilities.map((c) => c.id)).toContain('keyboard.deadband')
    expect(view.capabilities).toHaveLength(6)
    // 值仍保留但不允许通过读写接口访问
    expect(view.values['keyboard.actuation']).toBe(1.5)

    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.actuation'), 'UNSUPPORTED_CAPABILITY')
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.actuation', 2), 'UNSUPPORTED_CAPABILITY')
    // 其它能力不受影响
    expect(await provider.read(dev.deviceKey, 'keyboard.deadband')).toBe(0.16)
    expect(provider.get(dev.deviceKey)!.values['keyboard.actuation']).toBe(1.5)

    provider.setCapabilityEnabled(dev.deviceKey, 'keyboard.actuation', true)
    view = provider.get(dev.deviceKey)!
    expect(view.capabilities.map((c) => c.id)).toContain('keyboard.actuation')
    expect(await provider.read(dev.deviceKey, 'keyboard.actuation')).toBe(1.5)
    await provider.write(dev.deviceKey, 'keyboard.actuation', 2)
    expect(await provider.read(dev.deviceKey, 'keyboard.actuation')).toBe(2)

    const modelLogs = provider.logs().filter((l) => l.operation === 'model')
    expect(modelLogs).toHaveLength(2)
    expect(modelLogs[0]).toMatchObject({ capabilityId: 'keyboard.actuation', ok: true })
    expect(modelLogs[0]!.message).toContain('禁用')
    expect(modelLogs[1]).toMatchObject({ capabilityId: 'keyboard.actuation', ok: true })
    expect(modelLogs[1]!.message).toContain('启用')
  })

  it('setCapabilityEnabled / setCapabilityRange：profile 中不存在的能力与非数值能力均拒绝', () => {
    const dev = provider.add(QMK)

    expectThrowCode(() => provider.setCapabilityEnabled(dev.deviceKey, 'mouse.dpi', false), 'UNSUPPORTED_CAPABILITY')
    expectThrowCode(() => provider.setCapabilityRange(dev.deviceKey, 'mouse.dpi', { min: 1 }), 'UNSUPPORTED_CAPABILITY')
    // keyboard.keymap 是 mapping（非 numeric）
    expectThrowCode(() => provider.setCapabilityRange(dev.deviceKey, 'keyboard.keymap', { min: 1 }), 'UNSUPPORTED_CAPABILITY')

    expect(provider.get(dev.deviceKey)!.capabilities.map((c) => c.id)).toEqual([
      'keyboard.polling_rate',
      'keyboard.keymap',
    ])

    const failed = provider.logs().filter((l) => l.operation === 'model' && !l.ok)
    expect(failed).toHaveLength(3)
    expect(failed.every((l) => l.errorCode === 'UNSUPPORTED_CAPABILITY')).toBe(true)
  })

  it('setCapabilityRange：覆盖 min/max/step 并合并生效（view 同步）；越界写入拒绝、边界合法写入通过', async () => {
    const dev = provider.add(MOUSE) // mouse.dpi 原范围 100–26000、step 100，初始 1600
    provider.setCapabilityRange(dev.deviceKey, 'mouse.dpi', { min: 800, max: 3200, step: 200 })

    let dpi = provider.get(dev.deviceKey)!.capabilities.find((c) => c.id === 'mouse.dpi')!
    expect(dpi).toMatchObject({ min: 800, max: 3200, step: 200 })

    // 合并覆盖：只给 step 时 min/max 保持
    provider.setCapabilityRange(dev.deviceKey, 'mouse.dpi', { step: 50 })
    dpi = provider.get(dev.deviceKey)!.capabilities.find((c) => c.id === 'mouse.dpi')!
    expect(dpi).toMatchObject({ min: 800, max: 3200, step: 50 })

    // 越界写入拒绝（旧范围与 profile 原范围都不再生效）
    await expectRejectCode(provider.write(dev.deviceKey, 'mouse.dpi', 4000), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(dev.deviceKey, 'mouse.dpi', 700), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(dev.deviceKey, 'mouse.dpi', 100), 'WRITE_REJECTED')
    expect(await provider.read(dev.deviceKey, 'mouse.dpi')).toBe(1600)

    // 新边界合法
    await provider.write(dev.deviceKey, 'mouse.dpi', 3200)
    expect(await provider.read(dev.deviceKey, 'mouse.dpi')).toBe(3200)
    await provider.write(dev.deviceKey, 'mouse.dpi', 800)
    expect(await provider.read(dev.deviceKey, 'mouse.dpi')).toBe(800)

    const modelLogs = provider.logs().filter((l) => l.operation === 'model' && l.capabilityId === 'mouse.dpi')
    expect(modelLogs).toHaveLength(2)
    expect(modelLogs.every((l) => l.ok)).toBe(true)
    expect(modelLogs.every((l) => l.message.includes('能力范围'))).toBe(true)
  })

  it('setCapabilityRange：校验 step>0、有效 min<=max 与有限数字，失败不修改已保存的范围', () => {
    const dev = provider.add(MAG) // keyboard.actuation 原范围 0.1–4、step 0.1

    expectThrowCode(() => provider.setCapabilityRange(dev.deviceKey, 'keyboard.actuation', { step: 0 }), 'WRITE_REJECTED')
    expectThrowCode(() => provider.setCapabilityRange(dev.deviceKey, 'keyboard.actuation', { step: -0.1 }), 'WRITE_REJECTED')
    expectThrowCode(() => provider.setCapabilityRange(dev.deviceKey, 'keyboard.actuation', { min: 3, max: 2 }), 'WRITE_REJECTED')
    // 与 profile 原 min 0.1 合并后 min(0.1) > max(0.05)：拒绝
    expectThrowCode(() => provider.setCapabilityRange(dev.deviceKey, 'keyboard.actuation', { max: 0.05 }), 'WRITE_REJECTED')
    expectThrowCode(
      () => provider.setCapabilityRange(dev.deviceKey, 'keyboard.actuation', { min: Number.NaN }),
      'WRITE_REJECTED',
    )

    let actuation = provider.get(dev.deviceKey)!.capabilities.find((c) => c.id === 'keyboard.actuation')!
    expect(actuation).toMatchObject({ min: 0.1, max: 4, step: 0.1 })

    // 先合法覆盖 min=1，再单独把 max 设为 0.5 → 合并后 1 > 0.5 拒绝，原覆盖保持
    provider.setCapabilityRange(dev.deviceKey, 'keyboard.actuation', { min: 1 })
    expectThrowCode(() => provider.setCapabilityRange(dev.deviceKey, 'keyboard.actuation', { max: 0.5 }), 'WRITE_REJECTED')
    actuation = provider.get(dev.deviceKey)!.capabilities.find((c) => c.id === 'keyboard.actuation')!
    expect(actuation).toMatchObject({ min: 1, max: 4, step: 0.1 })

    const failed = provider.logs().filter((l) => l.operation === 'model' && !l.ok)
    expect(failed).toHaveLength(6)
    expect(failed.every((l) => l.errorCode === 'WRITE_REJECTED')).toBe(true)
    expect(provider.logs().filter((l) => l.operation === 'model' && l.ok)).toHaveLength(1)
  })
})

describe('VirtualDeviceProvider · 写入校验', () => {
  it('write 校验：numeric 拒绝非有限数、非数字、不在 options、越界；拒绝时值不变', async () => {
    const qmk = provider.add(QMK) // keyboard.polling_rate options 125/250/500/1000，初始 1000
    const mag = provider.add(MAG) // keyboard.actuation 0.1–4，初始 1.5

    await expectRejectCode(provider.write(qmk.deviceKey, 'keyboard.polling_rate', 300), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(qmk.deviceKey, 'keyboard.polling_rate', 0), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(qmk.deviceKey, 'keyboard.polling_rate', Number.NaN), 'WRITE_REJECTED')
    await expectRejectCode(
      provider.write(qmk.deviceKey, 'keyboard.polling_rate', Number.POSITIVE_INFINITY),
      'WRITE_REJECTED',
    )
    await expectRejectCode(provider.write(qmk.deviceKey, 'keyboard.polling_rate', false), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(mag.deviceKey, 'keyboard.actuation', 4.1), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(mag.deviceKey, 'keyboard.actuation', 0.05), 'WRITE_REJECTED')

    expect(await provider.read(qmk.deviceKey, 'keyboard.polling_rate')).toBe(1000)
    expect(await provider.read(mag.deviceKey, 'keyboard.actuation')).toBe(1.5)

    await provider.write(qmk.deviceKey, 'keyboard.polling_rate', 250)
    await provider.write(mag.deviceKey, 'keyboard.actuation', 2)
    expect(await provider.read(qmk.deviceKey, 'keyboard.polling_rate')).toBe(250)
    expect(await provider.read(mag.deviceKey, 'keyboard.actuation')).toBe(2)

    const rejected = provider.logs().filter((l) => l.operation === 'write' && !l.ok)
    expect(rejected).toHaveLength(7)
    expect(rejected.every((l) => l.errorCode === 'WRITE_REJECTED')).toBe(true)
    const accepted = provider.logs().filter((l) => l.operation === 'write' && l.ok)
    expect(accepted.map((l) => l.value)).toEqual([250, 2])
  })

  it('write 校验：mapping 与只读能力写入一律 WRITE_REJECTED；boolean 非布尔拒绝、布尔写入生效', async () => {
    const qmk = provider.add(QMK)
    const mag = provider.add(MAG)

    await expectRejectCode(provider.write(qmk.deviceKey, 'keyboard.keymap', 1), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(mag.deviceKey, 'keyboard.keymap', true), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(mag.deviceKey, 'keyboard.rapid_trigger', 1), 'WRITE_REJECTED')
    // keyboard.socd（只读 boolean）与 keyboard.dks（只读 numeric）不可写
    await expectRejectCode(provider.write(mag.deviceKey, 'keyboard.socd', true), 'WRITE_REJECTED')
    await expectRejectCode(provider.write(mag.deviceKey, 'keyboard.dks', 1), 'WRITE_REJECTED')

    await provider.write(mag.deviceKey, 'keyboard.rapid_trigger', false)
    expect(await provider.read(mag.deviceKey, 'keyboard.rapid_trigger')).toBe(false)
    // 只读能力仍可读（mapping 返回字符串、boolean 返回布尔）
    expect(await provider.read(qmk.deviceKey, 'keyboard.keymap')).toBe('layer0: 65% QMK 布局（模拟）')
    expect(await provider.read(mag.deviceKey, 'keyboard.socd')).toBe(true)
    expect(await provider.read(mag.deviceKey, 'keyboard.dks')).toBe(0)

    const rejected = provider.logs().filter((l) => l.operation === 'write' && !l.ok)
    expect(rejected).toHaveLength(5)
    expect(rejected.every((l) => l.errorCode === 'WRITE_REJECTED')).toBe(true)
  })

  it('read/write：能力不存在或被禁用均抛 UNSUPPORTED_CAPABILITY 并记日志', async () => {
    const dev = provider.add(QMK)
    // QMK 档案没有 mouse.dpi
    await expectRejectCode(provider.read(dev.deviceKey, 'mouse.dpi'), 'UNSUPPORTED_CAPABILITY')
    await expectRejectCode(provider.write(dev.deviceKey, 'mouse.dpi', 800), 'UNSUPPORTED_CAPABILITY')
    provider.setCapabilityEnabled(dev.deviceKey, 'keyboard.polling_rate', false)
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'UNSUPPORTED_CAPABILITY')
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500), 'UNSUPPORTED_CAPABILITY')

    const unsupported = provider.logs().filter((l) => l.operation === 'read' || l.operation === 'write')
    expect(unsupported).toHaveLength(4)
    expect(unsupported.every((l) => !l.ok && l.errorCode === 'UNSUPPORTED_CAPABILITY')).toBe(true)
    expect(unsupported.every((l) => l.capabilityId !== undefined)).toBe(true)
  })
})

describe('VirtualDeviceProvider · 故障注入', () => {
  it('write-rejected 故障：抛 WRITE_REJECTED 并记 errorCode，值不变；remaining=1 消耗后可写', async () => {
    const dev = provider.add(QMK)
    provider.setFault(dev.deviceKey, 'write-rejected', 'keyboard.polling_rate', 1)

    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500), 'WRITE_REJECTED')
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(1000)

    const rejectLog = provider.logs().find((l) => l.operation === 'write' && !l.ok)!
    expect(rejectLog).toMatchObject({
      deviceKey: dev.deviceKey,
      capabilityId: 'keyboard.polling_rate',
      errorCode: 'WRITE_REJECTED',
      ok: false,
      source: 'virtual',
    })
    // remaining=1 已消耗
    expect(provider.get(dev.deviceKey)!.faults).toEqual([])
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)
  })

  it('write-ignored 故障：不修改存储值、log ok=true 且 message 含 ignored；第二次写入成功', async () => {
    const dev = provider.add(QMK)
    provider.setFault(dev.deviceKey, 'write-ignored', 'keyboard.polling_rate', 1)

    // write 类故障不作用于读取、不被读取消耗
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(1000)
    expect(provider.get(dev.deviceKey)!.faults).toHaveLength(1)

    await expect(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)).resolves.toBeUndefined()
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(1000)

    const firstWrite = provider.logs().filter((l) => l.operation === 'write')[0]!
    expect(firstWrite.ok).toBe(true)
    expect(firstWrite.message).toContain('ignored')
    expect(firstWrite.value).toBe(500)
    expect(firstWrite.errorCode).toBeUndefined()
    expect(provider.get(dev.deviceKey)!.faults).toEqual([])

    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)
    const secondWrite = provider.logs().filter((l) => l.operation === 'write')[1]!
    expect(secondWrite.ok).toBe(true)
    expect(secondWrite.message).not.toContain('ignored')
  })

  it('read-timeout 故障：抛 PROTOCOL_TIMEOUT 并消耗剩余次数；不作用于写入', async () => {
    const dev = provider.add(QMK)
    provider.setFault(dev.deviceKey, 'read-timeout', 'keyboard.polling_rate', 1)

    // read 类故障不影响写入，也不被写入消耗
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(provider.get(dev.deviceKey)!.faults).toHaveLength(1)

    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'PROTOCOL_TIMEOUT')
    const log = provider.logs().find((l) => l.operation === 'read')!
    expect(log).toMatchObject({ ok: false, errorCode: 'PROTOCOL_TIMEOUT' })
    expect(provider.get(dev.deviceKey)!.faults).toEqual([])
    expect(provider.get(dev.deviceKey)!.connected).toBe(true)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)
  })

  it('write-timeout 故障：抛 PROTOCOL_TIMEOUT，值不变；按 remaining 次数消耗', async () => {
    const dev = provider.add(QMK)
    provider.setFault(dev.deviceKey, 'write-timeout', 'keyboard.polling_rate', 2)

    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500), 'PROTOCOL_TIMEOUT')
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500), 'PROTOCOL_TIMEOUT')
    expect(provider.get(dev.deviceKey)!.values['keyboard.polling_rate']).toBe(1000)
    expect(provider.get(dev.deviceKey)!.faults).toEqual([])

    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)

    const logs = provider.logs().filter((l) => l.operation === 'write')
    expect(logs.slice(0, 2).every((l) => !l.ok && l.errorCode === 'PROTOCOL_TIMEOUT')).toBe(true)
    expect(logs[2]).toMatchObject({ ok: true, value: 500 })
  })

  it('device-busy 故障：读与写均抛 INTERFACE_BUSY；remaining=null 持续生效', async () => {
    const dev = provider.add(MAG)
    provider.setFault(dev.deviceKey, 'device-busy', undefined, null)

    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.actuation'), 'INTERFACE_BUSY')
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.actuation', 2), 'INTERFACE_BUSY')
    // 持续生效，不会消耗
    expect(provider.get(dev.deviceKey)!.faults).toEqual([{ kind: 'device-busy', remaining: null }])
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.deadband'), 'INTERFACE_BUSY')
    expect(provider.get(dev.deviceKey)!.connected).toBe(true)
    expect(provider.get(dev.deviceKey)!.values['keyboard.actuation']).toBe(1.5)

    const logs = provider.logs().filter((l) => l.operation === 'read' || l.operation === 'write')
    expect(logs).toHaveLength(3)
    expect(logs.every((l) => !l.ok && l.errorCode === 'INTERFACE_BUSY')).toBe(true)
  })

  it('invalid-data 故障：读取抛 INVALID_DATA；不影响写入、不被写入消耗', async () => {
    const dev = provider.add(QMK)
    provider.setFault(dev.deviceKey, 'invalid-data', undefined, null)

    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'INVALID_DATA')
    const readLog = provider.logs().find((l) => l.operation === 'read')!
    expect(readLog).toMatchObject({ ok: false, errorCode: 'INVALID_DATA' })

    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(provider.get(dev.deviceKey)!.values['keyboard.polling_rate']).toBe(500)
    expect(provider.get(dev.deviceKey)!.faults).toEqual([{ kind: 'invalid-data', remaining: null }])

    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'INVALID_DATA')
    provider.clearFaults(dev.deviceKey)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)
  })

  it('disconnect 故障（read）：命中后设备变为未连接并抛 DEVICE_NOT_FOUND；重连后恢复', async () => {
    const dev = provider.add(QMK)
    provider.setFault(dev.deviceKey, 'disconnect', 'keyboard.polling_rate', 1)

    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'DEVICE_NOT_FOUND')
    let view = provider.get(dev.deviceKey)!
    expect(view.connected).toBe(false)
    expect(view.faults).toEqual([]) // remaining=1 已消耗

    // 未连接期间写入被拒绝且不生效
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500), 'DEVICE_NOT_FOUND')
    expect(provider.get(dev.deviceKey)!.values['keyboard.polling_rate']).toBe(1000)

    const failedRead = provider.logs().find((l) => l.operation === 'read' && !l.ok)!
    expect(failedRead.errorCode).toBe('DEVICE_NOT_FOUND')
    expect(failedRead.message).toContain('断开')
    const failedWrite = provider.logs().find((l) => l.operation === 'write' && !l.ok)!
    expect(failedWrite.errorCode).toBe('DEVICE_NOT_FOUND')
    expect(failedWrite.message).toContain('未连接')

    provider.setConnected(dev.deviceKey, true)
    view = provider.get(dev.deviceKey)!
    expect(view.connected).toBe(true)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(1000)
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)
  })

  it('disconnect 故障（write）：命中后设备变为未连接并抛 DEVICE_NOT_FOUND，值未写入', async () => {
    const dev = provider.add(MAG)
    await provider.write(dev.deviceKey, 'keyboard.actuation', 2)
    provider.setFault(dev.deviceKey, 'disconnect', undefined, null)

    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.actuation', 3), 'DEVICE_NOT_FOUND')
    const view = provider.get(dev.deviceKey)!
    expect(view.connected).toBe(false)
    expect(view.values['keyboard.actuation']).toBe(2)
    // remaining=null 持续：重连后读仍会再次断开
    expect(view.faults).toEqual([{ kind: 'disconnect', remaining: null }])

    provider.setConnected(dev.deviceKey, true)
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.actuation'), 'DEVICE_NOT_FOUND')
    expect(provider.get(dev.deviceKey)!.connected).toBe(false)
    const writeLog = provider.logs().find((l) => l.operation === 'write' && !l.ok)!
    expect(writeLog).toMatchObject({ ok: false, errorCode: 'DEVICE_NOT_FOUND', value: 3 })
    expect(writeLog.message).toContain('断开')
  })

  it('remaining：1 一次性消耗、>1 逐次递减、null 持续生效直到 clearFaults', async () => {
    const dev = provider.add(QMK)
    provider.setFault(dev.deviceKey, 'write-rejected', 'keyboard.polling_rate', 2)
    expect(provider.get(dev.deviceKey)!.faults).toEqual([
      { kind: 'write-rejected', capabilityId: 'keyboard.polling_rate', remaining: 2 },
    ])

    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500), 'WRITE_REJECTED')
    expect(provider.get(dev.deviceKey)!.faults[0]!.remaining).toBe(1)
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 500), 'WRITE_REJECTED')
    expect(provider.get(dev.deviceKey)!.faults).toEqual([])
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)

    provider.setFault(dev.deviceKey, 'read-timeout', 'keyboard.polling_rate', null)
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'PROTOCOL_TIMEOUT')
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'PROTOCOL_TIMEOUT')
    expect(provider.get(dev.deviceKey)!.faults).toEqual([
      { kind: 'read-timeout', capabilityId: 'keyboard.polling_rate', remaining: null },
    ])
    provider.clearFaults(dev.deviceKey)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)
  })

  it('setFault 替换语义：同 capability 替换旧 fault；缺省 capabilityId 清空全部并设 scope=all；none 等同 clearFaults', async () => {
    const dev = provider.add(MAG)

    provider.setFault(dev.deviceKey, 'write-rejected', 'keyboard.actuation', 5)
    provider.setFault(dev.deviceKey, 'write-timeout', 'keyboard.actuation', 3)
    expect(provider.get(dev.deviceKey)!.faults).toEqual([
      { kind: 'write-timeout', capabilityId: 'keyboard.actuation', remaining: 3 },
    ])

    provider.setFault(dev.deviceKey, 'read-timeout', 'keyboard.deadband', null)
    expect(provider.get(dev.deviceKey)!.faults).toHaveLength(2)

    // 缺省 capabilityId：清空全部，只留 scope=all
    provider.setFault(dev.deviceKey, 'device-busy', undefined, null)
    expect(provider.get(dev.deviceKey)!.faults).toEqual([{ kind: 'device-busy', remaining: null }])

    // 在 scope=all 之上追加指定 capability 的 fault，二者并存
    provider.setFault(dev.deviceKey, 'write-rejected', 'keyboard.actuation', null)
    expect(provider.get(dev.deviceKey)!.faults).toEqual([
      { kind: 'device-busy', remaining: null },
      { kind: 'write-rejected', capabilityId: 'keyboard.actuation', remaining: null },
    ])

    // 读 actuation：指定 capability 的 fault 是 write 类、不作用于读取 → 落到 scope=all device-busy
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.actuation'), 'INTERFACE_BUSY')
    // 写 actuation：优先命中更具体的 write-rejected，而不是 scope=all
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.actuation', 2), 'WRITE_REJECTED')
    // 其它能力读写仍命中 scope=all
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.deadband'), 'INTERFACE_BUSY')
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.deadband', 0.2), 'INTERFACE_BUSY')

    // kind='none' 等同 clearFaults
    provider.setFault(dev.deviceKey, 'none')
    expect(provider.get(dev.deviceKey)!.faults).toEqual([])
    const faultLogs = provider.logs().filter((l) => l.operation === 'fault')
    expect(faultLogs.at(-1)).toMatchObject({ ok: true, message: '已清除全部故障', source: 'virtual' })
    expect(await provider.read(dev.deviceKey, 'keyboard.actuation')).toBe(1.5)

    // 非法 remaining 拒绝且不改动故障
    expectThrowCode(() => provider.setFault(dev.deviceKey, 'device-busy', undefined, 0), 'INVALID_DATA')
    expect(provider.get(dev.deviceKey)!.faults).toEqual([])
    expect(provider.logs().at(-1)).toMatchObject({ operation: 'fault', ok: false, errorCode: 'INVALID_DATA' })
  })
})

describe('VirtualDeviceProvider · 日志、快照与重置', () => {
  it('clearFaults：清除全部故障、恢复读写并记录 fault 日志；不存在设备抛 DEVICE_NOT_FOUND', async () => {
    const dev = provider.add(QMK)
    provider.setFault(dev.deviceKey, 'read-timeout', undefined, null)
    provider.setFault(dev.deviceKey, 'write-rejected', 'keyboard.polling_rate', null)
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'PROTOCOL_TIMEOUT')

    provider.clearFaults(dev.deviceKey)
    expect(provider.get(dev.deviceKey)!.faults).toEqual([])
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(1000)
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(await provider.read(dev.deviceKey, 'keyboard.polling_rate')).toBe(500)

    const clearLog = provider.logs().filter((l) => l.operation === 'fault').at(-1)!
    expect(clearLog).toMatchObject({ ok: true, message: '已清除全部故障', source: 'virtual' })

    expectThrowCode(() => provider.clearFaults('virtual:none:1'), 'DEVICE_NOT_FOUND')
    expectThrowCode(() => provider.setFault('virtual:none:1', 'device-busy'), 'DEVICE_NOT_FOUND')
    expectThrowCode(() => provider.setCapabilityEnabled('virtual:none:1', 'keyboard.keymap', false), 'DEVICE_NOT_FOUND')
    expectThrowCode(() => provider.setConnected('virtual:none:1', false), 'DEVICE_NOT_FOUND')
  })

  it('logs：按时间顺序旧→新记录 at/deviceKey/source/operation/capabilityId/ok/message/value，且每条满足契约', async () => {
    const dev = provider.add(QMK)
    await provider.read(dev.deviceKey, 'keyboard.polling_rate')
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    await expectRejectCode(provider.write(dev.deviceKey, 'keyboard.polling_rate', 300), 'WRITE_REJECTED')

    const logs = provider.logs()
    expect(logs.map((l) => l.operation)).toEqual(['connect', 'read', 'write', 'write'])
    expect(logs.map((l) => l.at)).toEqual([
      '2026-12-20T00:00:02.000Z',
      '2026-12-20T00:00:03.000Z',
      '2026-12-20T00:00:04.000Z',
      '2026-12-20T00:00:05.000Z',
    ])
    expect(logs[0]).toMatchObject({ deviceKey: dev.deviceKey, source: 'virtual', operation: 'connect', ok: true })
    expect(logs[1]).toMatchObject({
      operation: 'read',
      capabilityId: 'keyboard.polling_rate',
      ok: true,
      value: 1000,
      message: '读取成功',
    })
    expect(logs[2]).toMatchObject({
      operation: 'write',
      capabilityId: 'keyboard.polling_rate',
      ok: true,
      value: 500,
      message: '写入成功',
    })
    expect(logs[3]).toMatchObject({
      operation: 'write',
      capabilityId: 'keyboard.polling_rate',
      ok: false,
      errorCode: 'WRITE_REJECTED',
      value: 300,
    })
    // 旧→新
    expect(Date.parse(logs[0]!.at)).toBeLessThan(Date.parse(logs[1]!.at))
    expect(Date.parse(logs[2]!.at)).toBeLessThan(Date.parse(logs[3]!.at))
    for (const entry of logs) expect(platformLogEntrySchema.safeParse(entry).success).toBe(true)

    // 返回副本：修改不影响内部
    logs.pop()
    expect(provider.logs()).toHaveLength(4)
  })

  it('clearLogs 清空日志；maxLogs 截断保留最新；reset 清空设备/故障/日志并留下 reset 日志', async () => {
    const dev = provider.add(QMK)
    await provider.read(dev.deviceKey, 'keyboard.polling_rate')
    provider.clearLogs()
    expect(provider.logs()).toEqual([])

    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    expect(provider.logs().map((l) => l.operation)).toEqual(['write'])

    // maxLogs=3：超出丢最旧
    const small = new VirtualDeviceProvider({ profiles: PROFILES, now: makeClock(), maxLogs: 3 })
    const qmk = small.add(QMK) // connect
    await small.read(qmk.deviceKey, 'keyboard.polling_rate') // read (1000)
    await small.write(qmk.deviceKey, 'keyboard.polling_rate', 500) // write
    await small.read(qmk.deviceKey, 'keyboard.polling_rate') // read (500) → 挤掉 connect
    const kept = small.logs()
    expect(kept).toHaveLength(3)
    expect(kept.map((l) => l.operation)).toEqual(['read', 'write', 'read'])
    expect(kept[0]!.value).toBe(1000)
    expect(kept[2]!.value).toBe(500)

    // reset：清空设备/故障/日志，仅保留一条 reset 日志
    provider.setFault(dev.deviceKey, 'device-busy', undefined, null)
    expect(provider.logs().length).toBeGreaterThan(0)
    provider.reset()
    expect(provider.list()).toEqual([])
    expect(provider.has(dev.deviceKey)).toBe(false)
    expect(provider.get(dev.deviceKey)).toBeUndefined()

    const after = provider.logs()
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({
      operation: 'reset',
      source: 'virtual',
      ok: true,
      deviceKey: 'virtual:*',
      message: '已重置虚拟实验室',
    })
    expect(platformLogEntrySchema.safeParse(after[0]).success).toBe(true)

    // reset 后序号重新从 1 开始，无残留故障/值
    const readded = provider.add(QMK)
    expect(readded.deviceKey).toBe(QMK_KEY)
    expect(readded.displayName).toBe(`${QMK_DISPLAY} #1`)
    expect(readded.faults).toEqual([])
    expect(readded.values['keyboard.polling_rate']).toBe(1000)
    expect(provider.logs()).toHaveLength(2)
  })

  it('snapshot：可被 virtualLabStateSchema 严格解析，且是互不影响的副本', async () => {
    const dev = provider.add(MAG)
    provider.setCapabilityRange(dev.deviceKey, 'keyboard.actuation', { min: 0.5, max: 3 })
    provider.setCapabilityEnabled(dev.deviceKey, 'keyboard.socd', false)
    provider.setFault(dev.deviceKey, 'read-timeout', undefined, 2)
    await provider.write(dev.deviceKey, 'keyboard.actuation', 2)

    const snapshot = provider.snapshot()
    const parsed = virtualLabStateSchema.parse(snapshot)
    expect(parsed.profiles).toHaveLength(5)
    expect(parsed.devices).toHaveLength(1)
    expect(parsed.devices[0]!.deviceKey).toBe(dev.deviceKey)
    expect(parsed.devices[0]!.capabilities.map((c) => c.id)).not.toContain('keyboard.socd')
    expect(parsed.devices[0]!.capabilities.find((c) => c.id === 'keyboard.actuation')).toMatchObject({
      min: 0.5,
      max: 3,
      step: 0.1,
    })
    expect(parsed.devices[0]!.values['keyboard.actuation']).toBe(2)
    expect(parsed.devices[0]!.faults).toEqual([{ kind: 'read-timeout', remaining: 2 }])
    expect(parsed.logs).toHaveLength(provider.logs().length)
    expect(parsed.logs.some((l) => l.operation === 'write' && l.ok)).toBe(true)

    // 修改快照/视图不影响 provider 内部
    snapshot.devices[0]!.values['keyboard.actuation'] = 999
    snapshot.devices[0]!.faults.length = 0
    snapshot.logs.length = 0
    snapshot.profiles[0]!.displayName = '被外部改坏'
    const live = provider.get(dev.deviceKey)!
    expect(live.values['keyboard.actuation']).toBe(2)
    expect(live.faults).toEqual([{ kind: 'read-timeout', remaining: 2 }])
    expect(provider.logs().length).toBeGreaterThan(0)
    expect(provider.profiles()[0]!.displayName).toBe(QMK_DISPLAY)
    // 每个设备视图也满足契约
    for (const view of provider.list()) expect(virtualDeviceViewSchema.safeParse(view).success).toBe(true)
  })

  it('只使用内存：不改动 profile 源文件与目录、实例间状态隔离', async () => {
    const beforeEntries = readdirSync(CATALOG_DIR).sort()
    const beforeRaw = readFileSync(PROFILES_PATH, 'utf8')

    const other = new VirtualDeviceProvider({ profiles: PROFILES, now: makeClock() })
    const dev = provider.add(QMK)
    await provider.write(dev.deviceKey, 'keyboard.polling_rate', 500)
    await provider.read(dev.deviceKey, 'keyboard.polling_rate')
    provider.setFault(dev.deviceKey, 'device-busy', undefined, null)
    await expectRejectCode(provider.read(dev.deviceKey, 'keyboard.polling_rate'), 'INTERFACE_BUSY')
    provider.clearLogs()
    provider.reset()

    // 另一实例完全不受影响
    expect(other.list()).toEqual([])
    expect(other.logs()).toEqual([])
    expect(provider.has(dev.deviceKey)).toBe(false)

    // 源文件与目录未发生任何写入
    expect(readFileSync(PROFILES_PATH, 'utf8')).toBe(beforeRaw)
    expect(readdirSync(CATALOG_DIR).sort()).toEqual(beforeEntries)
    expect(RAW_PROFILES).toBe(beforeRaw)
  })
})
