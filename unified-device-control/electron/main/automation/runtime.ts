/**
 * C2 自动切换运行时（波次二接线）：把配置档案、前台检测、状态机与控制器组装成一个可启停的单元。
 * 无 Electron 依赖（检测器、档案服务、设置由外部注入），便于单测与主进程使用。
 *
 * 职责：
 * - 启停条件：`automation.enabled && Object.keys(automation.devices).length > 0`（无任何设备配置前不轮询、不写）；
 * - 档案快照 → `AutomationProfiles` 索引（默认配置 + 配置列表）；档案变化时重建索引并重配状态机；
 * - 应用配置：调用 `ProfileService.activateForAutomation`；失败后每设备冷却（默认 10s），冷却期内不再实际写入；
 * - 手动切换：转发 `engine.manualSwitch`（手动应用由 ProfileService.activate 执行，控制器不重复写）；
 * - 前台轮询间隔来自设置 `foregroundPollMs`（变更时重建控制器）；
 * - 检测失败：控制器保持现状；关闭自动切换或真正退出时停止轮询。
 */
import type { ProfilesSnapshot } from '../../shared/contracts'
import type { ProfileService } from '../profile/service'
import type { ForegroundApp, OwnProcessIdentity } from '../platform/foreground'
import { AutomationController, type ApplyProfileResult } from './controller'
import {
  normalizeAutomationConfig,
  ProfileAutomationEngine,
  type AutomationDecision,
  type AutomationProfiles,
  type AutomationConfig,
  type ManualSwitchResult,
  type ProfileSwitch,
} from './profile-automation'

export const AUTOMATION_COOLDOWN_DEFAULT_MS = 10_000
const POLL_MIN_MS = 500
const POLL_MAX_MS = 5000
const POLL_DEFAULT_MS = 1000

export interface AutomationSettingsLike {
  /** 自动切换配置（运行时按 normalizeAutomationConfig 归一化） */
  automation: unknown
  foregroundPollMs: number
}

export interface AutomationRuntimeDeps {
  profiles: Pick<ProfileService, 'snapshot' | 'activateForAutomation'>
  detectForeground: () => Promise<ForegroundApp | null>
  own?: OwnProcessIdentity
  cooldownMs?: number
  now?: () => number
  onError?: (error: unknown) => void
  onDecision?: (decision: AutomationDecision) => void
}

export interface AutomationRuntimeStatus {
  running: boolean
  automationEnabled: boolean
  foregroundKind: AutomationDecision['filtered'] | null
  active: Record<string, { profileId: string; source: string }>
}

/** 由档案快照构造状态机所需索引：默认配置 = isDefault 的档案，缺省回退活动配置。 */
export function buildAutomationProfiles(snapshot: ProfilesSnapshot): AutomationProfiles {
  const index: AutomationProfiles = {}
  for (const device of snapshot.devices) {
    const defaultProfileId = device.profiles.find((profile) => profile.isDefault)?.id ?? device.activeProfileId
    index[device.deviceKey] = {
      defaultProfileId,
      profileIds: device.profiles.map((profile) => profile.id),
    }
  }
  return index
}

function clampPollMs(value: number): number {
  if (!Number.isFinite(value)) return POLL_DEFAULT_MS
  return Math.min(POLL_MAX_MS, Math.max(POLL_MIN_MS, Math.round(value)))
}

export class AutomationRuntime {
  private readonly profiles: Pick<ProfileService, 'snapshot' | 'activateForAutomation'>
  private readonly detectForeground: () => Promise<ForegroundApp | null>
  private readonly own: OwnProcessIdentity | undefined
  private readonly cooldownMs: number
  private readonly now: () => number
  private readonly onError: ((error: unknown) => void) | undefined
  private readonly onDecision: ((decision: AutomationDecision) => void) | undefined

  private engine: ProfileAutomationEngine | null = null
  private controller: AutomationController | null = null
  private controllerInterval = clampPollMs(POLL_DEFAULT_MS)
  private lastSettings: { automation: AutomationConfig; foregroundPollMs: number } = {
    automation: normalizeAutomationConfig(undefined),
    foregroundPollMs: POLL_DEFAULT_MS,
  }
  private profileIndex: AutomationProfiles = {}
  private lastDecision: AutomationDecision | null = null
  private readonly cooldownUntil = new Map<string, number>()

  constructor(deps: AutomationRuntimeDeps) {
    this.profiles = deps.profiles
    this.detectForeground = deps.detectForeground
    this.own = deps.own
    this.cooldownMs = Math.max(0, deps.cooldownMs ?? AUTOMATION_COOLDOWN_DEFAULT_MS)
    this.now = deps.now ?? (() => Date.now())
    this.onError = deps.onError
    this.onDecision = deps.onDecision
  }

  private normalizeSettings(settings: AutomationSettingsLike): { automation: AutomationConfig; foregroundPollMs: number } {
    return {
      automation: normalizeAutomationConfig(settings.automation),
      foregroundPollMs: clampPollMs(settings.foregroundPollMs),
    }
  }

