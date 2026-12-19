import { describe, expect, it } from 'vitest'
import {
  AUTOMATION_LIMITS,
  EXIT_BEHAVIOR_LABEL,
  getDefaultAutomationConfig,
  parseAutomationConfig,
  validateAutomationConfig,
} from '../electron/main/automation/config'

const D = 'hid:373b:1044:atk-rs7-rgb'

function validConfig() {
  return {
    enabled: true,
    exitBehavior: 'desktop' as const,
    devices: {
      [D]: {
        desktopProfileId: 'p-default',
        appLinks: [
          { id: 'edge', processName: 'MSEDGE.exe', executablePath: 'C:\\Edge\\msedge.exe', profileId: 'p-work', label: ' Edge ' },
          { processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', profileId: 'p-gaming' },
        ],
      },
    },
  }
}

describe('自动切换配置 schema（config.ts）', () => {
  it('默认值：开启、桌面默认退出、无设备/关联；返回独立副本', () => {
    const config = getDefaultAutomationConfig()
    expect(config).toEqual({ enabled: true, exitBehavior: 'desktop', devices: {} })
    config.devices[D] = { appLinks: [] }
    expect(getDefaultAutomationConfig().devices).toEqual({})
    expect(AUTOMATION_LIMITS.maxLinksPerDevice).toBe(64)
    expect(AUTOMATION_LIMITS.maxLabelLength).toBe(48)
    expect(EXIT_BEHAVIOR_LABEL).toEqual({ desktop: '恢复桌面默认', keep: '保持当前配置', restore: '恢复进入前配置' })
  })

  it('合法完整配置：通过并归一化（进程名/路径小写、补全 id、保留 label 与桌面默认）', () => {
    const parsed = parseAutomationConfig(validConfig())
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.warnings).toEqual([])
    const device = parsed.config.devices[D]
    expect(device?.desktopProfileId).toBe('p-default')
    expect(device?.appLinks).toHaveLength(2)
    expect(device?.appLinks[0]).toEqual({
      id: 'edge',
      processName: 'msedge',
      executablePath: 'c:/edge/msedge.exe',
      profileId: 'p-work',
      label: 'Edge',
    })
    expect(device?.appLinks[1]).toEqual({
      id: 'link-2',
      processName: 'game',
      executablePath: 'c:/games/game/game.exe',
      profileId: 'p-gaming',
    })
    expect(validateAutomationConfig(validConfig())).toEqual([])
    // 空设备条目（只有桌面默认）合法
    expect(
      parseAutomationConfig({ enabled: false, exitBehavior: 'keep', devices: { [D]: { desktopProfileId: 'p-default' } } }).ok,
    ).toBe(true)
    expect(parseAutomationConfig({ enabled: true, exitBehavior: 'restore', devices: { [D]: {} } }).ok).toBe(true)
  })

  it('顶层必填字段缺失/类型错误：enabled / exitBehavior / devices', () => {
    const missing = parseAutomationConfig({})
    expect(missing.ok).toBe(false)
    if (!missing.ok) {
      expect(missing.issues.map((issue) => issue.path).sort()).toEqual(
        ['automation.devices', 'automation.enabled', 'automation.exitBehavior'].sort(),
      )
    }
    const wrongTypes = parseAutomationConfig({ enabled: 'yes', exitBehavior: 'bogus', devices: [] })
    expect(wrongTypes.ok).toBe(false)
    if (!wrongTypes.ok) {
      expect(wrongTypes.issues.map((issue) => issue.path)).toEqual(
        expect.arrayContaining(['automation.enabled', 'automation.exitBehavior', 'automation.devices']),
      )
      expect(wrongTypes.issues.find((issue) => issue.path === 'automation.exitBehavior')?.message).toContain('desktop / keep / restore')
    }
    expect(parseAutomationConfig(null).ok).toBe(false)
    expect(parseAutomationConfig('str').ok).toBe(false)
  })

  it('未知字段（顶层/设备/关联）报错；正常字段不误报', () => {
    const parsed = parseAutomationConfig({
      ...validConfig(),
      extra: 1,
      devices: {
        [D]: {
          desktopProfileId: 'p-default',
          appLinks: [{ processName: 'msedge', profileId: 'p-work', nope: true }],
          typo: 'x',
        },
      },
    })
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) {
      expect(parsed.issues.map((issue) => issue.path).sort()).toEqual(
        [
          `automation.devices.${D}.appLinks[0].nope`,
          `automation.devices.${D}.typo`,
          'automation.extra',
        ].sort(),
      )
    }
  })

  it('设备键校验：非法字符/空白/超长/原型污染键被拒绝', () => {
    const badKeys = ['', 'has space', 'a'.repeat(161), 'bad/key', 'bad$key']
    for (const key of badKeys) {
      const parsed = parseAutomationConfig({ enabled: true, exitBehavior: 'desktop', devices: { [key]: {} } })
      expect(parsed.ok, key).toBe(false)
    }
    const proto = JSON.parse(
      '{"enabled":true,"exitBehavior":"desktop","devices":{"__proto__":{"appLinks":[]},"constructor":{"appLinks":[]},"prototype":{"appLinks":[]}}}',
    ) as unknown
    const parsedProto = parseAutomationConfig(proto)
    expect(parsedProto.ok).toBe(false)
    if (!parsedProto.ok) {
      expect(parsedProto.issues.map((issue) => issue.path).sort()).toEqual(
        ['automation.devices.__proto__', 'automation.devices.constructor', 'automation.devices.prototype'].sort(),
      )
    }
    // 设备条目不是对象
    const badDevice = parseAutomationConfig({ enabled: true, exitBehavior: 'desktop', devices: { [D]: 'x' } })
    expect(badDevice.ok).toBe(false)
    // 超过最大设备数
    const many: Record<string, { appLinks: [] }> = {}
    for (let i = 0; i < 65; i += 1) many[`hid:0001:0001:device-${i}`] = { appLinks: [] }
    const tooMany = parseAutomationConfig({ enabled: true, exitBehavior: 'desktop', devices: many })
    expect(tooMany.ok).toBe(false)
    if (!tooMany.ok) expect(tooMany.issues.some((issue) => issue.path === 'automation.devices')).toBe(true)
  })

  it('desktopProfileId / appLinks 结构校验', () => {
    for (const bad of [123, '', '   ', 'p'.repeat(81), 'has space', 'bad$id']) {
      const parsed = parseAutomationConfig({
        enabled: true,
        exitBehavior: 'desktop',
        devices: { [D]: { desktopProfileId: bad, appLinks: [] } },
      })
      expect(parsed.ok, String(bad)).toBe(false)
      if (!parsed.ok) {
        expect(parsed.issues[0]?.path).toBe(`automation.devices.${D}.desktopProfileId`)
      }
    }
    const notArray = parseAutomationConfig({ enabled: true, exitBehavior: 'desktop', devices: { [D]: { appLinks: {} } } })
    expect(notArray.ok).toBe(false)
    const links = Array.from({ length: 65 }, (_, i) => ({ processName: `app${i}`, profileId: 'p-work' }))
    const tooMany = parseAutomationConfig({ enabled: true, exitBehavior: 'desktop', devices: { [D]: { appLinks: links } } })
    expect(tooMany.ok).toBe(false)
    if (!tooMany.ok) expect(tooMany.issues.some((issue) => issue.path === `automation.devices.${D}.appLinks`)).toBe(true)
    const notObject = parseAutomationConfig({ enabled: true, exitBehavior: 'desktop', devices: { [D]: { appLinks: ['x'] } } })
    expect(notObject.ok).toBe(false)
    if (!notObject.ok) expect(notObject.issues[0]?.path).toBe(`automation.devices.${D}.appLinks[0]`)
  })

  it('关联条目字段校验：processName / profileId / executablePath / label / id', () => {
    const base = { enabled: true, exitBehavior: 'desktop' as const }
    const cases: Array<{ link: unknown; expectedPath: string }> = [
      { link: { profileId: 'p-work' }, expectedPath: 'processName' },
      { link: { processName: '  ', profileId: 'p-work' }, expectedPath: 'processName' },
      { link: { processName: 'a'.repeat(129), profileId: 'p-work' }, expectedPath: 'processName' },
      { link: { processName: 'bad\u0001name', profileId: 'p-work' }, expectedPath: 'processName' },
      { link: { processName: 'msedge' }, expectedPath: 'profileId' },
      { link: { processName: 'msedge', profileId: '   ' }, expectedPath: 'profileId' },
      { link: { processName: 'msedge', profileId: 'p$work' }, expectedPath: 'profileId' },
      { link: { processName: 'msedge', profileId: 'p-work', executablePath: 123 }, expectedPath: 'executablePath' },
      { link: { processName: 'msedge', profileId: 'p-work', executablePath: 'a'.repeat(1025) }, expectedPath: 'executablePath' },
      { link: { processName: 'msedge', profileId: 'p-work', label: 5 }, expectedPath: 'label' },
      { link: { processName: 'msedge', profileId: 'p-work', label: 'x'.repeat(49) }, expectedPath: 'label' },
      { link: { processName: 'msedge', profileId: 'p-work', id: 'bad id' }, expectedPath: 'id' },
      { link: { processName: 'msedge', profileId: 'p-work', id: 'x'.repeat(65) }, expectedPath: 'id' },
    ]
    for (const { link, expectedPath } of cases) {
      const parsed = parseAutomationConfig({ ...base, devices: { [D]: { appLinks: [link] } } })
      expect(parsed.ok, JSON.stringify(link)).toBe(false)
      if (!parsed.ok) {
        expect(parsed.issues[0]?.path, JSON.stringify(link)).toBe(`automation.devices.${D}.appLinks[0].${expectedPath}`)
      }
    }
    // 空 label/空 executablePath 视为未提供，不报错（规范化后丢弃）
    const emptyOptional = parseAutomationConfig({
      ...base,
      devices: { [D]: { appLinks: [{ processName: 'msedge', profileId: 'p-work', executablePath: '  ', label: '   ' }] } },
    })
    expect(emptyOptional.ok).toBe(true)
    if (emptyOptional.ok) {
      expect(emptyOptional.config.devices[D]?.appLinks[0]?.executablePath).toBeUndefined()
      expect(emptyOptional.config.devices[D]?.appLinks[0]?.label).toBeUndefined()
    }
  })

  it('重复关联被合并并给出 warning；相同进程名不同路径或不同配置不合并', () => {
    const parsed = parseAutomationConfig({
      enabled: true,
      exitBehavior: 'desktop',
      devices: {
        [D]: {
          appLinks: [
            { processName: 'Edge', profileId: 'p-work' },
            { processName: 'edge.exe', profileId: 'p-work' },
            { processName: 'edge', executablePath: 'C:\\Edge\\edge.exe', profileId: 'p-work' },
            { processName: 'edge', profileId: 'p-gaming' },
          ],
        },
      },
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.config.devices[D]?.appLinks).toHaveLength(3)
      expect(parsed.warnings).toEqual(['存在重复的关联应用，已合并'])
    }
  })

  it('validateAutomationConfig 是 parse 的便捷封装', () => {
    expect(validateAutomationConfig(validConfig())).toEqual([])
    expect(validateAutomationConfig({}).length).toBeGreaterThan(0)
  })
})
