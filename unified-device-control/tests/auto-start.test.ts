import { describe, expect, it } from 'vitest'
import {
  AutoStartController,
  buildLoginItemSettings,
  isAutoStartSupported,
  type AutoStartLaunchContext,
  type LoginItemApi,
  type LoginItemSettingsInput,
} from '../electron/main/platform/auto-start'

const winContext: AutoStartLaunchContext = {
  platform: 'win32',
  execPath: 'C:\\Apps\\KMHub\\KM Hub.exe',
  appPath: 'C:\\Apps\\KMHub\\resources\\app.asar',
  isPackaged: true,
}

class FakeLoginApi implements LoginItemApi {
  lastSettings: LoginItemSettingsInput | null = null
  state = false
  throwOnSet: Error | null = null
  ignoreSet = false
  throwOnGet: Error | null = null
  setCalls: LoginItemSettingsInput[] = []
  getCalls: Array<{ path?: string; args?: string[] } | undefined> = []

  setLoginItemSettings(settings: LoginItemSettingsInput): void {
    this.setCalls.push(settings)
    this.lastSettings = settings
    if (this.throwOnSet) throw this.throwOnSet
    if (!this.ignoreSet) this.state = settings.openAtLogin
  }

  getLoginItemSettings(options?: { path?: string; args?: string[] }): { openAtLogin: boolean } {
    this.getCalls.push(options)
    if (this.throwOnGet) throw this.throwOnGet
    return { openAtLogin: this.state }
  }
}

describe('开机自启动封装（auto-start）', () => {
  it('Windows 打包版：指定应用 exe，无额外参数；开发版：electron + 应用目录参数', () => {
    expect(buildLoginItemSettings(true, winContext)).toEqual({
      openAtLogin: true,
      path: 'C:\\Apps\\KMHub\\KM Hub.exe',
    })
    const dev = buildLoginItemSettings(true, {
      ...winContext,
      isPackaged: false,
      execPath: 'C:\\Dev\\electron.exe',
      appPath: 'E:\\Data\\DSH-Work\\Workspace-KM Hub\\unified-device-control',
      extraArgs: ['--hidden'],
    })
    expect(dev).toEqual({
      openAtLogin: true,
      path: 'C:\\Dev\\electron.exe',
      args: ['E:\\Data\\DSH-Work\\Workspace-KM Hub\\unified-device-control', '--hidden'],
    })
    expect(buildLoginItemSettings(false, winContext)).toEqual({ openAtLogin: false, path: 'C:\\Apps\\KMHub\\KM Hub.exe' })
    expect(buildLoginItemSettings(true, { ...winContext, platform: 'darwin' })).toEqual({ openAtLogin: true })
    expect(isAutoStartSupported('win32')).toBe(true)
    expect(isAutoStartSupported('darwin')).toBe(true)
    expect(isAutoStartSupported('linux')).toBe(false)
  })

  it('启用：写入登录项并回读一致 → ok=true', () => {
    const api = new FakeLoginApi()
    const controller = new AutoStartController(api, winContext)
    expect(controller.read()).toEqual({ openAtLogin: false })
    expect(api.getCalls.at(-1)).toEqual({ path: winContext.execPath })
    const applied = controller.apply(true)
    expect(applied).toEqual({ ok: true, openAtLogin: true })
    expect(api.setCalls).toHaveLength(1)
    expect(api.lastSettings).toMatchObject({ openAtLogin: true, path: winContext.execPath })
    expect(controller.read()).toEqual({ openAtLogin: true })
    // Windows 回读必须带与写入一致的 path/args（开发模式含应用目录与 --hidden）
    const devApi = new FakeLoginApi()
    const devController = new AutoStartController(devApi, {
      ...winContext,
      isPackaged: false,
      execPath: 'C:\\Dev\\electron.exe',
      appPath: 'E:\\Data\\DSH-Work\\Workspace-KM Hub\\unified-device-control',
      extraArgs: ['--hidden'],
    })
    expect(devController.apply(true).ok).toBe(true)
    expect(devApi.getCalls.at(-1)).toEqual({
      path: 'C:\\Dev\\electron.exe',
      args: ['E:\\Data\\DSH-Work\\Workspace-KM Hub\\unified-device-control', '--hidden'],
    })
    expect(devApi.setCalls[0]).toEqual({
      openAtLogin: true,
      path: 'C:\\Dev\\electron.exe',
      args: ['E:\\Data\\DSH-Work\\Workspace-KM Hub\\unified-device-control', '--hidden'],
    })
    const disabled = controller.apply(false)
    expect(disabled).toEqual({ ok: true, openAtLogin: false })
    expect(controller.sync(true).ok).toBe(true)
  })

  it('写入抛错：ok=false 并带错误信息，不抛出', () => {
    const api = new FakeLoginApi()
    api.throwOnSet = new Error('registry denied')
    const result = new AutoStartController(api, winContext).apply(true)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('registry denied')
    expect(result.openAtLogin).toBe(false)
  })

  it('写入成功但回读不一致：ok=false（不谎报成功）', () => {
    const api = new FakeLoginApi()
    api.ignoreSet = true
    const result = new AutoStartController(api, winContext).apply(true)
    expect(result.ok).toBe(false)
    expect(result.openAtLogin).toBe(false)
    expect(result.error).toContain('不一致')
  })

  it('读取失败：read 返回 false+error；apply 回读失败判失败', () => {
    const api = new FakeLoginApi()
    api.throwOnGet = new Error('get failed')
    const controller = new AutoStartController(api, winContext)
    expect(controller.read()).toEqual({ openAtLogin: false, error: 'get failed' })
    const result = controller.apply(true)
    expect(result.ok).toBe(false)
    expect(result.error).toBe('get failed')
  })

  it('Linux 不支持：ok=false 且不调用系统 API；macOS 开发模式不写入登录项', () => {
    const api = new FakeLoginApi()
    const linux = new AutoStartController(api, { ...winContext, platform: 'linux' })
    expect(linux.apply(true)).toEqual({ ok: false, openAtLogin: false, error: '当前平台不支持开机自启动' })
    expect(api.setCalls).toHaveLength(0)
    const macDev = new AutoStartController(api, { ...winContext, platform: 'darwin', isPackaged: false })
    const macResult = macDev.apply(true)
    expect(macResult.ok).toBe(false)
    expect(macResult.error).toBe('开发模式不写入登录项')
    expect(api.setCalls).toHaveLength(0)
    // 关闭自启动（不写登录项）在 macOS 开发模式允许，用于确保移除；回读不传 Windows 的 path/args
    expect(macDev.apply(false).ok).toBe(true)
    expect(api.getCalls.at(-1)).toEqual({})
  })
})
