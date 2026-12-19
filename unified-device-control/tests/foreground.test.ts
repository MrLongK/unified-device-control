import { describe, expect, it } from 'vitest'
import {
  buildPowerShellArgs,
  classifyForeground,
  createForegroundDetector,
  DEFAULT_SELF_PROCESS_NAMES,
  DESKTOP_EXPLORER_CLASSES,
  DESKTOP_SHELL_PROCESS_NAMES,
  FOREGROUND_PS_SCRIPT,
  ForegroundDetector,
  normalizeExecutablePath,
  normalizeForegroundApp,
  normalizeProcessName,
  parseForegroundJson,
} from '../electron/main/platform/foreground'

// 2026-12-19 本机 PowerShell 实测输出（Edge 为前台窗口）
const REAL_STDOUT =
  '{"pid":30828,"processName":"msedge","executablePath":"C:\\\\Program Files (x86)\\\\Microsoft\\\\Edge\\\\Application\\\\msedge.exe","windowTitle":"示例页面 - Microsoft Edge","className":"Chrome_WidgetWin_1"}'

const OWN = { execPath: 'C:\\Apps\\KMHub\\KM Hub.exe' }

function app(partial: {
  processName?: string
  executablePath?: string | null
  windowTitle?: string | null
  className?: string | null
}) {
  return {
    processName: partial.processName ?? '',
    executablePath: partial.executablePath ?? null,
    windowTitle: partial.windowTitle ?? null,
    className: partial.className ?? null,
  }
}

describe('前台窗口检测（Windows PowerShell，纯解析可单测）', () => {
  it('解析实测 JSON：进程名、可执行文件路径、标题与类名', () => {
    const parsed = parseForegroundJson(REAL_STDOUT)
    expect(parsed).toEqual({
      pid: 30828,
      processName: 'msedge',
      executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      windowTitle: '示例页面 - Microsoft Edge',
      className: 'Chrome_WidgetWin_1',
    })
  })

  it('无前台窗口/空输出/垃圾输出返回 null', () => {
    expect(parseForegroundJson('null')).toBeNull()
    expect(parseForegroundJson('null\r\n')).toBeNull()
    expect(parseForegroundJson('')).toBeNull()
    expect(parseForegroundJson('not-json')).toBeNull()
    expect(parseForegroundJson('{"processName":""}')).toBeNull()
    expect(parseForegroundJson('{"foo":1}')).toBeNull()
  })

  it('容忍 BOM、空行与前置噪声行（取最后一行 JSON）', () => {
    const stdout = `\uFEFF\r\nwarning: something\r\n${REAL_STDOUT}\r\n`
    const parsed = parseForegroundJson(stdout)
    expect(parsed?.processName).toBe('msedge')
    expect(parseForegroundJson(`noise\r\nnull\r\n`)).toBeNull()
  })

  it('归一化：字段清洗、长度上限、非法 pid 忽略', () => {
    expect(normalizeForegroundApp(null)).toBeNull()
    expect(normalizeForegroundApp({ processName: 123 })).toBeNull()
    const dirty = normalizeForegroundApp({
      pid: -5,
      processName: '  notepad.exe\u0000 ',
      executablePath: 'C:\\Windows\\notepad.exe',
      windowTitle: 'x'.repeat(2000),
      className: null,
    })
    expect(dirty?.processName).toBe('notepad.exe')
    expect(dirty?.pid).toBeUndefined()
    expect(dirty?.windowTitle).toHaveLength(512)
    expect(dirty?.className).toBeNull()
    expect(normalizeForegroundApp({ processName: 'a', pid: 0 })?.pid).toBeUndefined()
  })

  it('脚本参数：-EncodedCommand 为 UTF-16LE Base64，脚本只含固定常量（无用户输入）', () => {
    const args = buildPowerShellArgs()
    expect(args).toContain('-NoProfile')
    expect(args).toContain('-NonInteractive')
    const encodedIndex = args.indexOf('-EncodedCommand')
    const encoded = args[encodedIndex + 1] ?? ''
    const decoded = Buffer.from(encoded, 'base64').toString('utf16le')
    expect(decoded).toBe(FOREGROUND_PS_SCRIPT)
    expect(decoded).toContain('GetForegroundWindow')
    expect(decoded).toContain('GetWindowThreadProcessId')
    expect(decoded).toContain('GetClassName')
    expect(decoded).toContain('[Console]::OutputEncoding')
    expect(decoded).toContain("$ProgressPreference = 'SilentlyContinue'")
  })

  it('检测器：调用 powershell.exe 并解析结果', async () => {
    const calls: Array<{ command: string; args: string[]; timeoutMs: number }> = []
    const detector = createForegroundDetector({
      platform: 'win32',
      runner: (command, args, options) => {
        calls.push({ command, args, timeoutMs: options.timeoutMs })
        return Promise.resolve({ stdout: REAL_STDOUT })
      },
    })
    const parsed = await detector.detect()
    expect(parsed?.processName).toBe('msedge')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.command).toBe('powershell.exe')
    expect(calls[0]?.args).toContain('-EncodedCommand')
    expect(calls[0]?.timeoutMs).toBe(3000)
  })

  it('检测器：失败/超时不抛出，返回 null 并回调 onError', async () => {
    const errors: unknown[] = []
    const failing = new ForegroundDetector({
      platform: 'win32',
      runner: () => Promise.reject(new Error('powershell timeout')),
      timeoutMs: 50,
      onError: (error) => errors.push(error),
    })
    await expect(failing.detect()).resolves.toBeNull()
    expect(errors).toHaveLength(1)
    const nullOutput = new ForegroundDetector({ platform: 'win32', runner: () => Promise.resolve({ stdout: 'null\r\n' }) })
    await expect(nullOutput.detect()).resolves.toBeNull()
  })

  it('检测器：非 Windows 平台不调用 PowerShell，返回 null', async () => {
    let called = false
    const detector = new ForegroundDetector({
      platform: 'linux',
      runner: () => {
        called = true
        return Promise.resolve({ stdout: REAL_STDOUT })
      },
    })
    await expect(detector.detect()).resolves.toBeNull()
    expect(called).toBe(false)
  })
})

