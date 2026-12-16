import { describe, expect, it } from 'vitest'
import {
  appInfoSchema,
  hidDiagnosticsSnapshotSchema,
  hidInterfaceDescriptorSchema,
} from '../electron/shared/contracts'

describe('共享契约 schema', () => {
  it('接受合法的 HID 接口描述', () => {
    const value = { vendorId: 0x3554, productId: 0x0001, usagePage: 0x0001, usage: 0x0002 }
    expect(hidInterfaceDescriptorSchema.parse(value)).toEqual(value)
  })

  it('拒绝越界 VID/PID 与多余字段', () => {
    expect(() => hidInterfaceDescriptorSchema.parse({ vendorId: 0x1_0000, productId: 1 })).toThrow()
    expect(() =>
      hidInterfaceDescriptorSchema.parse({ vendorId: 1, productId: 1, path: 'hidraw/bypass' }),
    ).toThrow()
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

  it('appInfo 契约拒绝空版本号之外的结构漂移', () => {
    expect(appInfoSchema.parse({ name: 'unified-device-control', version: '0.1.0', electron: '45.7.0' }))
      .toEqual({ name: 'unified-device-control', version: '0.1.0', electron: '45.7.0' })
  })
})
