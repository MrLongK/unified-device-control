/**
 * 配置档案自动切换纯状态机（无 I/O、无 Electron 依赖）。
 *
 * 规则（对应需求 §6.3/§6.4）：
 * - 仅根据前台应用决策：后台运行的游戏/应用不会收到事件，也不会抢占配置；
 * - 前台应用匹配到关联（先按可执行文件完整路径，再按进程名）→ 应用该配置；
 * - 未匹配（桌面或未关联应用）→ 桌面默认配置（或按退出策略 keep/restore）；
 * - 手动切换后，在当前前台应用不变期间保持手动配置；前台变化后自动切换恢复接管；
 * - 每台设备独立决策（配置按 deviceKey 分组）。
 */
import type { ForegroundApp } from '../platform/foreground'

export const EXIT_BEHAVIORS = ['desktop', 'keep', 'restore'] as const
export type ExitBehavior = (typeof EXIT_BEHAVIORS)[number]

export interface AppLink {
  id: string
  /** 归一化后的进程名（小写、去掉 .exe），如 msedge、notepad */
  processName: string
  /** 归一化后的可执行文件路径（小写、正斜杠）；存在时按完整路径精确匹配 */
  executablePath?: string
  profileId: string
  label?: string
}

export interface DeviceAutomationConfig {
  /** 桌面默认配置；缺省用档案的默认配置（isDefault） */
  desktopProfileId?: string
  appLinks: AppLink[]
}

export interface AutomationConfig {
  enabled: boolean
  /** 游戏/应用退出时的行为：桌面默认 / 保持 / 恢复到进入前的配置 */
  exitBehavior: ExitBehavior
  devices: Record<string, DeviceAutomationConfig>
}

export const DEFAULT_EXIT_BEHAVIOR: ExitBehavior = 'desktop'
export const MAX_APP_LINKS_PER_DEVICE = 64
export const MAX_LABEL_LENGTH = 48

export const DEFAULT_AUTOMATION_CONFIG: AutomationConfig = {
  // 自动化默认开启：未配置任何关联/桌面默认前不轮询、不切换；用户可随时关闭。
  enabled: true,
  exitBehavior: DEFAULT_EXIT_BEHAVIOR,
  devices: {},
}

export function normalizeProcessName(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim().replace(/^"|"$/g, '')
  if (trimmed.length === 0) return ''
  const base = trimmed.split(/[\\/]/).pop() ?? trimmed
  return base.toLowerCase().replace(/\.exe$/i, '').trim()
}

export function normalizeExecutablePath(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().replace(/^"|"$/g, '').replace(/\\/g, '/').toLowerCase()
  return trimmed.length > 0 ? trimmed : null
}

