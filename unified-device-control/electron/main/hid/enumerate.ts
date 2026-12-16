import { devicesAsync } from 'node-hid'
import type { HidInterfaceDescriptor } from '../../shared/contracts'

/**
 * 只读 HID 枚举：仅调用 node-hid 设备列表接口。
 * 明确不 open / 不发送 Feature Report / 不发送 Output Report / 不做探测性写入。
 */
export async function enumerateHidInterfaces(): Promise<{
  interfaces: HidInterfaceDescriptor[]
  warnings: string[]
}> {
  const warnings: string[] = []
  let raw: Awaited<ReturnType<typeof devicesAsync>> = []
  try {
    raw = await devicesAsync()
  } catch (error) {
    warnings.push(`node-hid devicesAsync 失败: ${error instanceof MessagePort ? '' : String(error)}`.trim())
    return { interfaces: [], warnings }
  }

  const interfaces: HidInterfaceDescriptor[] = []
  for (const device of raw) {
    const descriptor: HidInterfaceDescriptor = {
      vendorId: device.vendorId,
      productId: device.productId,
    }
    if (device.usagePage !== undefined) descriptor.usagePage = device.usagePage
    if (device.usage !== undefined) descriptor.usage = device.usage
    if (device.interface !== undefined) descriptor.interfaceNumber = device.interface
    if (device.manufacturer) descriptor.manufacturer = device.manufacturer
    if (device.product) descriptor.product = device.product
    if (device.release !== undefined) descriptor.release = device.release
    interfaces.push(descriptor)
  }
  return { interfaces, warnings }
}
