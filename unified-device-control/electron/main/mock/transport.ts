import type { CapabilityId, MockScenario } from '../../shared/contracts'

/** 传输层错误码：与共享契约 ErrorCode 对齐，Main 内部使用。 */
export class TransportError extends Error {
  readonly code: 'PROTOCOL_TIMEOUT' | 'WRITE_REJECTED' | 'INTERFACE_BUSY' | 'DEVICE_NOT_FOUND'

  constructor(code: TransportError['code'], message: string) {
    super(message)
    this.name = 'TransportError'
    this.code = code
  }
}

export type MockValue = number | boolean | string

interface RuntimeState {
  connected: boolean
  values: Map<CapabilityId, MockValue>
}

const LATENCY_MS = 120
const TIMEOUT_MS = 1500

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * S3 Mock 传输层：完全内存态，不触达任何 HID 接口。
 * 场景：ok（写入生效）、mismatch（设备静默忽略写入）、timeout（写入超时）。
 */
export class MockTransport {
  private readonly state = new Map<string, RuntimeState>()
  private scenario: MockScenario = 'ok'

  constructor(initial: Array<{ deviceKey: string; values: Map<CapabilityId, MockValue> }>) {
    for (const device of initial) {
      this.state.set(device.deviceKey, { connected: true, values: new Map(device.values) })
    }
  }

  setScenario(scenario: MockScenario): void {
    this.scenario = scenario
  }

  getScenario(): MockScenario {
    return this.scenario
  }

  isConnected(deviceKey: string): boolean {
    return this.state.get(deviceKey)?.connected ?? false
  }

  setConnected(deviceKey: string, connected: boolean): void {
    const state = this.state.get(deviceKey)
    if (!state) throw new TransportError('DEVICE_NOT_FOUND', `设备不存在: ${deviceKey}`)
    state.connected = connected
  }

  async readValue(deviceKey: string, capabilityId: CapabilityId): Promise<MockValue> {
    const state = this.requireConnected(deviceKey)
    await delay(LATENCY_MS / 2)
    const value = state.values.get(capabilityId)
    if (value === undefined) throw new TransportError('WRITE_REJECTED', `能力不存在: ${capabilityId}`)
    return value
  }

  async writeValue(deviceKey: string, capabilityId: CapabilityId, value: MockValue): Promise<void> {
    const state = this.requireConnected(deviceKey)
    await delay(LATENCY_MS)
    if (this.scenario === 'timeout') {
      await delay(TIMEOUT_MS)
      throw new TransportError('PROTOCOL_TIMEOUT', '设备在超时时间内未响应')
    }
    if (this.scenario === 'mismatch') {
      // 设备静默忽略写入：不更新值，由上层回读比对发现不一致
      return
    }
    if (!state.values.has(capabilityId)) throw new TransportError('WRITE_REJECTED', `能力不存在: ${capabilityId}`)
    state.values.set(capabilityId, value)
  }

  private requireConnected(deviceKey: string): RuntimeState {
    const state = this.state.get(deviceKey)
    if (!state) throw new TransportError('DEVICE_NOT_FOUND', `设备不存在: ${deviceKey}`)
    if (!state.connected) throw new TransportError('DEVICE_NOT_FOUND', `设备未连接: ${deviceKey}`)
    return state
  }
}
