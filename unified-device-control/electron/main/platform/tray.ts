/**
 * 系统托盘薄封装（Electron 无关、可注入 Tray/Menu/icon 工厂以便单测；行为在波次二主进程接线）。
 *
 * 菜单：显示 KM Hub / 打开原厂 Hub（可选）/ 退出；左键点击/双击托盘图标 → 显示主窗口。
 * 语言：菜单短标签随设置语言（zh-Hans / zh-Hant / en / ja）切换；updateLanguage 重建菜单。
 *
 * 接线示例（波次二，index.ts）：
 *   import { Tray, Menu, nativeImage } from 'electron'
 *   const trayAdapter = createElectronTrayAdapter({ Tray, Menu, nativeImage })
 *   const trayCtl = new TrayController({ iconPath, language: settings.language, onShow: showMainWindow, onOpenHub: openHubFromTray, onQuit: () => app.quit(), adapter: trayAdapter })
 *   if (!trayCtl.create()) { // 托盘不可用时关闭“关闭最小化到托盘”，避免窗口隐藏后无法恢复 }
 * 说明：创建失败不抛出，返回 false 并回调 onError；由调用方决定降级策略。
 */

export type TrayLanguage = 'zh-Hans' | 'zh-Hant' | 'en' | 'ja'

export interface TrayLabels {
  show: string
  openHub: string
  quit: string
}

export const TRAY_LABELS: Record<TrayLanguage, TrayLabels> = {
  'zh-Hans': { show: '显示 KM Hub', openHub: '打开原厂 Hub', quit: '退出' },
  'zh-Hant': { show: '顯示 KM Hub', openHub: '開啟原廠 Hub', quit: '結束' },
  en: { show: 'Show KM Hub', openHub: 'Open Original Hub', quit: 'Quit' },
  ja: { show: 'KM Hub を表示', openHub: 'メーカー Hub を開く', quit: '終了' },
}

/** 菜单项规格（与 Electron MenuItemConstructorOptions 的 label/type/click 子集兼容）。 */
export interface TrayMenuItemSpec {
  label?: string
  type?: 'normal' | 'separator'
  click?: () => void
}

/** 最小 Tray 行为接口（Electron Tray 的结构子集）。 */
export interface TrayLike {
  setToolTip(tooltip: string): void
  setContextMenu(menu: unknown): void
  on(event: 'click' | 'double-click', listener: () => void): void
  destroy(): void
}

export interface TrayAdapter {
  /** 创建托盘图标；图标不可用时抛错 */
  createTray(iconPath: string): TrayLike
  /** 构建上下文菜单（template 为 TrayMenuItemSpec[]） */
  createMenu(items: TrayMenuItemSpec[]): unknown
}

export interface TrayControllerOptions {
  /** 托盘图标 PNG 路径（开发：join(app.getAppPath(),'resources','tray-icon.png')；打包：join(process.resourcesPath,'tray-icon.png')） */
  iconPath: string
  language?: TrayLanguage
  tooltip?: string
  /** 显示主窗口（并恢复最小化/聚焦） */
  onShow: () => void
  /** 打开原厂 Hub（可选；不传则菜单不出现该项） */
  onOpenHub?: () => void
  /** 退出应用（调用方负责置 quitting=true 后 app.quit） */
  onQuit: () => void
  adapter: TrayAdapter
  onError?: (error: unknown) => void
}

/** 托盘控制器：create/destroy 幂等；菜单/点击行为可单测。 */
export class TrayController {
  private readonly options: TrayControllerOptions
  private tray: TrayLike | null = null
  private language: TrayLanguage

  constructor(options: TrayControllerOptions) {
    this.options = options
    this.language = options.language ?? 'zh-Hans'
  }

  get created(): boolean {
    return this.tray !== null
  }

  get currentLanguage(): TrayLanguage {
    return this.language
  }

  /** 构建当前菜单模板（供测试/检查；不含 Electron 对象）。事件回调绑定到构建时所在的托盘实例，销毁/重建后旧菜单不再触发。 */
  menuTemplate(): TrayMenuItemSpec[] {
    return this.buildMenuItems(this.tray)
  }

  private buildMenuItems(tray: TrayLike | null): TrayMenuItemSpec[] {
    const labels = TRAY_LABELS[this.language]
    const bound = (handler: () => void) => (): void => {
      if (this.tray !== tray || tray === null) return
      this.safeInvoke(handler)
    }
    const items: TrayMenuItemSpec[] = [{ label: labels.show, click: bound(this.options.onShow) }]
    if (this.options.onOpenHub) {
      items.push({ label: labels.openHub, click: bound(this.options.onOpenHub) })
    }
    items.push({ type: 'separator' })
    items.push({ label: labels.quit, click: bound(this.options.onQuit) })
    return items
  }

  /** 创建托盘；已创建则直接返回 true；失败返回 false（不抛出，回调 onError）。 */
  create(): boolean {
    if (this.tray) return true
    let tray: TrayLike | null = null
    try {
      tray = this.options.adapter.createTray(this.options.iconPath)
      tray.setToolTip(this.options.tooltip ?? 'KM Hub')
      tray.on('click', () => {
        if (this.tray === tray) this.safeInvoke(this.options.onShow)
      })
      tray.on('double-click', () => {
        if (this.tray === tray) this.safeInvoke(this.options.onShow)
      })
      this.tray = tray
      this.applyMenu()
      return true
    } catch (error) {
      this.tray = null
      if (tray) {
        try {
          tray.destroy()
        } catch {
          // 忽略销毁异常
        }
      }
      this.reportError(error)
      return false
    }
  }

  /** 销毁托盘（幂等）；销毁后托盘事件不再触发回调。 */
  destroy(): void {
    const tray = this.tray
    this.tray = null
    if (!tray) return
    try {
      tray.destroy()
    } catch (error) {
      this.reportError(error)
    }
  }

  /** 切换菜单语言；已创建时重建上下文菜单。 */
  updateLanguage(language: TrayLanguage): void {
    if (this.language === language) return
    this.language = language
    if (this.tray) this.applyMenu()
  }

  private applyMenu(): void {
    const tray = this.tray
    if (!tray) return
    try {
      const menu = this.options.adapter.createMenu(this.buildMenuItems(tray))
      tray.setContextMenu(menu)
    } catch (error) {
      this.reportError(error)
    }
  }

  private safeInvoke(handler: () => void): void {
    try {
      handler()
    } catch (error) {
      this.reportError(error)
    }
  }

  private reportError(error: unknown): void {
    try {
      this.options.onError?.(error)
    } catch {
      // onError 自身异常不影响托盘
    }
  }
}

/** Electron 主进程适配器类型（只取用到的成员，避免 tray.ts 直接 import electron）。 */
export interface ElectronTrayDeps {
  Tray: new (image: unknown) => TrayLike
  Menu: { buildFromTemplate(template: unknown[]): unknown }
  nativeImage: {
    createFromPath(path: string): { isEmpty(): boolean }
  }
}

/** 用 Electron 的 Tray/Menu/nativeImage 构造适配器（index.ts 中传入真实对象；单测不触碰 Electron）。 */
export function createElectronTrayAdapter(deps: ElectronTrayDeps): TrayAdapter {
  return {
    createTray(iconPath: string): TrayLike {
      const image = deps.nativeImage.createFromPath(iconPath)
      if (image.isEmpty()) throw new Error(`托盘图标不可用: ${iconPath}`)
      return new deps.Tray(image)
    },
    createMenu(items: TrayMenuItemSpec[]): unknown {
      return deps.Menu.buildFromTemplate(items)
    },
  }
}
