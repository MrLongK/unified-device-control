import { zhHans, type MessageKey } from './dictionaries/zh-Hans'
import { zhHant } from './dictionaries/zh-Hant'
import { en } from './dictionaries/en'
import { ja } from './dictionaries/ja'

export type { MessageKey }

/** 支持的语言（与 AppSettings.language 对齐）。 */
export const LANGUAGES = ['zh-Hans', 'zh-Hant', 'en', 'ja'] as const
export type Language = (typeof LANGUAGES)[number]

export const DEFAULT_LANGUAGE: Language = 'zh-Hans'

export const LANGUAGE_LABELS: Record<Language, string> = {
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  en: 'English',
  ja: '日本語',
}

/** Intl 地区映射（日期/数字格式）。 */
export const LOCALE_BY_LANGUAGE: Record<Language, string> = {
  'zh-Hans': 'zh-CN',
  'zh-Hant': 'zh-TW',
  en: 'en-US',
  ja: 'ja-JP',
}

export const DICTIONARIES: Record<Language, Record<MessageKey, string>> = {
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
  en,
  ja,
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
}

/** 规范化语言值；未知值回退默认简体中文。 */
export function normalizeLanguage(value: unknown): Language {
  return isLanguage(value) ? value : DEFAULT_LANGUAGE
}

const TOKEN = /\{([a-zA-Z0-9_]+)\}/g

/** 提取消息里的占位符名称（有序去重），用于字典完整性校验。 */
export function placeholderNames(template: string): string[] {
  const names: string[] = []
  for (const match of template.matchAll(TOKEN)) {
    const name = match[1]
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

/** 用变量替换 `{name}` 占位符；未提供的变量保留原占位符文本。 */
export function interpolate(template: string, vars?: Record<string, string | number>): string {
  return template.replace(TOKEN, (whole, name: string) => {
    const value = vars?.[name]
    return value === undefined ? whole : String(value)
  })
}

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string

/** 创建翻译函数：当前语言 → 回退 zh-Hans → key（缺失时原样返回 key，便于发现遗漏）。 */
export function createTranslator(language: Language): Translate {
  const dict = DICTIONARIES[normalizeLanguage(language)]
  return (key, vars) => {
    const template = dict[key] ?? zhHans[key] ?? key
    return interpolate(template, vars)
  }
}

function intlLocale(language: Language): string {
  return LOCALE_BY_LANGUAGE[normalizeLanguage(language)]
}

/** 日期时间（本地化）。支持 ISO 字符串、时间戳（毫秒）与 Date。 */
export function formatDate(language: Language, value: string | number | Date, options?: Intl.DateTimeFormatOptions): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : '—'
  try {
    return new Intl.DateTimeFormat(intlLocale(language), options ?? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

/** 相对日期/数字：保留足够精度，避免日语/英语下出现中文格式。 */
export function formatNumber(language: Language, value: number, options?: Intl.NumberFormatOptions): string {
  try {
    return new Intl.NumberFormat(intlLocale(language), options).format(value)
  } catch {
    return String(value)
  }
}

export { zhHans }
