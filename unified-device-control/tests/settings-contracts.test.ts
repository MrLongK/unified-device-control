import { describe, expect, it } from 'vitest'
import {
  appSettingsSchema,
  automationConfigSchema,
  settingsChangedEventSchema,
  settingsPatchSchema,
  settingsUpdateResultSchema,
} from '../electron/shared/contracts'

const D = 'hid:373b:1044:atk-rs7-rgb'

const fullAutomation = {
  enabled: true,
  exitBehavior: 'desktop',
  devices: {
    [D]: {
      desktopProfileId: 'p-default',
      appLinks: [
        { id: 'edge', processName: 'msedge', executablePath: 'C:\\Edge\\msedge.exe', profileId: 'p-default', label: 'Edge' },
      ],
    },
  },
}

const fullSettings = {
  language: 'zh-Hans',
  autoStart: false,
  minimizeToTray: true,
  closeToTray: true,
  foregroundPollMs: 1000,
  automation: fullAutomation,
}

describe('P1/C2 设置与自动切换契约（Zod strict）', () => {
  it('settingsPatchSchema：接受合法补丁；自动化补丁需完整 enabled/exitBehavior/devices', () => {
    expect(settingsPatchSchema.safeParse({}).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ autoStart: true }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ language: 'ja', closeToTray: false }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ foregroundPollMs: 500 }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ foregroundPollMs: 5000 }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ automation: fullAutomation }).success).toBe(true)
    // 自动化为完整对象：缺字段必须拒绝（防止部分更新清空关联）
    expect(settingsPatchSchema.safeParse({ automation: { enabled: false } }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ automation: { enabled: true, exitBehavior: 'desktop' } }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ automation: { ...fullAutomation, devices: { [D]: {} } } }).success).toBe(true)
  })

  it('settingsPatchSchema：未知字段/非法类型/越界值被拒绝', () => {
    expect(settingsPatchSchema.safeParse({ extra: 1 }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ autoStart: 'yes' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ language: 'fr' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ minimizeToTray: 1 }).success).toBe(false)
    for (const bad of [499, 5001, 1000.5, '1000', null]) {
      expect(settingsPatchSchema.safeParse({ foregroundPollMs: bad }).success, String(bad)).toBe(false)
    }
    // automation 内部非法
    expect(settingsPatchSchema.safeParse({ automation: { ...fullAutomation, exitBehavior: 'keep-last' } }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ automation: { ...fullAutomation, enabled: 'true' } }).success).toBe(false)
    expect(
      settingsPatchSchema.safeParse({ automation: { ...fullAutomation, devices: { [D]: { appLinks: [{ processName: '', profileId: 'p' }] } } } })
        .success,
    ).toBe(false)
    expect(
      settingsPatchSchema.safeParse({ automation: { ...fullAutomation, devices: { 'bad key': { appLinks: [] } } } }).success,
    ).toBe(false)
  })

  it('automationConfigSchema：appLinks 缺省补空数组；设备与关联数量上限；原型污染键拒绝', () => {
    const parsed = automationConfigSchema.parse({ ...fullAutomation, devices: { [D]: { desktopProfileId: 'p-default' } } })
    expect(parsed.devices[D]?.appLinks).toEqual([])
    expect(settingsPatchSchema.safeParse({ automation: { ...fullAutomation, devices: { [D]: { appLinks: [] } } } }).success).toBe(true)
    const raw = JSON.parse('{"enabled":true,"exitBehavior":"desktop","devices":{"__proto__":{"appLinks":[]}}}') as unknown
    expect(automationConfigSchema.safeParse(raw).success).toBe(false)
    const many: Record<string, { appLinks: [] }> = {}
    for (let i = 0; i < 65; i += 1) many[`hid:0001:0001:dev-${i}`] = { appLinks: [] }
    expect(automationConfigSchema.safeParse({ enabled: true, exitBehavior: 'desktop', devices: many }).success).toBe(false)
    const links = Array.from({ length: 65 }, (_, i) => ({ processName: `app${i}`, profileId: 'p' }))
    expect(
      automationConfigSchema.safeParse({ enabled: true, exitBehavior: 'desktop', devices: { [D]: { appLinks: links } } }).success,
    ).toBe(false)
  })

  it('appSettingsSchema：完整设置解析；缺字段/未知字段拒绝', () => {
    expect(appSettingsSchema.parse(fullSettings)).toMatchObject({ language: 'zh-Hans', autoStart: false, foregroundPollMs: 1000 })
    expect(appSettingsSchema.safeParse({ ...fullSettings, schemaVersion: 1 }).success).toBe(false)
    const { autoStart: _omit, ...missing } = fullSettings
    expect(appSettingsSchema.safeParse(missing).success).toBe(false)
  })

  it('settingsUpdateResultSchema / settingsChangedEventSchema：形状校验', () => {
    expect(
      settingsUpdateResultSchema.safeParse({ ok: true, message: '已保存', issues: [], settings: fullSettings }).success,
    ).toBe(true)
    expect(
      settingsUpdateResultSchema.safeParse({
        ok: false,
        message: '开机启动设置失败',
        issues: [{ path: 'settings.autoStart', message: 'denied' }],
        settings: fullSettings,
      }).success,
    ).toBe(true)
    expect(settingsUpdateResultSchema.safeParse({ ok: true, message: 'x', issues: [] }).success).toBe(false)
    expect(settingsChangedEventSchema.safeParse({ settings: fullSettings }).success).toBe(true)
    expect(settingsChangedEventSchema.safeParse({ settings: fullSettings, extra: 1 }).success).toBe(false)
  })
})
