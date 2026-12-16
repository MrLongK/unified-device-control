import type {
  Capability,
  CapabilityValue,
  DeviceChangedEvent,
  DeviceDetail,
  DeviceSummary,
  ErrorCode,
  MockScenario,
  ReadCapabilityInput,
  WriteAndVerifyResult,
  WriteCapabilityInput,
} from '../../shared/contracts'
import type { DeviceRegistry } from '../mock/registry'
import { TransportError } from '../mock/transport'
import type { MockTransport } from '../mock/transport'

export class ServiceError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.name = 'ServiceError'
    this.code = code
  }
}

type EventEmitter = (event: DeviceChangedEvent) => void

function sameValue(a: number | boolean | string, b: number | boolean | string): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9
  return a === b
}

function normalizeNumeric(value: number, capability: Capability): number {
  if (!Number.isFinite(value)) throw new ServiceError('WRITE_REJECTED', '数值必须是有限数')
  let normalized = value
  if (capability.min !== undefined) normalized = Math.max(capability.min, normalized)
  if (capability.max !== undefined) normalized = Math.min(capability.max, normalized)
  if (capability.options) {
    if (!capability.options.includes(normalized)) {
      throw new ServiceError('WRITE_REJECTED', `取值必须是以下之一: ${capability.options.join(' / ')}`)
    }
    return normalized
  }
  if (capability.step) {
    const base = capability.min ?? 0
    normalized = base + Math.round((normalized - base) / capability.step) * capability.step
    normalized = Number(normalized.toFixed(6))
  }
  return normalized
}

/**
 * S3 Capability Service：写入事务按合同 §9.1 执行
 * validate → 设备锁 → 读当前值 → 写入 → 等待 → 回读 → 比对 → 发出事件。
 */
export class CapabilityService {
  private readonly locks = new Map<string, Promise<void>>()
  private readonly emit: EventEmitter

  constructor(
    private readonly registry: DeviceRegistry,
    private readonly transport: MockTransport,
    emit: EventEmitter,
  ) {
    this.emit = emit
  }

  listDevices(): DeviceSummary[] {
    return this.registry.list(this.transport)
  }

  getDevice(deviceKey: string): DeviceDetail {
    const entry = this.registry.find(deviceKey)
    if (!entry) throw new ServiceError('DEVICE_NOT_FOUND', `设备不存在: ${deviceKey}`)
    return this.registry.detail(deviceKey, this.transport)
  }

  listCapabilities(deviceKey: string): Capability[] {
    const entry = this.registry.find(deviceKey)
    if (!entry) throw new ServiceError('DEVICE_NOT_FOUND', `设备不存在: ${deviceKey}`)
    return entry.adapter.capabilities
  }

  async read(input: ReadCapabilityInput): Promise<CapabilityValue> {
    const entry = this.registry.find(input.deviceKey)
    if (!entry) throw new ServiceError('DEVICE_NOT_FOUND', `设备不存在: ${input.deviceKey}`)
    const capability = entry.adapter.capabilities.find((item) => item.id === input.capabilityId)
    if (!capability) throw new ServiceError('WRITE_REJECTED', `能力不存在: ${input.capabilityId}`)
    try {
      const value = await entry.adapter.read({ transport: this.transport, deviceKey: input.deviceKey }, input.capabilityId)
      return {
        capabilityId: capability.id,
        kind: capability.kind,
        value,
        readAt: new Date().toISOString(),
        verified: capability.verified,
      }
    } catch (error) {
      throw this.mapTransportError(error)
    }
  }

