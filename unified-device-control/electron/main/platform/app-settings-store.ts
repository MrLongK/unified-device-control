/**
 * 应用设置存储：本地 JSON（userData/app-settings.json），原子写入、损坏回退、订阅通知。
 * 只保存本地偏好，不上传；不包含任何设备原始报文或账号凭据。
 *
 * 字段（2026-12-19 波次二准备）：
 * - language: 'zh-Hans' | 'zh-Hant' | 'en' | 'ja'（默认 zh-Hans）
 * - autoStart: 开机自启动，默认 false（需求 §12.3）
 * - minimizeToTray: 最小化时收起到托盘，默认 true
 * - closeToTray: 关闭窗口时最小化到托盘，默认 true（需求 §12.4）
 * - foregroundPollMs: 前台应用轮询间隔 500..5000，默认 1000
 * - automation: 自动切换配置（enabled / exitBehavior / devices；默认 enabled=true、devices={}，
 *   未配置任何关联/桌面默认前不轮询、不切换）
 *
 * 读盘宽容（缺省/非法字段回退默认；损坏文件改名备份）；写入边界用 validateSettingsPatch 或
 * 波次二 contracts 的 Zod strict 校验（IPC）。update() 对调用方传入的已校验对象做合并。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseAutomationConfig } from '../automation/config'
import {
  DEFAULT_AUTOMATION_CONFIG,
  normalizeAutomationConfig,
  type AutomationConfig,
} from '../automation/profile-automation'

export const APP_SETTINGS_SCHEMA_VERSION = 1 as const
export const LANGUAGES = ['zh-Hans', 'zh-Hant', 'en', 'ja'] as const
export type Language = (typeof LANGUAGES)[number]
export const FOREGROUND_POLL_MIN_MS = 500
export const FOREGROUND_POLL_MAX_MS = 5000
export const FOREGROUND_POLL_DEFAULT_MS = 1000

export interface AppSettings {
  schemaVersion: typeof APP_SETTINGS_SCHEMA_VERSION
  language: Language
  /** 开机自启动；默认关闭（需求 §12.3） */
  autoStart: boolean
  /** 最小化窗口时收起到托盘；默认开启 */
  minimizeToTray: boolean
  /** 关闭窗口时最小化到托盘；默认开启（需求 §12.4） */
  closeToTray: boolean
  /** 前台应用轮询间隔（毫秒，500..5000） */
  foregroundPollMs: number
  /** 前台应用自动切换配置 */
  automation: AutomationConfig
}

export interface AppSettingsPatch {
  language?: Language
  autoStart?: boolean
  minimizeToTray?: boolean
  closeToTray?: boolean
  foregroundPollMs?: number
  /** 自动切换配置（完整对象）；更新时按 normalizeAutomationConfig 归一化（IPC 边界先经 validateSettingsPatch 严格校验） */
  automation?: unknown
}

