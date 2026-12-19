import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  shell: { openExternal: vi.fn(() => Promise.resolve()) },
  session: { fromPartition: vi.fn() },
  BaseWindow: class {},
  WebContentsView: class {},
}))

import { HubController } from '../electron/main/hub/controller'
import { ATK_HUB_ENTRY, type OfficialHubEntry } from '../electron/main/hub/registry'
import type { HubViewState } from '../electron/shared/contracts'

const base = ATK_HUB_ENTRY
const fallbackOnly: OfficialHubEntry = { ...base, embed: { ...base.embed, state: 'fallback-only' } }

function pushOpener(opened: string[]): (url: string) => Promise<void> {
  return (url) => {
    opened.push(url)
    return Promise.resolve()
  }
}

describe('HubController 外部回退与状态广播', () => {
  it('fallback-only Hub 不创建内嵌窗口，调用系统浏览器并广播回退状态', async () => {
    const opened: string[] = []
    const events: HubViewState[] = []
    const controller = new HubController({ shellOpen: pushOpener(opened), now: () => 't' })
    controller.onStateChange((state) => events.push(state))
    await controller.open(fallbackOnly)
    expect(opened).toEqual(['https://hub.atk.pro/'])
    expect(events.map((event) => event.phase)).toEqual(['fallback', 'fallback'])
    expect(events[1]).toMatchObject({
      hubId: 'atk-hub',
      embedState: 'fallback-only',
      fallbackOpened: true,
    })
    expect(events[1]?.message).toContain('已在系统浏览器打开')
    expect(controller.getState()).toMatchObject({ phase: 'fallback', fallbackOpened: true })
  })

  it('系统浏览器打开失败时广播 fallbackOpened=false 并说明原因', async () => {
    const events: HubViewState[] = []
    const controller = new HubController({
      shellOpen: () => Promise.reject(new Error('no browser')),
      now: () => 't',
    })
    controller.onStateChange((state) => events.push(state))
    await controller.open(fallbackOnly)
    const latest = events[events.length - 1]
    expect(latest).toMatchObject({ phase: 'fallback', fallbackOpened: false })
    expect(latest?.message).toContain('系统浏览器打开失败：no browser')
    expect(controller.getState().fallbackOpened).toBe(false)
  })

  it('已验证 Hub 但白名单为空时拒绝内嵌并回退系统浏览器', async () => {
    const opened: string[] = []
    const events: HubViewState[] = []
    const noVendor: OfficialHubEntry = { ...base, webhid: { ...base.webhid, vendorIds: [] } }
    const controller = new HubController({ shellOpen: pushOpener(opened), now: () => 't' })
    controller.onStateChange((state) => events.push(state))
    await controller.open(noVendor)
    expect(opened).toEqual(['https://hub.atk.pro/'])
    expect(events.some((event) => event.message.includes('缺少来源或厂商白名单'))).toBe(true)
    expect(controller.getState().phase).toBe('fallback')
  })

  it('主窗口未挂载时已验证 Hub 回退系统浏览器', async () => {
    const opened: string[] = []
    const events: HubViewState[] = []
    const controller = new HubController({ shellOpen: pushOpener(opened), now: () => 't' })
    controller.onStateChange((state) => events.push(state))
    await controller.open(base)
    expect(opened).toEqual(['https://hub.atk.pro/'])
    expect(events.map((event) => event.phase)).toEqual(['fallback', 'fallback'])
    expect(events[1]?.message).toContain('主窗口未就绪')
    expect(controller.getState().phase).toBe('fallback')
  })
})
