/**
 * 开机自启动同步封装（Windows 优先；macOS 仅打包版；Linux 不支持由调用方标注）。
 * 不直接 import electron：由主进程注入 Electron app（结构兼容 LoginItemApi）或测试注入伪实现。
 * 默认关闭；开关值来自 AppSettingsStore.autoStart。
 */

export interface LoginItemSettingsInput {
  openAtLogin: boolean
  path?: string
  args?: string[]
  openAsHidden?: boolean
}

export interface LoginItemSettingsResult {
  openAtLogin: boolean
}

/** Electron app 的最小结构接口（便于单测注入）。 */
export interface LoginItemApi {
  setLoginItemSettings(settings: LoginItemSettingsInput): void
  getLoginItemSettings(options?: { path?: string; args?: string[] }): LoginItemSettingsResult
}

export interface AutoStartLaunchContext {
  platform: NodeJS.Platform
  /** 当前可执行文件（开发模式为 electron.exe；打包后为应用 exe） */
  execPath: string
  /** 应用目录（app.getAppPath()）；开发模式作为启动参数传入 */
  appPath: string
  isPackaged: boolean
  extraArgs?: string[]
}

export interface AutoStartApplyResult {
  ok: boolean
  openAtLogin: boolean
  error?: string
}

export function isAutoStartSupported(platform: NodeJS.Platform): boolean {
  return platform === 'win32' || platform === 'darwin'
}

/** 生成 setLoginItemSettings 入参：Windows 指定可执行文件与参数；开发模式把应用目录作为参数。 */
export function buildLoginItemSettings(
  enabled: boolean,
  context: AutoStartLaunchContext,
): LoginItemSettingsInput {
  if (context.platform === 'win32') {
    const args = context.isPackaged
      ? [...(context.extraArgs ?? [])]
      : [context.appPath, ...(context.extraArgs ?? [])]
    return {
      openAtLogin: enabled,
      path: context.execPath,
      ...(args.length > 0 ? { args } : {}),
    }
  }
  return { openAtLogin: enabled }
}

export class AutoStartController {
  constructor(
    private readonly api: LoginItemApi,
    private readonly context: AutoStartLaunchContext,
  ) {}

  /** Windows 回读查询参数：与写入的 path/args 完全一致（否则 Electron 按默认 argv 比较会误报未写入）。 */
  private queryOptions(): { path?: string; args?: string[] } {
    if (this.context.platform !== 'win32') return {}
    const built = buildLoginItemSettings(true, this.context)
    return { ...(built.path !== undefined ? { path: built.path } : {}), ...(built.args !== undefined ? { args: built.args } : {}) }
  }

  /** 读取当前登录项状态；读取失败返回 false 并带错误信息。 */
  read(): { openAtLogin: boolean; error?: string } {
    try {
      return { openAtLogin: this.api.getLoginItemSettings(this.queryOptions()).openAtLogin === true }
    } catch (error) {
      return { openAtLogin: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /** 应用期望值并回读核对；失败不抛出，返回 ok=false + 错误原因。 */
  apply(enabled: boolean): AutoStartApplyResult {
    if (!isAutoStartSupported(this.context.platform)) {
      return { ok: false, openAtLogin: false, error: '当前平台不支持开机自启动' }
    }
    if (this.context.platform === 'darwin' && enabled && !this.context.isPackaged) {
      return { ok: false, openAtLogin: false, error: '开发模式不写入登录项' }
    }
    const settings = buildLoginItemSettings(enabled, this.context)
    try {
      this.api.setLoginItemSettings(settings)
    } catch (error) {
      return {
        ok: false,
        openAtLogin: this.read().openAtLogin,
        error: error instanceof Error ? error.message : String(error),
      }
    }
    const after = this.read()
    const ok = after.error === undefined && after.openAtLogin === enabled
    return {
      ok,
      openAtLogin: after.openAtLogin,
      ...(after.error !== undefined ? { error: after.error } : {}),
      ...(ok ? {} : { error: after.error ?? '登录项状态与期望不一致' }),
    }
  }

  /** 同步到期望值（幂等）；与 apply 相同，语义化供设置/启动流程调用。 */
  sync(enabled: boolean): AutoStartApplyResult {
    return this.apply(enabled)
  }
}
