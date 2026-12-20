import { describe, expect, it } from 'vitest'
import { KeyboardControlService, type KeyboardRateTransport } from '../electron/main/control/keyboard-control'
import { Rs7TransportError } from '../electron/main/adapters/atk/rs7-keyboard-transport'
import type { IdentityResult } from '../electron/shared/contracts'

const DEVICE_KEY = 'hid:373b:1044:atk-rs7-rgb'

class FakeRateDevice {
  code = 1
  offlineOpens = 0
  ignoreWrites = false
  failWrite = false
  writeCount = 0

  open(): KeyboardRateTransport {
    const transport: KeyboardRateTransport = {
      send: (report: Uint8Array): Promise<void> => {
        if (this.failWrite) {
          return Promise.reject(new Rs7TransportError('WRITE_REJECTED', '模拟写入失败'))
        }
        if (report[0] === 0x03 && report[1] === 0x96 && report[2] === 0x22) {
          this.writeCount += 1
          if (!this.ignoreWrites) {
            this.code = report[3] ?? 1
            this.offlineOpens = 1
          }
        }
        return Promise.resolve()
      },
      exchange: (report: Uint8Array, expect: 'report-rate' | 'lighting'): Promise<Uint8Array> => {
        if (expect === 'lighting') {
          if (report[0] !== 0x08 || report[1] !== 0x41) {
            return Promise.reject(new Error('以 GET 灯光查询调用 exchange'))
          }
          const lighting = new Uint8Array(32)
          lighting[0] = 0x08
          lighting[1] = 0x41
          lighting[2] = 0x04
          lighting[4] = 0x7f
          lighting[5] = 0xff
          lighting[8] = 0x64
          return Promise.resolve(lighting)
        }
        if (report[0] !== 0x02 || report[1] !== 0x96 || report[2] !== 0x22) {
          return Promise.reject(new Error('以 GET 回报率查询调用 exchange'))
        }
        if (this.offlineOpens > 0) {
          this.offlineOpens -= 1
          return Promise.reject(new Rs7TransportError('DEVICE_NOT_FOUND', '模拟重枚举期间设备缺席'))
        }
        const frame = new Uint8Array(32)
        frame[0] = 0x02
        frame[1] = 0x96
        frame[2] = 0x22
        frame[3] = this.code
        return Promise.resolve(frame)
      },
      close: (): Promise<void> => Promise.resolve(),
      exchangeMatch: (report: Uint8Array, match: (raw: Uint8Array) => boolean): Promise<Uint8Array> => {
        return transport.exchange(report, 'report-rate').then((raw) => {
          if (match(raw)) return raw
          throw new Rs7TransportError('PROTOCOL_TIMEOUT', '模拟未匹配')
        })
      },
    }
    return transport
  }
}

function identityWith(modelId: string | undefined): { resolveOne: (deviceKey: string) => Promise<IdentityResult | null> } {
  return {
    resolveOne: (deviceKey: string): Promise<IdentityResult | null> =>
      Promise.resolve(
        modelId
          ? {
              deviceKey,
              status: 'identified',
              modelId,
              candidateCount: 1,
              candidates: [],
              readOnly: true,
              writeAllowed: true,
              note: 'fake',
            }
          : null,
      ),
  }
}

function createService(device: FakeRateDevice, modelId: string | undefined = 'atk.aero-rs7-rgb'): KeyboardControlService {
  return new KeyboardControlService(identityWith(modelId), () => Promise.resolve(device.open()), 400)
}

