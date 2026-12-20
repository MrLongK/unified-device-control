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
  messageKeyFromText,
  normalizeLanguage,
  placeholderNames,
  translateMessage,
} from '../src/renderer/src/i18n/core'
import { zhHans, type MessageKey } from '../src/renderer/src/i18n/dictionaries/zh-Hans'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nProvider, useI18n } from '../src/renderer/src/i18n'
import { profileDisplayName } from '../src/renderer/src/lib/profile-labels'
import { mockConnectionLabel, mockDeviceModel } from '../src/renderer/src/lib/mock-labels'
import {
  KEY_DEF_COUNT,
  KEY_GROUP_LABEL_KEY,
  KEY_GROUP_ORDER,
  actionOptionLabel,
  findKeyDef,
  isNoneAction,
  isRealAction,
  isTransparentAction,
  keyActionOf,
  keyDefSearchText,
  keyOptionGroups,
  keyOptionLabel,
  keycapLabel,
  sameAction,
} from '../src/renderer/src/lib/keymap-labels'
import {
  actionFeedback,
  changeFeedback,
  codeMessageKey,
  errorTextValue,
  feedbackText,
  toKeyboardError,
} from '../src/renderer/src/lib/keyboard-feedback'
import {
  RS7_DEFAULT_LAYER0,
  RS7_DEFAULT_MAP,
  RS7_EMPTY_SLOTS,
  RS7_PHYSICAL_SLOTS,
} from '../src/renderer/src/lib/rs7-layout'
import { buildKeymapCells, resolveKeymapSlots } from '../src/renderer/src/lib/keymap-view'
import {
  orderedSocdKeys,
  socdManagedPositions,
  socdModeLabelKey,
  socdSlotViews,
  summarizeMagnetic,
  magneticSlotPositions,
} from '../src/renderer/src/lib/magnetic-view'
import {
  decimalsForStep,
  featureEnabled,
  formatMm,
  normalizeRange,
  posKey,
  roundToStep,
  summarizeNumbers,
  toActionMap,
} from '../src/renderer/src/lib/keyboard-view'
import { KeyboardGrid } from '../src/renderer/src/components/app/keyboard-grid'
import type { KeyAction } from '../src/renderer/src/lib/keyboard-api'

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

describe('主进程中文消息 → 渲染层 message.* 映射（阶段 A 未改主进程）', () => {
  it('已知固定消息映射到 message.* 键，且 zh-Hans 译文与主进程原文逐字一致', () => {
    const known: [string, MessageKey][] = [
      ['已应用到设备', 'message.profile.applied'],
      ['已保存，等待设备连接', 'message.profile.savedPending'],
      ['已保存', 'message.profile.saved'],
      ['回读不一致，已恢复原值', 'message.profile.mismatchRestored'],
      ['能力未验证，无法写入', 'message.profile.notVerified'],
      ['无法写入', 'message.profile.cannotWrite'],
      ['同步失败，请重试', 'message.profile.syncFailed'],
      ['已切换并应用到设备', 'message.profile.switchedApplied'],
      ['已创建配置', 'message.profile.created'],
      ['已重命名', 'message.profile.renamed'],
      ['已复制配置', 'message.profile.duplicated'],
      ['已删除配置', 'message.profile.deleted'],
      ['已设为默认', 'message.profile.defaultSet'],
      ['已恢复备份并应用到设备', 'message.profile.restoredApplied'],
      ['取值不在允许范围', 'message.profile.valueOutOfRange'],
      ['已创建分组', 'message.catalog.groupCreated'],
      ['已保存分组', 'message.catalog.groupSaved'],
      ['已删除分组，设备移至未分组', 'message.catalog.groupDeleted'],
      ['已保存分组顺序', 'message.catalog.groupOrderSaved'],
      ['已更新折叠状态', 'message.catalog.collapseSaved'],
      ['已更新设备名称', 'message.catalog.deviceRenamed'],
      ['已恢复官方名称', 'message.catalog.deviceNameCleared'],
      ['已移动设备', 'message.catalog.deviceMoved'],
      ['已保存设备顺序', 'message.catalog.deviceOrderSaved'],
      ['分组名称已存在', 'message.catalog.groupNameDuplicate'],
      ['分组不存在', 'message.catalog.groupNotFound'],
      ['写入成功，回读值与目标值一致', 'message.device.writeVerified'],
      ['该能力为只读或未验证，禁止写入', 'message.device.notWritable'],
      ['该能力尚无验证证据，禁止写入', 'message.device.notVerifiedWrite'],
      ['设备在超时时间内未响应', 'message.device.timeout'],
      // 资源中心 / 主程序更新 / 适配器 / 设置保存
      ['离线', 'message.resource.offline'],
      ['发现新版本', 'message.resource.newVersionFound'],
      ['版本不兼容', 'message.resource.incompatible'],
      ['检查失败', 'message.resource.checkFailed'],
      ['没有可下载的更新', 'message.resource.nothingToDownload'],
      ['已下载，可打开安装包', 'message.resource.downloaded'],
      ['离线，下载失败', 'message.resource.offlineDownloadFailed'],
      ['下载失败', 'message.resource.downloadFailed'],
      ['安装包未下载', 'message.resource.installerNotDownloaded'],
      ['已打开安装包', 'message.resource.installerOpened'],
      ['无法打开安装包', 'message.resource.openFailed'],
      ['已启用', 'message.adapter.enabled'],
      ['已撤销', 'message.adapter.revoked'],
      ['适配器不存在', 'message.adapter.notFound'],
      ['已更新', 'message.adapter.updated'],
      ['有可用更新', 'message.adapter.updatesAvailable'],
      ['无法获取资源索引', 'message.adapter.indexUnavailable'],
      ['更新条目已变化，请重新检查', 'message.adapter.entryChanged'],
      ['更新需要新增权限，请确认', 'message.adapter.needsAddedPermissions'],
      ['更新权限有变化，请确认', 'message.adapter.needsPermissionConfirm'],
      ['适配器未授权，请先导入并确认', 'message.adapter.unauthorized'],
      ['更新失败', 'message.adapter.updateFailed'],
      ['导入失败', 'message.adapter.importFailed'],
      ['启用失败', 'message.adapter.enableFailed'],
      ['撤销失败', 'message.adapter.revokeFailed'],
      ['预览已过期，请重新导入', 'message.adapter.previewExpired'],
      ['适配器标识不一致', 'message.adapter.idMismatch'],
      ['manifest 哈希不一致', 'message.adapter.hashMismatch'],
      ['设置未保存：参数不合法', 'message.settings.invalid'],
      ['设置未保存，请重试', 'message.settings.saveFailed'],
      ['设置未保存', 'message.settings.unsaved'],
      ['当前模式不可用', 'message.settings.autoStartUnavailable'],
      ['开机启动设置失败', 'message.settings.autoStartFailed'],
    ]
    for (const [text, key] of known) {
      const hit = messageKeyFromText(text)
      expect(hit?.key, text).toBe(key)
      // 简体中文必须与主进程原文完全一致，保证既有 smoke 断言与界面不漂移
      expect(createTranslator('zh-Hans')(key, hit?.vars), text).toBe(text)
      // 其余语言必须给出该键的本地化文案（不等于中文原文，除品牌/单位外）
      expect(createTranslator('en')(key, hit?.vars), text).not.toBe(text)
    }
  })

  it('带数字参数的固定消息模式：提取参数并还原原文', () => {
    const cases: [string, MessageKey, string][] = [
      ['分组名称不能超过 16 个字符', 'message.catalog.groupNameTooLong', 'Group name cannot exceed 16 characters'],
      ['分组数量不能超过 30 个', 'message.catalog.tooManyGroups', 'Cannot have more than 30 groups'],
      ['设备名称不能超过 24 个字符', 'message.catalog.deviceNameTooLong', 'Device name cannot exceed 24 characters'],
      ['配置名称不能超过 24 个字符', 'message.profile.nameTooLong', 'Profile name cannot exceed 24 characters'],
      ['回读不一致：目标 2000，回读 1000', 'message.device.mismatch', 'Readback mismatch: target 2000, readback 1000'],
      ['设备不存在: mock:nova-x1', 'message.device.notFound', 'Device not found: mock:nova-x1'],
      ['设备未连接: mock:nova-x1', 'message.device.notConnected', 'Device not connected: mock:nova-x1'],
      ['能力不存在: mouse.dpi', 'message.device.capabilityMissing', 'Capability not found: mouse.dpi'],
      ['开机启动设置失败：登录项写入失败', 'message.settings.autoStartFailedWithReason', 'Failed to set launch at startup: 登录项写入失败'],
    ]
    for (const [text, key, enText] of cases) {
      const hit = messageKeyFromText(text)
      expect(hit?.key, text).toBe(key)
      expect(createTranslator('zh-Hans')(key, hit?.vars), text).toBe(text)
      expect(createTranslator('en')(key, hit?.vars), text).toBe(enText)
    }
  })

  it('translateMessage：已知消息按当前语言本地化；未知消息原样回退；空值用 fallback', () => {
    expect(translateMessage(createTranslator('en'), '已应用到设备')).toBe('Applied to device')
    expect(translateMessage(createTranslator('zh-Hant'), '已创建配置')).toBe('已建立設定檔')
    expect(translateMessage(createTranslator('ja'), '同步失败，请重试')).toBe('同期に失敗しました。再試行してください')
    expect(translateMessage(createTranslator('zh-Hans'), '已移动设备')).toBe('已移动设备')
    expect(translateMessage(createTranslator('en'), '设备不存在: hid:373b:1044:atk-rs7-rgb')).toBe('Device not found: hid:373b:1044:atk-rs7-rgb')
    expect(translateMessage(createTranslator('en'), '回读不一致：目标 4000，回读 1000')).toBe('Readback mismatch: target 4000, readback 1000')
    expect(translateMessage(createTranslator('ja'), '设备在超时时间内未响应')).toBe('デバイスがタイムアウト時間内に応答しませんでした')
    expect(translateMessage(createTranslator('en'), '设备异常')).toBe('设备异常')
    expect(translateMessage(createTranslator('en'), '   已保存 ')).toBe('Saved')
    expect(translateMessage(createTranslator('en'), null, 'fallback')).toBe('fallback')
    expect(translateMessage(createTranslator('en'), '')).toBe('')
    expect(messageKeyFromText('未知消息')).toBeNull()
    expect(messageKeyFromText('')).toBeNull()
  })

  it('适配器预览提示改为用户向文案（不再出现开发术语/实现细节）', () => {
    const cases: [string, MessageKey, string, string][] = [
      [
        '写入仍受本地证据与已验证能力门禁约束：授权适配器不等于获得写入许可',
        'message.adapter.warningWritePermission',
        '写入仅对已验证的设备与能力开放',
        'Writing is only available for verified devices and capabilities',
      ],
      [
        '声明了可写能力但未请求 write 权限；写入不会开放',
        'message.adapter.warningDeclaredWriteNoPermission',
        '声明了可写能力但未请求写入权限；写入不会开放',
        'Declares writable capabilities but does not request write permission; writing stays disabled',
      ],
      [
        '未提供来源链接（sourceUrl 仅作展示，不会被访问）',
        'message.adapter.warningNoSource',
        '未提供来源链接',
        'No source link provided',
      ],
    ]
    for (const [original, key, zhText, enText] of cases) {
      expect(messageKeyFromText(original)?.key, original).toBe(key)
      expect(createTranslator('zh-Hans')(key), original).toBe(zhText)
      expect(createTranslator('en')(key), original).toBe(enText)
      expect(translateMessage(createTranslator('ja'), original)).not.toBe(original)
      // 用户向短句：简体中文不再包含开发术语「门禁」/实现字段 sourceUrl
      expect(zhText).not.toContain('门禁')
      expect(zhText).not.toContain('sourceUrl')
    }
  })

  it('app.preloadUnavailable 已改为用户可理解文案（不再出现开发者术语）', () => {
    expect(zhHans['app.preloadUnavailable']).toBe('应用初始化失败')
    expect(createTranslator('zh-Hant')('app.preloadUnavailable')).toBe('應用程式初始化失敗')
    expect(createTranslator('en')('app.preloadUnavailable')).toBe('App failed to initialize')
    expect(createTranslator('ja')('app.preloadUnavailable')).toBe('アプリの初期化に失敗しました')
    for (const language of LANGUAGES) {
      expect(createTranslator(language)('app.preloadUnavailable')).not.toContain('preload')
    }
  })
})

