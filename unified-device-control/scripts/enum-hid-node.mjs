// 纯 Node 侧交叉验证：确认 node-hid 的 N-API 预编译产物在 Node 运行时可用。
// 只读：仅调用设备枚举，不打开接口、不发送任何报文。
import { devicesAsync } from 'node-hid'

const devices = await devicesAsync()
const sanitized = devices.map((d) => ({
  vendorId: d.vendorId,
  productId: d.productId,
  usagePage: d.usagePage,
  usage: d.usage,
  interfaceNumber: d.interface,
  manufacturer: d.manufacturer,
  product: d.product,
  release: d.release,
}))

process.stdout.write(
  JSON.stringify(
    { runtime: 'node', nodeVersion: process.versions.node, count: sanitized.length, devices: sanitized },
    null,
    2,
  ) + '\n',
)