  async write(input: WriteCapabilityInput): Promise<WriteAndVerifyResult> {
    const entry = this.registry.find(input.deviceKey)
    if (!entry) throw new ServiceError('DEVICE_NOT_FOUND', `设备不存在: ${input.deviceKey}`)
    const capability = entry.adapter.capabilities.find((item) => item.id === input.capabilityId)
    if (!capability) throw new ServiceError('WRITE_REJECTED', `能力不存在: ${input.capabilityId}`)

    if (capability.kind === 'mapping' || capability.access === 'read-only') {
      return this.rejected(input, 'DEVICE_NOT_VERIFIED', '该能力为只读或未验证，禁止写入')
    }
    if (!capability.verified) {
      return this.rejected(input, 'DEVICE_NOT_VERIFIED', '该能力尚无验证证据，禁止写入')
    }
    if (capability.kind === 'numeric' && typeof input.value !== 'number') {
      return this.rejected(input, 'WRITE_REJECTED', '数值能力必须提交数字')
    }
    if (capability.kind === 'boolean' && typeof input.value !== 'boolean') {
      return this.rejected(input, 'WRITE_REJECTED', '布尔能力必须提交 true/false')
    }

    let target: number | boolean
    try {
      target = capability.kind === 'numeric' ? normalizeNumeric(input.value as number, capability) : input.value
    } catch (error) {
      const mapped = this.mapTransportError(error)
      return this.rejected(input, mapped.code, mapped.message)
    }

    const release = await this.acquire(input.deviceKey)
    let before: number | boolean | undefined
    try {
      const context = { transport: this.transport, deviceKey: input.deviceKey }
      before = this.coerce(capability, await entry.adapter.read(context, input.capabilityId))

      await entry.adapter.write(context, input.capabilityId, target)
      await new Promise((resolve) => setTimeout(resolve, 80))

      const readback = this.coerce(capability, await entry.adapter.read(context, input.capabilityId))
      if (sameValue(target, readback)) {
        this.emit({
          deviceKey: input.deviceKey,
          reason: 'value-changed',
          capabilityId: input.capabilityId,
          value: target,
          at: new Date().toISOString(),
        })
        return {
          deviceKey: input.deviceKey,
          capabilityId: input.capabilityId,
          status: 'verified',
          requestedValue: target,
          beforeValue: before,
          readbackValue: readback,
          message: '写入成功，回读值与目标值一致',
          verifiedAt: new Date().toISOString(),
        }
      }
      return {
        deviceKey: input.deviceKey,
        capabilityId: input.capabilityId,
        status: 'mismatch',
        requestedValue: target,
        beforeValue: before,
        readbackValue: readback,
        errorCode: 'READBACK_MISMATCH',
        message: `回读不一致：目标 ${String(target)}，回读 ${String(readback)}`,
      }
    } catch (error) {
      const mapped = this.mapTransportError(error)
      return {
        deviceKey: input.deviceKey,
        capabilityId: input.capabilityId,
        status: 'error',
        requestedValue: input.value,
        ...(before !== undefined ? { beforeValue: before } : {}),
        errorCode: mapped.code,
        message: mapped.message,
      }
    } finally {
      release()
    }
  }

  setScenario(scenario: MockScenario): void {
    this.transport.setScenario(scenario)
  }

  getScenario(): MockScenario {
    return this.transport.getScenario()
  }

  setConnected(deviceKey: string, connected: boolean): void {
    const entry = this.registry.find(deviceKey)
    if (!entry) throw new ServiceError('DEVICE_NOT_FOUND', `设备不存在: ${deviceKey}`)
    this.transport.setConnected(deviceKey, connected)
    this.emit({ deviceKey, reason: connected ? 'connected' : 'disconnected', at: new Date().toISOString() })
  }

  private coerce(capability: Capability, raw: string | number | boolean): number | boolean {
    if (capability.kind === 'numeric' && typeof raw === 'number') return raw
    if (capability.kind === 'boolean' && typeof raw === 'boolean') return raw
    throw new ServiceError('WRITE_REJECTED', '设备返回值类型与能力定义不一致')
  }

  private rejected(input: WriteCapabilityInput, code: ErrorCode, message: string): WriteAndVerifyResult {
    return {
      deviceKey: input.deviceKey,
      capabilityId: input.capabilityId,
      status: 'rejected',
      requestedValue: input.value,
      errorCode: code,
      message,
    }
  }

  private mapTransportError(error: unknown): ServiceError {
    if (error instanceof ServiceError) return error
    if (error instanceof TransportError) {
      if (error.code === 'PROTOCOL_TIMEOUT') return new ServiceError('PROTOCOL_TIMEOUT', error.message)
      if (error.code === 'INTERFACE_BUSY') return new ServiceError('INTERFACE_BUSY', error.message)
      if (error.code === 'DEVICE_NOT_FOUND') return new ServiceError('DEVICE_NOT_FOUND', error.message)
      return new ServiceError('WRITE_REJECTED', error.message)
    }
    return new ServiceError('WRITE_REJECTED', error instanceof Error ? error.message : String(error))
  }

  private async acquire(deviceKey: string): Promise<() => void> {
    const previous = this.locks.get(deviceKey) ?? Promise.resolve()
    let releaseCurrent: () => void = () => undefined
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve
    })
    this.locks.set(deviceKey, previous.then(() => current))
    await previous
    return () => {
      releaseCurrent()
    }
  }
}
