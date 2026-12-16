import { describe, expect, it } from 'vitest'
import {
  appInfoSchema,
  capabilitySchema,
  deviceChangedEventSchema,
  hidDiagnosticsSnapshotSchema,
  hidInterfaceDescriptorSchema,
  mockScenarioSchema,
  writeAndVerifyResultSchema,
} from '../electron/shared/contracts'

describe('共享契约 schema', () => {
  it('接受合法的 HID 接口描述', () => {
    const value = { vendorId: 0x3554, productId: 0x0001, usagePage: 0x0001, usage: 0x0002 }
    expect(hidInterfaceDescriptorSchema.parse(value)).toEqual(value)
  })

  it('拒绝越界 VID/PID 与多余字段', () => {
    expect(() => hidInterfaceDescriptorSchema.parse({ vendorId: 0x1_0000, productId: 1 })).toThrow()
    expect(() => hidInterfaceDescriptorSchema.parse({ vendorId: 1, productId: 1, path: 'hidraw/bypass' })).toThrow()
  })

  it('只读诊断快照必须声明 readOnly', () => {
    const snapshot = {
      capturedAt: '2026-12-16T08:00:00.000Z',
      readOnly: true as const,
      runtime: { electron: '45.7.0', node: '24.21.0', platform: 'win32', arch: 'x64' },
      transport: { name: 'node-hid' as const, version: '3.4.0' },
      interfaceCount: 0,
      interfaces: [],
      warnings: [],
    }
    expect(hidDiagnosticsSnapshotSchema.parse(snapshot)).toEqual(snapshot)
    expect(() => hidDiagnosticsSnapshotSchema.parse({ ...snapshot, readOnly: false })).toThrow()
  })

  it('appInfo 契约拒绝结构漂移', () => {
    expect(appInfoSchema.parse({ name: 'unified-device-control', version: '0.1.0', electron: '45.7.0' })).toEqual({
      name: 'unified-device-control',
      version: '0.1.0',
      electron: '45.7.0',
    })
  })

  it('能力定义拒绝未知能力 ID 与越界字段', () => {
    expect(() =>
      capabilitySchema.parse({ id: 'mouse.unknown', label: 'x', kind: 'numeric', access: 'read-write', unit: 'dpi' }),
    ).toThrow()
    expect(() =>
      capabilitySchema.parse({
        id: 'mouse.dpi',
        label: 'DPI',
        kind: 'numeric',
        access: 'read-write',
        unit: 'dpi',
        verified: true,
        extra: 1,
      }),
    ).toThrow()
  })

  it('写入结果契约拒绝未知状态与多余字段', () => {
    const result = {
      deviceKey: 'mock:nova-x1',
      capabilityId: 'mouse.dpi',
      status: 'verified' as const,
      requestedValue: 3200,
      readbackValue: 3200,
      message: 'ok',
    }
    expect(writeAndVerifyResultSchema.parse(result)).toMatchObject({ status: 'verified' })
    expect(() => writeAndVerifyResultSchema.parse({ ...result, status: 'done' })).toThrow()
    expect(() => writeAndVerifyResultSchema.parse({ ...result, rawReport: 'ff' })).toThrow()
  })

  it('设备变更事件契约与 Mock 场景枚举', () => {
    const event = { deviceKey: 'mock:nova-x1', reason: 'value-changed' as const, capabilityId: 'mouse.dpi' as const, value: 3200, at: 't' }
    expect(deviceChangedEventSchema.parse(event)).toEqual(event)
    expect(() => deviceChangedEventSchema.parse({ ...event, reason: 'unplugged' })).toThrow()
    expect(mockScenarioSchema.parse('mismatch')).toBe('mismatch')
    expect(() => mockScenarioSchema.parse('random')).toThrow()
  })
})