describe('S6-R1 KeyboardControlService（伪传输，不触达真实设备）', () => {
  it('已通过验证的型号读取回报率并返回当前值', async () => {
    const device = new FakeRateDevice()
    const result = await createService(device).readReportRate(DEVICE_KEY)
    expect(result).toMatchObject({ capabilityId: 'keyboard.polling_rate', kind: 'numeric', value: 1000, verified: true })
    expect(device.writeCount).toBe(0)
  })

  it('写入 2000Hz 后回读一致，状态 verified，并经重重枚举重试', async () => {
    const device = new FakeRateDevice()
    const result = await createService(device).writeReportRate({
      deviceKey: DEVICE_KEY,
      capabilityId: 'keyboard.polling_rate',
      value: 2000,
    })
    expect(result.status).toBe('verified')
    expect(result.beforeValue).toBe(1000)
    expect(result.readbackValue).toBe(2000)
    expect(device.code).toBe(2)
    expect(device.writeCount).toBe(1)
  })

  it('回读不一致时返回 mismatch 并尝试恢复原值', async () => {
    const device = new FakeRateDevice()
    device.ignoreWrites = true
    const result = await createService(device).writeReportRate({
      deviceKey: DEVICE_KEY,
      capabilityId: 'keyboard.polling_rate',
      value: 2000,
    })
    expect(result.status).toBe('mismatch')
    expect(result.errorCode).toBe('READBACK_MISMATCH')
    expect(result.readbackValue).toBe(1000)
    expect(result.message).toContain('恢复原值')
    expect(device.code).toBe(1)
  })

  it('未验证/未知型号拒绝读写', async () => {
    const device = new FakeRateDevice()
    await expect(createService(device, 'atk.horizon').readReportRate(DEVICE_KEY)).rejects.toThrow(
      /尚未通过真实设备能力验证/,
    )
    const rejected = await createService(device, 'atk.horizon').writeReportRate({
      deviceKey: DEVICE_KEY,
      capabilityId: 'keyboard.polling_rate',
      value: 2000,
    })
    expect(rejected.status).toBe('rejected')
    expect(rejected.errorCode).toBe('DEVICE_NOT_VERIFIED')
    expect(device.writeCount).toBe(0)
  })

  it('非法档位与错误能力被拒绝且不写入设备', async () => {
    const device = new FakeRateDevice()
    const service = createService(device)
    const badRate = await service.writeReportRate({
      deviceKey: DEVICE_KEY,
      capabilityId: 'keyboard.polling_rate',
      value: 500,
    })
    expect(badRate.status).toBe('rejected')
    expect(badRate.errorCode).toBe('WRITE_REJECTED')
    const badCapability = await service.writeReportRate({
      deviceKey: DEVICE_KEY,
      capabilityId: 'mouse.dpi',
      value: 2000,
    })
    expect(badCapability.status).toBe('rejected')
    expect(device.writeCount).toBe(0)
  })

  it('写入报告发送失败时返回 error 且不尝试恢复', async () => {
    const device = new FakeRateDevice()
    device.failWrite = true
    const result = await createService(device).writeReportRate({
      deviceKey: DEVICE_KEY,
      capabilityId: 'keyboard.polling_rate',
      value: 2000,
    })
    expect(result.status).toBe('error')
    expect(result.errorCode).toBe('WRITE_REJECTED')
    expect(device.writeCount).toBe(0)
    expect(device.code).toBe(1)
  })

  it('目标与当前值相同则不发送写入', async () => {
    const device = new FakeRateDevice()
    const result = await createService(device).writeReportRate({
      deviceKey: DEVICE_KEY,
      capabilityId: 'keyboard.polling_rate',
      value: 1000,
    })
    expect(result.status).toBe('verified')
    expect(result.message).toContain('未发送写入')
    expect(device.writeCount).toBe(0)
  })
  it('灯光只读：读取当前灯光状态，标注只读与量纲未确认，不写入', async () => {
    const device = new FakeRateDevice()
    const result = await createService(device).readLighting(DEVICE_KEY)
    expect(result).toMatchObject({
      deviceKey: DEVICE_KEY,
      effect: 4,
      speed: 127,
      color: { r: 255, g: 0, b: 0 },
      brightness: 100,
      readOnly: true,
    })
    expect(result.note).toContain('只读')
    expect(device.writeCount).toBe(0)
  })

  it('灯光只读：未验证型号拒绝读取', async () => {
    const device = new FakeRateDevice()
    await expect(createService(device, 'atk.horizon').readLighting(DEVICE_KEY)).rejects.toThrow(
      /尚未通过真实设备能力验证/,
    )
  })
})