describe('前台分类 classifyForeground（自身 / 桌面 / 应用）', () => {
  it('常量与归一化：进程名去 .exe/路径/大小写；路径反斜杠转正斜杠并小写', () => {
    expect(DEFAULT_SELF_PROCESS_NAMES).toContain('electron')
    expect(DEFAULT_SELF_PROCESS_NAMES).toContain('km hub')
    expect(DESKTOP_EXPLORER_CLASSES).toEqual(['progman', 'workerw', 'shell_traywnd', 'shell_secondarytraywnd'])
    expect(DESKTOP_SHELL_PROCESS_NAMES).toEqual([
      'shellexperiencehost',
      'searchhost',
      'startmenuexperiencehost',
      'lockapp',
      'textinputhost',
    ])
    expect(normalizeProcessName(' MSEDGE.EXE ')).toBe('msedge')
    expect(normalizeProcessName('C:\\Program Files\\App\\App.exe')).toBe('app')
    expect(normalizeProcessName('')).toBe('')
    expect(normalizeExecutablePath(' C:\\Apps\\App.EXE ')).toBe('c:/apps/app.exe')
    expect(normalizeExecutablePath('   ')).toBeNull()
  })

  it('无前台窗口（null）→ desktop', () => {
    expect(classifyForeground(null, OWN)).toBe('desktop')
    expect(classifyForeground(undefined, OWN)).toBe('desktop')
  })

  it('自身：进程名 electron / KM Hub（含 .exe 与大小写）或可执行文件等于 own.execPath', () => {
    expect(classifyForeground(app({ processName: 'electron', className: 'Chrome_WidgetWin_1' }), OWN)).toBe('self')
    expect(classifyForeground(app({ processName: 'Electron.exe' }), OWN)).toBe('self')
    expect(classifyForeground(app({ processName: 'KM Hub' }), OWN)).toBe('self')
    expect(classifyForeground(app({ processName: 'km hub.exe', executablePath: 'D:\\Other\\km hub.exe' }), OWN)).toBe('self')
    // 进程名不是 electron，但可执行文件路径命中自身（打包/重命名场景）
    expect(classifyForeground(app({ processName: 'some-app', executablePath: 'c:\\apps\\kmhub\\km hub.exe' }), OWN)).toBe('self')
    // 路径大小写/斜杠归一化后比较
    expect(classifyForeground(app({ processName: 'x', executablePath: 'C:/Apps/KMHub/KM Hub.exe' }), OWN)).toBe('self')
  })

  it('自身判定可被 own 覆盖：自定义 execPath/processNames', () => {
    const custom = { execPath: 'C:\\Dev\\electron.exe' }
    expect(classifyForeground(app({ processName: 'electron' }), custom)).toBe('self')
    expect(classifyForeground(app({ processName: 'x', executablePath: 'C:\\Dev\\electron.exe' }), custom)).toBe('self')
    // 仅提供 processNames 空列表：不按默认 electron 名字命中，只按路径
    expect(classifyForeground(app({ processName: 'electron' }), { processNames: [] })).toBe('app')
    expect(classifyForeground(app({ processName: 'my-host', executablePath: 'C:\\My\\host.exe' }), { execPath: 'C:\\My\\host.exe', processNames: [] })).toBe('self')
  })

  it('explorer.exe：桌面/任务栏类 → desktop', () => {
    for (const className of ['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'workerw']) {
      expect(classifyForeground(app({ processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', className }), OWN)).toBe('desktop')
    }
  })

  it('explorer.exe 的资源管理器窗口（CabinetWClass/ExploreWClass 等）仍为 app', () => {
    expect(classifyForeground(app({ processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', className: 'CabinetWClass' }), OWN)).toBe('app')
    expect(classifyForeground(app({ processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', className: 'ExploreWClass' }), OWN)).toBe('app')
    expect(classifyForeground(app({ processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', className: 'MultitaskingViewFrame' }), OWN)).toBe('app')
    expect(classifyForeground(app({ processName: 'explorer', executablePath: 'C:\\Windows\\explorer.exe', className: null }), OWN)).toBe('app')
  })

  it('桌面 shell / 锁屏 / 搜索 / 输入法宿主进程 → desktop', () => {
    for (const processName of ['ShellExperienceHost', 'SearchHost', 'StartMenuExperienceHost', 'LockApp', 'TextInputHost']) {
      expect(classifyForeground(app({ processName, executablePath: 'C:\\Windows\\SystemApps\\x.exe', className: 'Windows.UI.Core.CoreWindow' }), OWN)).toBe('desktop')
    }
    expect(classifyForeground(app({ processName: 'SearchHost.exe', className: 'Windows.UI.Core.CoreWindow' }), OWN)).toBe('desktop')
  })

  it('普通应用 / 未知应用 → app；中文标题不影响分类', () => {
    expect(classifyForeground(app({ processName: 'msedge', executablePath: 'C:\\Edge\\msedge.exe', windowTitle: '中文标题 - 示例', className: 'Chrome_WidgetWin_1' }), OWN)).toBe('app')
    expect(classifyForeground(app({ processName: 'notepad', className: 'Notepad' }), OWN)).toBe('app')
    expect(classifyForeground(app({ processName: 'unknown' }), OWN)).toBe('app')
    // 非 explorer 进程即使类名为 Progman 也不算桌面
    expect(classifyForeground(app({ processName: 'myapp', className: 'Progman' }), OWN)).toBe('app')
    // 既无进程名也无路径：无法识别，按 app（不会被当作桌面误切）
    expect(classifyForeground(app({ processName: '', executablePath: null }), OWN)).toBe('app')
    // 仅路径、无进程名：从路径推导进程名后仍可判定自身/桌面
    expect(classifyForeground(app({ processName: '', executablePath: 'C:\\Apps\\KMHub\\KM Hub.exe' }), OWN)).toBe('self')
  })
})
