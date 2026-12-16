import { devicesAsync } from 'node-hid'
import type { HidInterfaceDescriptor } from '../../shared/contracts'

/** 内部接口记录：含运行时 path（仅在 Main 内使用，禁止下发到渲染层/公共兼容数据）。 */
export interface HidInterfaceRecord extends HidInterfaceDescriptor {
  path: string
}

/** 只读枚举：仅调用 node-hid 设备列表接口，不 open、不发送任何报文。 */
export async function enumerateHidRecords(): Promise<HidInterfaceRecord[]> {
  const devices = await devicesAsync()
  return devices.map((device) => {
    const record: HidInterfaceRecord = { vendorId: device.vendorId, productId: device.productId, path: device.path ?? '' }
    if (device.usagePage !== undefined) record.usagePage = device.usagePage
    if (device.usage !== undefined) record.usage = device.usage
    if (device.interface !== undefined) record.interfaceNumber = device.interface
    if (device.manufacturer) record.manufacturer = device.manufacturer
    if (device.product) record.product = device.product
    if (device.release !== undefined) record.release = device.release
    if (typeof device.serialNumber === 'string' && device.serialNumber.length > 0) record.serialNumber = device.serialNumber
    return record
  })
}
