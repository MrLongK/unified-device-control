import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LANGUAGE,
  DICTIONARIES,
  LANGUAGES,
  LANGUAGE_LABELS,
  LOCALE_BY_LANGUAGE,
  createTranslator,
  formatDate,
  formatNumber,
  interpolate,
  isLanguage,
  normalizeLanguage,
  placeholderNames,
} from '../src/renderer/src/i18n/core'
import { zhHans, type MessageKey } from '../src/renderer/src/i18n/dictionaries/zh-Hans'

const keys = Object.keys(zhHans) as MessageKey[]

describe('i18n 字典完整性（四语言）', () => {
  it('简体中文为键源且非空；键名按模块分组', () => {
    expect(keys.length).toBeGreaterThan(300)
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of keys) {
      expect(typeof zhHans[key], key).toBe('string')
      expect(zhHans[key].trim().length, key).toBeGreaterThan(0)
    }
    const prefixes = new Set(keys.map((key) => key.split('.')[0]))
    for (const expected of ['app', 'nav', 'common', 'status', 'devices', 'detail', 'library', 'hub', 'profiles', 'settings', 'diag', 'demo', 'automation', 'error', 'message']) {
      expect(prefixes.has(expected), expected).toBe(true)
    }
  })

  it('四语言键集合完全一致（无缺失、无多余）', () => {
    expect(LANGUAGES).toEqual(['zh-Hans', 'zh-Hant', 'en', 'ja'])
    for (const language of LANGUAGES) {
      const dict = DICTIONARIES[language]
      const dictKeys = Object.keys(dict).sort()
      expect(dictKeys, language).toEqual([...keys].sort())
    }
  })

  it('四语言无空值；占位符集合与键源一致（无错配）', () => {
    for (const language of LANGUAGES) {
      const dict = DICTIONARIES[language]
      for (const key of keys) {
        const template = dict[key]
        expect(typeof template, `${language}:${key}`).toBe('string')
        expect(template.trim().length, `${language}:${key}`).toBeGreaterThan(0)
        expect(placeholderNames(template).sort(), `${language}:${key}`).toEqual(placeholderNames(zhHans[key]).sort())
      }
    }
  })

  it('占位符提取与替换：支持 {name}，未知变量保留原样', () => {
    expect(placeholderNames('{count} 台设备（{time}）')).toEqual(['count', 'time'])
    expect(placeholderNames('no placeholders')).toEqual([])
    expect(interpolate('{count} 台设备', { count: 3 })).toBe('3 台设备')
    expect(interpolate('{a}-{b}', { a: 'x' })).toBe('x-{b}')
    expect(interpolate('plain')).toBe('plain')
  })

  it('翻译函数：返回对应语言文案并插值；未知语言回退简体；未知键回退 key', () => {
    expect(createTranslator('zh-Hans')('devices.title')).toBe('我的设备')
    expect(createTranslator('zh-Hant')('devices.title')).toBe('我的裝置')
    expect(createTranslator('en')('devices.title')).toBe('My devices')
    expect(createTranslator('ja')('devices.title')).toBe('マイデバイス')
    expect(createTranslator('en')('devices.count', { count: 3 })).toBe('3 devices')
    expect(createTranslator('ja')('devices.count', { count: 3 })).toBe('3 台のデバイス')
    expect(createTranslator('en')('detail.lightingTitle')).toBe('Lighting (raw values)')
    // 未知语言/值回退默认语言
    expect(normalizeLanguage('fr')).toBe(DEFAULT_LANGUAGE)
    expect(normalizeLanguage(undefined)).toBe(DEFAULT_LANGUAGE)
    expect(isLanguage('en')).toBe(true)
    expect(isLanguage('EN')).toBe(false)
    const fallback = createTranslator('xx' as never)
    expect(fallback('common.cancel')).toBe('取消')
    expect(fallback('does.not.exist' as MessageKey)).toBe('does.not.exist')
  })

  it('语言标签与 Intl 地区映射', () => {
    expect(LANGUAGE_LABELS).toEqual({ 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文', en: 'English', ja: '日本語' })
    expect(LOCALE_BY_LANGUAGE['zh-Hans']).toBe('zh-CN')
    expect(LOCALE_BY_LANGUAGE['zh-Hant']).toBe('zh-TW')
    expect(LOCALE_BY_LANGUAGE.en).toBe('en-US')
    expect(LOCALE_BY_LANGUAGE.ja).toBe('ja-JP')
  })

  it('日期与数字本地化：不出现中文格式残留，非法日期安全', () => {
    const at = '2026-12-19T15:30:00.000Z'
    const enDate = formatDate('en', at, { year: 'numeric', month: '2-digit', day: '2-digit' })
    expect(enDate).toMatch(/2026/)
    expect(enDate).not.toMatch(/[年月日]/)
    const jaDate = formatDate('ja', at, { year: 'numeric', month: '2-digit', day: '2-digit' })
    expect(jaDate).toMatch(/2026/)
    expect(jaDate).not.toMatch(/[年月日]/)
    const zhDate = formatDate('zh-Hant', at, { year: 'numeric', month: '2-digit', day: '2-digit' })
    expect(zhDate).toBeTruthy()
    expect(formatDate('en', 'not-a-date')).toBe('not-a-date')
    expect(formatNumber('en', 1600)).toBe('1,600')
    expect(formatNumber('ja', 1600)).toBe('1,600')
    expect(formatNumber('zh-Hans', 1600)).toBe('1,600')
    expect(formatNumber('en', 0.5, { style: 'percent' })).toBe('50%')
  })
})
