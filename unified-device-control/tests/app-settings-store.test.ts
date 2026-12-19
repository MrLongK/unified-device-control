import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  APP_SETTINGS_SCHEMA_VERSION,
  AppSettingsStore,
  applySettingsPatch,
  DEFAULT_APP_SETTINGS,
  FOREGROUND_POLL_MAX_MS,
  FOREGROUND_POLL_MIN_MS,
  normalizeAppSettings,
  validateSettingsPatch,
} from '../electron/main/platform/app-settings-store'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-app-settings-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const DEVICE_KEY = 'hid:373b:1044:atk-rs7-rgb'

const sampleAutomation = {
  enabled: true,
  exitBehavior: 'restore',
  devices: {
    [DEVICE_KEY]: {
      desktopProfileId: 'p-default',
      appLinks: [{ id: 'edge', processName: 'MSEDGE.exe', executablePath: 'C:\\Edge\\msedge.exe', profileId: 'p-work' }],
    },
  },
}

describe('平台设置存储（app-settings-store）', () => {
  it('默认值：自启动关闭、最小化/关闭均收起到托盘、简体中文、轮询 1000ms、自动切换开启但无设备配置', () => {
    const store = new AppSettingsStore(tempDir())
    expect(store.get()).toEqual(DEFAULT_APP_SETTINGS)
    expect(store.get().autoStart).toBe(false)
    expect(store.get().minimizeToTray).toBe(true)
    expect(store.get().closeToTray).toBe(true)
    expect(store.get().foregroundPollMs).toBe(1000)
    expect(store.get().language).toBe('zh-Hans')
    expect(store.get().automation.enabled).toBe(true)
    expect(store.get().automation.devices).toEqual({})
    expect(store.get().schemaVersion).toBe(APP_SETTINGS_SCHEMA_VERSION)
  })

  it('update 合并字段；自动化配置归一化；持久化后可重新加载', () => {
    const dir = tempDir()
    const store = new AppSettingsStore(dir)
    const updated = store.update({
      autoStart: true,
      language: 'en',
      minimizeToTray: false,
      closeToTray: false,
      foregroundPollMs: 2000,
      automation: sampleAutomation as never,
    })
    expect(updated.autoStart).toBe(true)
    expect(updated.language).toBe('en')
    expect(updated.minimizeToTray).toBe(false)
    expect(updated.closeToTray).toBe(false)
    expect(updated.foregroundPollMs).toBe(2000)
    expect(updated.automation.enabled).toBe(true)
    expect(updated.automation.exitBehavior).toBe('restore')
    expect(updated.automation.devices[DEVICE_KEY]?.appLinks[0]).toMatchObject({ processName: 'msedge', profileId: 'p-work' })
    expect(updated.automation.devices[DEVICE_KEY]?.appLinks[0]?.executablePath).toBe('c:/edge/msedge.exe')

    const reopened = new AppSettingsStore(dir)
    expect(reopened.get()).toEqual(updated)
    const saved = JSON.parse(readFileSync(join(dir, 'app-settings.json'), 'utf8')) as {
      autoStart: boolean
      minimizeToTray: boolean
      foregroundPollMs: number
      automation: { enabled: boolean; devices: Record<string, unknown> }
    }
    expect(saved.autoStart).toBe(true)
    expect(saved.minimizeToTray).toBe(false)
    expect(saved.foregroundPollMs).toBe(2000)
    expect(saved.automation.enabled).toBe(true)
    expect(saved.automation.devices[DEVICE_KEY]).toBeDefined()
  })

  it('运行时宽容：非法字段被忽略/归一化（轮询间隔钳制 500..5000）；setAutomation 只更新自动化；reset 恢复默认', () => {
    const store = new AppSettingsStore(tempDir())
    store.update({ autoStart: true, language: 'xx' as never, foregroundPollMs: 99_999 })
    expect(store.get().language).toBe('zh-Hans')
    expect(store.get().autoStart).toBe(true)
    expect(store.get().foregroundPollMs).toBe(FOREGROUND_POLL_MAX_MS)
    store.update({ foregroundPollMs: 10 })
    expect(store.get().foregroundPollMs).toBe(FOREGROUND_POLL_MIN_MS)
    store.update({ foregroundPollMs: 'fast' as never })
    expect(store.get().foregroundPollMs).toBe(FOREGROUND_POLL_MIN_MS)
    store.update({ foregroundPollMs: 1499.6 })
    expect(store.get().foregroundPollMs).toBe(1500)
    store.setAutomation({ enabled: false, exitBehavior: 'keep', devices: {} })
    expect(store.get().automation.exitBehavior).toBe('keep')
    expect(store.get().automation.enabled).toBe(false)
    expect(store.get().autoStart).toBe(true)
    expect(store.reset()).toEqual(DEFAULT_APP_SETTINGS)
  })

  it('订阅者收到更新副本；取消订阅后不再通知；单个监听器异常不影响其它监听器', () => {
    const store = new AppSettingsStore(tempDir())
    const seen: boolean[] = []
    const off = store.subscribe((settings) => seen.push(settings.autoStart))
    store.subscribe(() => {
      throw new Error('listener boom')
    })
    const second: boolean[] = []
    const off2 = store.subscribe((settings) => second.push(settings.autoStart))
    store.update({ autoStart: true })
    store.update({ autoStart: false })
    expect(seen).toEqual([true, false])
    expect(second).toEqual([true, false])
    off()
    off2()
    store.update({ autoStart: true })
    expect(seen).toEqual([true, false])
    expect(second).toEqual([true, false])
  })

  it('返回克隆：外部修改不影响存储内部状态', () => {
    const store = new AppSettingsStore(tempDir())
    const copy = store.get()
    copy.autoStart = true
    copy.foregroundPollMs = 5000
    copy.automation.devices[DEVICE_KEY] = { appLinks: [] }
    expect(store.get().autoStart).toBe(false)
    expect(store.get().foregroundPollMs).toBe(1000)
    expect(store.get().automation.devices[DEVICE_KEY]).toBeUndefined()
  })

  it('损坏的 app-settings.json 被改名备份并回退默认值，不阻断启动', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'app-settings.json'), '{broken', 'utf8')
    const store = new AppSettingsStore(dir)
    expect(store.get()).toEqual(DEFAULT_APP_SETTINGS)
    expect(readdirSync(dir).some((name) => name.startsWith('app-settings.json.corrupt-'))).toBe(true)
    store.update({ autoStart: true })
    expect(new AppSettingsStore(dir).get().autoStart).toBe(true)
  })

  it('normalizeAppSettings 对非对象/缺字段给默认值；轮询间隔越界钳制', () => {
    expect(normalizeAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS)
    expect(
      normalizeAppSettings({
        autoStart: 'true',
        minimizeToTray: 1,
        closeToTray: 'no',
        foregroundPollMs: 123456,
        language: 'ja',
        automation: 'bad',
      }),
    ).toEqual({
      schemaVersion: 1,
      autoStart: false,
      minimizeToTray: true,
      closeToTray: true,
      foregroundPollMs: FOREGROUND_POLL_MAX_MS,
      language: 'ja',
      automation: { enabled: true, exitBehavior: 'desktop', devices: {} },
    })
    expect(normalizeAppSettings({ foregroundPollMs: -5 }).foregroundPollMs).toBe(FOREGROUND_POLL_MIN_MS)
    expect(normalizeAppSettings({ foregroundPollMs: 'x' }).foregroundPollMs).toBe(1000)
  })

  it('validateSettingsPatch：合法补丁通过；非法类型/范围/未知字段/自动化错误逐项报出', () => {
    expect(validateSettingsPatch({})).toEqual([])
    expect(
      validateSettingsPatch({
        autoStart: true,
        minimizeToTray: false,
        closeToTray: true,
        language: 'ja',
        foregroundPollMs: 500,
        automation: sampleAutomation,
      }),
    ).toEqual([])
    expect(validateSettingsPatch(null)).toEqual([{ path: 'settings', message: '必须是对象' }])
    const issues = validateSettingsPatch({
      autoStart: 'yes',
      language: 'fr',
      foregroundPollMs: 499,
      extra: 1,
    })
    expect(issues.map((issue) => issue.path).sort()).toEqual(
      ['settings.autoStart', 'settings.extra', 'settings.foregroundPollMs', 'settings.language'].sort(),
    )
    expect(issues.find((issue) => issue.path === 'settings.foregroundPollMs')?.message).toContain('500–5000')
    expect(validateSettingsPatch({ foregroundPollMs: 5001 }).map((i) => i.path)).toEqual(['settings.foregroundPollMs'])
    expect(validateSettingsPatch({ foregroundPollMs: 1500.5 }).map((i) => i.path)).toEqual(['settings.foregroundPollMs'])
    expect(validateSettingsPatch({ foregroundPollMs: '1000' }).map((i) => i.path)).toEqual(['settings.foregroundPollMs'])

    // 自动化配置走严格解析，错误路径带 settings.automation 前缀
    const badAutomation = validateSettingsPatch({
      automation: { enabled: 'yes', exitBehavior: 'bogus', devices: {}, extra: true },
    })
    const paths = badAutomation.map((issue) => issue.path)
    expect(paths).toContain('settings.automation.enabled')
    expect(paths).toContain('settings.automation.exitBehavior')
    expect(paths).toContain('settings.automation.extra')
    expect(badAutomation.every((issue) => issue.path.startsWith('settings.automation.'))).toBe(true)
    // automation 缺必填字段 / 设备关联非法
    expect(
      validateSettingsPatch({ automation: { enabled: true } }).map((issue) => issue.path).sort(),
    ).toEqual(['settings.automation.devices', 'settings.automation.exitBehavior'].sort())
    const badLink = validateSettingsPatch({
      automation: {
        enabled: true,
        exitBehavior: 'desktop',
        devices: {
          [DEVICE_KEY]: { appLinks: [{ processName: '', profileId: 'p-work' }, { processName: 'game', profileId: '' }] },
        },
      },
    })
    expect(badLink.map((issue) => issue.path).sort()).toEqual(
      [
        `settings.automation.devices.${DEVICE_KEY}.appLinks[0].processName`,
        `settings.automation.devices.${DEVICE_KEY}.appLinks[1].profileId`,
      ].sort(),
    )
  })

  it('applySettingsPatch：合并标量并归一化自动化（不改原对象）', () => {
    const base = new AppSettingsStore(tempDir()).get()
    const next = applySettingsPatch(base, { autoStart: true, foregroundPollMs: 3000, automation: sampleAutomation as never })
    expect(base.autoStart).toBe(false)
    expect(next.autoStart).toBe(true)
    expect(next.foregroundPollMs).toBe(3000)
    expect(next.automation.devices[DEVICE_KEY]?.appLinks[0]?.processName).toBe('msedge')
    expect(next.automation.devices[DEVICE_KEY]?.appLinks[0]?.id).toBe('edge')
  })
})
