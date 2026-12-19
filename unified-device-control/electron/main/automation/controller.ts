/**
 * 自动切换运行控制器：把前台检测、纯状态机与“应用配置”回调串起来（无 Electron 依赖，便于单测与波次二接线）。
 *
 * 只读前台窗口；不会枚举后台进程，因此后台应用不会抢占配置。
 * 应用失败的切换会回退到切换前状态，并在下一次轮询重试。
 */
import type { ForegroundApp, ForegroundDetector } from '../platform/foreground'
import type {
  AutomationDecision,
  ManualSwitchResult,
  ProfileAutomationEngine,
  ProfileSwitch,
} from './profile-automation'

export const AUTOMATION_POLL_DEFAULT_MS = 1500

export type ApplyProfileResult = boolean | void

export interface AutomationControllerOptions {
  engine: ProfileAutomationEngine
  /** 通常为 ForegroundDetector.detect；失败返回 null 即可 */
  detectForeground: () => Promise<ForegroundApp | null>
  /** 应用某配置：返回 false 或抛错视为失败（会回退并在下次轮询重试） */
  applyProfile: (switchInfo: ProfileSwitch) => Promise<ApplyProfileResult> | ApplyProfileResult
  intervalMs?: number
  onDecision?: (decision: AutomationDecision) => void
  onError?: (error: unknown) => void
}

export class AutomationController {
  private readonly engine: ProfileAutomationEngine
  private readonly detectForeground: () => Promise<ForegroundApp | null>
  private readonly applyProfile: (switchInfo: ProfileSwitch) => Promise<ApplyProfileResult> | ApplyProfileResult
  private readonly intervalMs: number
  private readonly onDecision: ((decision: AutomationDecision) => void) | undefined
  private readonly onError: ((error: unknown) => void) | undefined
  private timer: ReturnType<typeof setInterval> | null = null
  private polling = false

  constructor(options: AutomationControllerOptions) {
    this.engine = options.engine
    this.detectForeground = options.detectForeground
    this.applyProfile = options.applyProfile
    this.intervalMs = Math.max(250, options.intervalMs ?? AUTOMATION_POLL_DEFAULT_MS)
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

  /** 单次轮询；并发调用时跳过重叠的那次（返回 null）。 */
  async pollOnce(): Promise<AutomationDecision | null> {
    if (this.polling) return null
    this.polling = true
    try {
      let app: ForegroundApp | null = null
      try {
        app = await this.detectForeground()
      } catch (error) {
        this.onError?.(error)
      }
      const decision = this.engine.observe(app)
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
    } catch (error) {
      this.onError?.(error)
      return null
    } finally {
      this.polling = false
    }
  }

  /** 用户手动切换配置后通知状态机：当前前台不变期间保持手动配置。 */
  notifyManualSwitch(deviceKey: string, profileId: string): ManualSwitchResult {
    return this.engine.manualSwitch(deviceKey, profileId)
  }
}

/** 基于检测器的便捷构造（波次二接线时可直接使用）。 */
export function createForegroundDetectorAdapter(detector: Pick<ForegroundDetector, 'detect'>): () => Promise<ForegroundApp | null> {
  return () => detector.detect()
}
