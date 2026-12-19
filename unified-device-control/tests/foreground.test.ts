import { describe, expect, it } from 'vitest'
import {
  buildPowerShellArgs,
  createForegroundDetector,
  FOREGROUND_PS_SCRIPT,
  ForegroundDetector,
  normalizeForegroundApp,
  parseForegroundJson,
} from '../electron/main/platform/foreground'

// 2026-12-19 本机 PowerShell 实测输出（Edge 为前台窗口）
const REAL_STDOUT =
  '{"pid":30828,"processName":"msedge","executablePath":"C:\\\\Program Files (x86)\\\\Microsoft\\\\Edge\\\\Application\\\\msedge.exe","windowTitle":"示例页面 - Microsoft Edge","className":"Chrome_WidgetWin_1"}'

describe('前台窗口检测（Windows PowerShell，纯解析可单测）', () => {
  it('解析实测 JSON：进程名、可执行文件路径、标题与类名', () => {
    const app = parseForegroundJson(REAL_STDOUT)
    expect(app).toEqual({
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
    const app = parseForegroundJson(stdout)
    expect(app?.processName).toBe('msedge')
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
    const app = await detector.detect()
    expect(app?.processName).toBe('msedge')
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
