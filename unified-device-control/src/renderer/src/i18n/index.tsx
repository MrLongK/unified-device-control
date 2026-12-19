import { createContext, useContext, useMemo, type ReactNode } from 'react'
import {
  DEFAULT_LANGUAGE,
  createTranslator,
  formatDate,
  formatNumber,
  normalizeLanguage,
  type Language,
  type Translate,
} from './core'

export {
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
  messageKeyFromText,
  normalizeLanguage,
  placeholderNames,
  translateMessage,
} from './core'
export type { Language, MessageKey, MessageMatch, Translate } from './core'

export interface I18nValue {
  language: Language
  t: Translate
  formatDate: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string
}

const I18nContext = createContext<I18nValue | null>(null)

/**
 * I18nProvider：语言由 props 注入（接线阶段从 settings-store 传入），
 * 切换语言时更新 `document.documentElement.lang` 并即时重渲染（无需重启）。
 */
export function I18nProvider({ language, children }: { language?: string; children: ReactNode }): React.JSX.Element {
  const resolved = normalizeLanguage(language ?? DEFAULT_LANGUAGE)
  const value = useMemo<I18nValue>(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = resolved
    return {
      language: resolved,
      t: createTranslator(resolved),
      formatDate: (input, options) => formatDate(resolved, input, options),
      formatNumber: (input, options) => formatNumber(resolved, input, options),
    }
  }, [resolved])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used within I18nProvider')
  return value
}
