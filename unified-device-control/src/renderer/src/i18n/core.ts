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

/* ---------------- 主进程中文消息 → 字典键（渲染层映射，阶段 A 未改主进程） ---------------- */

/**
 * 已知主进程固定消息（当前仍为 zh-Hans 原文）→ message.* 键。
 * 仅覆盖 ProfileActionResult / CatalogActionResult 及 ProfileError 的固定文案；
 * 未知消息（含设备/协议/诊断技术信息）由 translateMessage 原样回退。
 */
const MESSAGE_TEXT_TO_KEY: Record<string, MessageKey> = {
  // ProfileActionResult.message
  '已应用到设备': 'message.profile.applied',
  '已保存，等待设备连接': 'message.profile.savedPending',
  '已保存': 'message.profile.saved',
  '回读不一致，已恢复原值': 'message.profile.mismatchRestored',
  '能力未验证，无法写入': 'message.profile.notVerified',
  '无法写入': 'message.profile.cannotWrite',
  '同步失败，请重试': 'message.profile.syncFailed',
  '已切换': 'message.profile.switched',
  '已切换，等待设备连接': 'message.profile.switchedWaiting',
  '已切换并应用到设备': 'message.profile.switchedApplied',
  '已创建配置': 'message.profile.created',
  '已重命名': 'message.profile.renamed',
  '已复制配置': 'message.profile.duplicated',
  '已删除配置': 'message.profile.deleted',
  '已设为默认': 'message.profile.defaultSet',
  '已导入配置': 'message.profile.imported',
  '已导出配置': 'message.profile.exported',
  '已恢复备份，等待设备连接': 'message.profile.restored',
  '已恢复备份并应用到设备': 'message.profile.restoredApplied',
  '已保存备份设置': 'message.profile.backupSettingsSaved',
  '该设备暂不支持配置档案': 'message.profile.unsupported',
  '该能力尚未通过验证，不能保存': 'message.profile.cannotSave',
  '取值不在允许范围': 'message.profile.valueOutOfRange',
  '设备未连接': 'message.profile.notConnected',
  '已是最新': 'message.profile.upToDate',
  '已取消': 'message.profile.cancelled',
  '该型号没有可用的已验证能力': 'message.profile.noVerifiedCapability',
  '配置不存在': 'message.profile.notFound',
  '配置名称不能为空': 'message.profile.nameEmpty',
  '至少保留一个配置': 'message.profile.keepAtLeastOne',
  // 同步失败原因（配置档案值状态 / 详情标题）
  '能力未验证': 'message.profile.syncNotVerified',
  '回读不一致': 'message.profile.syncMismatch',
  '写入失败': 'message.profile.syncWriteFailed',
  // CatalogActionResult.message
  '已创建分组': 'message.catalog.groupCreated',
  '已保存分组': 'message.catalog.groupSaved',
  '已删除分组，设备移至未分组': 'message.catalog.groupDeleted',
  '已保存分组顺序': 'message.catalog.groupOrderSaved',
  '已更新折叠状态': 'message.catalog.collapseSaved',
  '已更新设备名称': 'message.catalog.deviceRenamed',
  '已恢复官方名称': 'message.catalog.deviceNameCleared',
  '已移动设备': 'message.catalog.deviceMoved',
  '已保存设备顺序': 'message.catalog.deviceOrderSaved',
  '分组名称不能为空': 'message.catalog.groupNameEmpty',
  '分组名称已存在': 'message.catalog.groupNameDuplicate',
  '颜色格式不合法': 'message.catalog.colorInvalid',
  '分组图标不合法': 'message.catalog.iconInvalid',
  '分组不存在': 'message.catalog.groupNotFound',
  // 能力写入 / 设备与演示页（能力服务、Mock 传输层）固定消息
  '写入成功，回读值与目标值一致': 'message.device.writeVerified',
  '该能力为只读或未验证，禁止写入': 'message.device.notWritable',
  '该能力尚无验证证据，禁止写入': 'message.device.notVerifiedWrite',
  '设备在超时时间内未响应': 'message.device.timeout',
  // 资源中心 / 主程序更新 / 适配器 / 设置保存（阶段 A 前仍为 zh-Hans 固定消息）
  '离线': 'message.resource.offline',
  '离线，使用缓存': 'message.resource.offlineCached',
  '发现新版本': 'message.resource.newVersionFound',
  '版本不兼容': 'message.resource.incompatible',
  '检查失败': 'message.resource.checkFailed',
  '没有可下载的更新': 'message.resource.nothingToDownload',
  '已下载，可打开安装包': 'message.resource.downloaded',
  '离线，下载失败': 'message.resource.offlineDownloadFailed',
  '下载失败': 'message.resource.downloadFailed',
  '安装包未下载': 'message.resource.installerNotDownloaded',
  '已打开安装包': 'message.resource.installerOpened',
  '无法打开安装包': 'message.resource.openFailed',
  '已启用': 'message.adapter.enabled',
  '已撤销': 'message.adapter.revoked',
  '适配器不存在': 'message.adapter.notFound',
  '已更新': 'message.adapter.updated',
  '有可用更新': 'message.adapter.updatesAvailable',
  '无法获取资源索引': 'message.adapter.indexUnavailable',
  '更新条目已变化，请重新检查': 'message.adapter.entryChanged',
  '更新需要新增权限，请确认': 'message.adapter.needsAddedPermissions',
  '更新权限有变化，请确认': 'message.adapter.needsPermissionConfirm',
  '适配器未授权，请先导入并确认': 'message.adapter.unauthorized',
  '更新失败': 'message.adapter.updateFailed',
  '导入失败': 'message.adapter.importFailed',
  '启用失败': 'message.adapter.enableFailed',
  '撤销失败': 'message.adapter.revokeFailed',
  '预览已过期，请重新导入': 'message.adapter.previewExpired',
  '适配器标识不一致': 'message.adapter.idMismatch',
  'manifest 哈希不一致': 'message.adapter.hashMismatch',
  // 适配器预览提示（用户向改写：原文含开发术语/实现细节）
  '写入仍受本地证据与已验证能力门禁约束：授权适配器不等于获得写入许可': 'message.adapter.warningWritePermission',
  '声明了可写能力但未请求 write 权限；写入不会开放': 'message.adapter.warningDeclaredWriteNoPermission',
  '未提供来源链接（sourceUrl 仅作展示，不会被访问）': 'message.adapter.warningNoSource',
  '设置未保存：参数不合法': 'message.settings.invalid',
  '设置未保存，请重试': 'message.settings.saveFailed',
  '设置未保存': 'message.settings.unsaved',
  '当前模式不可用': 'message.settings.autoStartUnavailable',
  '开机启动设置失败': 'message.settings.autoStartFailed',
}

