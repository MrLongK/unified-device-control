import { BaseWindow, WebContentsView, shell } from 'electron'
import type { HubEmbedState, OfficialHubEntry } from './registry'
import { attachHubGuards, createHubSession, hubPolicyFor, isAllowedHubUrl } from './session'

export type HubViewPhase = 'idle' | 'loading' | 'ready' | 'fallback'

/** 官方 Hub 运行状态事件（供主进程广播/界面展示；不包含任何设备写入能力）。 */
export interface HubViewState {
  hubId: string | null
  phase: HubViewPhase
  embedState: HubEmbedState | null
  url: string | null
  fallbackOpened: boolean
  message: string
  at: string
}

export type HubStateListener = (state: HubViewState) => void

export interface HubControllerOptions {
  shellOpen?: (url: string) => Promise<void>
  now?: () => string
}

interface OpenView {
  window: BaseWindow
  view: WebContentsView
}

/**
 * 路线 A：每个官方 Hub 一个独立 BaseWindow + WebContentsView + 独立 Session。
 * - 无 preload、无 Node integration、无私有 IPC；
 * - 仅在 embed.state === 'verified' 时内嵌；
 * - 任何加载失败/进程退出/离开白名单/未验证状态都回退到系统浏览器，并广播状态。
 */
export class HubController {
  private readonly shellOpen: (url: string) => Promise<void>
  private readonly now: () => string
  private readonly listeners = new Set<HubStateListener>()
  private readonly views = new Map<string, OpenView>()
  private state: HubViewState

  constructor(options: HubControllerOptions = {}) {
    this.shellOpen = options.shellOpen ?? ((url) => shell.openExternal(url))
    this.now = options.now ?? (() => new Date().toISOString())
    this.state = {
      hubId: null,
      phase: 'idle',
      embedState: null,
      url: null,
      fallbackOpened: false,
      message: '官方 Hub 尚未打开',
      at: this.now(),
    }
  }

  getState(): HubViewState {
    return this.state
  }

  onStateChange(listener: HubStateListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** 打开官方 Hub：已验证则内嵌；否则直接回退系统浏览器。 */
  async open(hub: OfficialHubEntry): Promise<void> {
    if (hub.embed.state !== 'verified') {
      await this.openInSystemBrowser(hub, `未通过内嵌验证（embed.state=${hub.embed.state}）`)
      return
    }
    if (hub.webhid.origins.length === 0 || hub.webhid.vendorIds.length === 0) {
      await this.openInSystemBrowser(hub, '缺少来源或厂商白名单，拒绝内嵌')
      return
    }

    const existing = this.views.get(hub.id)
    if (existing) {
      if (!existing.window.isDestroyed()) {
        existing.window.show()
        existing.window.focus()
      }
      const loading = existing.view.webContents.isLoading()
      this.emit({
        hubId: hub.id,
        phase: loading ? 'loading' : 'ready',
        embedState: hub.embed.state,
        url: existing.view.webContents.getURL() || hub.url,
        fallbackOpened: false,
        message: loading ? `${hub.name} 正在隔离视图中加载` : `${hub.name} 已在隔离视图中打开`,
        at: this.now(),
      })
      return
    }

    this.emit({
      hubId: hub.id,
      phase: 'loading',
      embedState: hub.embed.state,
      url: hub.url,
      fallbackOpened: false,
      message: `正在隔离视图中加载 ${hub.name}`,
      at: this.now(),
    })

    const policy = hubPolicyFor(hub)
    const ses = createHubSession(hub)
    const view = new WebContentsView({
      webPreferences: {
        session: ses,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        spellcheck: false,
        devTools: false,
      },
    })
    const window = new BaseWindow({
      width: 1360,
      height: 900,
      minWidth: 960,
      minHeight: 640,
      show: true,
      title: `${hub.name} — ${hub.brand} 官方 Hub`,
      backgroundColor: '#0f1115',
      autoHideMenuBar: true,
    })
    window.contentView.addChildView(view)

    const resize = (): void => {
      if (window.isDestroyed()) return
      const bounds = window.getContentBounds()
      view.setBounds({ x: 0, y: 0, width: bounds.width, height: bounds.height })
    }
    resize()
    window.on('resize', resize)

    const webContents = view.webContents
    attachHubGuards(webContents, policy)
    let fallbackTriggered = false

    const triggerFallback = (reason: string): void => {
      if (fallbackTriggered) return
      fallbackTriggered = true
      this.destroyView(hub.id)
      void this.openInSystemBrowser(hub, reason)
    }

    webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return
      triggerFallback(`内嵌加载失败（${errorCode} ${errorDescription}）：${validatedURL}`)
    })