/** 配置归一化：容忍缺省/非法字段；不合法条目被丢弃，不抛出。 */
export function normalizeAutomationConfig(input: unknown): AutomationConfig {
  if (input === null || typeof input !== 'object') return { ...DEFAULT_AUTOMATION_CONFIG, devices: {} }
  const record = input as Record<string, unknown>
  const enabled = typeof record.enabled === 'boolean' ? record.enabled : DEFAULT_AUTOMATION_CONFIG.enabled
  const exitBehavior: ExitBehavior =
    typeof record.exitBehavior === 'string' && (EXIT_BEHAVIORS as readonly string[]).includes(record.exitBehavior)
      ? (record.exitBehavior as ExitBehavior)
      : DEFAULT_EXIT_BEHAVIOR
  const devices: Record<string, DeviceAutomationConfig> = {}
  const devicesRaw = record.devices
  if (devicesRaw !== null && typeof devicesRaw === 'object' && !Array.isArray(devicesRaw)) {
    for (const [deviceKey, rawDevice] of Object.entries(devicesRaw as Record<string, unknown>)) {
      if (deviceKey === '__proto__' || deviceKey === 'constructor' || deviceKey === 'prototype') continue
      if (deviceKey.trim().length === 0 || rawDevice === null || typeof rawDevice !== 'object') continue
      const deviceRecord = rawDevice as Record<string, unknown>
      const desktopRaw = typeof deviceRecord.desktopProfileId === 'string' ? deviceRecord.desktopProfileId.trim() : ''
      const links: AppLink[] = []
      const usedIds = new Set<string>()
      const seenKeys = new Set<string>()
      if (Array.isArray(deviceRecord.appLinks)) {
        for (const rawLink of deviceRecord.appLinks.slice(0, MAX_APP_LINKS_PER_DEVICE)) {
          if (rawLink === null || typeof rawLink !== 'object') continue
          const linkRecord = rawLink as Record<string, unknown>
          const processName = normalizeProcessName(linkRecord.processName)
          const executablePath = normalizeExecutablePath(linkRecord.executablePath)
          const profileId = typeof linkRecord.profileId === 'string' ? linkRecord.profileId.trim() : ''
          if (processName.length === 0 || profileId.length === 0) continue
          const key = `${processName}|${executablePath ?? ''}|${profileId}`
          if (seenKeys.has(key)) continue
          seenKeys.add(key)
          const idBase = typeof linkRecord.id === 'string' && linkRecord.id.trim().length > 0
            ? linkRecord.id.trim().slice(0, 64)
            : `link-${links.length + 1}`
          let id = idBase
          let suffix = 2
          while (usedIds.has(id)) {
            id = `${idBase}-${suffix}`
            suffix += 1
          }
          usedIds.add(id)
          const labelRaw = typeof linkRecord.label === 'string' ? linkRecord.label.trim() : ''
          links.push({
            id,
            processName,
            ...(executablePath !== null ? { executablePath } : {}),
            profileId,
            ...(labelRaw.length > 0 ? { label: labelRaw.slice(0, MAX_LABEL_LENGTH) } : {}),
          })
        }
      }
      devices[deviceKey] = {
        ...(desktopRaw.length > 0 ? { desktopProfileId: desktopRaw } : {}),
        appLinks: links,
      }
    }
  }
  return { enabled, exitBehavior, devices }
}

export type ForegroundTarget = Pick<ForegroundApp, 'processName' | 'executablePath'>

/** 当前前台目标的稳定键（进程名 + 可执行文件路径）：用于判断前台是否发生变化。 */
export function foregroundKey(app: ForegroundTarget | null | undefined): string {
  if (!app) return ''
  const process = normalizeProcessName(app.processName)
  const path = normalizeExecutablePath(app.executablePath)
  if (process.length === 0 && path === null) return ''
  return `${process}|${path ?? ''}`
}

/**
 * 匹配前台应用与关联规则：
 * 1. 带 executablePath 的规则优先且要求完整路径一致（前台路径缺失时退回进程名）；
 * 2. 其余按进程名匹配；同类按配置顺序取第一条。
 */
export function matchAppLink(appLinks: readonly AppLink[], app: ForegroundTarget | null | undefined): AppLink | null {
  if (!app) return null
  const fgProcess = normalizeProcessName(app.processName)
  const fgPath = normalizeExecutablePath(app.executablePath)
  if (fgProcess.length === 0 && fgPath === null) return null
  let nameOnly: AppLink | null = null
  for (const rawLink of appLinks) {
    const link: AppLink = {
      ...rawLink,
      processName: normalizeProcessName(rawLink.processName),
      ...(rawLink.executablePath !== undefined ? { executablePath: normalizeExecutablePath(rawLink.executablePath) ?? undefined } : {}),
    }
    const linkPath = link.executablePath ?? null
    if (linkPath !== null) {
      const matched = fgPath !== null ? fgPath === linkPath : link.processName.length > 0 && fgProcess === link.processName
      if (matched) return rawLink
      continue
    }
    if (nameOnly === null && link.processName.length > 0 && fgProcess === link.processName) nameOnly = rawLink
  }
  return nameOnly
}

export interface DeviceProfileIndex {
  defaultProfileId: string
  profileIds: string[]
}
export type AutomationProfiles = Record<string, DeviceProfileIndex>

export type SwitchReason =
  | 'app-linked'
  | 'desktop-default'
  | 'exit-desktop'
  | 'exit-keep'
  | 'exit-restore'
  | 'manual'

export type ActiveSource = 'desktop' | 'app' | 'manual' | 'hold'

