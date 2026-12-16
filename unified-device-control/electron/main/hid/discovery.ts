import type { HidDeviceSummary, HidInterfaceSummary } from '../../shared/contracts'
import type { HidInterfaceRecord } from './records'

function hex(value: number): string {
  return value.toString(16).padStart(4, '0')
}

function slug(value: string | undefined, fallback: string): string {
  if (!value) return fallback
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)
  return normalized.length > 0 ? normalized : fallback
}

/** 稳定设备键：VID+PID+产品名（无产品名时用 serial 或固定值）。VID/PID 只作筛选线索。 */
export function baseDeviceKey(record: HidInterfaceRecord): string {
  return `hid:${hex(record.vendorId)}:${hex(record.productId)}:${slug(record.product, slug(record.serialNumber, 'unknown'))}`
}

export function summarizeInterface(record: HidInterfaceRecord): HidInterfaceSummary {
  const summary: HidInterfaceSummary = {}
  if (record.usagePage !== undefined) summary.usagePage = record.usagePage
  if (record.usage !== undefined) summary.usage = record.usage
  if (record.interfaceNumber !== undefined) summary.interfaceNumber = record.interfaceNumber
  return summary
}

/** 按物理设备聚合接口；同名同 VID/PID 的多实例追加序号避免键冲突。 */
export function groupInterfaces(records: HidInterfaceRecord[]): HidDeviceSummary[] {
  const groups = new Map<string, HidInterfaceRecord[]>()
  for (const record of records) {
    const key = baseDeviceKey(record)
    const list = groups.get(key) ?? []
    list.push(record)
    groups.set(key, list)
  }
  const used = new Map<string, number>()
  const devices: HidDeviceSummary[] = []
  for (const [baseKey, list] of groups) {
    const occurrence = (used.get(baseKey) ?? 0) + 1
    used.set(baseKey, occurrence)
    const first = list[0]
    if (!first) continue
    devices.push({
      deviceKey: occurrence === 1 ? baseKey : `${baseKey}#${occurrence}`,
      vendorId: first.vendorId,
      productId: first.productId,
      ...(first.product ? { product: first.product } : {}),
      ...(first.manufacturer ? { manufacturer: first.manufacturer } : {}),
      ...(first.release !== undefined ? { release: first.release } : {}),
      interfaceCount: list.length,
      interfaces: list.map(summarizeInterface),
    })
  }
  return devices.sort((a, b) => a.deviceKey.localeCompare(b.deviceKey))
}

/** 差集：返回新增与移除的 deviceKey，用于插拔事件。 */
export function diffDevices(previous: HidDeviceSummary[], next: HidDeviceSummary[]): { added: string[]; removed: string[] } {
  const previousKeys = new Set(previous.map((device) => device.deviceKey))
  const nextKeys = new Set(next.map((device) => device.deviceKey))
  return {
    added: [...nextKeys].filter((key) => !previousKeys.has(key)),
    removed: [...previousKeys].filter((key) => !nextKeys.has(key)),
  }
}
