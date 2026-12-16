import type { HidChangedEvent, HidDiscoverySnapshot } from '../../shared/contracts'
import { diffDevices, groupInterfaces } from './discovery'
import type { HidInterfaceRecord } from './records'

export interface HidLockState {
  deviceKey: string
  owner: string
  acquiredAt: string
}

export type HidRecordEnumerator = () => Promise<HidInterfaceRecord[]>

/**
 * S4 HID 监视器：低频异步全量枚举 + 差集事件。
 * 本环境无法在无原生模块前提下注册 Windows 设备到达/移除通知，故按合同 §7.1 用定时枚举兜底。
 */
export class HidWatcher {
  private timer: ReturnType<typeof setInterval> | null = null
  private scanPromise: Promise<HidDiscoverySnapshot> | null = null
  private snapshot: HidDiscoverySnapshot | null = null
  private interfaceCount = 0

  constructor(
    private readonly enumerate: HidRecordEnumerator,
    private readonly emit: (event: HidChangedEvent) => void,
    private readonly intervalMs = 4000,
    private readonly lockStates: () => HidLockState[] = () => [],
  ) {}

  getSnapshot(): HidDiscoverySnapshot | null {
    return this.snapshot
  }

  getInterfaceCount(): number {
    return this.interfaceCount
  }

  async scanNow(): Promise<HidDiscoverySnapshot> {
    if (this.scanPromise) return this.scanPromise
    this.scanPromise = this.runScan().finally(() => {
      this.scanPromise = null
    })
    return this.scanPromise
  }

  async start(): Promise<void> {
    if (this.timer) return
    await this.scanNow()
    this.timer = setInterval(() => {
      void this.scanNow()
    }, this.intervalMs)
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private async runScan(): Promise<HidDiscoverySnapshot> {
    const warnings: string[] = []
    let records: HidInterfaceRecord[] = []
    try {
      records = await this.enumerate()
    } catch (error) {
      warnings.push(`node-hid 枚举失败: ${error instanceof Error ? error.message : String(error)}`)
    }
    const devices = groupInterfaces(records)
    this.interfaceCount = records.length
    const snapshot: HidDiscoverySnapshot = {
      capturedAt: new Date().toISOString(),
      readOnly: true,
      deviceCount: devices.length,
      interfaceCount: records.length,
      devices,
      locks: this.lockStates(),
      warnings,
    }
    const previous = this.snapshot
    this.snapshot = snapshot
    if (previous) {
      const diff = diffDevices(previous.devices, devices)
      const at = snapshot.capturedAt
      if (diff.added.length > 0) this.emit({ reason: 'added', deviceKeys: diff.added, at })
      if (diff.removed.length > 0) this.emit({ reason: 'removed', deviceKeys: diff.removed, at })
    }
    return snapshot
  }
}