    webContents.on('render-process-gone', (_event, details) => {
      triggerFallback(`内嵌渲染进程异常退出：${details.reason}`)
    })

    webContents.on('did-finish-load', () => {
      if (fallbackTriggered) return
      const currentUrl = webContents.getURL()
      if (!isAllowedHubUrl(currentUrl, policy.origin)) {
        triggerFallback(`页面导航离开白名单来源：${currentUrl}`)
        return
      }
      resize()
      this.emit({
        hubId: hub.id,
        phase: 'ready',
        embedState: hub.embed.state,
        url: currentUrl,
        fallbackOpened: false,
        message: `${hub.name} 已在隔离视图中加载（来源仅限 ${hub.origin}）`,
        at: this.now(),
      })
    })

    window.on('closed', () => {
      this.views.delete(hub.id)
      if (!fallbackTriggered) {
        this.emit({
          hubId: hub.id,
          phase: 'idle',
          embedState: hub.embed.state,
          url: hub.url,
          fallbackOpened: false,
          message: `${hub.name} 已关闭`,
          at: this.now(),
        })
      }
    })

    this.views.set(hub.id, { window, view })
    void webContents.loadURL(hub.url).catch((error: unknown) => {
      triggerFallback(`loadURL 失败：${error instanceof Error ? error.message : String(error)}`)
    })
  }

  /** 用户显式选择在系统浏览器打开官方 Hub。 */
  async openInBrowser(hub: OfficialHubEntry): Promise<void> {
    await this.openInSystemBrowser(hub, '用户选择在系统浏览器打开')
  }

  close(hubId: string): void {
    this.destroyView(hubId)
  }

  closeAll(): void {
    for (const hubId of [...this.views.keys()]) this.destroyView(hubId)
  }

  private async openInSystemBrowser(hub: OfficialHubEntry, reason: string): Promise<void> {
    this.emit({
      hubId: hub.id,
      phase: 'fallback',
      embedState: hub.embed.state,
      url: hub.url,
      fallbackOpened: false,
      message: `正在回退系统浏览器：${reason}`,
      at: this.now(),
    })
    try {
      await this.shellOpen(hub.url)
      this.emit({
        hubId: hub.id,
        phase: 'fallback',
        embedState: hub.embed.state,
        url: hub.url,
        fallbackOpened: true,
        message: `已在系统浏览器打开 ${hub.origin}（${reason}）`,
        at: this.now(),
      })
    } catch (error) {
      this.emit({
        hubId: hub.id,
        phase: 'fallback',
        embedState: hub.embed.state,
        url: hub.url,
        fallbackOpened: false,
        message: `系统浏览器打开失败：${error instanceof Error ? error.message : String(error)}（${reason}）`,
        at: this.now(),
      })
    }
  }

  private destroyView(hubId: string): void {
    const entry = this.views.get(hubId)
    if (!entry) return
    this.views.delete(hubId)
    if (!entry.window.isDestroyed()) entry.window.destroy()
  }

  private emit(next: HubViewState): void {
    this.state = next
    for (const listener of this.listeners) {
      try {
        listener(next)
      } catch {
        // 监听器异常不得中断窗口生命周期
      }
    }
  }
}
