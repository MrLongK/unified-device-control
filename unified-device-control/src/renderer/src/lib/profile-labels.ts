import type { Translate } from '../i18n/core'

/**
 * 配置档案显示名：主进程生成的内置名称仍为 zh-Hans 原文（「默认配置」「X 副本」），
 * 渲染层在展示时映射为当前语言；用户自定义名称原样显示。
 */
export function profileDisplayName(t: Translate, name: string, fallback = ''): string {
  if (name === '默认配置') return t('profiles.defaultProfileName')
  const copy = /^(.+) 副本$/.exec(name)
  if (copy && copy[1]) return t('profiles.copyOf', { name: copy[1] })
  return name || fallback
}
