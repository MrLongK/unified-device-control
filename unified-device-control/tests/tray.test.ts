import { describe, expect, it } from 'vitest'
import {
  createElectronTrayAdapter,
  TRAY_LABELS,
  TrayController,
  type TrayAdapter,
  type TrayLike,
  type TrayMenuItemSpec,
} from '../electron/main/platform/tray'

class FakeTray implements TrayLike {
  tooltips: string[] = []
  menus: unknown[] = []
  handlers: Record<string, Array<() => void>> = {}
  destroyed = 0
  setToolTip(tooltip: string): void {
    this.tooltips.push(tooltip)
  }
  setContextMenu(menu: unknown): void {
    this.menus.push(menu)
  }
  on(event: 'click' | 'double-click', listener: () => void): void {
    const list = this.handlers[event] ?? []
    list.push(listener)
    this.handlers[event] = list
  }
  destroy(): void {
    this.destroyed += 1
  }
  emit(event: 'click' | 'double-click'): void {
    for (const handler of this.handlers[event] ?? []) handler()
  }
}

class FakeAdapter implements TrayAdapter {
  iconPaths: string[] = []
  menus: TrayMenuItemSpec[][] = []
  menuObjects: unknown[] = []
  tray = new FakeTray()
  createTrayCalls = 0
  throwOnCreate: Error | null = null
  throwOnMenu: Error | null = null
  createTray(iconPath: string): TrayLike {
    this.createTrayCalls += 1
    this.iconPaths.push(iconPath)
    if (this.throwOnCreate) throw this.throwOnCreate
    return this.tray
  }
  createMenu(items: TrayMenuItemSpec[]): unknown {
    if (this.throwOnMenu) throw this.throwOnMenu
    this.menus.push(items)
    const menu = { items }
    this.menuObjects.push(menu)
    return menu
  }
}

function setup(options: { withHub?: boolean; language?: 'zh-Hans' | 'zh-Hant' | 'en' | 'ja'; onError?: (error: unknown) => void } = {}) {
  const adapter = new FakeAdapter()
  const events: string[] = []
  const controller = new TrayController({
    iconPath: 'E:\\App\\resources\\tray-icon.png',
    ...(options.language ? { language: options.language } : {}),
    adapter,
    onShow: () => events.push('show'),
    ...(options.withHub === false ? {} : { onOpenHub: () => events.push('hub') }),
    onQuit: () => events.push('quit'),
    ...(options.onError ? { onError: options.onError } : {}),
  })
  return { adapter, controller, events }
}