describe('内置名称映射（配置档案 / 演示 Mock 设备）', () => {
  it('配置档案「默认配置」与「X 副本」按语言展示；zh-Hans 保持原文；自定义名原样', () => {
    expect(profileDisplayName(createTranslator('zh-Hans'), '默认配置')).toBe('默认配置')
    expect(profileDisplayName(createTranslator('zh-Hant'), '默认配置')).toBe('預設設定檔')
    expect(profileDisplayName(createTranslator('en'), '默认配置')).toBe('Default profile')
    expect(profileDisplayName(createTranslator('ja'), '默认配置')).toBe('デフォルトプロファイル')
    expect(profileDisplayName(createTranslator('zh-Hans'), '我的配置 副本')).toBe('我的配置 副本')
    expect(profileDisplayName(createTranslator('en'), '我的配置 副本')).toBe('我的配置 copy')
    expect(profileDisplayName(createTranslator('en'), 'My profile')).toBe('My profile')
    expect(profileDisplayName(createTranslator('en'), '', 'fallback')).toBe('fallback')
  })

  it('Mock 设备型号/连接方式按语言展示；未知设备/连接原样回退；品牌 Nova/Aero 不翻译', () => {
    expect(mockDeviceModel(createTranslator('zh-Hans'), 'mock:nova-x1', 'fallback')).toBe('X1-W 无线鼠标')
    expect(mockDeviceModel(createTranslator('en'), 'mock:nova-x1', 'fallback')).toBe('X1-W Wireless Mouse')
    expect(mockDeviceModel(createTranslator('ja'), 'mock:aero-75', 'fallback')).toBe('A75 磁気スイッチキーボード')
    expect(mockDeviceModel(createTranslator('zh-Hant'), 'mock:aero-75', 'fallback')).toBe('A75 磁軸鍵盤')
    expect(mockDeviceModel(createTranslator('en'), 'mock:unknown', 'fallback')).toBe('fallback')
    expect(mockConnectionLabel(createTranslator('zh-Hans'), '2.4 GHz · 接收器')).toBe('2.4 GHz · 接收器')
    expect(mockConnectionLabel(createTranslator('en'), '2.4 GHz · 接收器')).toBe('2.4 GHz · Receiver')
    expect(mockConnectionLabel(createTranslator('en'), 'USB-C 有线')).toBe('USB-C wired')
    expect(mockConnectionLabel(createTranslator('ja'), 'USB-C 有线')).toBe('USB-C 有線')
    expect(mockConnectionLabel(createTranslator('en'), 'Bluetooth')).toBe('Bluetooth')
  })
})

