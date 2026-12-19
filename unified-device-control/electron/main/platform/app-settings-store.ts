/**
 * 应用设置存储（平台/自动化配置）：本地 JSON（userData/app-settings.json），原子写入、损坏回退空设置。
 * 只保存本地偏好，不上传；不包含任何设备原始报文或账号凭据。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_AUTOMATION_CONFIG,
  normalizeAutomationConfig,
  type AutomationConfig,
} from '../automation/profile-automation'

export const APP_SETTINGS_SCHEMA_VERSION = 1 as const
export const LANGUAGES = ['zh-Hans', 'zh-Hant', 'en', 'ja'] as const
export type Language = (typeof LANGUAGES)[number]

export interface AppSettings {
  schemaVersion: typeof APP_SETTINGS_SCHEMA_VERSION
  /** 开机自启动；默认关闭（需求 §12.3） */
  autoStart: boolean
  /** 关闭窗口时最小化到托盘；默认开启（需求 §12.4） */
  closeToTray: boolean
  /** 界面语言；默认简体中文 */
  language: Language
  /** 前台应用自动切换配置 */
  automation: AutomationConfig
}

export interface AppSettingsPatch {
  autoStart?: boolean
  closeToTray?: boolean
  language?: Language
  automation?: AutomationConfig
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
  autoStart: false,
  closeToTray: true,
  language: 'zh-Hans',
  automation: { ...DEFAULT_AUTOMATION_CONFIG, devices: {} },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cloneSettings(settings: AppSettings): AppSettings {
  return {
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    autoStart: settings.autoStart,
    closeToTray: settings.closeToTray,
    language: settings.language,
    automation: normalizeAutomationConfig(settings.automation),
  }
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
}

/** 归一化设置：缺省/非法字段回到默认值；自动切换配置走其自身归一化。 */
export function normalizeAppSettings(input: unknown): AppSettings {
  if (!isRecord(input)) return cloneSettings(DEFAULT_APP_SETTINGS)
  return {
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    autoStart: typeof input.autoStart === 'boolean' ? input.autoStart : DEFAULT_APP_SETTINGS.autoStart,
    closeToTray: typeof input.closeToTray === 'boolean' ? input.closeToTray : DEFAULT_APP_SETTINGS.closeToTray,
    language: isLanguage(input.language) ? input.language : DEFAULT_APP_SETTINGS.language,
    automation: normalizeAutomationConfig(input.automation),
  }
}

export class AppSettingsStore {
  private readonly filePath: string
  private loaded: AppSettings | null = null
  private readonly listeners = new Set<(settings: AppSettings) => void>()
  private readonly clock: () => Date

  constructor(private readonly dir: string, clock: () => Date = () => new Date()) {
    this.filePath = join(dir, 'app-settings.json')
    this.clock = clock
  }

  get(): AppSettings {
    return cloneSettings(this.load())
  }

  /** 合并更新并持久化；返回更新后的克隆。非法字段会被忽略或归一化。 */
  update(patch: AppSettingsPatch): AppSettings {
    const state = this.load()
    if (typeof patch.autoStart === 'boolean') state.autoStart = patch.autoStart
    if (typeof patch.closeToTray === 'boolean') state.closeToTray = patch.closeToTray
    if (patch.language !== undefined && isLanguage(patch.language)) state.language = patch.language
    if (patch.automation !== undefined) state.automation = normalizeAutomationConfig(patch.automation)
    this.persist(state)
    this.notify(state)
    return cloneSettings(state)
  }

  setAutomation(config: unknown): AppSettings {
    return this.update({ automation: normalizeAutomationConfig(config) })
  }

  reset(): AppSettings {
    return this.update({
      autoStart: DEFAULT_APP_SETTINGS.autoStart,
      closeToTray: DEFAULT_APP_SETTINGS.closeToTray,
      language: DEFAULT_APP_SETTINGS.language,
      automation: { ...DEFAULT_AUTOMATION_CONFIG, devices: {} },
    })
  }

  /** 订阅设置变化；返回取消订阅函数。 */
  subscribe(listener: (settings: AppSettings) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private notify(settings: AppSettings): void {
    const payload = cloneSettings(settings)
    for (const listener of [...this.listeners]) {
      try {
        listener(payload)
      } catch {
        // 单个监听器异常不影响其它监听器
      }
    }
  }

  private load(): AppSettings {
    if (this.loaded) return this.loaded
    if (!existsSync(this.filePath)) {
      this.loaded = cloneSettings(DEFAULT_APP_SETTINGS)
      return this.loaded
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, 'utf8'))
      this.loaded = normalizeAppSettings(parsed)
      return this.loaded
    } catch {
      try {
        renameSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`)
      } catch {
        // 保留损坏文件不影响启动
      }
      this.loaded = cloneSettings(DEFAULT_APP_SETTINGS)
      return this.loaded
    }
  }

  private persist(state: AppSettings): void {
    mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.filePath}.tmp`
    const text = JSON.stringify(state, null, 2)
    writeFileSync(tmp, text, 'utf8')
    try {
      renameSync(tmp, this.filePath)
    } catch {
      writeFileSync(this.filePath, text, 'utf8')
      try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
    }
    this.loaded = state
    void this.clock
  }
}