describe('托盘薄封装（TrayController，注入适配器）', () => {
  it('创建托盘：传入图标路径、设置 tooltip、构建中文菜单；左键/双击显示主窗口', () => {
    const { adapter, controller, events } = setup()
    expect(controller.created).toBe(false)
    expect(controller.create()).toBe(true)
    expect(controller.created).toBe(true)
    expect(adapter.createTrayCalls).toBe(1)
    expect(adapter.iconPaths).toEqual(['E:\\App\\resources\\tray-icon.png'])
    expect(adapter.tray.tooltips).toEqual(['KM Hub'])
    expect(adapter.menus).toHaveLength(1)
    const labels = adapter.menus[0]?.map((item) => item.label ?? item.type)
    expect(labels).toEqual(['显示 KM Hub', '打开原厂 Hub', 'separator', '退出'])
    expect(adapter.tray.menus).toHaveLength(1)
    expect(adapter.menuObjects[0]).toBe(adapter.tray.menus[0])

    adapter.tray.emit('click')
    adapter.tray.emit('double-click')
    expect(events).toEqual(['show', 'show'])
    // 菜单项回调
    adapter.menus[0]?.[0]?.click?.()
    adapter.menus[0]?.[1]?.click?.()
    adapter.menus[0]?.[3]?.click?.()
    expect(events).toEqual(['show', 'show', 'show', 'hub', 'quit'])
  })

  it('未提供 onOpenHub：菜单不含“打开原厂 Hub”（显示 / 分隔线 / 退出）', () => {
    const { adapter, controller, events } = setup({ withHub: false })
    expect(controller.create()).toBe(true)
    expect(adapter.menus[0]?.map((item) => item.label ?? item.type)).toEqual(['显示 KM Hub', 'separator', '退出'])
    adapter.menus[0]?.[0]?.click?.()
    adapter.menus[0]?.[2]?.click?.()
    expect(events).toEqual(['show', 'quit'])
  })

  it('create/destroy 幂等；destroy 后托盘事件与旧菜单回调不再触发', () => {
    const { adapter, controller, events } = setup()
    expect(controller.create()).toBe(true)
    expect(controller.create()).toBe(true)
    expect(adapter.createTrayCalls).toBe(1)
    const menuTemplate = adapter.menus[0] ?? []
    controller.destroy()
    expect(adapter.tray.destroyed).toBe(1)
    expect(controller.created).toBe(false)
    controller.destroy()
    expect(adapter.tray.destroyed).toBe(1)
    // 销毁后旧 handler 不触发
    adapter.tray.emit('click')
    adapter.tray.emit('double-click')
    menuTemplate[0]?.click?.()
    menuTemplate[3]?.click?.()
    expect(events).toEqual([])
    // 可重新创建
    expect(controller.create()).toBe(true)
    expect(adapter.createTrayCalls).toBe(2)
  })

  it('创建失败：返回 false、不抛出、回调 onError；不留下半成品', () => {
    const errors: unknown[] = []
    const { adapter, controller, events } = setup({ onError: (error) => errors.push(error) })
    adapter.throwOnCreate = new Error('icon missing')
    expect(controller.create()).toBe(false)
    expect(controller.created).toBe(false)
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe('icon missing')
    expect(adapter.tray.destroyed).toBe(0)
    expect(adapter.menus).toHaveLength(0)
    adapter.tray.emit('click')
    expect(events).toEqual([])
  })

  it('菜单构建失败：create 仍成功（托盘存在），回调 onError；更新语言时重试重建', () => {
    const errors: unknown[] = []
    const { adapter, controller } = setup({ onError: (error) => errors.push(error) })
    adapter.throwOnMenu = new Error('menu failed')
    expect(controller.create()).toBe(true)
    expect(controller.created).toBe(true)
    expect(errors).toHaveLength(1)
    expect(adapter.tray.menus).toHaveLength(0)
    adapter.throwOnMenu = null
    controller.updateLanguage('en')
    expect(adapter.tray.menus).toHaveLength(1)
    expect((adapter.menus.at(-1) ?? []).map((item) => item.label ?? item.type)).toEqual([
      'Show KM Hub',
      'Open Original Hub',
      'separator',
      'Quit',
    ])
  })

  it('updateLanguage：四种语言菜单标签正确；同语言不重建；未创建时仅记录语言', () => {
    const { adapter, controller } = setup()
    expect(TRAY_LABELS['zh-Hans']).toEqual({ show: '显示 KM Hub', openHub: '打开原厂 Hub', quit: '退出' })
    expect(TRAY_LABELS['zh-Hant']).toEqual({ show: '顯示 KM Hub', openHub: '開啟原廠 Hub', quit: '結束' })
    expect(TRAY_LABELS.en).toEqual({ show: 'Show KM Hub', openHub: 'Open Original Hub', quit: 'Quit' })
    expect(TRAY_LABELS.ja).toEqual({ show: 'KM Hub を表示', openHub: 'メーカー Hub を開く', quit: '終了' })

    controller.updateLanguage('ja')
    expect(controller.currentLanguage).toBe('ja')
    expect(adapter.menus).toHaveLength(0)
    expect(controller.create()).toBe(true)
    expect((adapter.menus[0] ?? []).map((item) => item.label ?? item.type)).toEqual([
      'KM Hub を表示',
      'メーカー Hub を開く',
      'separator',
      '終了',
    ])
    const menuCount = adapter.menus.length
    controller.updateLanguage('ja')
    expect(adapter.menus.length).toBe(menuCount)
    controller.updateLanguage('zh-Hant')
    expect(adapter.menus.length).toBe(menuCount + 1)
    expect((adapter.menus.at(-1) ?? []).map((item) => item.label ?? item.type)).toEqual([
      '顯示 KM Hub',
      '開啟原廠 Hub',
      'separator',
      '結束',
    ])
  })

  it('回调抛错不逃逸：onShow/onQuit 异常交 onError；onError 自身异常也被吞掉', () => {
    const adapter = new FakeAdapter()
    const errors: unknown[] = []
    const controller = new TrayController({
      iconPath: 'x.png',
      adapter,
      onShow: () => {
        throw new Error('show failed')
      },
      onQuit: () => {
        throw new Error('quit failed')
      },
      onError: (error) => {
        errors.push(error)
        throw new Error('onError boom')
      },
    })
    expect(controller.create()).toBe(true)
    expect(() => adapter.tray.emit('click')).not.toThrow()
    expect(() => (adapter.menus[0]?.[2]?.click ?? (() => undefined))()).not.toThrow()
    expect(errors.map((error) => (error as Error).message)).toEqual(['show failed', 'quit failed'])
  })

  it('createElectronTrayAdapter：注入 Electron 的 Tray/Menu/nativeImage，图标为空时抛错', () => {
    const constructed: unknown[] = []
    const built: unknown[] = []
    class FakeElectronTray extends FakeTray {
      constructor(image: unknown) {
        super()
        constructed.push(image)
      }
    }
    const adapter = createElectronTrayAdapter({
      Tray: FakeElectronTray,
      Menu: {
        buildFromTemplate: (template: unknown[]) => {
          built.push(template)
          return { template }
        },
      },
      nativeImage: {
        createFromPath: (path: string) => ({ isEmpty: () => path === 'missing.png' }),
      },
    })
    const tray = adapter.createTray('E:\\App\\resources\\tray-icon.png')
    expect(tray).toBeInstanceOf(FakeTray)
    expect(constructed).toHaveLength(1)
    const image = constructed[0] as { isEmpty(): boolean }
    expect(image.isEmpty()).toBe(false)
    expect(() => adapter.createTray('missing.png')).toThrow('托盘图标不可用')
    const items: TrayMenuItemSpec[] = [{ label: 'a', click: () => undefined }]
    const menu = adapter.createMenu(items)
    expect(menu).toEqual({ template: items })
    expect(built).toHaveLength(1)
  })
})