describe('I18nProvider（language 由外部注入）', () => {
  function Probe(): React.JSX.Element {
    const { language, t, formatNumber } = useI18n()
    return createElement('span', null, `${language}|${t('devices.title')}|${t('profiles.defaultProfileName')}|${formatNumber(1600)}`)
  }
  const render = (language?: string): string =>
    renderToStaticMarkup(createElement(I18nProvider, { language, children: createElement(Probe) }))

  it('按注入语言渲染，并可切换语言；缺省/未知回退 zh-Hans', () => {
    expect(render('en')).toContain('en|My devices|Default profile|1,600')
    expect(render('ja')).toContain('ja|マイデバイス|デフォルトプロファイル|1,600')
    expect(render('zh-Hant')).toContain('zh-Hant|我的裝置|預設設定檔|1,600')
    expect(render('zh-Hans')).toContain('zh-Hans|我的设备|默认配置|1,600')
    expect(render(undefined)).toContain('zh-Hans|我的设备|默认配置|1,600')
    expect(render('fr')).toContain('zh-Hans|我的设备|默认配置|1,600')
  })
})

function hasCjk(text: string): boolean {
  for (const ch of Array.from(text)) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 0x4e00 && code <= 0x9fff) return true
  }
  return false
}

describe('改键键名表与键位分组（四语言）', () => {
  const action = (keyClass: number, keyId: number): KeyAction => ({ keyClass, keyId })

  it('一般键键帽：HID/QMK 键码按真实映射显示（Esc/F1/F12/PrtSc=70/Delete=76），不翻译键名', () => {
    expect(keycapLabel(createTranslator('zh-Hans'), action(0, 41))).toBe('Esc')
    expect(keycapLabel(createTranslator('en'), action(0, 58))).toBe('F1')
    expect(keycapLabel(createTranslator('ja'), action(0, 69))).toBe('F12')
    expect(keycapLabel(createTranslator('zh-Hans'), action(0, 70))).toBe('PrtSc')
    expect(keycapLabel(createTranslator('en'), action(0, 76))).toBe('Del')
    expect(keycapLabel(createTranslator('zh-Hans'), action(0, 42))).toBe('Bksp')
    expect(keycapLabel(createTranslator('zh-Hans'), action(0, 57))).toBe('Caps')
    expect(keycapLabel(createTranslator('en'), action(0, 75))).toBe('PgUp')
    expect(keycapLabel(createTranslator('en'), action(0, 82))).toBe('↑')
    expect(keycapLabel(createTranslator('zh-Hans'), action(0, 225))).toBe('Shift')
    expect(keycapLabel(createTranslator('zh-Hans'), action(0, 224))).toBe('Ctrl')
    for (const language of LANGUAGES) {
      expect(keycapLabel(createTranslator(language), action(0, 4))).toBe('A')
      expect(keycapLabel(createTranslator(language), action(0, 41))).toBe('Esc')
      expect(keycapLabel(createTranslator(language), action(0, 53))).toBe('~')
    }
  })

  it('占位与特殊键：NO=未设置、TRNS=继承默认、Fn=(82,33)、灯光/高级/未知回退', () => {
    const zh = createTranslator('zh-Hans')
    const en = createTranslator('en')
    expect(keycapLabel(zh, action(0, 0))).toBe('未设置')
    expect(keycapLabel(zh, action(0, 1))).toBe('继承默认')
    expect(keycapLabel(zh, action(82, 33))).toBe('Fn')
    expect(keycapLabel(zh, action(82, 35))).toBe('Fn')
    expect(keycapLabel(zh, action(120, 42))).toBe('灯光')
    expect(keycapLabel(zh, action(126, 1))).toBe('高级')
    expect(keycapLabel(zh, action(0, 999))).toBe('其他键')
    expect(keycapLabel(en, action(0, 0))).toBe('Unset')
    expect(keycapLabel(en, action(0, 1))).toBe('Inherit')
    expect(keycapLabel(en, action(120, 42))).toBe('Light')
    expect(keycapLabel(en, action(126, 1))).toBe('Adv')
    expect(isNoneAction(action(0, 0))).toBe(true)
    expect(isNoneAction(action(0, 1))).toBe(false)
    expect(isTransparentAction(action(0, 1))).toBe(true)
    expect(isRealAction(action(0, 1))).toBe(false)
    expect(isRealAction(action(82, 33))).toBe(true)
    expect(isRealAction(action(120, 42))).toBe(true)
    expect(isRealAction(null)).toBe(false)
    expect(sameAction(action(0, 4), action(0, 4))).toBe(true)
    expect(sameAction(action(0, 4), action(0, 5))).toBe(false)
  })

  it('媒体/系统键按语言显示；修饰键选择器区分左右、键帽用短名', () => {
    const zh = createTranslator('zh-Hans')
    const hant = createTranslator('zh-Hant')
    const en = createTranslator('en')
    const ja = createTranslator('ja')
    expect(keycapLabel(zh, action(0, 168))).toBe('静音')
    expect(keycapLabel(hant, action(0, 168))).toBe('靜音')
    expect(keycapLabel(en, action(0, 168))).toBe('Mute')
    expect(keycapLabel(ja, action(0, 168))).toBe('ミュート')
    expect(keycapLabel(en, action(0, 169))).toBe('Volume +')
    expect(keycapLabel(ja, action(0, 170))).toBe('音量−')
    expect(keycapLabel(en, action(0, 174))).toBe('Play/Pause')
    expect(keycapLabel(zh, action(0, 165))).toBe('电源')
    expect(keycapLabel(en, action(0, 165))).toBe('Power')
    expect(keycapLabel(en, action(0, 178))).toBe('Calculator')
    expect(keycapLabel(en, action(0, 225))).toBe('Shift')
    expect(actionOptionLabel(en, action(0, 225))).toBe('Left Shift')
    expect(actionOptionLabel(en, action(0, 229))).toBe('Right Shift')
    expect(actionOptionLabel(zh, action(0, 227))).toBe('左 Win')
    expect(keycapLabel(zh, action(0, 227))).toBe('Win')
  })

  it('键位分组完整：8 组覆盖全部键码；英文展示不含中文；搜索文本含键名与别名', () => {
    const en = createTranslator('en')
    const groups = keyOptionGroups()
    expect(groups.map((entry) => entry.group)).toEqual(KEY_GROUP_ORDER)
    expect(groups.reduce((sum, entry) => sum + entry.keys.length, 0)).toBe(KEY_DEF_COUNT)
    for (const entry of groups) {
      expect(entry.keys.length, entry.group).toBeGreaterThan(0)
      for (const language of LANGUAGES) {
        expect(createTranslator(language)(KEY_GROUP_LABEL_KEY[entry.group]).trim().length, entry.group).toBeGreaterThan(0)
      }
    }
    expect(groups.find((entry) => entry.group === 'letters')?.keys).toHaveLength(26)
    expect(groups.find((entry) => entry.group === 'function')?.keys).toHaveLength(12)
    expect(groups.find((entry) => entry.group === 'modifiers')?.keys).toHaveLength(8)
    expect(groups.find((entry) => entry.group === 'arrows')?.keys).toHaveLength(4)
    for (const entry of keyOptionGroups()) {
      for (const def of entry.keys) {
        expect(hasCjk(keyOptionLabel(en, def)), def.keyClass + ':' + def.keyId).toBe(false)
        expect(hasCjk(keycapLabel(en, keyActionOf(def))), def.keyClass + ':' + def.keyId).toBe(false)
      }
    }
    for (const special of [action(82, 33), action(120, 42), action(126, 1), action(0, 0), action(0, 1)]) {
      expect(hasCjk(keycapLabel(en, special))).toBe(false)
    }
    const shiftDef = findKeyDef(action(0, 225))
    expect(shiftDef).toBeDefined()
    if (!shiftDef) throw new Error('shift key def missing')
    expect(keyDefSearchText(en, shiftDef)).toContain('left shift')
    const muteDef = findKeyDef(action(0, 168))
    expect(muteDef).toBeDefined()
    if (!muteDef) throw new Error('mute key def missing')
    expect(keyDefSearchText(createTranslator('zh-Hans'), muteDef)).toContain('静音')
    const graveDef = findKeyDef(action(0, 53))
    expect(graveDef).toBeDefined()
    if (!graveDef) throw new Error('grave key def missing')
    expect(keyDefSearchText(en, graveDef)).toContain('~')
    expect(findKeyDef(action(0, 70))?.label).toBe('PrtSc')
    expect(findKeyDef(action(0, 107))).toBeUndefined()
    // 非选择器键的键帽兜底（层 2 顶行小键盘宏键等）：显示 KEY_* 名称，不落入“其他键”
    expect(keycapLabel(createTranslator('zh-Hans'), action(0, 190))).toBe('KP C')
    expect(keycapLabel(createTranslator('en'), action(0, 189))).toBe('KP B')
    expect(keycapLabel(createTranslator('en'), action(0, 193))).toBe('KP F')
    expect(keycapLabel(createTranslator('en'), action(0, 194))).toBe('KP XOR')
    expect(keycapLabel(createTranslator('en'), action(0, 71))).toBe('ScrLk')
    expect(keycapLabel(createTranslator('ja'), action(0, 104))).toBe('F13')
  })
})

