import { describe, expect, it } from 'vitest'
import {
  KEYBOARD_LAYOUT,
  MOCK_CATALOG,
  MOCK_DEVICES,
  MOCK_PROFILES,
  SUPPORT_STATUS_LABEL,
} from '../src/renderer/src/data/mock'

describe('S2 Mock 数据完整性', () => {
  it('键盘布局为 5 行且每行非空，所有键都有标签', () => {
    expect(KEYBOARD_LAYOUT).toHaveLength(5)
    for (const row of KEYBOARD_LAYOUT) {
      expect(row.keys.length).toBeGreaterThan(0)
      for (const key of row.keys) expect(key.label.length).toBeGreaterThan(0)
    }
  })

  it('配置档案引用的设备都存在', () => {
    const ids = new Set(MOCK_DEVICES.map((device) => device.id))
    for (const profile of MOCK_PROFILES) expect(ids.has(profile.deviceId)).toBe(true)
  })

  it('设备目录状态都在 SupportStatus 词表内', () => {
    const allowed = new Set(['readback_verified', 'readable', 'readonly', 'unsupported'])
    for (const entry of MOCK_CATALOG) expect(allowed.has(entry.status)).toBe(true)
  })

  it('支持状态文案覆盖全部状态键', () => {
    const keys = Object.keys(SUPPORT_STATUS_LABEL)
    expect(keys).toEqual(
      expect.arrayContaining([
        'discovered',
        'identified',
        'connected',
        'readable',
        'writable',
        'readback_verified',
        'onboard_saved',
      ]),
    )
  })
})
