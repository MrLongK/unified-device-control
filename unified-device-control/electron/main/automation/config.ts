/**
 * 自动切换配置：默认值、严格校验与规范化（供波次二 IPC/设置接线直接使用）。
 *
 * 形状与 `profile-automation.ts` 的 AutomationConfig 完全一致：
 *   { enabled, exitBehavior: 'desktop' | 'keep' | 'restore', devices: { [deviceKey]: { desktopProfileId?, appLinks[] } } }
 * 约定：
 * - `parseAutomationConfig` 用于用户/IPC 写入：要求完整对象（enabled / exitBehavior / devices 均必填），
 *   防止“部分更新”把关联列表误清空；缺省/非法/越界/未知字段一律返回 issues，不写入；
 * - `getDefaultAutomationConfig` 提供默认值（自动化开启，但无任何关联/桌面默认时不轮询、不切换）；
 * - 读盘（app-settings.json 损坏/旧版本）仍走 `normalizeAutomationConfig` 的宽容归一化。
 */
import {
  DEFAULT_AUTOMATION_CONFIG,
  EXIT_BEHAVIORS,
  MAX_APP_LINKS_PER_DEVICE,
  MAX_LABEL_LENGTH,
  normalizeAutomationConfig,
  normalizeExecutablePath,
  normalizeProcessName,
  type AutomationConfig,
  type ExitBehavior,
} from './profile-automation'

export interface AutomationConfigIssue {
  /** 字段路径，如 devices.hid:373b:1044:atk-rs7-rgb.appLinks[0].processName */
  path: string
  message: string
}

export type AutomationConfigParseResult =
  | { ok: true; config: AutomationConfig; warnings: string[] }
  | { ok: false; config: null; issues: AutomationConfigIssue[] }

export const AUTOMATION_LIMITS = {
  maxDevices: 64,
  maxDeviceKeyLength: 160,
  maxLinksPerDevice: MAX_APP_LINKS_PER_DEVICE,
  maxLabelLength: MAX_LABEL_LENGTH,
  maxProfileIdLength: 80,
  maxLinkIdLength: 64,
  maxProcessNameLength: 128,
  maxExecutablePathLength: 1024,
} as const