export interface ActiveProfileState {
  profileId: string
  source: ActiveSource
  /** 进入应用配置时的前台键（source=app 时有效） */
  appKey?: string
}

export interface ProfileSwitch {
  deviceKey: string
  profileId: string
  reason: SwitchReason
  appLinkId?: string
  processName?: string
  /** 切换前的活动状态（应用失败时用于回退，使下次观察重试） */
  fromState: ActiveProfileState
}

export type SkipReason = 'automation-disabled' | 'manual-override' | 'profile-missing' | 'unchanged'

export interface AutomationSkip {
  deviceKey: string
  reason: SkipReason
}

export interface AutomationDecision {
  at: number
  foregroundKey: string | null
  appLinkId: string | null
  switches: ProfileSwitch[]
  skipped: AutomationSkip[]
  /** 控制器附加：本次观察前的前台分类（self 表示已跳过；desktop 已映射为 null）。 */
  filtered?: 'self' | 'desktop' | 'app'
}

export interface ManualSwitchResult {
  ok: boolean
  message: string
  switch: ProfileSwitch | null
}

export interface AutomationStateSnapshot {
  foregroundKey: string | null
  appLinkId: string | null
  active: Record<string, ActiveProfileState>
  manual: Record<string, { profileId: string; appKey: string | null }>
  previous: Record<string, string>
}

export interface AutomationEngineOptions {
  config: AutomationConfig
  profiles: AutomationProfiles
  now?: () => number
}

function cloneActive(state: ActiveProfileState): ActiveProfileState {
  return { profileId: state.profileId, source: state.source, ...(state.appKey !== undefined ? { appKey: state.appKey } : {}) }
}

export class ProfileAutomationEngine {
  private config: AutomationConfig
  private profiles: AutomationProfiles
  private readonly now: () => number
  private active: Record<string, ActiveProfileState> = {}
  private manual: Record<string, { profileId: string; appKey: string | null }> = {}
  private previous: Record<string, string> = {}
  private lastForegroundKey: string | null = null
  private lastAppLinkId: string | null = null

  constructor(options: AutomationEngineOptions) {
    this.now = options.now ?? (() => Date.now())
    this.config = normalizeAutomationConfig(options.config)
    this.profiles = options.profiles
    this.resetActive()
  }

  private resetActive(): void {
    this.active = {}
    for (const deviceKey of Object.keys(this.config.devices)) {
      const snapshot = this.profiles[deviceKey]
      if (!snapshot) continue
      // 初始按档案默认配置建模；若配置了自定义桌面配置，由首次观察触发 desktop-default 切换
      this.active[deviceKey] = { profileId: snapshot.defaultProfileId, source: 'desktop' }
    }
  }

  private desktopProfileId(deviceKey: string): string {
    const device = this.config.devices[deviceKey]
    const snapshot = this.profiles[deviceKey]
    if (!snapshot) return ''
    const configured = device?.desktopProfileId
    if (configured && snapshot.profileIds.includes(configured)) return configured
    return snapshot.defaultProfileId
  }

  /** 替换配置与可用档案（档案增删、关联变化后调用）；保留仍有效的活动/手动状态。 */
  configure(config: AutomationConfig, profiles: AutomationProfiles): void {
    const wasEnabled = this.config.enabled
    this.config = normalizeAutomationConfig(config)
    this.profiles = profiles
    if (!wasEnabled && this.config.enabled) {
      // 重新启用自动切换：释放关闭期间的手动覆盖/历史记录，下一次观察按规则评估
      this.manual = {}
      this.previous = {}
    }
    for (const deviceKey of Object.keys(this.active)) {
      const snapshot = this.profiles[deviceKey]
      const state = this.active[deviceKey]
      if (!snapshot) {
        delete this.active[deviceKey]
        continue
      }
      if (!state || !snapshot.profileIds.includes(state.profileId)) {
        this.active[deviceKey] = { profileId: snapshot.defaultProfileId, source: 'desktop' }
      }
    }
    for (const deviceKey of Object.keys(this.config.devices)) {
      if (this.active[deviceKey]) continue
      const snapshot = this.profiles[deviceKey]
      if (snapshot) this.active[deviceKey] = { profileId: snapshot.defaultProfileId, source: 'desktop' }
    }
    for (const deviceKey of Object.keys(this.manual)) {
      const snapshot = this.profiles[deviceKey]
      if (!snapshot || !snapshot.profileIds.includes(this.manual[deviceKey]?.profileId ?? '')) delete this.manual[deviceKey]
    }
    for (const deviceKey of Object.keys(this.previous)) {
      const snapshot = this.profiles[deviceKey]
      if (!snapshot || !snapshot.profileIds.includes(this.previous[deviceKey] ?? '')) delete this.previous[deviceKey]
    }
  }

