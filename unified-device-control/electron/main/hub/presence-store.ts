import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { DeviceShowcaseKind } from '../../shared/contracts'

export interface DevicePresenceRecord {
  modelId: string
  deviceKey: string
  kind: DeviceShowcaseKind
  lastSeenAt: string
}

interface PresenceFile {
  version: 1
  devices: Record<string, DevicePresenceRecord>
}

function isShowcaseKind(value: unknown): value is DeviceShowcaseKind {
  return value === 'mouse' || value === 'keyboard'
}

function parseRecord(value: unknown): DevicePresenceRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (
    typeof record.modelId !== 'string' ||
    typeof record.deviceKey !== 'string' ||
    typeof record.lastSeenAt !== 'string' ||
    !isShowcaseKind(record.kind)
  ) {
    return null
  }
  return {
    modelId: record.modelId,
    deviceKey: record.deviceKey,
    kind: record.kind,
    lastSeenAt: record.lastSeenAt,
  }
}

/**
 * KM Hub 自己的 HID 发现历史（JSON 小文件，存于 userData）：
 * 仅记录键鼠型号最后一次被本机 HID 枚举发现的时间，用于区分“休眠”与“未连接”；
 * 不读取原厂 Hub 页面，不记录 HID 报文。
 */
export class DevicePresenceStore {
  private cache: Record<string, DevicePresenceRecord>

  constructor(private readonly filePath: string) {
    this.cache = this.read()
  }

  private read(): Record<string, DevicePresenceRecord> {
    try {
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
      const devices = (parsed as { devices?: unknown }).devices
      if (!devices || typeof devices !== 'object' || Array.isArray(devices)) return {}
      const result: Record<string, DevicePresenceRecord> = {}
      for (const value of Object.values(devices as Record<string, unknown>)) {
        const record = parseRecord(value)
        if (record) result[record.modelId] = record
      }
      return result
    } catch {
      return {}
    }
  }

  snapshot(): Record<string, DevicePresenceRecord> {
    return Object.fromEntries(Object.entries(this.cache).map(([key, value]) => [key, { ...value }]))
  }

  record(entries: readonly DevicePresenceRecord[]): void {
    if (entries.length === 0) return
    for (const entry of entries) this.cache[entry.modelId] = { ...entry }
    this.persist()
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    const file: PresenceFile = { version: 1, devices: this.cache }
    writeFileSync(this.filePath, JSON.stringify(file, null, 2), 'utf8')
  }
}