const DEVICE_KEY_PATTERN = /^[A-Za-z0-9:._#-]+$/
const ID_PATTERN = /^[A-Za-z0-9._-]+$/
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const TOP_LEVEL_KEYS = new Set(['enabled', 'exitBehavior', 'devices'])
const DEVICE_KEYS = new Set(['desktopProfileId', 'appLinks'])
const LINK_KEYS = new Set(['id', 'processName', 'executablePath', 'profileId', 'label'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasControlChars(value: string): boolean {
  return CONTROL_CHARS.test(value)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

/** 默认自动切换配置的独立副本（调用方可安全修改）。 */
export function getDefaultAutomationConfig(): AutomationConfig {
  return {
    enabled: DEFAULT_AUTOMATION_CONFIG.enabled,
    exitBehavior: DEFAULT_AUTOMATION_CONFIG.exitBehavior,
    devices: {},
  }
}

/** 校验一个候选配置对象，返回问题列表（空数组 = 合法）。 */
export function validateAutomationConfig(input: unknown): AutomationConfigIssue[] {
  const result = parseAutomationConfig(input)
  return result.ok ? [] : result.issues
}

/**
 * 严格解析并规范化自动切换配置。
 * 成功时返回的 config 已去除重复关联、补全/去重 link id、归一化 processName/executablePath。
 */
export function parseAutomationConfig(input: unknown): AutomationConfigParseResult {
  const issues: AutomationConfigIssue[] = []
  const add = (path: string, message: string): void => {
    issues.push({ path, message })
  }
  if (!isPlainObject(input)) {
    return { ok: false, config: null, issues: [{ path: 'automation', message: '必须是对象' }] }
  }

  for (const key of Object.keys(input)) {
    if (!TOP_LEVEL_KEYS.has(key)) add(`automation.${key}`, '不支持的字段')
  }

  if (typeof input.enabled !== 'boolean') add('automation.enabled', '必须是 true 或 false')
  if (
    !isString(input.exitBehavior) ||
    !(EXIT_BEHAVIORS as readonly string[]).includes(input.exitBehavior)
  ) {
    add('automation.exitBehavior', `必须是 ${EXIT_BEHAVIORS.join(' / ')} 之一`)
  }
  if (!isPlainObject(input.devices)) {
    add('automation.devices', '必须是对象（按设备键分组）')
    return { ok: false, config: null, issues }
  }

  const deviceEntries = Object.entries(input.devices)
  if (deviceEntries.length > AUTOMATION_LIMITS.maxDevices) {
    add('automation.devices', `最多 ${AUTOMATION_LIMITS.maxDevices} 台设备`)
  }
  for (const [deviceKey, rawDevice] of deviceEntries) {
    const dPath = `automation.devices.${deviceKey}`
    if (FORBIDDEN_KEYS.has(deviceKey)) {
      add(dPath, '非法设备键')
      continue
    }
    if (
      deviceKey.length === 0 ||
      deviceKey.length > AUTOMATION_LIMITS.maxDeviceKeyLength ||
      !DEVICE_KEY_PATTERN.test(deviceKey)
    ) {
      add(dPath, '设备键不合法（仅允许字母、数字与 : . _ # -，长度 1–160）')
      continue
    }
    if (!isPlainObject(rawDevice)) {
      add(dPath, '必须是对象')
      continue
    }
    for (const key of Object.keys(rawDevice)) {
      if (!DEVICE_KEYS.has(key)) add(`${dPath}.${key}`, '不支持的字段')
    }
    if (rawDevice.desktopProfileId !== undefined) {
      strictProfileId(rawDevice.desktopProfileId, `${dPath}.desktopProfileId`, add)
    }
    if (rawDevice.appLinks === undefined) continue
    if (!Array.isArray(rawDevice.appLinks)) {
      add(`${dPath}.appLinks`, '必须是数组')
      continue
    }
    if (rawDevice.appLinks.length > AUTOMATION_LIMITS.maxLinksPerDevice) {
      add(`${dPath}.appLinks`, `最多 ${AUTOMATION_LIMITS.maxLinksPerDevice} 条关联`)
    }
    rawDevice.appLinks.forEach((rawLink, index) => {
      const lPath = `${dPath}.appLinks[${index}]`
      if (!isPlainObject(rawLink)) {
        add(lPath, '必须是对象')
        return
      }
      for (const key of Object.keys(rawLink)) {
        if (!LINK_KEYS.has(key)) add(`${lPath}.${key}`, '不支持的字段')
      }
      // processName
      if (!isString(rawLink.processName)) {
        add(`${lPath}.processName`, '必填，字符串（进程名或 .exe 文件名）')
      } else {
        const raw = rawLink.processName.trim()
        const normalized = normalizeProcessName(raw)
        if (raw.length === 0 || normalized.length === 0) {
          add(`${lPath}.processName`, '不能为空')
        } else if (raw.length > AUTOMATION_LIMITS.maxProcessNameLength) {
          add(`${lPath}.processName`, `不能超过 ${AUTOMATION_LIMITS.maxProcessNameLength} 个字符`)
        } else if (hasControlChars(raw)) {
          add(`${lPath}.processName`, '不能包含控制字符')
        }
      }
      // profileId
      strictProfileId(rawLink.profileId, `${lPath}.profileId`, add, true)
      // executablePath（可选）
      if (rawLink.executablePath !== undefined) {
        if (!isString(rawLink.executablePath)) {
          add(`${lPath}.executablePath`, '必须是字符串')
        } else {
          const raw = rawLink.executablePath.trim()
          const normalized = normalizeExecutablePath(raw)
          if (raw.length > AUTOMATION_LIMITS.maxExecutablePathLength) {
            add(`${lPath}.executablePath`, `不能超过 ${AUTOMATION_LIMITS.maxExecutablePathLength} 个字符`)
          } else if (hasControlChars(raw)) {
            add(`${lPath}.executablePath`, '不能包含控制字符')
          } else if (raw.length > 0 && normalized === null) {
            add(`${lPath}.executablePath`, '路径不合法')
          }
        }
      }
      // label（可选）
      if (rawLink.label !== undefined) {
        if (!isString(rawLink.label)) {
          add(`${lPath}.label`, '必须是字符串')
        } else {
          const trimmed = rawLink.label.trim()
          if (trimmed.length > AUTOMATION_LIMITS.maxLabelLength) {
            add(`${lPath}.label`, `不能超过 ${AUTOMATION_LIMITS.maxLabelLength} 个字符`)
          } else if (hasControlChars(trimmed)) {
            add(`${lPath}.label`, '不能包含控制字符')
          }
        }
      }
      // id（可选；不传由规范化生成）
      if (rawLink.id !== undefined) {
        if (!isString(rawLink.id)) {
          add(`${lPath}.id`, '必须是字符串')
        } else {
          const id = rawLink.id.trim()
          if (id.length === 0 || id.length > AUTOMATION_LIMITS.maxLinkIdLength || !ID_PATTERN.test(id)) {
            add(`${lPath}.id`, 'id 不合法（仅允许字母、数字与 . _ -，长度 1–64）')
          }
        }
      }
    })
  }

  if (issues.length > 0) return { ok: false, config: null, issues }

  const normalized = normalizeAutomationConfig(input)
  const warnings: string[] = []
  // 统计被合并的重复关联
  let rawLinkCount = 0
  for (const device of Object.values(input.devices)) {
    if (isPlainObject(device) && Array.isArray(device.appLinks)) rawLinkCount += device.appLinks.length
  }
  let normalizedLinkCount = 0
  for (const device of Object.values(normalized.devices)) normalizedLinkCount += device.appLinks.length
  if (rawLinkCount > normalizedLinkCount) warnings.push('存在重复的关联应用，已合并')
  return { ok: true, config: normalized, warnings }
}

function strictProfileId(
  value: unknown,
  path: string,
  add: (path: string, message: string) => void,
  required = false,
): void {
  if (value === undefined) {
    if (required) add(path, '必填，配置 ID')
    return
  }
  if (!isString(value)) {
    add(path, '必须是字符串')
    return
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    add(path, '不能为空')
    return
  }
  if (trimmed.length > AUTOMATION_LIMITS.maxProfileIdLength) {
    add(path, `不能超过 ${AUTOMATION_LIMITS.maxProfileIdLength} 个字符`)
  } else if (!ID_PATTERN.test(trimmed)) {
    add(path, '配置 ID 不合法（仅允许字母、数字与 . _ -）')
  }
}

/** 退出策略的中文短标签（供主进程日志/状态与界面共用；界面也可本地化）。 */
export const EXIT_BEHAVIOR_LABEL: Record<ExitBehavior, string> = {
  desktop: '恢复桌面默认',
  keep: '保持当前配置',
  restore: '恢复进入前配置',
}
