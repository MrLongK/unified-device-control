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
// 桌面：explorer + Progman 类（任务栏/桌面）
const desktop: ForegroundApp = { processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', windowTitle: null, className: 'Progman' }
// KM Hub 自身（开发模式 electron）
const selfApp: ForegroundApp = { processName: 'electron', executablePath: 'C:\\Dev\\electron.exe', windowTitle: 'KM Hub · KeyMouse Hub', className: 'Chrome_WidgetWin_1' }

afterEach(() => {
  vi.useRealTimers()
})

describe('自动切换控制器（检测 → 分类 → 状态机 → 应用配置）', () => {
  it('按前台变化自动切换并应用；重复轮询不重复应用；退出回桌面', async () => {
    const engine = makeEngine()
    const applied: string[] = []
    const foregrounds: Array<ForegroundApp | null> = [edge, edge, desktop]
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.resolve(foregrounds.shift() ?? null),
      applyProfile: (switchInfo) => {
        applied.push(`${switchInfo.profileId}:${switchInfo.reason}`)
        return true
      },
    })
    const d1 = await controller.pollOnce()
    expect(d1?.filtered).toBe('app')
    expect(d1?.switches).toHaveLength(1)
    expect(applied).toEqual(['p-work:app-linked'])
    const d2 = await controller.pollOnce()
    expect(d2?.switches).toEqual([])
    expect(applied).toEqual(['p-work:app-linked'])
    const d3 = await controller.pollOnce()
    expect(d3?.filtered).toBe('desktop')
    expect(d3?.foregroundKey).toBeNull()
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
    expect(engine.state().active[D]).toMatchObject({ profileId: 'p-work', source: 'app' })
    expect(attempts).toBe(3)
  })

  it('检测抛错：不崩溃、保持现状（不按无前台/桌面处理）并回调 onError', async () => {
    const engine = makeEngine()
    // 先切到游戏应用配置，确保后续“检测失败”不会把它当作桌面退出
    engine.observe({ processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', windowTitle: null, className: null })
    expect(engine.state().active[D]?.profileId).toBe('p-gaming')
    const errors: unknown[] = []
    const applied: string[] = []
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.reject(new Error('ps failed')),
      applyProfile: (switchInfo) => {
        applied.push(switchInfo.profileId)
        return true
      },
      onError: (error) => errors.push(error),
    })
    const decision = await controller.pollOnce()
    expect(decision).toBeNull()
    expect(errors).toHaveLength(1)
    expect(applied).toEqual([])
    expect(engine.state().active[D]).toMatchObject({ profileId: 'p-gaming', source: 'app' })
  })

  it('KM Hub 自身窗口（electron / 打包后 KM Hub / 自定义 execPath）：完全跳过，不触发退出策略、不写设备', async () => {
    const engine = makeEngine()
    const applied: string[] = []
    const foregrounds: Array<ForegroundApp | null> = [
      { processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', windowTitle: null, className: null },
      selfApp,
      desktop,
    ]
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.resolve(foregrounds.shift() ?? null),
      applyProfile: (switchInfo) => {
        applied.push(`${switchInfo.profileId}:${switchInfo.reason}`)
        return true
      },
    })
    const d1 = await controller.pollOnce()
    expect(d1?.switches).toEqual([expect.objectContaining({ profileId: 'p-gaming', reason: 'app-linked' })])
    const d2 = await controller.pollOnce()
    expect(d2?.filtered).toBe('self')
    expect(d2?.foregroundKey).toBeNull()
    expect(d2?.switches).toEqual([])
    expect(d2?.skipped).toEqual([])
    // 关键：切到 KM Hub 后仍保持游戏配置，没有回退写入
    expect(engine.state().active[D]).toMatchObject({ profileId: 'p-gaming', source: 'app' })
    expect(applied).toEqual(['p-gaming:app-linked'])
    // 再切回桌面：此时才触发退出策略
    const d3 = await controller.pollOnce()
    expect(d3?.switches).toEqual([expect.objectContaining({ profileId: 'p-default', reason: 'exit-desktop' })])
    expect(applied).toEqual(['p-gaming:app-linked', 'p-default:exit-desktop'])
  })

  it('打包后进程名 KM Hub 视为自身；own.execPath 命中同样跳过', async () => {
    const packedEngine = makeEngine()
    let calls = 0
    const packed = new AutomationController({
      engine: packedEngine,
      detectForeground: () =>
        Promise.resolve({ processName: 'KM Hub', executablePath: 'C:\\Apps\\KMHub\\KM Hub.exe', windowTitle: 'KM Hub', className: 'Chrome_WidgetWin_1' }),
      applyProfile: () => {
        calls += 1
        return true
      },
      own: { execPath: 'C:\\Apps\\KMHub\\KM Hub.exe' },
    })
    const decision = await packed.pollOnce()
    expect(decision?.filtered).toBe('self')
    expect(decision?.switches).toEqual([])
    expect(calls).toBe(0)
    expect(packedEngine.state().active[D]?.profileId).toBe('p-default')

    // 进程名无法识别，但可执行文件路径 = 注入的 own.execPath
    const renamedEngine = makeEngine()
    const renamed = new AutomationController({
      engine: renamedEngine,
      detectForeground: () =>
        Promise.resolve({ processName: 'my-host', executablePath: 'C:\\Custom\\host.exe', windowTitle: null, className: 'Chrome_WidgetWin_1' }),
      applyProfile: () => true,
      own: { execPath: 'C:\\Custom\\host.exe', processNames: [] },
    })
    expect((await renamed.pollOnce())?.filtered).toBe('self')
    expect(renamedEngine.state().active[D]?.profileId).toBe('p-default')
  })

  it('桌面 shell（开始菜单/搜索/锁屏）映射为 null 桌面：退出策略生效', async () => {
    const engine = makeEngine()
    const applied: string[] = []
    const foregrounds: Array<ForegroundApp | null> = [
      edge,
      { processName: 'StartMenuExperienceHost', executablePath: 'C:\\Windows\\SystemApps\\StartMenuExperienceHost.exe', windowTitle: null, className: 'Windows.UI.Core.CoreWindow' },
      { processName: 'LockApp', executablePath: null, windowTitle: null, className: 'Windows.UI.Core.CoreWindow' },
    ]
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.resolve(foregrounds.shift() ?? null),
      applyProfile: (switchInfo) => {
        applied.push(switchInfo.profileId)
        return true
      },
    })
    await controller.pollOnce()
    const startMenu = await controller.pollOnce()
    expect(startMenu?.filtered).toBe('desktop')
    expect(startMenu?.foregroundKey).toBeNull()
    expect(startMenu?.switches).toEqual([expect.objectContaining({ profileId: 'p-default', reason: 'exit-desktop' })])
    expect(applied).toEqual(['p-work', 'p-default'])
    // 已在桌面默认后再进锁屏：不重复切换
    const lock = await controller.pollOnce()
    expect(lock?.filtered).toBe('desktop')
    expect(lock?.switches).toEqual([])
  })

  it('explorer 文件资源管理器窗口（CabinetWClass）算 app：不当作桌面', async () => {
    const engine = makeEngine()
    const controller = new AutomationController({
      engine,
      detectForeground: () =>
        Promise.resolve({ processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', windowTitle: '下载', className: 'CabinetWClass' }),
      applyProfile: () => true,
    })
    const decision = await controller.pollOnce()
    expect(decision?.filtered).toBe('app')
    expect(decision?.foregroundKey).not.toBeNull()
    expect(decision?.switches).toEqual([])
    expect(engine.state().active[D]?.profileId).toBe('p-default')
  })

  it('handleForeground：self 跳过、desktop 映射为 null（供外部 watcher 使用）', async () => {
    const engine = makeEngine()
    const applied: string[] = []
    const controller = new AutomationController({
      engine,
      detectForeground: () => Promise.resolve(null),
      applyProfile: (switchInfo) => {
        applied.push(switchInfo.profileId)
        return true
      },
    })
    const selfDecision = await controller.handleForeground(selfApp)
    expect(selfDecision?.filtered).toBe('self')
    expect(selfDecision?.switches).toEqual([])
    const appDecision = await controller.handleForeground(edge)
    expect(appDecision?.filtered).toBe('app')
    expect(appDecision?.switches).toEqual([expect.objectContaining({ profileId: 'p-work' })])
    const desktopDecision = await controller.handleForeground(desktop)
    expect(desktopDecision?.filtered).toBe('desktop')
    expect(desktopDecision?.switches).toEqual([expect.objectContaining({ profileId: 'p-default' })])
    expect(applied).toEqual(['p-work', 'p-default'])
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
        return gate.then(() => desktop)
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
