import { describe, expect, it } from 'vitest'
import { CapabilityService } from '../electron/main/capability/service'
import { DeviceRegistry, MOCK_DEVICES } from '../electron/main/mock/registry'
import { MockTransport } from '../electron/main/mock/transport'
import type { DeviceChangedEvent } from '../electron/shared/contracts'

function setup(): {
  service: CapabilityService
  events: DeviceChangedEvent[]
  transport: MockTransport
  deviceKey: string
  keyboardKey: string
} {
  const events: DeviceChangedEvent[] = []
  const transport = new MockTransport(
    MOCK_DEVICES.map((device) => ({ deviceKey: device.deviceKey, values: device.initialValues })),
  )
  const service = new CapabilityService(new DeviceRegistry(), transport, (event) => events.push(event))
  return {
    service,
    events,
    transport,
    deviceKey: 'mock:nova-x1',
    keyboardKey: 'mock:aero-75',
  }
}

describe('S3 CapabilityService（写入事务与 Mock 传输）', () => {
  it('列出虚构设备与能力', () => {
    const { service } = setup()
    const devices = service.listDevices()
    expect(devices).toHaveLength(2)
    expect(devices.map((device) => device.kind).sort()).toEqual(['keyboard', 'mouse'])
    expect(devices.every((device) => device.capabilities.length > 0)).toBe(true)
  })

  it('读取 DPI 返回当前值并标记验证状态', async () => {
    const { service, deviceKey } = setup()
    const value = await service.read({ deviceKey, capabilityId: 'mouse.dpi' })
    expect(value.value).toBe(1600)
    expect(value.verified).toBe(true)
  })

  it('写入成功路径：状态 verified 且回读一致并发出事件', async () => {
    const { service, events, deviceKey } = setup()
    const result = await service.write({ deviceKey, capabilityId: 'mouse.dpi', value: 3200 })
    expect(result.status).toBe('verified')
    expect(result.readbackValue).toBe(3200)
    expect(result.beforeValue).toBe(1600)
    expect(events).toHaveLength(1)
    expect(events[0]?.reason).toBe('value-changed')
  })

  it('回读不一致场景：保留设备原值并返回 READBACK_MISMATCH', async () => {
    const { service, transport, deviceKey } = setup()
    transport.setScenario('mismatch')
    const result = await service.write({ deviceKey, capabilityId: 'mouse.dpi', value: 3200 })
    expect(result.status).toBe('mismatch')
    expect(result.errorCode).toBe('READBACK_MISMATCH')
    expect(result.readbackValue).toBe(1600)
    const after = await service.read({ deviceKey, capabilityId: 'mouse.dpi' })
    expect(after.value).toBe(1600)
  })

  it('超时场景：返回 PROTOCOL_TIMEOUT 且不改变设备值', async () => {
    const { service, transport, deviceKey } = setup()
    transport.setScenario('timeout')
    const result = await service.write({ deviceKey, capabilityId: 'mouse.dpi', value: 3200 })
    expect(result.status).toBe('error')
    expect(result.errorCode).toBe('PROTOCOL_TIMEOUT')
    transport.setScenario('ok')
    const after = await service.read({ deviceKey, capabilityId: 'mouse.dpi' })
    expect(after.value).toBe(1600)
  })

  it('只读或未验证能力写入被拒绝', async () => {
    const { service, deviceKey, keyboardKey } = setup()
    const mapping = await service.write({ deviceKey, capabilityId: 'mouse.button_mapping', value: 1 })
    expect(mapping.status).toBe('rejected')
    expect(mapping.errorCode).toBe('DEVICE_NOT_VERIFIED')
    const dks = await service.write({ deviceKey: keyboardKey, capabilityId: 'keyboard.dks', value: 1 })
    expect(dks.status).toBe('rejected')
  })

  it('数值越界/非档位值被拒绝', async () => {
    const { service, deviceKey } = setup()
    const badPolling = await service.write({ deviceKey, capabilityId: 'mouse.polling_rate', value: 1500 })
    expect(badPolling.status).toBe('rejected')
    expect(badPolling.errorCode).toBe('WRITE_REJECTED')
  })

  it('DPI 按 step 归一化（1633 → 1600）', async () => {
    const { service, deviceKey } = setup()
    const result = await service.write({ deviceKey, capabilityId: 'mouse.dpi', value: 1633 })
    expect(result.status).toBe('verified')
    expect(result.requestedValue).toBe(1600)
    expect(result.readbackValue).toBe(1600)
  })

  it('设备未连接时读取抛 DEVICE_NOT_FOUND，写入返回错误码', async () => {
    const { service, deviceKey } = setup()
    service.setConnected(deviceKey, false)
    await expect(service.read({ deviceKey, capabilityId: 'mouse.dpi' })).rejects.toMatchObject({
      code: 'DEVICE_NOT_FOUND',
    })
    const result = await service.write({ deviceKey, capabilityId: 'mouse.dpi', value: 1600 })
    expect(result.status).toBe('error')
    expect(result.errorCode).toBe('DEVICE_NOT_FOUND')
  })

  it('并发写入按设备锁串行执行', async () => {
    const { service, events, deviceKey } = setup()
    const [first, second] = await Promise.all([
      service.write({ deviceKey, capabilityId: 'mouse.dpi', value: 800 }),
      service.write({ deviceKey, capabilityId: 'mouse.dpi', value: 6400 }),
    ])
    expect(first.status).toBe('verified')
    expect(second.status).toBe('verified')
    expect(second.beforeValue).toBe(800)
    expect(events).toHaveLength(2)
  })

  it('布尔能力写入（快速触发）', async () => {
    const { service, keyboardKey } = setup()
    const result = await service.write({ deviceKey: keyboardKey, capabilityId: 'keyboard.rapid_trigger', value: false })
    expect(result.status).toBe('verified')
    expect(result.readbackValue).toBe(false)
  })
})
