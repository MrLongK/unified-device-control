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
