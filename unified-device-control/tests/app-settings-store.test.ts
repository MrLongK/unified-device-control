import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  APP_SETTINGS_SCHEMA_VERSION,
  AppSettingsStore,
  DEFAULT_APP_SETTINGS,
  normalizeAppSettings,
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
  it('默认值：自启动关闭、关闭窗口最小化到托盘开启、简体中文、自动切换关闭', () => {
    const store = new AppSettingsStore(tempDir())
    expect(store.get()).toEqual(DEFAULT_APP_SETTINGS)
    expect(store.get().autoStart).toBe(false)
    expect(store.get().closeToTray).toBe(true)
    expect(store.get().language).toBe('zh-Hans')
    expect(store.get().automation.enabled).toBe(false)
    expect(store.get().schemaVersion).toBe(APP_SETTINGS_SCHEMA_VERSION)
  })

  it('update 合并并校验字段；自动化配置归一化；持久化后可重新加载', () => {
    const dir = tempDir()
    const store = new AppSettingsStore(dir)
    const updated = store.update({ autoStart: true, language: 'en', automation: sampleAutomation as never })
    expect(updated.autoStart).toBe(true)
    expect(updated.language).toBe('en')
    expect(updated.closeToTray).toBe(true)
    expect(updated.automation.enabled).toBe(true)
    expect(updated.automation.exitBehavior).toBe('restore')
    expect(updated.automation.devices[DEVICE_KEY]?.appLinks[0]).toMatchObject({ processName: 'msedge', profileId: 'p-work' })
    expect(updated.automation.devices[DEVICE_KEY]?.appLinks[0]?.executablePath).toBe('c:/edge/msedge.exe')

    const reopened = new AppSettingsStore(dir)
    expect(reopened.get()).toEqual(updated)
    const saved = JSON.parse(readFileSync(join(dir, 'app-settings.json'), 'utf8')) as { autoStart: boolean; automation: { enabled: boolean } }
    expect(saved.autoStart).toBe(true)
    expect(saved.automation.enabled).toBe(true)
  })

  it('非法字段被忽略/归一化；setAutomation 只更新自动化；reset 恢复默认', () => {
    const store = new AppSettingsStore(tempDir())
    store.update({ autoStart: true, language: 'xx' as never })
    expect(store.get().language).toBe('zh-Hans')
    expect(store.get().autoStart).toBe(true)
    store.setAutomation({ enabled: true, exitBehavior: 'keep', devices: {} })
    expect(store.get().automation.exitBehavior).toBe('keep')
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
    copy.automation.devices[DEVICE_KEY] = { appLinks: [] }
    expect(store.get().autoStart).toBe(false)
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

  it('normalizeAppSettings 对非对象/缺字段给默认值', () => {
    expect(normalizeAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS)
    expect(normalizeAppSettings({ autoStart: 'true', closeToTray: 1, language: 'ja', automation: 'bad' })).toEqual({
      schemaVersion: 1,
      autoStart: false,
      closeToTray: true,
      language: 'ja',
      automation: { enabled: false, exitBehavior: 'desktop', devices: {} },
    })
  })
})
