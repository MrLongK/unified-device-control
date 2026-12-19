import { WebContentsView, shell } from 'electron'
import type { BrowserWindow } from 'electron'
import type { HubViewportBounds } from '../../shared/contracts'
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
  hub: OfficialHubEntry
  window: BrowserWindow
  view: WebContentsView
}

/**
 * 路线 A：每个官方 Hub 使用独立内存 Session + WebContentsView，并嵌入 KM Hub 主窗口工作区
 * （通过 Renderer 量测的工作区 bounds 定位，不在独立窗口打开）。
 * - 无 preload、无 Node integration、无私有 IPC；
 * - 仅在 embed.state === 'verified' 时内嵌；
 * - 任何加载失败/进程退出/离开白名单/未验证状态都回退到系统浏览器，并广播状态。
 */
export class HubController {
  private readonly shellOpen: (url: string) => Promise<void>
  private readonly now: () => string
  private readonly listeners = new Set<HubStateListener>()
  private readonly views = new Map<string, OpenView>()
  private hostWindow: BrowserWindow | null = null
  private viewport: { hubId: string; bounds: HubViewportBounds } | null = null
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

  /** 将官方 Hub 视图挂到主窗口的 contentView；在窗口销毁时清理所有内嵌视图。 */
  attachHostWindow(window: BrowserWindow): void {
    this.hostWindow = window
    window.once('closed', () => {
      if (this.hostWindow !== window) return
      this.hostWindow = null
      this.closeAll()
    })
  }

