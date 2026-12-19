/**
 * 自动切换运行控制器：把前台检测、前台分类（自身/桌面/应用）、纯状态机与“应用配置”回调串起来。
 * 无 Electron 依赖（PowerShell 通过 ForegroundDetector 注入），便于单测与波次二接线。
 *
 * 只读前台窗口；不会枚举后台进程，因此后台应用不会抢占配置。
 *
 * 观察语义（2026-12-19 补齐，关键防误切）：
 * - 'self'（KM Hub 自身窗口）：**完全跳过**——不调用状态机、不改变当前活动配置、不写设备；
 *   从游戏 Alt-Tab 到 KM Hub 设置界面再切回，不会触发“回桌面默认/退出”写入。
 * - 'desktop'（explorer 桌面/任务栏、开始菜单/搜索/锁屏等）：映射为 null（桌面）交给状态机，
 *   由退出策略决定是否回到桌面默认。
 * - 'app'（其余应用，含 explorer 的文件资源管理器窗口）：原样交给状态机匹配关联。
 * - 检测调用抛错：保持现状（不按“无前台/桌面”处理，避免误切换），仅回调 onError。
 * - 应用失败（applyProfile 返回 false 或抛错）：回退到切换前状态，下次观察重试。
 */
import {
  classifyForeground,
  type ForegroundApp,
  type ForegroundKind,
  type OwnProcessIdentity,
} from '../platform/foreground'
import type {
  AutomationDecision,
  ManualSwitchResult,
  ProfileAutomationEngine,
  ProfileSwitch,
} from './profile-automation'

export const AUTOMATION_POLL_DEFAULT_MS = 1500

export type ApplyProfileResult = boolean | void

export type ForegroundClassifier = (app: ForegroundApp | null, own: OwnProcessIdentity) => ForegroundKind

export interface AutomationControllerOptions {
  engine: ProfileAutomationEngine
  /** 通常为 ForegroundDetector.detect；失败/超时返回 null 即可（返回 null 视为无前台/桌面） */
  detectForeground: () => Promise<ForegroundApp | null>
  /** 应用某配置：返回 false 或抛错视为失败（会回退并在下次轮询重试） */
  applyProfile: (switchInfo: ProfileSwitch) => Promise<ApplyProfileResult> | ApplyProfileResult
  intervalMs?: number
  /** 自身进程识别；默认 { execPath: process.execPath }。注入便于测试/特殊打包布局。 */
  own?: OwnProcessIdentity
  /** 前台分类函数；默认 classifyForeground（可注入便于测试） */
  classify?: ForegroundClassifier
  onDecision?: (decision: AutomationDecision) => void
  onError?: (error: unknown) => void
}

export class AutomationController {
  private readonly engine: ProfileAutomationEngine
  private readonly detectForeground: () => Promise<ForegroundApp | null>
  private readonly applyProfile: (switchInfo: ProfileSwitch) => Promise<ApplyProfileResult> | ApplyProfileResult
  private readonly intervalMs: number
  private readonly own: OwnProcessIdentity
  private readonly classify: ForegroundClassifier
  private readonly onDecision: ((decision: AutomationDecision) => void) | undefined
  private readonly onError: ((error: unknown) => void) | undefined
  private timer: ReturnType<typeof setInterval> | null = null
  private polling = false

  constructor(options: AutomationControllerOptions) {
    this.engine = options.engine
    this.detectForeground = options.detectForeground
    this.applyProfile = options.applyProfile
    this.intervalMs = Math.max(250, options.intervalMs ?? AUTOMATION_POLL_DEFAULT_MS)
    this.own = options.own ?? { execPath: process.execPath }
    this.classify = options.classify ?? classifyForeground
    this.onDecision = options.onDecision
    this.onError = options.onError
  }

  get running(): boolean {
    return this.timer !== null
  }

  start(): void {
    if (this.timer) return
    void this.pollOnce()
    this.timer = setInterval(() => {
      void this.pollOnce()
    }, this.intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** 单次轮询：检测 → 分类 → 状态机 → 应用；并发调用时跳过重叠的那次（返回 null）。 */
  async pollOnce(): Promise<AutomationDecision | null> {
    if (this.polling) return null
    this.polling = true
    try {
      let raw: ForegroundApp | null
      try {
        raw = await this.detectForeground()
      } catch (error) {
        // 检测失败：保持现状，不当作“无前台/桌面”，避免误触发退出策略
        this.onError?.(error)
        return null
      }
      return await this.applyObservation(raw)
    } catch (error) {
      this.onError?.(error)
      return null
    } finally {
      this.polling = false
    }
  }

  /**
   * 处理一次前台观察（可供外部 watcher 直接调用；与轮询互斥）。
   * self 返回 filtered='self' 的空决策且不触碰状态机；desktop 映射为 null。
   */
  async handleForeground(raw: ForegroundApp | null): Promise<AutomationDecision | null> {
    if (this.polling) return null
    this.polling = true
    try {
      return await this.applyObservation(raw)
    } catch (error) {
      this.onError?.(error)
      return null
    } finally {
      this.polling = false
    }
  }

  private async applyObservation(raw: ForegroundApp | null): Promise<AutomationDecision> {
    const kind = this.classify(raw, this.own)
    if (kind === 'self') {
      const decision: AutomationDecision = {
        at: Date.now(),
        foregroundKey: null,
        appLinkId: null,
        switches: [],
        skipped: [],
        filtered: 'self',
      }
      this.onDecision?.(decision)
      return decision
    }
    const app = kind === 'desktop' ? null : raw
    const decision = this.engine.observe(app)
    decision.filtered = kind
    for (const switchInfo of decision.switches) {
      try {
        const applied = await this.applyProfile(switchInfo)
        if (applied === false) this.engine.notifyApplyFailed(switchInfo)
      } catch (error) {
        this.onError?.(error)
        this.engine.notifyApplyFailed(switchInfo)
      }
    }
    this.onDecision?.(decision)
    return decision
  }

  /** 用户手动切换配置后通知状态机：当前前台不变期间保持手动配置。 */
  notifyManualSwitch(deviceKey: string, profileId: string): ManualSwitchResult {
    return this.engine.manualSwitch(deviceKey, profileId)
  }
}

/** 基于检测器的便捷构造（波次二接线时可直接使用）。 */
export function createForegroundDetectorAdapter(
  detector: Pick<{ detect(): Promise<ForegroundApp | null> }, 'detect'>,
): () => Promise<ForegroundApp | null> {
  return () => detector.detect()
}
