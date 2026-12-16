import { describe, expect, it } from 'vitest'
import { baseDeviceKey, diffDevices, groupInterfaces } from '../electron/main/hid/discovery'
import type { HidInterfaceRecord } from '../electron/main/hid/records'

function record(
  vendorId: number,
  productId: number,
  path: string,
  extra: Partial<Omit<HidInterfaceRecord, 'vendorId' | 'productId' | 'path'>> = {},
): HidInterfaceRecord {
  return { vendorId, productId, path, ...extra }
}

describe('S4 HID 分组与差集', () => {
  it('同一物理设备的多个 interface 聚合为一个设备并保留接口数', () => {
    const records = [
      record(0x1d0a, 0x0021, 'p1', { product: 'Nova X1', usagePage: 1, usage: 2, interfaceNumber: 2 }),
      record(0x1d0a, 0x0021, 'p2', { product: 'Nova X1', usagePage: 0x8004, usage: 2, interfaceNumber: 1 }),
      record(0x1d0a, 0x0021, 'p3', { product: 'Nova X1', usagePage: 0x8006, usage: 2 }),
    ]
    const devices = groupInterfaces(records)
    expect(devices).toHaveLength(1)
    expect(devices[0]?.interfaceCount).toBe(3)
    expect(devices[0]?.interfaces).toHaveLength(3)
    expect(devices[0]?.deviceKey).toBe('hid:1d0a:0021:nova-x1')
  })

  it('同 VID/PID 但产品名不同视为不同设备；同名多实例追加序号', () => {
    const records = [
      record(0x373b, 0x101b, 'a', { product: 'ATK Mouse 8K Dongle' }),
      record(0x373b, 0x1044, 'b', { product: 'ATK RS7 RGB' }),
      record(0x373b, 0x101b, 'c', { product: 'ATK Mouse 8K Dongle' }),
    ]
    const devices = groupInterfaces(records)
    expect(devices).toHaveLength(2)
    expect(devices.map((device) => device.deviceKey)).toEqual(['hid:373b:101b:atk-mouse-8k-dongle', 'hid:373b:1044:atk-rs7-rgb'])
    expect(devices[0]?.interfaceCount).toBe(2)
    expect(devices[1]?.interfaceCount).toBe(1)
  })

  it('无产品名时回退 serial，再回退 unknown', () => {
    expect(baseDeviceKey(record(1, 2, 'x', { serialNumber: 'SN-1' }))).toBe('hid:0001:0002:sn-1')
    expect(baseDeviceKey(record(1, 2, 'x'))).toBe('hid:0001:0002:unknown')
  })

  it('差集给出新增与移除的设备键', () => {
    const before = groupInterfaces([record(1, 2, 'p', { product: 'A' })])
    const after = groupInterfaces([record(3, 4, 'q', { product: 'B' })])
    expect(diffDevices(before, after)).toEqual({ added: ['hid:0003:0004:b'], removed: ['hid:0001:0002:a'] })
    expect(diffDevices(after, after)).toEqual({ added: [], removed: [] })
  })
})
