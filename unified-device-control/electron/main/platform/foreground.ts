/**
 * 前台窗口检测（Windows）：通过常驻脚本调用 user32 GetForegroundWindow + GetWindowThreadProcessId，
 * 再解析进程名与可执行文件路径。只读取当前前台窗口，不枚举后台进程、不注入其它进程。
 *
 * 设计：
 * - 纯解析函数可单测；PowerShell 通过常量脚本 + -EncodedCommand 调用（无用户输入拼接，无 shell 解释）；
 * - 单次调用实测约 0.24s（2026-12-19 本机）；失败/超时/非 Windows 一律返回 null，不抛出；
 * - 不依赖原生模块；检测频率由调用方（AutomationController）控制。
 */
import { execFile } from 'node:child_process'

export interface ForegroundApp {
  pid?: number
  /** 进程名（Get-Process.ProcessName，如 msedge、notepad；不带 .exe） */
  processName: string
  /** 可执行文件完整路径；受权限限制时可能缺失 */
  executablePath: string | null
  windowTitle: string | null
  className: string | null
}

const MAX_PROCESS_NAME_LENGTH = 128
const MAX_PATH_LENGTH = 1024
const MAX_TEXT_LENGTH = 512

export const FOREGROUND_PS_SCRIPT = [
  "$ProgressPreference = 'SilentlyContinue'",
  "$ErrorActionPreference = 'Stop'",
  'Add-Type @"',
  'using System;',
  'using System.Runtime.InteropServices;',
  'using System.Text;',
  'public static class KmHubFg {',
  '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
  '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);',
  '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);',
  '}',
  '"@',
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  '$h = [KmHubFg]::GetForegroundWindow()',
  'if ($h -eq [IntPtr]::Zero) { Write-Output "null"; exit 0 }',
  '$fgPid = [uint32]0',
  '[void][KmHubFg]::GetWindowThreadProcessId($h, [ref]$fgPid)',
  '$title = New-Object System.Text.StringBuilder 512',
  '[void][KmHubFg]::GetWindowText($h, $title, 512)',
  '$cls = New-Object System.Text.StringBuilder 256',
  '[void][KmHubFg]::GetClassName($h, $cls, 256)',
  '$proc = Get-Process -Id $fgPid -ErrorAction SilentlyContinue',
  "$path = ''",
  'if ($proc) { try { $path = [string]$proc.Path } catch { $path = \'\' } }',
  '$out = [ordered]@{',
  '  pid = [int]$fgPid',
  "  processName = if ($proc) { [string]$proc.ProcessName } else { '' }",
  '  executablePath = $path',
  '  windowTitle = $title.ToString()',
  '  className = $cls.ToString()',
  '}',
  '$out | ConvertTo-Json -Compress',
].join('\n')

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const cleaned = value.replace(/\0/g, '').trim()
  if (cleaned.length === 0) return null
  return cleaned.slice(0, maxLength)
}

