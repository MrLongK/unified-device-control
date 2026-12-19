import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AutomationProfiles } from '../electron/main/automation/profile-automation'
import type { ForegroundApp } from '../electron/main/platform/foreground'
import { normalizeAutomationConfig, ProfileAutomationEngine } from '../electron/main/automation/profile-automation'
import { AutomationController } from '../electron/main/automation/controller'

const D = 'hid:373b:1044:atk-rs7-rgb'
const profiles: AutomationProfiles = { [D]: { defaultProfileId: 'p-default', profileIds: ['p-default', 'p-gaming', 'p-work'] } }

function makeEngine(over: { enabled?: boolean } = {}): ProfileAutomationEngine {
  return new ProfileAutomationEngine({
    config: normalizeAutomationConfig({
      enabled: over.enabled ?? true,
      exitBehavior: 'desktop',
      devices: {
        [D]: {
          appLinks: [
            { id: 'edge', processName: 'msedge', profileId: 'p-work' },
            { id: 'game', processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', profileId: 'p-gaming' },
          ],
        },
      },
    }),
    profiles,
    now: () => 5000,
  })
}

const edge: ForegroundApp = { processName: 'msedge', executablePath: 'C:\\Edge\\msedge.exe', windowTitle: null, className: null }
const explorer: ForegroundApp = { processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', windowTitle: null, className: null }

afterEach(() => {
  vi.useRealTimers()
})

describe('自动切换控制器（检测 → 状态机 → 应用配置）', () => {
  it('按前台变化自动切换并应用；重复轮询不重复应用；退出回桌面', async () => {
    const engine = makeEngine()
    const applied: string[] = []
    const foregrounds: Array<ForegroundApp | null> = [edge, edge, explorer]
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.resolve(foregrounds.shift() ?? null),
      applyProfile: (switchInfo) => {
        applied.push(`${switchInfo.profileId}:${switchInfo.reason}`)
        return true
      },
    })
    const d1 = await controller.pollOnce()
    expect(d1?.switches).toHaveLength(1)
    expect(applied).toEqual(['p-work:app-linked'])
    const d2 = await controller.pollOnce()
    expect(d2?.switches).toEqual([])
    expect(applied).toEqual(['p-work:app-linked'])
    const d3 = await controller.pollOnce()
    expect(d3?.switches).toEqual([expect.objectContaining({ profileId: 'p-default', reason: 'exit-desktop' })])
    expect(applied).toEqual(['p-work:app-linked', 'p-default:exit-desktop'])
    expect(engine.state().active[D]?.profileId).toBe('p-default')
  })

  it('应用失败（返回 false 或抛错）：回退状态并在下次轮询重试', async () => {
    const engine = makeEngine()
    let attempts = 0
    const errors: unknown[] = []
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.resolve(edge),
      applyProfile: () => {
        attempts += 1
        if (attempts === 1) return false
        if (attempts === 2) throw new Error('write failed')
        return true
      },
      onError: (error) => errors.push(error),
    })
    const first = await controller.pollOnce()
    expect(first?.switches).toHaveLength(1)
    expect(engine.state().active[D]?.profileId).toBe('p-default')
    const second = await controller.pollOnce()
    expect(second?.switches).toHaveLength(1)
    expect(engine.state().active[D]?.profileId).toBe('p-default')
    expect(errors).toHaveLength(1)
    const third = await controller.pollOnce()
    expect(third?.switches).toHaveLength(1)
    expect(engine.state().active[D])?.toMatchObject({ profileId: 'p-work', source: 'app' })
    expect(attempts).toBe(3)
  })

  it('检测抛错：不崩溃，按无前台处理并回调 onError', async () => {
    const engine = makeEngine()
    const errors: unknown[] = []
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.reject(new Error('ps failed')),
      applyProfile: () => true,
      onError: (error) => errors.push(error),
    })
    const decision = await controller.pollOnce()
    expect(decision?.foregroundKey).toBeNull()
    expect(decision?.switches).toEqual([])
    expect(errors).toHaveLength(1)
  })

  it('手动切换通知：当前前台不变期间自动切换保持手动配置', async () => {
    const engine = makeEngine()
    const applied: string[] = []
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.resolve(edge),
      applyProfile: (switchInfo) => {
        applied.push(switchInfo.profileId)
        return true
      },
    })
    await controller.pollOnce()
    expect(applied).toEqual(['p-work'])
    const manual = controller.notifyManualSwitch(D, 'p-gaming')
    expect(manual.ok).toBe(true)
    const held = await controller.pollOnce()
    expect(held?.switches).toEqual([])
    expect(held?.skipped).toEqual([{ deviceKey: D, reason: 'manual-override' }])
    expect(applied).toEqual(['p-work'])
    expect(engine.state().active[D]?.profileId).toBe('p-gaming')
  })

  it('start/stop：启动立即轮询一次并定时轮询；停止后不再轮询；并发重叠被跳过', async () => {
    vi.useFakeTimers()
    const engine = makeEngine()
    let detectCalls = 0
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    const controller = new AutomationController({
      engine,
      intervalMs: 1000,
      detectForeground: () => {
        detectCalls += 1
        return gate.then(() => explorer)
      },
      applyProfile: () => true,
    })
    controller.start()
    expect(controller.running).toBe(true)
    await Promise.resolve()
    expect(detectCalls).toBe(1)
    // 检测尚未返回时定时器触发：重叠轮询被跳过
    await vi.advanceTimersByTimeAsync(1000)
    expect(detectCalls).toBe(1)
    release()
    await vi.advanceTimersByTimeAsync(1000)
    expect(detectCalls).toBe(2)
    controller.stop()
    expect(controller.running).toBe(false)
    await vi.advanceTimersByTimeAsync(3000)
    expect(detectCalls).toBe(2)
    expect(controller.running).toBe(false)
  })
})