describe('改键/磁轴：错误码与写入反馈文案', () => {
  const codes = [
    'KEYMAP_INVALID',
    'KEYMAP_UNSUPPORTED',
    'BASELINE_MISSING',
    'DEVICE_NOT_FOUND',
    'DEVICE_NOT_VERIFIED',
    'DEVICE_AMBIGUOUS',
    'INTERFACE_BUSY',
    'PROTOCOL_TIMEOUT',
    'WRITE_REJECTED',
    'READBACK_MISMATCH',
    'RESTORE_FAILED',
    'SET_NOT_FOUND',
    'SET_NAME_INVALID',
    'SET_NAME_DUPLICATE',
    'SET_LIMIT',
    'STORE_FAILED',
    'MAGNETIC_INVALID',
    'MAGNETIC_UNSUPPORTED',
  ]
  it('KeyboardKeymapErrorCode 映射到 keymap/magnetic.code.*；18 个错误码均有四语言短句且英文不含中文', () => {
    const en = createTranslator('en')
    for (const code of codes) {
      const key = codeMessageKey(code)
      expect(key, code).not.toBeNull()
      if (!key) throw new Error('missing code message key: ' + code)
      for (const language of LANGUAGES) {
        expect(createTranslator(language)(key).trim().length, language + ':' + code).toBeGreaterThan(0)
      }
      expect(hasCjk(en(key)), code).toBe(false)
    }
    expect(codeMessageKey('SOMETHING_ELSE')).toBeNull()
    expect(codeMessageKey(undefined)).toBeNull()
    expect(createTranslator('zh-Hans')('keymap.code.setNameDuplicate')).toBe('配置名称已存在')
    expect(createTranslator('en')('keymap.code.setNameDuplicate')).toBe('Preset name already exists')
    expect(createTranslator('ja')('keymap.code.setNameDuplicate')).toContain('設定名')
  })

  it('changeFeedback：成功=已应用；回读不一致/失败按 restored 与 code 给短句；message 只作 tooltip', () => {
    const zh = createTranslator('zh-Hans')
    const en = createTranslator('en')
    const ok = changeFeedback(zh, { ok: true, status: 'verified', message: '已应用到设备' }, 'status.applied')
    expect(ok.tone).toBe('success')
    expect(feedbackText(zh, ok)).toBe('已应用')
    expect(feedbackText(en, ok)).toBe('Applied')
    expect(ok.detail).toBe('已应用到设备')

    const mismatch = changeFeedback(zh, { ok: false, status: 'mismatch', code: 'READBACK_MISMATCH', message: '回读不一致，已恢复原值', restored: true }, 'status.applied')
    expect(mismatch.tone).toBe('warning')
    expect(feedbackText(zh, mismatch)).toBe('回读不一致，已恢复原值')
    expect(feedbackText(en, mismatch)).toBe('Readback mismatch; original value restored')

    const failedRestored = changeFeedback(zh, { ok: false, status: 'error', message: '写入失败，已恢复原值', restored: true }, 'status.applied')
    expect(failedRestored.tone).toBe('warning')
    expect(feedbackText(zh, failedRestored)).toBe('保存失败，已恢复原值')
    expect(feedbackText(en, failedRestored)).toBe('Save failed; original value restored')

    const restoreFailed = changeFeedback(zh, { ok: false, status: 'error', code: 'RESTORE_FAILED', message: '恢复失败', restored: false }, 'status.applied')
    expect(restoreFailed.tone).toBe('danger')
    expect(feedbackText(zh, restoreFailed)).toBe('保存失败，未能恢复原值，请重试')
    expect(feedbackText(en, restoreFailed)).toContain('could not be restored')

    const rejected = changeFeedback(zh, { ok: false, status: 'rejected', code: 'KEYMAP_INVALID', message: '按键不存在' }, 'status.applied')
    expect(rejected.tone).toBe('danger')
    expect(feedbackText(zh, rejected)).toBe('按键设置无效')
    expect(feedbackText(en, rejected)).toBe('Invalid key setting')

    const plainReject = changeFeedback(en, { ok: false, status: 'rejected', message: 'some detail' }, 'status.applied')
    expect(feedbackText(en, plainReject)).toBe('Save failed')
    expect(plainReject.detail).toBe('some detail')
  })

  it('actionFeedback（按键配置保存/重命名/删除）与对话框错误转换', () => {
    const zh = createTranslator('zh-Hans')
    const en = createTranslator('en')
    const saved = actionFeedback(en, { ok: true, message: '已保存按键配置' }, 'keymap.status.saved')
    expect(saved.tone).toBe('success')
    expect(feedbackText(en, saved)).toBe('Saved')
    expect(saved.detail).toBe('Key preset saved')
    const dup = actionFeedback(zh, { ok: false, code: 'SET_NAME_DUPLICATE', message: '配置名称已存在' }, 'keymap.status.saved')
    expect(dup.tone).toBe('danger')
    expect(feedbackText(zh, dup)).toBe('配置名称已存在')
    const limit = actionFeedback(en, { ok: false, code: 'SET_LIMIT' }, 'keymap.status.saved')
    expect(feedbackText(en, limit)).toBe('Up to 20 presets can be saved')
    const unknown = actionFeedback(en, { ok: false, message: '技术细节' }, 'keymap.status.saved')
    expect(feedbackText(en, unknown)).toBe('Save failed')
    expect(unknown.detail).toBe('技术细节')

    const err = toKeyboardError(dup)
    expect(err.textKey).toBe('keymap.code.setNameDuplicate')
    expect(errorTextValue(zh, err)).toBe('配置名称已存在')
    expect(errorTextValue(en, { text: 'raw failure' })).toBe('raw failure')
    expect(errorTextValue(en, {})).toBe('')
    expect(feedbackText(en, { tone: 'neutral', text: 'plain' })).toBe('plain')
    expect(feedbackText(en, { tone: 'neutral' })).toBe('')
  })

  it('主进程改键/按键配置消息 → message.keymap.*：zh-Hans 与原文逐字一致，其它语言本地化；动态消息模式还原原文', () => {
    const fixed: [string, MessageKey][] = [
      ['按键已更新并回读一致', 'message.keymap.updated'],
      ['已交换两个按键并回读一致', 'message.keymap.swapped'],
      ['已禁用该按键并回读一致', 'message.keymap.disabled'],
      ['已恢复该按键默认值并回读一致', 'message.keymap.keyReset'],
      ['已恢复该层默认按键并回读一致', 'message.keymap.layerReset'],
      ['已保存按键配置', 'message.keymap.setSaved'],
      ['已重命名按键配置', 'message.keymap.setRenamed'],
      ['已删除按键配置', 'message.keymap.setDeleted'],
      ['按键配置不存在', 'message.keymap.setNotFound'],
      ['当前按键已是目标值，未发送写入', 'message.keymap.noChange'],
      ['两个按键内容相同，未发送写入', 'message.keymap.swapSame'],
      ['该按键已是禁用状态，未发送写入', 'message.keymap.alreadyDisabled'],
      ['该按键已是默认值，未发送写入', 'message.keymap.alreadyDefault'],
      ['该层按键已是默认值，未发送写入', 'message.keymap.layerAlreadyDefault'],
      ['该层尚未采集基线；请先读取一次该层后再恢复默认', 'message.keymap.baselineMissing'],
      ['按键配置名称不能为空', 'message.keymap.setNameEmpty'],
      ['已存在同名按键配置', 'message.keymap.setNameDuplicate'],
      ['保存按键配置失败，请检查磁盘空间或权限', 'message.keymap.storeFailed'],
      ['保存层基线失败，请检查磁盘空间或权限', 'message.keymap.baselineStoreFailed'],
      ['按键矩阵必须包含 96 个键位', 'message.keymap.invalidMatrix'],
      ['层 0 的默认由内置出厂矩阵提供，不需要基线', 'message.keymap.layer0BaselineNotNeeded'],
      ['层基线必须包含 96 个键位', 'message.keymap.invalidBaseline'],
      ['当前 HID 枚举中未找到该设备', 'message.keymap.deviceNotFound'],
      ['该设备尚未完成型号识别；改键仅支持已验证型号', 'message.keymap.notIdentified'],
      ['读取按键矩阵超时', 'message.keymap.readTimeout'],
      ['打开键盘接口超时', 'message.keymap.openTimeout'],
      ['读取按键层数超时', 'message.keymap.layerCountTimeout'],
      ['不支持的改键操作', 'message.keymap.unsupportedOp'],
      ['交换的两个按键不能相同', 'message.keymap.sameSwap'],
      ['改键写入尚未通过真机验证，暂不可用', 'message.keymap.writeNotVerified'],
      ['写入后回读不一致，已恢复原值并回读确认', 'message.keymap.mismatchRestored'],
      ['写入后回读不一致，恢复原值未确认，请重新读取确认', 'message.keymap.mismatchRestoreFailed'],
    ]
    for (const [text, key] of fixed) {
      const hit = messageKeyFromText(text)
      expect(hit?.key, text).toBe(key)
      // 简体中文必须与主进程原文逐字一致
      expect(createTranslator('zh-Hans')(key, hit?.vars), text).toBe(text)
      for (const language of ['zh-Hant', 'en', 'ja'] as const) {
        expect(createTranslator(language)(key, hit?.vars), language + ':' + text).not.toBe(text)
      }
      expect(hasCjk(createTranslator('en')(key, hit?.vars)), key).toBe(false)
    }

    const dynamic: [string, MessageKey, string][] = [
      ['按键层必须是 0–3 的整数（设备报告 4 层）', 'message.keymap.invalidLayerReported', 'Layer must be an integer from 0 to 3 (device reports 4 layers)'],
      ['按键层必须是 0–3 的整数', 'message.keymap.invalidLayer', 'Layer must be an integer from 0 to 3'],
      ['按键位置不合法（row 0–5, col 0–15）', 'message.keymap.invalidTarget', 'Invalid key position (row 0–5, col 0–15)'],
      ['写入失败：timeout；已恢复原值并回读确认', 'message.keymap.writeFailedRestored', 'Write failed: timeout; the original value was restored and confirmed'],
      ['写入失败：timeout；恢复原值未确认，请重新读取确认', 'message.keymap.writeFailedRestoreFailed', 'Write failed: timeout; restoring the original value was not confirmed; read again to verify'],
      ['写入后回读失败：timeout；已恢复原值并回读确认', 'message.keymap.readbackFailedRestored', 'Readback failed after writing: timeout; the original value was restored and confirmed'],
      ['写入后回读失败：timeout；恢复原值未确认，请重新读取确认', 'message.keymap.readbackFailedRestoreFailed', 'Readback failed after writing: timeout; restoring the original value was not confirmed; read again to verify'],
      ['读取当前按键失败：timeout', 'message.keymap.readFailed', 'Failed to read current keys: timeout'],
      ['已应用按键配置「竞技」并回读一致', 'message.keymap.setApplied', 'Applied key preset "竞技" and readback matched'],
      ['当前按键已与按键配置「竞技」一致，未发送写入', 'message.keymap.setUnchanged', 'The keys already match preset "竞技"; nothing was written'],
      ['按键配置数量已达上限（20 套）', 'message.keymap.setLimit', 'The key preset limit (20) has been reached'],
      ['按键配置名称不能超过 24 个字符', 'message.keymap.setNameTooLong', 'Preset name cannot exceed 24 characters'],
      ['读取当前磁轴参数失败：timeout', 'message.magnetic.readFailed', 'Failed to read current magnetic settings: timeout'],
    ]
    for (const [text, key, enText] of dynamic) {
      const hit = messageKeyFromText(text)
      expect(hit?.key, text).toBe(key)
      expect(createTranslator('zh-Hans')(key, hit?.vars), text).toBe(text)
      expect(createTranslator('en')(key, hit?.vars), text).toBe(enText)
    }
    expect(translateMessage(createTranslator('en'), '已恢复该层默认按键并回读一致')).toBe('Layer restored to defaults and readback matched')
    expect(translateMessage(createTranslator('ja'), '已保存按键配置')).toBe('キー設定を保存しました')
  })

  it('主进程磁轴消息 → message.magnetic.*：zh-Hans 与原文逐字一致，其它语言本地化', () => {
    const fixed: [string, MessageKey][] = [
      ['已设置全部触发点并回读一致', 'message.magnetic.travelAll'],
      ['已更新该按键触发点并回读一致', 'message.magnetic.travelKey'],
      ['已设置全部快速触发并回读一致', 'message.magnetic.rtAll'],
      ['已更新该按键快速触发并回读一致', 'message.magnetic.rtKey'],
      ['已更新死区并回读一致', 'message.magnetic.deadband'],
      ['已恢复磁轴基线参数并回读一致', 'message.magnetic.resetAll'],
      ['已恢复该按键磁轴基线参数并回读一致', 'message.magnetic.resetKey'],
      ['全部触发点已是目标值，未发送写入', 'message.magnetic.travelAllNoChange'],
      ['该按键触发点已是目标值，未发送写入', 'message.magnetic.travelKeyNoChange'],
      ['全部快速触发已是目标值，未发送写入', 'message.magnetic.rtAllNoChange'],
      ['该按键快速触发已是目标值，未发送写入', 'message.magnetic.rtKeyNoChange'],
      ['死区已是目标值，未发送写入', 'message.magnetic.deadbandNoChange'],
      ['磁轴参数已是基线值，未发送写入', 'message.magnetic.resetAllNoChange'],
      ['该按键磁轴参数已是基线值，未发送写入', 'message.magnetic.resetKeyNoChange'],
      ['读取磁轴参数超时', 'message.magnetic.readTimeout'],
      ['磁轴写入尚未通过真机验证，暂不可用', 'message.magnetic.writeNotVerified'],
      ['不支持的磁轴操作', 'message.magnetic.unsupportedOp'],
      ['缺少触发点取值（mm）', 'message.magnetic.missingTravel'],
      ['缺少快速触发取值', 'message.magnetic.missingRt'],
      ['缺少死区取值', 'message.magnetic.missingDeadband'],
      ['该设备尚未采集磁轴基线；请先读取一次后再恢复默认', 'message.magnetic.baselineMissing'],
      ['该按键由 SOCD 设置管理，暂不能单独调整', 'message.magnetic.socdManaged'],
      ['保存磁轴基线失败，请检查磁盘空间或权限', 'message.magnetic.baselineStoreFailed'],
    ]
    for (const [text, key] of fixed) {
      const hit = messageKeyFromText(text)
      expect(hit?.key, text).toBe(key)
      expect(createTranslator('zh-Hans')(key, hit?.vars), text).toBe(text)
      for (const language of ['zh-Hant', 'en', 'ja'] as const) {
        expect(createTranslator(language)(key, hit?.vars), language + ':' + text).not.toBe(text)
      }
      expect(hasCjk(createTranslator('en')(key, hit?.vars)), key).toBe(false)
    }
    // 与改键共用文案的消息走既有映射（zh-Hans 仍逐字一致）
    expect(messageKeyFromText('写入后回读不一致，已恢复原值并回读确认')?.key).toBe('message.keymap.mismatchRestored')
    expect(messageKeyFromText('打开键盘接口超时')?.key).toBe('message.keymap.openTimeout')
    expect(translateMessage(createTranslator('en'), '已设置全部触发点并回读一致')).toBe('All actuation points set and readback matched')
  })

  it('新增键盘/改键/磁轴文案四语言均无空值；英文不含中文', () => {
    const en = createTranslator('en')
    const prefixes = ['keyboard.', 'keymap.', 'magnetic.']
    const newKeys = keys.filter((key) => prefixes.some((prefix) => key.startsWith(prefix)))
    expect(newKeys.length).toBeGreaterThan(140)
    for (const key of newKeys) {
      for (const language of LANGUAGES) {
        expect(DICTIONARIES[language][key].trim().length, language + ':' + key).toBeGreaterThan(0)
      }
      expect(hasCjk(en(key)), key).toBe(false)
    }
  })
})