  getConfig(): AutomationConfig {
    return JSON.parse(JSON.stringify(this.config)) as AutomationConfig
  }

  state(): AutomationStateSnapshot {
    const active: Record<string, ActiveProfileState> = {}
    for (const [key, value] of Object.entries(this.active)) active[key] = cloneActive(value)
    const manual: Record<string, { profileId: string; appKey: string | null }> = {}
    for (const [key, value] of Object.entries(this.manual)) manual[key] = { ...value }
    return {
      foregroundKey: this.lastForegroundKey,
      appLinkId: this.lastAppLinkId,
      active,
      manual,
      previous: { ...this.previous },
    }
  }

  /** 观察一次前台应用并给出切换决策（幂等：前台未变化时 switches 为空）。 */
  observe(app: ForegroundApp | null): AutomationDecision {
    const at = this.now()
    const fgKey = foregroundKey(app)
    const decision: AutomationDecision = {
      at,
      foregroundKey: fgKey.length > 0 ? fgKey : null,
      appLinkId: null,
      switches: [],
      skipped: [],
    }
    if (!this.config.enabled) {
      for (const deviceKey of Object.keys(this.config.devices)) {
        const override = this.manual[deviceKey]
        if (override && override.appKey !== (fgKey.length > 0 ? fgKey : null)) delete this.manual[deviceKey]
        decision.skipped.push({ deviceKey, reason: 'automation-disabled' })
      }
      this.lastForegroundKey = fgKey.length > 0 ? fgKey : null
      this.lastAppLinkId = null
      return decision
    }
    const appKey = fgKey.length > 0 ? fgKey : null
    for (const [deviceKey, device] of Object.entries(this.config.devices)) {
      const snapshot = this.profiles[deviceKey]
      if (!snapshot) {
        decision.skipped.push({ deviceKey, reason: 'profile-missing' })
        continue
      }
      const desktop = this.desktopProfileId(deviceKey)
      let current = this.active[deviceKey]
      if (!current || !snapshot.profileIds.includes(current.profileId)) {
        current = { profileId: snapshot.defaultProfileId, source: 'desktop' }
      }
      this.active[deviceKey] = current
      // 手动覆盖：绑定到手动切换时的前台；前台未变则保持，变化后自动释放
      const override = this.manual[deviceKey]
      if (override) {
        if (override.appKey === appKey) {
          decision.skipped.push({ deviceKey, reason: 'manual-override' })
          continue
        }
        delete this.manual[deviceKey]
      }
      const link = matchAppLink(device.appLinks, app)
      let targetProfileId: string | null = null
      if (link) {
        if (snapshot.profileIds.includes(link.profileId)) targetProfileId = link.profileId
        else decision.skipped.push({ deviceKey, reason: 'profile-missing' })
      }
      if (link && targetProfileId !== null) {
        if (decision.appLinkId === null) decision.appLinkId = link.id
        const sameApp = current.source === 'app' && current.appKey === appKey
        if (sameApp && current.profileId === targetProfileId) {
          decision.skipped.push({ deviceKey, reason: 'unchanged' })
          continue
        }
        if (sameApp) {
          // 同一前台应用但关联配置改了：切换配置，保留进入应用前的记录
          decision.switches.push({
            deviceKey,
            profileId: targetProfileId,
            reason: 'app-linked',
            appLinkId: link.id,
            ...(link.processName.length > 0 ? { processName: link.processName } : {}),
            fromState: cloneActive(current),
          })
          this.active[deviceKey] = { profileId: targetProfileId, source: 'app', appKey: appKey ?? undefined }
          continue
        }
        if (current.source !== 'app') this.previous[deviceKey] = current.profileId
        const fromState = cloneActive(current)
        if (current.profileId === targetProfileId) {
          this.active[deviceKey] = { profileId: targetProfileId, source: 'app', appKey: appKey ?? undefined }
          decision.skipped.push({ deviceKey, reason: 'unchanged' })
          continue
        }
        decision.switches.push({
          deviceKey,
          profileId: targetProfileId,
          reason: 'app-linked',
          appLinkId: link.id,
          ...(link.processName.length > 0 ? { processName: link.processName } : {}),
          fromState,
        })
        this.active[deviceKey] = { profileId: targetProfileId, source: 'app', appKey: appKey ?? undefined }
        continue
      }
      // 未匹配：桌面或未关联应用
      if (current.source === 'app') {
        let desired = desktop
        let reason: SwitchReason = 'exit-desktop'
        if (this.config.exitBehavior === 'keep') {
          desired = current.profileId
          reason = 'exit-keep'
        } else if (this.config.exitBehavior === 'restore') {
          const prior = this.previous[deviceKey]
          if (prior && snapshot.profileIds.includes(prior)) {
            desired = prior
            reason = 'exit-restore'
          }
        }
        delete this.previous[deviceKey]
        const fromState = cloneActive(current)
        if (desired === current.profileId) {
          // keep 策略：保持当前配置并进入 hold 状态，后续桌面/未关联应用观察不再切回桌面默认
          this.active[deviceKey] = { profileId: desired, source: reason === 'exit-keep' ? 'hold' : 'desktop' }
          decision.skipped.push({ deviceKey, reason: 'unchanged' })
        } else {
          decision.switches.push({ deviceKey, profileId: desired, reason, fromState })
          this.active[deviceKey] = { profileId: desired, source: 'desktop' }
        }
        continue
      }
      // 已在桌面/非应用状态
      delete this.previous[deviceKey]
      if (current.source === 'hold') {
        decision.skipped.push({ deviceKey, reason: 'unchanged' })
        continue
      }
      if (current.profileId === desktop) {
        current.source = 'desktop'
        delete current.appKey
        decision.skipped.push({ deviceKey, reason: 'unchanged' })
      } else {
        decision.switches.push({
          deviceKey,
          profileId: desktop,
          reason: 'desktop-default',
          fromState: cloneActive(current),
        })
        this.active[deviceKey] = { profileId: desktop, source: 'desktop' }
      }
    }
    this.lastForegroundKey = appKey
    this.lastAppLinkId = decision.appLinkId
    return decision
  }