  /**
   * Renderer 量测主工作区（顶栏之下、侧栏右侧）并发送 bounds；null 表示隐藏。
   * 主进程会按主窗口内容区域裁剪，防止越界覆盖顶栏/侧栏。
   */
  setViewport(hubId: string, bounds: HubViewportBounds | null): void {
    if (!bounds) {
      this.viewport = null
      const entry = this.views.get(hubId)
      if (entry) this.hideView(entry.view)
      return
    }
    this.viewport = { hubId, bounds }
    for (const [id, entry] of this.views) {
      if (id === hubId) this.applyViewport(entry)
      else this.hideView(entry.view)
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

  /** 打开官方 Hub：已验证则嵌入主窗口；否则直接回退系统浏览器。 */
  async open(hub: OfficialHubEntry): Promise<void> {
    if (hub.embed.state !== 'verified') {
      await this.openInSystemBrowser(hub, '未通过内嵌验证（embed.state=' + hub.embed.state + '）')
      return
    }
    if (hub.webhid.origins.length === 0 || hub.webhid.vendorIds.length === 0) {
      await this.openInSystemBrowser(hub, '缺少来源或厂商白名单，拒绝内嵌')
      return
    }

    const existing = this.views.get(hub.id)
    if (existing) {
      if (!existing.window.isDestroyed()) {
        const loading = existing.view.webContents.isLoading()
        if (loading) this.hideView(existing.view)
        else this.applyViewport(existing)
        this.emit({
          hubId: hub.id,
          phase: loading ? 'loading' : 'ready',
          embedState: hub.embed.state,
          url: existing.view.webContents.getURL() || hub.url,
          fallbackOpened: false,
          message: loading ? hub.name + ' 正在隔离视图中加载' : hub.name + ' 已在隔离视图中打开',
          at: this.now(),
        })
        return
      }
      this.views.delete(hub.id)
    }

    const host = this.hostWindow
    if (!host || host.isDestroyed()) {
      await this.openInSystemBrowser(hub, '主窗口未就绪，无法内嵌原厂 Hub')
      return
    }

    this.emit({
      hubId: hub.id,
      phase: 'loading',
      embedState: hub.embed.state,
      url: hub.url,
      fallbackOpened: false,
      message: '正在隔离视图中加载 ' + hub.name,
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
    host.contentView.addChildView(view)
    try {
      view.setBackgroundColor('#090b0d')
    } catch {
      // 背景色非关键路径；失败不影响隔离加载
    }

    const entry: OpenView = { hub, window: host, view }
    this.views.set(hub.id, entry)
    this.applyViewport(entry)
    const webContents = view.webContents
    attachHubGuards(webContents, policy)
    let fallbackTriggered = false

    const triggerFallback = (reason: string): void => {
      if (fallbackTriggered) return
      if (!this.views.has(hub.id)) return
      fallbackTriggered = true
      this.destroyView(hub.id)
      void this.openInSystemBrowser(hub, reason)
    }

    webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return
      triggerFallback('内嵌加载失败（' + errorCode + ' ' + errorDescription + '）：' + validatedURL)
    })

    webContents.on('render-process-gone', (_event, details) => {
      triggerFallback('内嵌渲染进程异常退出：' + details.reason)
    })

    let readyEmitted = false
    const markReady = (): void => {
      if (fallbackTriggered || readyEmitted) return
      const currentUrl = webContents.getURL()
      if (!currentUrl) return
      if (!isAllowedHubUrl(currentUrl, policy.origin)) {
        triggerFallback('页面导航离开白名单来源：' + currentUrl)
        return
      }
      readyEmitted = true
      this.applyViewport(entry)
      this.emit({
        hubId: hub.id,
        phase: 'ready',
        embedState: hub.embed.state,
        url: currentUrl,
        fallbackOpened: false,
        message: hub.name + ' 已在隔离视图中加载（来源仅限 ' + hub.origin + '）',
        at: this.now(),
      })
    }
    webContents.on('dom-ready', markReady)
    webContents.on('did-finish-load', markReady)

    void webContents.loadURL(hub.url).catch((error: unknown) => {
      triggerFallback('loadURL 失败：' + (error instanceof Error ? error.message : String(error)))
    })
  }

  /** 用户显式选择在系统浏览器打开官方 Hub。 */
  async openInBrowser(hub: OfficialHubEntry): Promise<void> {
    this.destroyView(hub.id)
    await this.openInSystemBrowser(hub, '用户选择在系统浏览器打开')
  }

  close(hubId: string): void {
    const entry = this.views.get(hubId)
    if (!entry) return
    this.destroyView(hubId)
    this.emit({
      hubId,
      phase: 'idle',
      embedState: entry.hub.embed.state,
      url: entry.hub.url,
      fallbackOpened: false,
      message: entry.hub.name + ' 已关闭',
      at: this.now(),
    })
  }

  closeAll(): void {
    for (const hubId of [...this.views.keys()]) this.destroyView(hubId)
    this.viewport = null
  }

  private hideView(view: WebContentsView): void {
    view.setVisible(false)
  }

  private applyViewport(entry: OpenView): void {
    if (!this.viewport || this.viewport.hubId !== entry.hub.id) {
      this.hideView(entry.view)
      return
    }
    if (entry.window.isDestroyed()) return
    const contentSize = entry.window.getContentSize()
    const contentWidth = contentSize[0] ?? 0
    const contentHeight = contentSize[1] ?? 0
    const bounds = this.viewport.bounds
    const x = Math.max(0, Math.min(Math.round(bounds.x), contentWidth))
    const y = Math.max(0, Math.min(Math.round(bounds.y), contentHeight))
    const width = Math.max(0, Math.min(Math.round(bounds.width), contentWidth - x))
    const height = Math.max(0, Math.min(Math.round(bounds.height), contentHeight - y))
    if (width <= 0 || height <= 0) {
      this.hideView(entry.view)
      return
    }
    entry.view.setBounds({ x, y, width, height })
    entry.view.setVisible(true)
  }

  private async openInSystemBrowser(hub: OfficialHubEntry, reason: string): Promise<void> {
    this.emit({
      hubId: hub.id,
      phase: 'fallback',
      embedState: hub.embed.state,
      url: hub.url,
      fallbackOpened: false,
      message: '正在回退系统浏览器：' + reason,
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
        message: '已在系统浏览器打开 ' + hub.origin + '（' + reason + '）',
        at: this.now(),
      })
    } catch (error) {
      this.emit({
        hubId: hub.id,
        phase: 'fallback',
        embedState: hub.embed.state,
        url: hub.url,
        fallbackOpened: false,
        message: '系统浏览器打开失败：' + (error instanceof Error ? error.message : String(error)) + '（' + reason + '）',
        at: this.now(),
      })
    }
  }

  private destroyView(hubId: string): void {
    const entry = this.views.get(hubId)
    if (!entry) return
    this.views.delete(hubId)
    if (this.viewport?.hubId === hubId) this.viewport = null
    try {
      if (!entry.window.isDestroyed()) entry.window.contentView.removeChildView(entry.view)
    } catch {
      // 窗口关闭过程中 contentView 可能已不可用
    }
    try {
      if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close()
    } catch {
      // webContents 可能已随窗口销毁
    }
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