describe('RS7 物理键位与默认矩阵（只读实测固化）', () => {
  it('80 个物理键 + 16 个空位 = 96 格；空位与借用位一致，无重叠', () => {
    expect(RS7_PHYSICAL_SLOTS).toHaveLength(80)
    expect(RS7_EMPTY_SLOTS).toHaveLength(16)
    expect(RS7_DEFAULT_LAYER0).toHaveLength(80)
    const physical = new Set(RS7_PHYSICAL_SLOTS.map((slot) => posKey(slot)))
    expect(physical.size).toBe(80)
    for (const empty of RS7_EMPTY_SLOTS) {
      expect(physical.has(posKey(empty)), posKey(empty)).toBe(false)
    }
    for (const borrow of ['0,5', '0,10', '1,13', '4,13', '4,15']) {
      expect(physical.has(borrow), borrow).toBe(false)
    }
    expect(physical.size + RS7_EMPTY_SLOTS.length).toBe(96)
    for (const slot of RS7_PHYSICAL_SLOTS) {
      const action = RS7_DEFAULT_MAP.get(posKey(slot))
      expect(action, posKey(slot)).toBeDefined()
      expect(isRealAction(action), posKey(slot)).toBe(true)
    }
    expect(RS7_DEFAULT_MAP.size).toBe(80)
  })

  it('默认键位抽查：Esc/F1-F12/Delete/W/Fn/方向键；空位不存在键位', () => {
    const at = (row: number, col: number): KeyAction | undefined => RS7_DEFAULT_MAP.get(row + ',' + col)
    expect(at(0, 0)).toEqual({ keyClass: 0, keyId: 41 })
    expect(at(0, 1)).toEqual({ keyClass: 0, keyId: 58 })
    expect(at(0, 4)).toEqual({ keyClass: 0, keyId: 61 })
    expect(at(0, 6)).toEqual({ keyClass: 0, keyId: 62 })
    expect(at(0, 14)).toEqual({ keyClass: 0, keyId: 69 })
    expect(at(0, 15)).toEqual({ keyClass: 0, keyId: 76 })
    expect(at(1, 0)).toEqual({ keyClass: 0, keyId: 53 })
    expect(at(1, 14)).toEqual({ keyClass: 0, keyId: 42 })
    expect(at(2, 1)).toEqual({ keyClass: 0, keyId: 20 })
    expect(at(2, 2)).toEqual({ keyClass: 0, keyId: 26 })
    expect(at(3, 1)).toEqual({ keyClass: 0, keyId: 4 })
    expect(at(4, 0)).toEqual({ keyClass: 0, keyId: 225 })
    expect(at(4, 14)).toEqual({ keyClass: 0, keyId: 82 })
    expect(at(5, 6)).toEqual({ keyClass: 0, keyId: 44 })
    expect(at(5, 11)).toEqual({ keyClass: 82, keyId: 33 })
    expect(at(5, 12)).toEqual({ keyClass: 0, keyId: 80 })
    expect(at(5, 14)).toEqual({ keyClass: 0, keyId: 81 })
    expect(at(5, 15)).toEqual({ keyClass: 0, keyId: 79 })
    for (const empty of RS7_EMPTY_SLOTS) expect(at(empty.row, empty.col)).toBeUndefined()
  })
})