  /** 记录用户手动切换：当前前台不变期间保持该配置；前台变化后自动释放。 */
  manualSwitch(deviceKey: string, profileId: string): ManualSwitchResult {
    const device = this.config.devices[deviceKey]
    const snapshot = this.profiles[deviceKey]
    if (!device || !snapshot) return { ok: false, message: '该设备未配置自动切换', switch: null }
    if (!snapshot.profileIds.includes(profileId)) return { ok: false, message: '配置不存在', switch: null }
    const current = this.active[deviceKey] ?? { profileId: snapshot.defaultProfileId, source: 'desktop' as const }
    const appKey = this.lastForegroundKey
    this.manual[deviceKey] = { profileId, appKey }
    this.active[deviceKey] = { profileId, source: 'manual', ...(appKey !== null ? { appKey } : {}) }
    return {
      ok: true,
      message: '已手动切换',
      switch: { deviceKey, profileId, reason: 'manual', fromState: cloneActive(current) },
    }
  }

  /** 自动应用失败时回退到切换前状态，下一次观察会重试该切换。 */
  notifyApplyFailed(switchInfo: ProfileSwitch): void {
    const snapshot = this.profiles[switchInfo.deviceKey]
    if (!snapshot) return
    this.active[switchInfo.deviceKey] = cloneActive(switchInfo.fromState)
  }

  /** 清空手动覆盖与进入前记录（例如用户关闭/重新启用自动切换时）。 */
  clearOverrides(): void {
    this.manual = {}
    this.previous = {}
    this.resetActive()
  }
}
