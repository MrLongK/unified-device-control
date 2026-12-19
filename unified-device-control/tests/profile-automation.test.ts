import { describe, expect, it } from 'vitest'
import type { ForegroundApp } from '../electron/main/platform/foreground'
import {
  DEFAULT_AUTOMATION_CONFIG,
  ProfileAutomationEngine,
  foregroundKey,
  matchAppLink,
  normalizeAutomationConfig,
  normalizeExecutablePath,
  normalizeProcessName,
  type AutomationConfig,
  type AutomationProfiles,
} from '../electron/main/automation/profile-automation'

const D = 'hid:373b:1044:atk-rs7-rgb'
const E = 'hid:373b:101b:atk-mouse-8k-dongle'

const profiles: AutomationProfiles = {
  [D]: { defaultProfileId: 'p-default', profileIds: ['p-default', 'p-gaming', 'p-work'] },
  [E]: { defaultProfileId: 'm-default', profileIds: ['m-default', 'm-game'] },
}

function makeConfig(over: Partial<AutomationConfig> = {}): AutomationConfig {
  const base = {
    enabled: true,
    exitBehavior: 'desktop' as const,
    devices: {
      [D]: {
        appLinks: [
          { id: 'game', processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', profileId: 'p-gaming' },
          { id: 'edge', processName: 'msedge', profileId: 'p-work' },
        ],
      },
    },
  }
  return normalizeAutomationConfig({ ...base, ...over })
}

const edge: ForegroundApp = { processName: 'msedge', executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', windowTitle: null, className: null }
const game: ForegroundApp = { processName: 'Game', executablePath: 'C:\\Games\\Game\\Game.exe', windowTitle: null, className: null }
const explorer: ForegroundApp = { processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', windowTitle: null, className: null }

function engineWith(over: Partial<AutomationConfig> = {}, now = 1000): ProfileAutomationEngine {
  return new ProfileAutomationEngine({ config: makeConfig(over), profiles, now: () => now })
}

describe('自动切换：归一化与匹配', () => {
  it('进程名/路径归一化；配置归一化丢弃非法条目并去重', () => {
    expect(normalizeProcessName('MSEDGE.EXE')).toBe('msedge')
    expect(normalizeProcessName('C:\\Program Files\\x\\App.exe')).toBe('app')
    expect(normalizeProcessName('')).toBe('')
    expect(normalizeExecutablePath('C:\\Games\\Game.EXE')).toBe('c:/games/game.exe')
    expect(normalizeExecutablePath('  ')).toBeNull()
    const cfg = normalizeAutomationConfig({
      enabled: 'yes',
      exitBehavior: 'bogus',
      devices: {
        [D]: {
          desktopProfileId: '  ',
          appLinks: [
            { processName: 'Edge.EXE', profileId: 'p-work' },
            { processName: 'edge', profileId: 'p-work' },
            { processName: 'edge', executablePath: 'C:\\Edge\\edge.exe', profileId: 'p-gaming', label: ' Edge ' },
            { processName: '', profileId: 'p-work' },
            { processName: 'x', profileId: '' },
            'bad',
          ],
        },
        bad: 1,
      },
    })
    // 非法 enabled 回退到默认值（当前默认 true；未配置关联/桌面默认前不轮询、不切换）
    expect(cfg.enabled).toBe(true)
    expect(cfg.exitBehavior).toBe('desktop')
    expect(cfg.devices[D]?.appLinks).toHaveLength(2)
    expect(cfg.devices[D]?.appLinks[0]).toEqual({ id: 'link-1', processName: 'edge', profileId: 'p-work' })
    expect(cfg.devices[D]?.appLinks[1]).toMatchObject({ processName: 'edge', executablePath: 'c:/edge/edge.exe', profileId: 'p-gaming', label: 'Edge' })
    expect(cfg.devices.bad).toBeUndefined()
    // 默认开启自动切换，但未配置任何设备/关联前不会轮询或切换
    expect(DEFAULT_AUTOMATION_CONFIG).toMatchObject({ enabled: true, exitBehavior: 'desktop', devices: {} })
  })

  it('匹配：精确路径优先；路径不匹配时按进程名回退；无路径规则按进程名', () => {
    const links = makeConfig().devices[D]?.appLinks ?? []
    expect(matchAppLink(links, game)?.id).toBe('game')
    expect(matchAppLink(links, edge)?.id).toBe('edge')
    // Windows 11 Notepad 等：选择程序得到的 System32 路径与前台 WindowsApps 路径不同 → 回退按进程名命中
    expect(matchAppLink(links, { processName: 'game', executablePath: 'D:\\Other\\game.exe' })?.id).toBe('game')
    expect(matchAppLink(links, { processName: 'game', executablePath: null })?.id).toBe('game')
    // 同名不同路径且两条规则并存时：精确路径规则优先于仅进程名规则（与配置顺序无关）
    const both = [
      { id: 'by-name', processName: 'game', profileId: 'p-work' },
      { id: 'by-path', processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', profileId: 'p-gaming' },
    ]
    expect(matchAppLink(both, game)?.id).toBe('by-path')
    expect(matchAppLink(both, { processName: 'game', executablePath: 'D:\\Other\\game.exe' })?.id).toBe('by-name')
    expect(matchAppLink(links, { processName: 'unknown', executablePath: 'C:\\Other\\x.exe' })).toBeNull()
    expect(matchAppLink(links, null)).toBeNull()
    expect(foregroundKey(edge)).toBe('msedge|c:/program files (x86)/microsoft/edge/application/msedge.exe')
    expect(foregroundKey(null)).toBe('')
  })
})

describe('自动切换状态机：桌面默认 / 应用关联 / 退出策略 / 手动覆盖', () => {
  it('初始为桌面默认；自定义桌面默认在首次观察时切换；重复观察幂等', () => {
    const engine = new ProfileAutomationEngine({
      config: normalizeAutomationConfig({
        enabled: true,
        exitBehavior: 'desktop',
        devices: { [D]: { desktopProfileId: 'p-work', appLinks: [{ id: 'edge', processName: 'msedge', profileId: 'p-work' }] } },
      }),
      profiles,
    })
    expect(engine.state().active[D]).toEqual({ profileId: 'p-default', source: 'desktop' })
    const first = engine.observe(explorer)
    expect(first.switches).toEqual([expect.objectContaining({ deviceKey: D, profileId: 'p-work', reason: 'desktop-default' })])
    const second = engine.observe(explorer)
    expect(second.switches).toEqual([])
    expect(second.skipped).toEqual([{ deviceKey: D, reason: 'unchanged' }])
    expect(engine.state().active[D]).toEqual({ profileId: 'p-work', source: 'desktop' })
  })

  it('前台匹配关联应用 → 切换到对应配置；同一前台重复观察不重复切换', () => {
    const engine = engineWith()
    const d1 = engine.observe(edge)
    expect(d1.appLinkId).toBe('edge')
    expect(d1.switches).toHaveLength(1)
    expect(d1.switches[0]).toMatchObject({ deviceKey: D, profileId: 'p-work', reason: 'app-linked', appLinkId: 'edge', processName: 'msedge' })
    expect(engine.state().active[D]).toEqual({ profileId: 'p-work', source: 'app', appKey: foregroundKey(edge) })
    const d2 = engine.observe(edge)
    expect(d2.switches).toEqual([])
    expect(d2.skipped).toEqual([{ deviceKey: D, reason: 'unchanged' }])
  })

  it('退出策略 desktop：应用退出（回到桌面/未关联应用）恢复桌面默认配置', () => {
    const engine = engineWith({ exitBehavior: 'desktop' })
    engine.observe(edge)
    const exit = engine.observe(explorer)
    expect(exit.switches).toEqual([expect.objectContaining({ deviceKey: D, profileId: 'p-default', reason: 'exit-desktop' })])
    expect(engine.state().active[D]).toEqual({ profileId: 'p-default', source: 'desktop' })
    expect(engine.observe(explorer).switches).toEqual([])
  })

  it('退出策略 keep：保持退出应用的配置，后续桌面/未关联应用不再切回', () => {
    const engine = engineWith({ exitBehavior: 'keep' })
    engine.observe(game)
    const exit = engine.observe(explorer)
    expect(exit.switches).toEqual([])
    expect(exit.skipped).toEqual([{ deviceKey: D, reason: 'unchanged' }])
    expect(engine.state().active[D]).toEqual({ profileId: 'p-gaming', source: 'hold' })
    expect(engine.observe(explorer).switches).toEqual([])
    // 再次进入同一应用（配置已相同）不重复写入，但恢复 app 状态；退出仍保持
    const reenter = engine.observe(game)
    expect(reenter.switches).toEqual([])
    expect(engine.state().active[D]?.source).toBe('app')
    expect(engine.observe(explorer).switches).toEqual([])
    expect(engine.state().active[D]).toEqual({ profileId: 'p-gaming', source: 'hold' })
    // 之后进入另一个应用：记录当前（保持的）配置为进入前状态并切换
    engine.observe(edge)
    expect(engine.state().active[D]).toMatchObject({ profileId: 'p-work', source: 'app' })
    // 在前台为应用时手动切换；前台变化后手动覆盖释放并回到桌面默认，keep 状态解除
    engine.manualSwitch(D, 'p-default')
    engine.observe(explorer)
    expect(engine.state().active[D]).toEqual({ profileId: 'p-default', source: 'desktop' })
  })

  it('退出策略 restore：恢复进入应用前的配置（含应用间直接切换）', () => {
    const engine = engineWith({ exitBehavior: 'restore' })
    engine.observe(explorer)
    engine.observe(edge)
    expect(engine.state().active[D]?.profileId).toBe('p-work')
    // 应用 A → 应用 B 直接切换：仍恢复到最初的桌面配置
    engine.observe(game)
    expect(engine.state().active[D]?.profileId).toBe('p-gaming')
    const exit = engine.observe(explorer)
    expect(exit.switches).toEqual([expect.objectContaining({ deviceKey: D, profileId: 'p-default', reason: 'exit-restore' })])
    expect(engine.state().active[D]).toEqual({ profileId: 'p-default', source: 'desktop' })
  })

  it('手动切换覆盖：当前前台不变时保持；前台变化后自动切换恢复接管', () => {
    const engine = engineWith()
    engine.observe(edge)
    const manual = engine.manualSwitch(D, 'p-gaming')
    expect(manual.ok).toBe(true)
    expect(manual.switch).toMatchObject({ deviceKey: D, profileId: 'p-gaming', reason: 'manual' })
    expect(engine.state().active[D]).toMatchObject({ profileId: 'p-gaming', source: 'manual' })
    // 同一前台应用重复观察：手动配置保持（不被打断）
    const held = engine.observe(edge)
    expect(held.switches).toEqual([])
    expect(held.skipped).toEqual([{ deviceKey: D, reason: 'manual-override' }])
    expect(engine.state().active[D]?.profileId).toBe('p-gaming')
    // 前台变为另一关联应用：手动覆盖释放，按自动化规则切换（此处目标同为 p-gaming，故无写入但状态转 app）
    const next = engine.observe(game)
    expect(next.switches).toEqual([])
    expect(engine.state().active[D]).toEqual({ profileId: 'p-gaming', source: 'app', appKey: foregroundKey(game) })
    // 前台变为未关联应用：恢复桌面默认
    const exit = engine.observe(explorer)
    expect(exit.switches).toEqual([expect.objectContaining({ profileId: 'p-default', reason: 'exit-desktop' })])
  })

  it('手动切换：未配置设备/未知配置被拒绝', () => {
    const engine = engineWith()
    expect(engine.manualSwitch('unknown.device', 'p-work').ok).toBe(false)
    const bad = engine.manualSwitch(D, 'p-missing')
    expect(bad.ok).toBe(false)
    expect(bad.switch).toBeNull()
    expect(bad.message).toBe('配置不存在')
  })

  it('自动切换关闭时不产生任何切换；重新启用后恢复评估', () => {
    const engine = engineWith({ enabled: false })
    const off = engine.observe(edge)
    expect(off.switches).toEqual([])
    expect(off.skipped).toEqual([{ deviceKey: D, reason: 'automation-disabled' }])
    expect(engine.state().active[D]?.profileId).toBe('p-default')
    expect(engine.manualSwitch(D, 'p-work').ok).toBe(true)
    expect(engine.observe(edge).switches).toEqual([])
    engine.configure(makeConfig({ enabled: true }), profiles)
    const on = engine.observe(edge)
    expect(on.switches).toEqual([])
    expect(engine.state().active[D]).toMatchObject({ profileId: 'p-work', source: 'app' })
  })

  it('多设备独立决策；未登记配置的设备不动作；关联到已删除配置时跳过并保持只读不动', () => {
    const cfg = normalizeAutomationConfig({
      enabled: true,
      exitBehavior: 'desktop',
      devices: {
        [D]: {
          appLinks: [
            { id: 'game', processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', profileId: 'p-gaming' },
            { id: 'gone', processName: 'msedge', executablePath: 'C:\\Edge\\edge.exe', profileId: 'p-gone' },
          ],
        },
        [E]: { appLinks: [{ id: 'mgame', processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', profileId: 'm-game' }] },
        'unconfigured.device': { appLinks: [{ id: 'x', processName: 'notepad', profileId: 'x' }] },
      },
    })
    const engine = new ProfileAutomationEngine({ config: cfg, profiles, now: () => 1 })
    const both = engine.observe(game)
    expect(both.switches.map((item) => `${item.deviceKey}=${item.profileId}`).sort()).toEqual([`${D}=p-gaming`, `${E}=m-game`].sort())
    expect(both.skipped.some((item) => item.deviceKey === 'unconfigured.device' && item.reason === 'profile-missing')).toBe(true)
    // 关联指向已删除的配置 + 进程名规则（精确路径优先匹配到已删除配置时）：不切换，记录 profile-missing
    const engine2 = new ProfileAutomationEngine({
      config: normalizeAutomationConfig({
        enabled: true,
        exitBehavior: 'desktop',
        devices: {
          [D]: { appLinks: [{ id: 'gone', processName: 'msedge', executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', profileId: 'p-gone' }] },
        },
      }),
      profiles,
    })
    const decision = engine2.observe(edge)
    expect(decision.switches).toEqual([])
    expect(decision.skipped).toEqual([
      { deviceKey: D, reason: 'profile-missing' },
      { deviceKey: D, reason: 'unchanged' },
    ])
    expect(engine2.state().active[D]?.profileId).toBe('p-default')
  })

  it('同一配置关联多个应用：切换应用但目标配置相同不重复写入；应用失败回退后重试生效', () => {
    const cfg = normalizeAutomationConfig({
      enabled: true,
      exitBehavior: 'desktop',
      devices: {
        [D]: {
          appLinks: [
            { id: 'edge', processName: 'msedge', profileId: 'p-work' },
            { id: 'excel', processName: 'excel', profileId: 'p-work' },
            { id: 'game', processName: 'game', executablePath: 'C:\\Games\\Game\\Game.exe', profileId: 'p-gaming' },
          ],
        },
      },
    })
    const engine = new ProfileAutomationEngine({ config: cfg, profiles, now: () => 1 })
    engine.observe(edge)
    const excel = { processName: 'excel', executablePath: 'C:\\Office\\excel.exe', windowTitle: null, className: null }
    const second = engine.observe(excel)
    expect(second.switches).toEqual([])
    expect(engine.state().active[D]).toEqual({ profileId: 'p-work', source: 'app', appKey: foregroundKey(excel) })
    // 应用失败回退：回退到切换前状态，同一前台再观察会重试
    const switched = engine.observe(game)
    expect(switched.switches).toHaveLength(1)
    const failedSwitch = switched.switches[0]
    expect(failedSwitch).toBeDefined()
    if (failedSwitch) engine.notifyApplyFailed(failedSwitch)
    expect(engine.state().active[D]?.profileId).toBe('p-work')
    const retry = engine.observe(game)
    expect(retry.switches).toEqual([expect.objectContaining({ deviceKey: D, profileId: 'p-gaming', reason: 'app-linked' })])
  })

  it('configure 更新档案后清理失效状态并回退到桌面默认', () => {
    const engine = engineWith()
    engine.observe(edge)
    engine.configure(makeConfig(), { [D]: { defaultProfileId: 'p-default', profileIds: ['p-default'] } })
    expect(engine.state().active[D]).toEqual({ profileId: 'p-default', source: 'desktop' })
    const d = engine.observe(edge)
    expect(d.switches).toEqual([])
    expect(d.skipped).toEqual([
      { deviceKey: D, reason: 'profile-missing' },
      { deviceKey: D, reason: 'unchanged' },
    ])
  })
})