describe('改键键格：已修改 / 已禁用 / 继承 / 特殊键（按默认键对比）', () => {
  const t = createTranslator('zh-Hans')
  const base = RS7_DEFAULT_MAP
  const slots = RS7_PHYSICAL_SLOTS
  const cellAt = (cells: ReturnType<typeof buildKeymapCells>, row: number, col: number) =>
    cells.find((cell) => cell.pos.row === row && cell.pos.col === col)

  it('第 0 层：改键高亮 + 次行显示默认键名；禁用显示默认；Fn 为特殊键；未改动为普通', () => {
    const current = new Map(base)
    current.set('2,2', { keyClass: 0, keyId: 20 })
    current.set('3,0', { keyClass: 0, keyId: 0 })
    const cells = buildKeymapCells({ t, layer: 0, current, defaults: base, base, slots })
    expect(cells).toHaveLength(80)
    const w = cellAt(cells, 2, 2)
    expect(w?.label).toBe('Q')
    expect(w?.sub).toBe('W')
    expect(w?.tone).toBe('modified')
    expect(w?.modified).toBe(true)
    expect(w?.kind).toBe('key')
    expect(w?.canReset).toBe(true)
    expect(w?.defaultLabel).toBe('W')
    const caps = cellAt(cells, 3, 0)
    expect(caps?.label).toBe('已禁用')
    expect(caps?.sub).toBe('Caps')
    expect(caps?.tone).toBe('disabled')
    expect(caps?.modified).toBe(true)
    expect(caps?.kind).toBe('disabled')
    expect(caps?.canReset).toBe(true)
    const fn = cellAt(cells, 5, 11)
    expect(fn?.label).toBe('Fn')
    expect(fn?.tone).toBe('special')
    expect(fn?.kind).toBe('special')
    expect(fn?.modified).toBe(false)
    const a = cellAt(cells, 3, 1)
    expect(a?.label).toBe('A')
    expect(a?.tone).toBe('normal')
    expect(a?.modified).toBe(false)
    expect(a?.sub).toBeUndefined()
    expect(a?.canReset).toBe(false)
  })

  it('Fn 层（层 1）：透传键继承第 0 层键名（弱化样式）；Fn 层键与特殊键如实显示；覆盖透传键标已修改', () => {
    const defaults = new Map<string, KeyAction>()
    for (const slot of slots) defaults.set(posKey(slot), { keyClass: 0, keyId: 1 })
    defaults.set('2,1', { keyClass: 0, keyId: 170 })
    defaults.set('2,2', { keyClass: 0, keyId: 168 })
    const current = new Map(defaults)
    current.set('2,3', { keyClass: 0, keyId: 20 })
    const cells = buildKeymapCells({ t, layer: 1, current, defaults, base, slots })
    expect(cells).toHaveLength(80)
    const q = cellAt(cells, 2, 1)
    expect(q?.label).toBe('音量−')
    expect(q?.tone).toBe('normal')
    expect(q?.modified).toBe(false)
    const e = cellAt(cells, 2, 3)
    expect(e?.label).toBe('Q')
    expect(e?.tone).toBe('modified')
    expect(e?.modified).toBe(true)
    expect(e?.sub).toBe('继承默认')
    expect(e?.canReset).toBe(true)
    const tab = cellAt(cells, 2, 0)
    expect(tab?.kind).toBe('inherited')
    expect(tab?.label).toBe('Tab')
    expect(tab?.tone).toBe('inherited')
    expect(tab?.modified).toBe(false)
    expect(tab?.canReset).toBe(false)
    const fnCell = cellAt(cells, 5, 11)
    expect(fnCell?.kind).toBe('inherited')
    expect(fnCell?.label).toBe('Fn')
    expect(fnCell?.tone).toBe('inherited')
  })

  it('默认键未知（无基线）：不误标已修改、不提供单键恢复；透传仍显示第 0 层键名', () => {
    const current = new Map<string, KeyAction>()
    for (const slot of slots) current.set(posKey(slot), { keyClass: 0, keyId: 1 })
    current.set('2,1', { keyClass: 0, keyId: 170 })
    const cells = buildKeymapCells({ t, layer: 1, current, defaults: new Map(), base, slots })
    const q = cellAt(cells, 2, 1)
    expect(q?.label).toBe('音量−')
    expect(q?.tone).toBe('normal')
    expect(q?.modified).toBe(false)
    expect(q?.canReset).toBe(false)
    expect(q?.defaultLabel).toBe('—')
    const tab = cellAt(cells, 2, 0)
    expect(tab?.kind).toBe('inherited')
    expect(tab?.label).toBe('Tab')
    expect(cells).toHaveLength(80)
  })

  it('resolveKeymapSlots：以第 0 层物理键为基准，并纳入当前层新增真实键；排序稳定', () => {
    const baseSlots = resolveKeymapSlots(new Map(), base, base)
    expect(baseSlots).toHaveLength(80)
    expect(baseSlots[0]).toEqual({ row: 0, col: 0 })
    expect(baseSlots[baseSlots.length - 1]).toEqual({ row: 5, col: 15 })
    const extra = new Map<string, KeyAction>([['2,5', { keyClass: 0, keyId: 20 }]])
    const withExtra = resolveKeymapSlots(extra, new Map(), base)
    expect(withExtra).toHaveLength(80)
    const fallback = resolveKeymapSlots(extra, new Map(), new Map())
    expect(fallback).toEqual([{ row: 2, col: 5 }])
    const map = toActionMap(RS7_DEFAULT_LAYER0)
    expect(map.get('2,2')).toEqual({ keyClass: 0, keyId: 26 })
  })
})