  private shouldRun(): boolean {
    return this.lastSettings.automation.enabled && Object.keys(this.lastSettings.automation.devices).length > 0
  }

  /** 首次装配：读取档案快照建立索引，创建状态机与控制器；按设置决定是否启动轮询。 */
  async initialize(settings: AutomationSettingsLike): Promise<void> {
    this.lastSettings = this.normalizeSettings(settings)
    this.profileIndex = buildAutomationProfiles(await this.profiles.snapshot())
    this.engine = new ProfileAutomationEngine({ config: this.lastSettings.automation, profiles: this.profileIndex })
    this.controllerInterval = this.lastSettings.foregroundPollMs
    this.controller = this.createController()
    this.lastDecision = null
    this.syncRunning()
  }

  /** 设置变更：重配状态机；轮询间隔变化时重建控制器；按启停条件启动/停止。 */
  async reconfigure(settings: AutomationSettingsLike): Promise<void> {
    this.lastSettings = this.normalizeSettings(settings)
    const before = this.lastSettings.automation.enabled
    this.profileIndex = buildAutomationProfiles(await this.profiles.snapshot())
    if (!this.engine) {
      this.engine = new ProfileAutomationEngine({ config: this.lastSettings.automation, profiles: this.profileIndex })
    } else {
      this.engine.configure(this.lastSettings.automation, this.profileIndex)
    }
    void before
    const interval = this.lastSettings.foregroundPollMs
    if (!this.controller || interval !== this.controllerInterval) {
      this.controller?.stop()
      this.controllerInterval = interval
      this.controller = this.createController()
    }
    this.syncRunning()
  }

  /** 档案增删/默认变更/值变化后调用：重建索引并重配状态机；正在轮询时立即评估一次。 */
  async onProfilesChanged(): Promise<void> {
    try {
      this.profileIndex = buildAutomationProfiles(await this.profiles.snapshot())
      if (!this.engine) return
      this.engine.configure(this.lastSettings.automation, this.profileIndex)
      if (this.controller?.running) void this.controller.pollOnce()
    } catch (error) {
      this.onError?.(error)
    }
  }

  /** 手动切换通知（front 端 profile:activate 成功后调用）：当前前台不变期间保持手动配置。 */
  manualSwitch(deviceKey: string, profileId: string): ManualSwitchResult | null {
    if (!this.engine) return null
    return this.engine.manualSwitch(deviceKey, profileId)
  }

  /** 立即评估一次（供 smoke/调试；不改变轮询状态）。 */
  async pollOnce(): Promise<AutomationDecision | null> {
    if (!this.controller) return null
    return this.controller.pollOnce()
  }

  /** 处理一次外部观察（供 smoke/调试）。 */
  async handleForeground(app: ForegroundApp | null): Promise<AutomationDecision | null> {
    if (!this.controller) return null
    return this.controller.handleForeground(app)
  }

  stop(): void {
    this.controller?.stop()
  }

  get running(): boolean {
    return this.controller?.running ?? false
  }

  status(): AutomationRuntimeStatus {
    const state = this.engine?.state()
    const active: Record<string, { profileId: string; source: string }> = {}
    for (const [key, value] of Object.entries(state?.active ?? {})) {
      active[key] = { profileId: value.profileId, source: value.source }
    }
    return {
      running: this.running,
      automationEnabled: this.lastSettings.automation.enabled,
      foregroundKind: this.lastDecision?.filtered ?? null,
      active,
    }
  }

  private createController(): AutomationController {
    if (!this.engine) throw new Error('AutomationRuntime 尚未初始化')
    return new AutomationController({
      engine: this.engine,
      detectForeground: this.detectForeground,
      applyProfile: (switchInfo) => this.applyProfile(switchInfo),
      intervalMs: this.controllerInterval,
      ...(this.own ? { own: this.own } : {}),
      onDecision: (decision) => {
        this.lastDecision = decision
        this.onDecision?.(decision)
      },
      ...(this.onError ? { onError: this.onError } : {}),
    })
  }

  private syncRunning(): void {
    if (!this.controller) return
    if (this.shouldRun()) this.controller.start()
    else this.controller.stop()
  }

  /** 自动应用一次配置切换：失败后进入每设备冷却，冷却期内直接返回 false（不写设备）。 */
  private async applyProfile(switchInfo: ProfileSwitch): Promise<ApplyProfileResult> {
    const now = this.now()
    const until = this.cooldownUntil.get(switchInfo.deviceKey) ?? 0
    if (now < until) return false
    let ok = false
    try {
      ok = await this.profiles.activateForAutomation(switchInfo.deviceKey, switchInfo.profileId)
    } catch (error) {
      this.onError?.(error)
      ok = false
    }
    if (ok) {
      this.cooldownUntil.delete(switchInfo.deviceKey)
    } else {
      this.cooldownUntil.set(switchInfo.deviceKey, now + this.cooldownMs)
    }
    return ok
  }
}