export interface AppSettingsPatchIssue {
  path: string
  message: string
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
  language: 'zh-Hans',
  autoStart: false,
  minimizeToTray: true,
  closeToTray: true,
  foregroundPollMs: FOREGROUND_POLL_DEFAULT_MS,
  automation: { ...DEFAULT_AUTOMATION_CONFIG, devices: {} },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cloneSettings(settings: AppSettings): AppSettings {
  return {
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    language: settings.language,
    autoStart: settings.autoStart,
    minimizeToTray: settings.minimizeToTray,
    closeToTray: settings.closeToTray,
    foregroundPollMs: settings.foregroundPollMs,
    automation: normalizeAutomationConfig(settings.automation),
  }
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
}

function clampPollMs(value: number): number {
  const rounded = Math.round(value)
  return Math.min(FOREGROUND_POLL_MAX_MS, Math.max(FOREGROUND_POLL_MIN_MS, rounded))
}

/** 归一化设置（读盘用，宽容）：缺省/非法字段回到默认值；自动切换配置走其自身归一化。 */
export function normalizeAppSettings(input: unknown): AppSettings {
  if (!isRecord(input)) return cloneSettings(DEFAULT_APP_SETTINGS)
  const pollRaw = input.foregroundPollMs
  const foregroundPollMs =
    typeof pollRaw === 'number' && Number.isFinite(pollRaw) ? clampPollMs(pollRaw) : FOREGROUND_POLL_DEFAULT_MS
  return {
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    language: isLanguage(input.language) ? input.language : DEFAULT_APP_SETTINGS.language,
    autoStart: typeof input.autoStart === 'boolean' ? input.autoStart : DEFAULT_APP_SETTINGS.autoStart,
    minimizeToTray:
      typeof input.minimizeToTray === 'boolean' ? input.minimizeToTray : DEFAULT_APP_SETTINGS.minimizeToTray,
    closeToTray: typeof input.closeToTray === 'boolean' ? input.closeToTray : DEFAULT_APP_SETTINGS.closeToTray,
    foregroundPollMs,
    automation: normalizeAutomationConfig(input.automation),
  }
}

/**
 * 严格校验一份设置补丁（供 IPC 写入边界使用；返回空数组 = 合法）。
 * 规则：仅允许已知字段；布尔/语言/轮询间隔严格类型与范围；automation 走 parseAutomationConfig 严格校验。
 */
export function validateSettingsPatch(input: unknown): AppSettingsPatchIssue[] {
  if (!isRecord(input)) return [{ path: 'settings', message: '必须是对象' }]
  const issues: AppSettingsPatchIssue[] = []
  const allowed = new Set(['language', 'autoStart', 'minimizeToTray', 'closeToTray', 'foregroundPollMs', 'automation'])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) issues.push({ path: `settings.${key}`, message: '不支持的字段' })
  }
  for (const key of ['autoStart', 'minimizeToTray', 'closeToTray'] as const) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') {
      issues.push({ path: `settings.${key}`, message: '必须是 true 或 false' })
    }
  }
  if (input.language !== undefined && !isLanguage(input.language)) {
    issues.push({ path: 'settings.language', message: `必须是 ${LANGUAGES.join(' / ')} 之一` })
  }
  if (input.foregroundPollMs !== undefined) {
    const value = input.foregroundPollMs
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < FOREGROUND_POLL_MIN_MS ||
      value > FOREGROUND_POLL_MAX_MS
    ) {
      issues.push({
        path: 'settings.foregroundPollMs',
        message: `必须是 ${FOREGROUND_POLL_MIN_MS}–${FOREGROUND_POLL_MAX_MS} 之间的整数（毫秒）`,
      })
    }
  }
  if (input.automation !== undefined) {
    const parsed = parseAutomationConfig(input.automation)
    if (!parsed.ok) {
      for (const issue of parsed.issues) issues.push({ path: `settings.${issue.path}`, message: issue.message })
    }
  }
  return issues
}

/** 应用补丁到已校验对象（保留供 IPC 使用：校验通过后再 update）。 */
export function applySettingsPatch(base: AppSettings, patch: AppSettingsPatch): AppSettings {
  const next = cloneSettings(base)
  // 运行时宽容：非法类型/取值忽略或归一化（严格拒绝由 validateSettingsPatch / IPC Zod 负责）
  if (patch.language !== undefined && isLanguage(patch.language)) next.language = patch.language
  if (typeof patch.autoStart === 'boolean') next.autoStart = patch.autoStart
  if (typeof patch.minimizeToTray === 'boolean') next.minimizeToTray = patch.minimizeToTray
  if (typeof patch.closeToTray === 'boolean') next.closeToTray = patch.closeToTray
  if (typeof patch.foregroundPollMs === 'number' && Number.isFinite(patch.foregroundPollMs)) {
    next.foregroundPollMs = clampPollMs(patch.foregroundPollMs)
  }
  if (patch.automation !== undefined) next.automation = normalizeAutomationConfig(patch.automation)
  return next
}

export class AppSettingsStore {
  private readonly filePath: string
  private loaded: AppSettings | null = null
  private readonly listeners = new Set<(settings: AppSettings) => void>()

  constructor(private readonly dir: string) {
    this.filePath = join(dir, 'app-settings.json')
  }

  get(): AppSettings {
    return cloneSettings(this.load())
  }

  /** 合并更新并持久化；返回更新后的克隆。运行时容忍非法值（忽略/归一化）；IPC 边界应先 validateSettingsPatch。 */
  update(patch: AppSettingsPatch): AppSettings {
    const state = this.load()
    const next = applySettingsPatch(state, patch)
    if (patch.automation !== undefined) next.automation = normalizeAutomationConfig(patch.automation)
    this.persist(next)
    this.notify(next)
    return cloneSettings(next)
  }

  setAutomation(config: unknown): AppSettings {
    return this.update({ automation: normalizeAutomationConfig(config) })
  }

  reset(): AppSettings {
    return this.update({
      language: DEFAULT_APP_SETTINGS.language,
      autoStart: DEFAULT_APP_SETTINGS.autoStart,
      minimizeToTray: DEFAULT_APP_SETTINGS.minimizeToTray,
      closeToTray: DEFAULT_APP_SETTINGS.closeToTray,
      foregroundPollMs: DEFAULT_APP_SETTINGS.foregroundPollMs,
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
      try {
        rmSync(tmp, { force: true })
      } catch {
        // ignore
      }
    }
    this.loaded = state
  }
}