describe('KeyboardGrid 渲染（布局/选中/禁用/次行）', () => {
  it('按 rows×cols 渲染 key 按钮，空格留空，选中与禁用状态正确', () => {
    const html = renderToStaticMarkup(
      createElement(KeyboardGrid, {
        rows: 2,
        cols: 3,
        ariaLabel: '布局',
        selected: { row: 0, col: 1 },
        cells: [
          { row: 0, col: 0, label: 'Esc', tone: 'normal' },
          { row: 0, col: 1, label: 'Q', sub: 'W', tone: 'modified', dot: true },
          { row: 1, col: 2, label: 'Del', tone: 'disabled', selectable: false },
        ],
      }),
    )
    expect(html).toContain('aria-label="布局"')
    expect(html).toContain('repeat(3, minmax(0, 1fr))')
    expect((html.match(/<button/g) ?? []).length).toBe(3)
    expect((html.match(/data-key="[^"]+"/g) ?? []).length).toBe(3)
    expect(html).toContain('data-key="0,0"')
    expect(html).toContain('data-key="0,1"')
    expect(html).toContain('data-selected="true"')
    expect(html).toContain('data-tone="modified"')
    expect(html).toContain('>W</span>')
    expect(html).toContain('data-key="1,2"')
    expect(html).toMatch(/data-tone="disabled"[^>]*disabled=""/)
    expect(html).not.toContain('data-key="0,2"')
  })
})

describe('磁轴数值：mm 格式化、步进取整、汇总与 features 判定', () => {
  it('步进小数位与 mm 格式化：0.02 步进显示两位（1.50 / 0.16），0.001 显示三位', () => {
    expect(decimalsForStep(0.02)).toBe(2)
    expect(decimalsForStep(0.1)).toBe(1)
    expect(decimalsForStep(1)).toBe(0)
    expect(decimalsForStep(0.001)).toBe(3)
    expect(formatMm(1.5, 0.02)).toBe('1.50')
    expect(formatMm(0.16, 0.02)).toBe('0.16')
    expect(formatMm(0.15, 0.001)).toBe('0.150')
    expect(roundToStep(1.51, 0.02)).toBe(1.52)
    expect(roundToStep(1.499, 0.02)).toBe(1.5)
    expect(roundToStep(0.15, 0.01)).toBe(0.15)
  })

  it('summarizeNumbers：全同=uniform；否则取众数并标记不一致；空数组安全', () => {
    expect(summarizeNumbers([1.5, 1.5, 1.5])).toEqual({ uniform: true, value: 1.5, count: 3 })
    expect(summarizeNumbers([1.5, 1.5, 2, 2])).toEqual({ uniform: false, value: 1.5, count: 4 })
    expect(summarizeNumbers([2])).toEqual({ uniform: true, value: 2, count: 1 })
    expect(summarizeNumbers([])).toEqual({ uniform: true, value: 0, count: 0 })
  })

  it('featureEnabled：缺省按回退；显式 false 隐藏；未列出的项不影响其他项', () => {
    expect(featureEnabled(null, ['travel'], true)).toBe(true)
    expect(featureEnabled(undefined, ['deadband'], false)).toBe(false)
    expect(featureEnabled({ travel: true, rt: true, deadband: false }, ['travel', 'actuation'], true)).toBe(true)
    expect(featureEnabled({ travel: false, rt: true, deadband: false }, ['travel'], true)).toBe(false)
    expect(featureEnabled({ travel: true, rt: true, deadband: false }, ['deadband'], true)).toBe(false)
    expect(featureEnabled({ travel: true, rt: true, deadband: false }, ['rt', 'rapidTrigger'], true)).toBe(true)
    expect(featureEnabled({ socd: true, dks: true }, ['deadband'], false)).toBe(false)
    expect(featureEnabled({ socd: true }, ['travel'], true)).toBe(true)
  })

  it('normalizeRange：非法范围回退；合法范围保留并带单位', () => {
    const fallback = { min: 0.1, max: 3.4, step: 0.02 }
    expect(normalizeRange(undefined, fallback)).toEqual(fallback)
    expect(normalizeRange({ min: 0, max: 0, step: 0.1 }, fallback)).toEqual(fallback)
    expect(normalizeRange({ min: 0, max: 10, step: 0 }, fallback)).toEqual(fallback)
    expect(normalizeRange({ min: 0.1, max: 3.4, step: 0.02, unit: 'mm' }, fallback)).toEqual({ min: 0.1, max: 3.4, step: 0.02, unit: 'mm' })
  })
})

describe('磁轴 SOCD 只读展示与全局汇总（排除 SOCD 管理键）', () => {
  type Mk = { row: number; col: number; point: number; pressRt: number; releaseRt: number; rtOn: boolean }
  const mk = (row: number, col: number, point = 1.5, rtOn = true, press = 0.5, release = 0.5): Mk => ({ row, col, point, pressRt: press, releaseRt: release, rtOn })
  const rawSlots = [
    { index: 0, mode: 5, modeName: 'SOCD_BALANCE', key1: { row: 3, col: 3 }, key2: { row: 3, col: 1 }, point: 0.3, rt: true, withGlobal: false, layer: 0 },
    { index: 1, mode: 2, modeName: 'SOCD', key1: { row: 4, col: 0 }, key2: { row: 4, col: 1 }, point: 1.5, rt: false, layer: 0 },
    { index: 2, mode: 2, modeName: 'SOCD', key1: { row: 2, col: 1 }, key2: { row: 2, col: 3 }, point: 1.5, rt: false, layer: 0 },
    { index: 3, mode: 1, modeName: 'RS', key1: { row: 3, col: 2 }, key2: null, point: 1.5, rt: false, layer: 0 },
  ]
  const views = socdSlotViews(rawSlots)
  const managed = socdManagedPositions(views)

  it('socdSlotViews 只保留 SOCD 槽（RS/OKS/AKS 不展示）；键位按位置升序；管理键 6 个', () => {
    expect(views).toHaveLength(3)
    expect(views.map((slot) => slot.index)).toEqual([0, 1, 2])
    expect(views.map((slot) => slot.modeName)).toEqual(['SOCD_BALANCE', 'SOCD', 'SOCD'])
    expect(orderedSocdKeys(views[0] ?? { index: 0, modeName: '', mode: null, key1: null, key2: null, point: null, rt: null, layer: 0 })).toEqual([
      { row: 3, col: 1 },
      { row: 3, col: 3 },
    ])
    expect(orderedSocdKeys(views[1]!)).toEqual([{ row: 4, col: 0 }, { row: 4, col: 1 }])
    expect(orderedSocdKeys(views[2]!)).toEqual([{ row: 2, col: 1 }, { row: 2, col: 3 }])
    expect([...managed].sort()).toEqual(['2,1', '2,3', '3,1', '3,3', '4,0', '4,1'])
    expect(socdSlotViews(undefined)).toEqual([])
    expect(socdSlotViews(null)).toEqual([])
    // SOCD 模式 → 用户向短标签（HUB 枚举映射）；RS/OKS/AKS 返回 null 显示原名
    expect(socdModeLabelKey(2, 'SOCD')).toBe('magnetic.socdMode.last')
    expect(socdModeLabelKey(3, 'SOCD_KEY1')).toBe('magnetic.socdMode.key1')
    expect(socdModeLabelKey(4, 'SOCD_KEY2')).toBe('magnetic.socdMode.key2')
    expect(socdModeLabelKey(5, 'SOCD_BALANCE')).toBe('magnetic.socdMode.neutral')
    expect(socdModeLabelKey(undefined, 'SOCD_BALANCE')).toBe('magnetic.socdMode.neutral')
    expect(socdModeLabelKey(undefined, 'SOCD')).toBe('magnetic.socdMode.last')
    expect(socdModeLabelKey(1, 'RS')).toBeNull()
    expect(socdModeLabelKey(undefined, 'OKS')).toBeNull()
    expect(createTranslator('zh-Hans')('magnetic.socdMode.neutral')).toBe('平衡')
    expect(createTranslator('zh-Hant')('magnetic.socdMode.last')).toBe('最後優先')
    expect(createTranslator('en')('magnetic.socdMode.last')).toBe('Last')
    expect(createTranslator('en')('magnetic.socdMode.neutral')).toBe('Neutral')
    expect(createTranslator('ja')('magnetic.socdMode.neutral')).toBe('ニュートラル')
    expect(createTranslator('zh-Hans')('magnetic.socdMode.key1')).toBe('优先键 1')
    // 无 modeName 时按 mode 2–5 识别
    expect(socdSlotViews([{ index: 9, mode: 2, key1: { row: 0, col: 0 } }])[0]?.modeName).toBe('SOCD')
    expect(socdSlotViews([{ index: 8, mode: 1, key1: { row: 0, col: 0 } }])).toEqual([])
  })

  it('summarizeMagnetic 排除 SOCD 管理键：A/D 0.30 与 Q/E/LShift/Z RT 关不影响全局显示', () => {
    const keys: Mk[] = [
      mk(3, 1, 0.3, true), // A（SOCD）
      mk(3, 3, 0.3, true), // D（SOCD）
      mk(4, 0, 1.5, false), // LShift（SOCD）
      mk(4, 1, 1.5, false), // Z（SOCD）
      mk(2, 1, 1.5, false), // Q（SOCD）
      mk(2, 3, 1.5, false), // E（SOCD）
      mk(2, 2, 1.5, true), // W（自由）
      mk(3, 2, 1.5, true), // S（自由）
    ]
    const summary = summarizeMagnetic(keys, managed)
    expect(summary.travel).toEqual({ uniform: true, value: 1.5, count: 2 })
    expect(summary.rtOn).toBe(true)
    expect(summary.rtMixed).toBe(false)
    expect(summary.press).toEqual({ uniform: true, value: 0.5, count: 2 })
    expect(summary.release).toEqual({ uniform: true, value: 0.5, count: 2 })

    // 自由键含 LCtrl 0.80/0.80：全局触发点与灵敏度显示“各键不同”，众数为 1.50/0.50
    const withCtrl = [...keys, mk(5, 0, 0.8, true, 0.8, 0.8)]
    const mixed = summarizeMagnetic(withCtrl, managed)
    expect(mixed.travel.uniform).toBe(false)
    expect(mixed.travel.value).toBe(1.5)
    expect(mixed.press.uniform).toBe(false)
    expect(mixed.press.value).toBe(0.5)

    // 自由键有 RT 关闭 → 部分开启
    const partial = summarizeMagnetic([...keys, mk(2, 4, 1.5, false)], managed)
    expect(partial.rtOn).toBe(true)
    expect(partial.rtMixed).toBe(true)

    // 全部键都在 SOCD 管理下 → 退回全部键统计（至少显示真实值）
    const allManaged = keys.filter((key) => managed.has(key.row + ',' + key.col))
    const fallback = summarizeMagnetic(allManaged, managed)
    // 6 个被管理键：A/D=0.30，其余 4 个 1.50 → 众数 1.50、非一致
    expect(fallback.travel.value).toBe(1.5)
    expect(fallback.travel.uniform).toBe(false)
    expect(fallback.rtOn).toBe(true)
    expect(fallback.rtMixed).toBe(true)
  })

  it('magneticSlotPositions：默认 80 物理键（排除空位）；无默认时退回有读数的键', () => {
    const fromDefaults = magneticSlotPositions(RS7_DEFAULT_LAYER0, [])
    expect(fromDefaults).toHaveLength(80)
    expect(fromDefaults[0]).toEqual({ row: 0, col: 0 })
    expect(fromDefaults[fromDefaults.length - 1]).toEqual({ row: 5, col: 15 })
    expect(fromDefaults.some((slot) => slot.row === 0 && slot.col === 5)).toBe(false)
    const fromKeys = magneticSlotPositions(undefined, [
      { row: 0, col: 0, point: 0, pressRt: 0, releaseRt: 0, rtOn: false },
      { row: 2, col: 2, point: 1.5, pressRt: 0.5, releaseRt: 0.5, rtOn: true },
    ])
    expect(fromKeys).toEqual([{ row: 2, col: 2 }])
  })
})