/** 归一化 PowerShell/JSON 解析结果；缺少 processName 返回 null。 */
export function normalizeForegroundApp(raw: unknown): ForegroundApp | null {
  if (raw === null || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const processName = cleanText(record.processName, MAX_PROCESS_NAME_LENGTH)
  if (!processName) return null
  const pidRaw = record.pid
  const pid = typeof pidRaw === 'number' && Number.isInteger(pidRaw) && pidRaw > 0 ? pidRaw : undefined
  return {
    ...(pid !== undefined ? { pid } : {}),
    processName,
    executablePath: cleanText(record.executablePath, MAX_PATH_LENGTH),
    windowTitle: cleanText(record.windowTitle, MAX_TEXT_LENGTH),
    className: cleanText(record.className, MAX_PROCESS_NAME_LENGTH),
  }
}

/* ---------------- 前台过滤：自身窗口 / 桌面 shell（classifyForeground） ---------------- */

export type ForegroundKind = 'self' | 'desktop' | 'app'

/** 自身进程识别参数：调用方传 { execPath: process.execPath }；processNames 缺省用 DEFAULT_SELF_PROCESS_NAMES。 */
export interface OwnProcessIdentity {
  execPath?: string | null
  processNames?: readonly string[]
}

/** 默认视为 KM Hub 自身的进程名（小写、不带 .exe；含开发模式 electron 与打包后的 KM Hub）。 */
export const DEFAULT_SELF_PROCESS_NAMES: readonly string[] = ['electron', 'km hub', 'kmhub', 'km-hub']

/** explorer.exe 中代表桌面/任务栏的窗口类（小写）；其余类（如 CabinetWClass/ExploreWClass）仍算应用。 */
export const DESKTOP_EXPLORER_CLASSES: readonly string[] = [
  'progman',
  'workerw',
  'shell_traywnd',
  'shell_secondarytraywnd',
]

/** 桌面 shell / 锁屏 / 输入法宿主等系统界面进程（小写、不带 .exe）：视为桌面，不触发应用切换。 */
export const DESKTOP_SHELL_PROCESS_NAMES: readonly string[] = [
  'shellexperiencehost',
  'searchhost',
  'startmenuexperiencehost',
  'lockapp',
  'textinputhost',
]

/** 进程名归一化：去引号/路径，小写，去 .exe，去首尾空白。 */
export function normalizeProcessName(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim().replace(/^"|"$/g, '')
  if (trimmed.length === 0) return ''
  const base = trimmed.split(/[\\/]/).pop() ?? trimmed
  return base.toLowerCase().replace(/\.exe$/i, '').trim()
}

/** 可执行文件路径归一化：去引号、去空白、反斜杠转正斜杠、小写；空返回 null。 */
export function normalizeExecutablePath(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().replace(/^"|"$/g, '').replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase()
  return trimmed.length > 0 ? trimmed : null
}

/**
 * 前台窗口分类（纯函数）：
 * - 'self'：KM Hub 自身窗口（可执行文件等于 own.execPath，或进程名为 electron / KM Hub 等）；
 * - 'desktop'：桌面/任务栏/开始菜单/搜索/锁屏/输入法宿主，或没有前台窗口（app 为 null）；
 * - 'app'：其余应用（含 explorer 的文件资源管理器窗口 CabinetWClass/ExploreWClass）。
 */
export function classifyForeground(
  app: ForegroundApp | null | undefined,
  own: OwnProcessIdentity = {},
): ForegroundKind {
  if (!app) return 'desktop'
  const exe = normalizeExecutablePath(app.executablePath)
  const processName = normalizeProcessName(app.processName) || normalizeProcessName(exe ?? '')
  const className = (app.className ?? '').trim().toLowerCase()
  if (processName.length === 0 && exe === null) return 'app'

  // 1) 自身窗口：进程名或可执行文件路径命中自身
  const selfNames = new Set(
    (own.processNames ?? DEFAULT_SELF_PROCESS_NAMES)
      .map((name) => normalizeProcessName(name))
      .filter((name) => name.length > 0),
  )
  if (processName.length > 0 && selfNames.has(processName)) return 'self'
  const ownExe = normalizeExecutablePath(own.execPath)
  if (ownExe !== null && exe !== null && exe === ownExe) return 'self'

  // 2) 桌面 / 系统 shell
  if (processName.length > 0 && DESKTOP_SHELL_PROCESS_NAMES.includes(processName)) return 'desktop'
  if (processName === 'explorer') {
    return DESKTOP_EXPLORER_CLASSES.includes(className) ? 'desktop' : 'app'
  }

  // 3) 其余应用
  return 'app'
}

/** 解析检测脚本 stdout：单行 JSON 或 `null`；容忍前后空行/控制台噪声（取最后一行 JSON）。 */
export function parseForegroundJson(stdout: string): ForegroundApp | null {
  const text = stdout.replace(/^\uFEFF/, '').trim()
  if (text.length === 0) return null
  const candidate = text === 'null' ? 'null' : text
  if (candidate === 'null') return null
  let raw: unknown
  try {
    raw = JSON.parse(candidate)
  } catch {
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    const last = lines[lines.length - 1]
    if (!last || last === 'null') return null
    try {
      raw = JSON.parse(last)
    } catch {
      return null
    }
  }
  return normalizeForegroundApp(raw)
}

export function buildPowerShellArgs(script: string = FOREGROUND_PS_SCRIPT): string[] {
  return [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64'),
  ]
}

export interface CommandResult {
  stdout: string
  stderr?: string
}

export type CommandRunner = (
  command: string,
  args: string[],
  options: { timeoutMs: number },
) => Promise<CommandResult>

export interface ForegroundDetectorOptions {
  runner?: CommandRunner
  platform?: NodeJS.Platform
  timeoutMs?: number
  onError?: (error: unknown) => void
}

export const FOREGROUND_TIMEOUT_DEFAULT_MS = 3000
export const FOREGROUND_POLL_DEFAULT_MS = 1500

function defaultRunner(command: string, args: string[], options: { timeoutMs: number }): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: options.timeoutMs, windowsHide: true, encoding: 'utf8', maxBuffer: 64 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(error instanceof Error ? error : new Error('PowerShell 前台检测调用失败'))
          return
        }
        resolve({ stdout, stderr })
      },
    )
  })
}

export class ForegroundDetector {
  private readonly runner: CommandRunner
  private readonly platform: NodeJS.Platform
  private readonly timeoutMs: number
  private readonly onError: ((error: unknown) => void) | undefined

  constructor(options: ForegroundDetectorOptions = {}) {
    this.runner = options.runner ?? defaultRunner
    this.platform = options.platform ?? process.platform
    this.timeoutMs = options.timeoutMs ?? FOREGROUND_TIMEOUT_DEFAULT_MS
    this.onError = options.onError
  }

  /** 单次检测：成功返回前台应用；失败/超时/无前台窗口/非 Windows 返回 null（不抛出）。 */
  async detect(): Promise<ForegroundApp | null> {
    if (this.platform !== 'win32') return null
    try {
      const result = await this.runner('powershell.exe', buildPowerShellArgs(), { timeoutMs: this.timeoutMs })
      return parseForegroundJson(result.stdout)
    } catch (error) {
      this.onError?.(error)
      return null
    }
  }
}

export function createForegroundDetector(options: ForegroundDetectorOptions = {}): ForegroundDetector {
  return new ForegroundDetector(options)
}