/** 带数字参数的固定消息模式（主进程以模板拼出中文原文）。 */
const MESSAGE_PATTERNS: { pattern: RegExp; key: MessageKey; vars: (match: RegExpExecArray) => Record<string, string | number> }[] = [
  {
    pattern: /^分组名称不能超过 (\d+) 个字符$/,
    key: 'message.catalog.groupNameTooLong',
    vars: (m) => ({ max: Number(m[1]) }),
  },
  {
    pattern: /^分组数量不能超过 (\d+) 个$/,
    key: 'message.catalog.tooManyGroups',
    vars: (m) => ({ max: Number(m[1]) }),
  },
  {
    pattern: /^设备名称不能超过 (\d+) 个字符$/,
    key: 'message.catalog.deviceNameTooLong',
    vars: (m) => ({ max: Number(m[1]) }),
  },
  {
    pattern: /^配置名称不能超过 (\d+) 个字符$/,
    key: 'message.profile.nameTooLong',
    vars: (m) => ({ max: Number(m[1]) }),
  },
  {
    pattern: /^回读不一致：目标 (.+)，回读 (.+)$/,
    key: 'message.device.mismatch',
    vars: (m) => ({ target: m[1] ?? '', readback: m[2] ?? '' }),
  },
  {
    pattern: /^设备不存在:\s*(.+)$/,
    key: 'message.device.notFound',
    vars: (m) => ({ device: m[1] ?? '' }),
  },
  {
    pattern: /^设备未连接:\s*(.+)$/,
    key: 'message.device.notConnected',
    vars: (m) => ({ device: m[1] ?? '' }),
  },
  {
    pattern: /^能力不存在:\s*(.+)$/,
    key: 'message.device.capabilityMissing',
    vars: (m) => ({ capability: m[1] ?? '' }),
  },
  {
    pattern: /^开机启动设置失败：(.+)$/,
    key: 'message.settings.autoStartFailedWithReason',
    vars: (m) => ({ reason: m[1] ?? '' }),
  },
]

export interface MessageMatch {
  key: MessageKey
  vars?: Record<string, string | number>
}

/**
 * 已知中文消息 → message.* 键 + 参数；未知消息返回 null（由调用方回退原文）。
 * 注意：主进程 action result 仍返回 zh-Hans message（阶段 A 未改主进程）；本函数只做渲染层映射。
 */
export function messageKeyFromText(text: string): MessageMatch | null {
  const trimmed = text.trim()
  const exact = MESSAGE_TEXT_TO_KEY[trimmed]
  if (exact) return { key: exact }
  for (const rule of MESSAGE_PATTERNS) {
    const match = rule.pattern.exec(trimmed)
    if (match) return { key: rule.key, vars: rule.vars(match) }
  }
  return null
}

/** 已知主进程中文消息 → 当前语言文案；未知消息原样返回（技术/诊断错误不翻译）。 */
export function translateMessage(t: Translate, text: string | null | undefined, fallback = ''): string {
  if (text === null || text === undefined || text === '') return fallback
  const hit = messageKeyFromText(text)
  return hit ? t(hit.key, hit.vars) : text
}
