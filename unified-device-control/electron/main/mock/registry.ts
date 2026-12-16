import type { Capability, CapabilityId, DeviceDetail, DeviceSummary } from '../../shared/contracts'
import type { MockAdapter } from './adapters'
import { mockKeyboardAdapter, mockMouseAdapter } from './adapters'
import type { MockTransport, MockValue } from './transport'

export interface MockDeviceEntry {
  deviceKey: string
  brand: string
  model: string
  kind: 'mouse' | 'keyboard'
  connection: string
  firmware: string
  supportStatus: DeviceSummary['supportStatus']
  interfaces: DeviceDetail['interfaces']
  adapter: MockAdapter
  initialValues: Map<CapabilityId, MockValue>
}

/** S3 虚构设备目录：仅用于 Mock 链路，不对应任何真实型号。 */
export const MOCK_DEVICES: MockDeviceEntry[] = [
  {
    deviceKey: 'mock:nova-x1',
    brand: 'Nova',
    model: 'X1-W 无线鼠标',
    kind: 'mouse',
    connection: '2.4 GHz · 接收器',
    firmware: '1.4.2(mock)',
    supportStatus: 'readback_verified',
    interfaces: [
      { vendorId: 0x1d0a, productId: 0x0021, usagePage: 0x0001, usage: 0x0002, interfaceNumber: 2, product: 'Nova X1 (mock)' },
      { vendorId: 0x1d0a, productId: 0x0021, usagePage: 0x0001, usage: 0x0006, interfaceNumber: 3, product: 'Nova X1 (mock)' },
    ],
    adapter: mockMouseAdapter,
    initialValues: new Map<CapabilityId, MockValue>([
      ['mouse.dpi', 1600],
      ['mouse.polling_rate', 1000],
      ['mouse.button_mapping', 'primary=左键;middle=中键;side1=后退;side2=前进'],
    ]),
  },
  {
    deviceKey: 'mock:aero-75',
    brand: 'Aero',
    model: 'A75 磁轴键盘',
    kind: 'keyboard',
    connection: 'USB-C 有线',
    firmware: '0.9.7(mock)',
    supportStatus: 'readable',
    interfaces: [
      { vendorId: 0x1d0a, productId: 0x0103, usagePage: 0x0001, usage: 0x0006, interfaceNumber: 2, product: 'Aero 75 (mock)' },
    ],
    adapter: mockKeyboardAdapter,
    initialValues: new Map<CapabilityId, MockValue>([
      ['keyboard.actuation', 0.8],
      ['keyboard.rapid_trigger', true],
      ['keyboard.dks', 0],
      ['keyboard.socd', false],
      ['keyboard.keymap', 'layout=65% (mock)'],
    ]),
  },
]

export class DeviceRegistry {
  private readonly entries: MockDeviceEntry[]

  constructor(entries: MockDeviceEntry[] = MOCK_DEVICES) {
    this.entries = entries
  }

  list(transport: MockTransport): DeviceSummary[] {
    return this.entries.map((entry) => this.toSummary(entry, transport))
  }

  find(deviceKey: string): MockDeviceEntry | undefined {
    return this.entries.find((entry) => entry.deviceKey === deviceKey)
  }

  capabilityOf(deviceKey: string, capabilityId: CapabilityId): Capability | undefined {
    return this.find(deviceKey)?.adapter.capabilities.find((capability) => capability.id === capabilityId)
  }

  detail(deviceKey: string, transport: MockTransport): DeviceDetail {
    const entry = this.find(deviceKey)
    if (!entry) throw new Error(`设备不存在: ${deviceKey}`)
    return {
      ...this.toSummary(entry, transport),
      firmware: entry.firmware,
      transport: 'mock',
      interfaces: entry.interfaces,
    }
  }

  private toSummary(entry: MockDeviceEntry, transport: MockTransport): DeviceSummary {
    return {
      deviceKey: entry.deviceKey,
      brand: entry.brand,
      model: entry.model,
      kind: entry.kind,
      connection: entry.connection,
      supportStatus: entry.supportStatus,
      connected: transport.isConnected(entry.deviceKey),
      capabilities: entry.adapter.capabilities.map((capability) => capability.id),
    }
  }
}
