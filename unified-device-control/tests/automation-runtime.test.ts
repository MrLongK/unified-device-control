import { afterEach, describe, expect, it } from 'vitest'
import type { AutomationProfiles, ForegroundApp } from '../electron/main/automation/profile-automation'
import { AutomationRuntime, buildAutomationProfiles, AUTOMATION_COOLDOWN_DEFAULT_MS } from '../electron/main/automation/runtime'
import type { ProfilesSnapshot } from '../electron/shared/contracts'

const D = 'hid:373b:1044:atk-rs7-rgb'

function profile(id: string, name: string, value: number, isActive: boolean, isDefault: boolean) {
  return {
    id,
    name,
    isDefault,
    isActive,
    status: 'applied' as const,
    updatedAt: '2026-12-20T00:00:00.000Z',
    values: [
      {
        capabilityId: 'keyboard.polling_rate' as const,
        value,
        sync: 'applied' as const,
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
    ],
  }
}

function makeSnapshot(activeId = 'p-default', overrides: { includeGaming?: boolean } = {}): ProfilesSnapshot {
  const profiles = [profile('p-default', '默认配置', 1000, activeId === 'p-default', true)]
  if (overrides.includeGaming !== false) profiles.push(profile('p-gaming', '竞技', 2000, activeId === 'p-gaming', false))
  return {
    devices: [
      {
        deviceKey: D,
        modelId: 'atk.aero-rs7-rgb',
        displayName: 'ATK RS7 RGB',
        brand: 'ATK',
        kind: 'keyboard',
        connected: true,
        capability: { id: 'keyboard.polling_rate', label: '回报率', options: [1000, 2000, 4000, 8000], unit: 'hz' },
        activeProfileId: activeId,
        profiles,
      },
    ],
    backupSettings: { onChange: true, periodic: true, intervalMinutes: 30, retain: 7 },
    backups: [],
  }
}

class FakeProfiles {
  snapshotData: ProfilesSnapshot = makeSnapshot()
  calls: Array<{ deviceKey: string; profileId: string }> = []
  result = true
  throwError: Error | null = null

  snapshot(): Promise<ProfilesSnapshot> {
    return Promise.resolve(this.snapshotData)
  }

  activateForAutomation(deviceKey: string, profileId: string): Promise<boolean> {
    this.calls.push({ deviceKey, profileId })
    if (this.throwError) return Promise.reject(this.throwError)
    if (this.result && this.snapshotData.devices[0]?.profiles.some((p) => p.id === profileId)) {
      this.snapshotData = makeSnapshot(profileId)
    }
    return Promise.resolve(this.result)
  }
}

const game: ForegroundApp = { processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', windowTitle: null, className: null }
const desktop: ForegroundApp = { processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', windowTitle: null, className: 'Progman' }
const selfApp: ForegroundApp = { processName: 'electron', executablePath: 'C:\\Dev\\electron.exe', windowTitle: 'KM Hub', className: 'Chrome_WidgetWin_1' }

function automationConfig(over: Partial<{ enabled: boolean; exitBehavior: 'desktop' | 'keep' | 'restore'; devices: Record<string, unknown> }> = {}) {
  return {
    enabled: true,
    exitBehavior: 'desktop',
    devices: {
      [D]: {
        appLinks: [
          { id: 'edge', processName: 'msedge', profileId: 'p-default' },
          { id: 'game', processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', profileId: 'p-gaming' },
          { id: 'work', processName: 'msedge', executablePath: 'C:\\Edge\\msedge.exe', profileId: 'p-default' },
        ],
      },
    },
    ...over,
  }
}

const runtimes: AutomationRuntime[] = []
function create(profiles: FakeProfiles, options: { now?: () => number; detect?: () => Promise<ForegroundApp | null> } = {}): AutomationRuntime {
  const runtime = new AutomationRuntime({
    profiles,
    detectForeground: options.detect ?? (() => Promise.resolve(null)),
    own: { execPath: 'C:\\Apps\\KMHub\\KM Hub.exe' },
    ...(options.now ? { now: options.now } : {}),
    cooldownMs: AUTOMATION_COOLDOWN_DEFAULT_MS,
  })
  runtimes.push(runtime)
  return runtime
}
afterEach(() => {
  for (const runtime of runtimes.splice(0)) runtime.stop()
})

describe('C2 AutomationRuntime（状态机/控制器/冷却/启停）', () => {
  it('buildAutomationProfiles：默认配置取 isDefault，缺省回退活动配置', () => {
    const index: AutomationProfiles = buildAutomationProfiles(makeSnapshot('p-gaming'))
    expect(index[D]).toEqual({ defaultProfileId: 'p-default', profileIds: ['p-default', 'p-gaming'] })
    const noDefault = makeSnapshot('p-gaming')
    noDefault.devices[0]!.profiles[0]!.isDefault = false
    expect(buildAutomationProfiles(noDefault)[D]).toEqual({ defaultProfileId: 'p-gaming', profileIds: ['p-default', 'p-gaming'] })
  })

  it('initialize：无设备条目时不轮询；有设备条目且开启时启动；关闭后停止', async () => {
    const profiles = new FakeProfiles()
    const runtime = create(profiles)
    await runtime.initialize({ automation: { enabled: true, exitBehavior: 'desktop', devices: {} }, foregroundPollMs: 1000 })
    expect(runtime.running).toBe(false)
    expect(runtime.status()).toMatchObject({ running: false, automationEnabled: true })
    await runtime.reconfigure({ automation: automationConfig(), foregroundPollMs: 1000 })
    expect(runtime.running).toBe(true)
    expect(runtime.status().automationEnabled).toBe(true)
    await runtime.reconfigure({ automation: { enabled: false, exitBehavior: 'desktop', devices: {} }, foregroundPollMs: 1000 })
    expect(runtime.running).toBe(false)
    await runtime.reconfigure({ automation: { enabled: true, exitBehavior: 'desktop', devices: {} }, foregroundPollMs: 1000 })
    expect(runtime.running).toBe(false)
    await runtime.reconfigure({ automation: { enabled: false, exitBehavior: 'desktop', devices: { [D]: { appLinks: [] } } }, foregroundPollMs: 1000 })
    expect(runtime.running).toBe(false)
  })

  it('前台为关联应用：切换到对应配置并调用 activateForAutomation；self 跳过；桌面回默认', async () => {
    const profiles = new FakeProfiles()
    const runtime = create(profiles)
    await runtime.initialize({ automation: automationConfig(), foregroundPollMs: 5000 })
    // 立即启动轮询会以 detect=null（桌面）评估一次；不影响后续显式观察
    await new Promise((resolve) => setTimeout(resolve, 20))
    profiles.calls.length = 0
    const toGame = await runtime.handleForeground(game)
    expect(toGame?.filtered).toBe('app')
    expect(toGame?.switches).toEqual([expect.objectContaining({ deviceKey: D, profileId: 'p-gaming', reason: 'app-linked' })])
    expect(profiles.calls).toEqual([{ deviceKey: D, profileId: 'p-gaming' }])
    expect(runtime.status().active[D]).toMatchObject({ profileId: 'p-gaming', source: 'app' })

    // KM Hub 自身窗口：完全跳过，不写设备、不改配置
    const selfDecision = await runtime.handleForeground(selfApp)
    expect(selfDecision?.filtered).toBe('self')
    expect(selfDecision?.switches).toEqual([])
    expect(profiles.calls).toEqual([{ deviceKey: D, profileId: 'p-gaming' }])
    expect(runtime.status().active[D]).toMatchObject({ profileId: 'p-gaming', source: 'app' })

    // 桌面（Progman）：退出策略 desktop → 回桌面默认
    const back = await runtime.handleForeground(desktop)
    expect(back?.filtered).toBe('desktop')
    expect(back?.switches).toEqual([expect.objectContaining({ profileId: 'p-default', reason: 'exit-desktop' })])
    expect(profiles.calls).toEqual([
      { deviceKey: D, profileId: 'p-gaming' },
      { deviceKey: D, profileId: 'p-default' },
    ])
  })

  it('手动切换：当前前台不变期间保持手动配置，前台变化后恢复自动', async () => {
    const profiles = new FakeProfiles()
    const runtime = create(profiles)
    await runtime.initialize({ automation: automationConfig(), foregroundPollMs: 5000 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    profiles.calls.length = 0
    await runtime.handleForeground(game)
    // 将关联改成游戏→默认，模拟手动切到默认配置（真实手动应用由 ProfileService.activate 完成，不走 activateForAutomation）
    const manual = runtime.manualSwitch(D, 'p-default')
    expect(manual?.ok).toBe(true)
    expect(runtime.status().active[D]).toMatchObject({ profileId: 'p-default', source: 'manual' })
    const held = await runtime.handleForeground(game)
    expect(held?.switches).toEqual([])
    expect(held?.skipped).toEqual([{ deviceKey: D, reason: 'manual-override' }])
    expect(profiles.calls).toEqual([{ deviceKey: D, profileId: 'p-gaming' }])
    // 前台变为未关联应用：手动覆盖释放，恢复自动（桌面默认 = 当前 p-default，无写入）
    const other = await runtime.handleForeground({
      processName: 'notepad',
      executablePath: 'C:\\Windows\\System32\\notepad.exe',
      windowTitle: null,
      className: 'Notepad',
    })
    expect(other?.switches).toEqual([])
    expect(runtime.status().active[D]).toMatchObject({ profileId: 'p-default', source: 'desktop' })
  })

  it('应用失败：回退并进入每设备冷却；冷却期内不写入；到期后重试成功', async () => {
    let clock = 10_000
    const profiles = new FakeProfiles()
    profiles.result = false
    const runtime = create(profiles, { now: () => clock })
    await runtime.initialize({ automation: automationConfig(), foregroundPollMs: 5000 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    profiles.calls.length = 0
    const first = await runtime.handleForeground(game)
    expect(first?.switches).toHaveLength(1)
    expect(profiles.calls).toEqual([{ deviceKey: D, profileId: 'p-gaming' }])
    // 引擎状态回退：仍为桌面默认
    expect(runtime.status().active[D]?.profileId).toBe('p-default')

    // 冷却期内再次观察：仍产生 switch，但不调用 activateForAutomation
    const second = await runtime.handleForeground(game)
    expect(second?.switches).toHaveLength(1)
    expect(profiles.calls).toHaveLength(1)
    expect(runtime.status().active[D]?.profileId).toBe('p-default')

    // 冷却到期且恢复成功：写入并生效
    clock += AUTOMATION_COOLDOWN_DEFAULT_MS + 1
    profiles.result = true
    const third = await runtime.handleForeground(game)
    expect(third?.switches).toHaveLength(1)
    expect(profiles.calls).toHaveLength(2)
    expect(runtime.status().active[D]).toMatchObject({ profileId: 'p-gaming', source: 'app' })
  })

  it('activateForAutomation 抛错：视为失败并冷却，不抛出', async () => {
    let clock = 10_000
    const profiles = new FakeProfiles()
    profiles.throwError = new Error('write boom')
    const errors: unknown[] = []
    const runtime = new AutomationRuntime({
      profiles,
      detectForeground: () => Promise.resolve(null),
      own: { execPath: 'C:\\Apps\\KMHub\\KM Hub.exe' },
      cooldownMs: 5000,
      now: () => clock,
      onError: (error) => errors.push(error),
    })
    runtimes.push(runtime)
    await runtime.initialize({ automation: automationConfig(), foregroundPollMs: 5000 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    profiles.calls.length = 0
    const decision = await runtime.handleForeground(game)
    expect(decision?.switches).toHaveLength(1)
    expect(profiles.calls).toHaveLength(1)
    expect(errors.length).toBeGreaterThanOrEqual(1)
    expect(runtime.status().active[D]?.profileId).toBe('p-default')
    clock += 1000
    await runtime.handleForeground(game)
    expect(profiles.calls).toHaveLength(1)
  })

  it('onProfilesChanged：档案删除后关联指向已删除配置 → 跳过，不写入', async () => {
    const profiles = new FakeProfiles()
    const runtime = create(profiles)
    await runtime.initialize({ automation: automationConfig(), foregroundPollMs: 5000 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    profiles.calls.length = 0
    profiles.snapshotData = makeSnapshot('p-default', { includeGaming: false })
    await runtime.onProfilesChanged()
    // onProfilesChanged 会立即触发一次后台轮询（可能与随后的显式观察重叠），等其完成
    await new Promise((resolve) => setTimeout(resolve, 50))
    const decision = await runtime.handleForeground(game)
    expect(decision?.switches).toEqual([])
    expect(decision?.skipped.some((item) => item.reason === 'profile-missing')).toBe(true)
    expect(profiles.calls).toEqual([])
    expect(runtime.status().active[D]?.profileId).toBe('p-default')
  })

  it('轮询间隔变更：重建控制器（不重复启动）；stop 后停止', async () => {
    const profiles = new FakeProfiles()
    const runtime = create(profiles)
    await runtime.initialize({ automation: automationConfig(), foregroundPollMs: 5000 })
    expect(runtime.running).toBe(true)
    await runtime.reconfigure({ automation: automationConfig(), foregroundPollMs: 1200 })
    expect(runtime.running).toBe(true)
    await runtime.reconfigure({ automation: automationConfig(), foregroundPollMs: 1200 })
    expect(runtime.running).toBe(true)
    runtime.stop()
    expect(runtime.running).toBe(false)
  })
})
