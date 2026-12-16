import { describe, expect, it } from 'vitest'
import { KEYBOARD_LAYOUT, MOCK_HUBS, MOCK_PROFILES, SUPPORT_STATUS_LABEL } from '../src/renderer/src/data/mock'

describe('页面静态数据完整性', () => {
  it('键盘布局为 5 行且所有键都有标签', () => {
    expect(KEYBOARD_LAYOUT).toHaveLength(5)
    for (const row of KEYBOARD_LAYOUT) {
      expect(row.keys.length).toBeGreaterThan(0)
      for (const key of row.keys) expect(key.label.length).toBeGreaterThan(0)
    }
  })

  it('配置档案绑定到设备键且 id 唯一', () => {
    const ids = new Set(MOCK_PROFILES.map((profile) => profile.id))
    expect(ids.size).toBe(MOCK_PROFILES.length)
    for (const profile of MOCK_PROFILES) {
      expect(profile.deviceKey.startsWith('mock:')).toBe(true)
      expect(profile.summary.length).toBeGreaterThan(0)
    }
  })

  it('Hub 条目均标注未核验且带来源域名', () => {
    expect(MOCK_HUBS.length).toBeGreaterThan(0)
    for (const hub of MOCK_HUBS) {
      expect(hub.verified).toBe(false)
      expect(hub.origin.length).toBeGreaterThan(0)
      expect(hub.permission.length).toBeGreaterThan(0)
    }
  })

  it('支持状态文案覆盖 7 个状态键', () => {
    const keys = Object.keys(SUPPORT_STATUS_LABEL)
    expect(keys).toEqual(expect.arrayContaining(['discovered', 'identified', 'connected', 'readable', 'writable', 'readback_verified', 'onboard_saved']))
  })
})
