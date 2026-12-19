import { describe, expect, it } from 'vitest'
import {
  hubCommandInputSchema,
  hubEntriesSchema,
  hubEntrySchema,
  hubViewStateSchema,
} from '../electron/shared/contracts'
import { ATK_HUB_ENTRY, HUB_ENTRIES, findHubForModel } from '../electron/main/hub/registry'

describe('S7 原厂 Hub 契约与注册表', () => {
  it('ATK_HUB_ENTRY 符合 strict schema 且登记版本/核验状态', () => {
    expect(hubEntrySchema.parse(ATK_HUB_ENTRY)).toEqual(ATK_HUB_ENTRY)
    expect(hubEntriesSchema.parse(HUB_ENTRIES)).toHaveLength(1)
    expect(ATK_HUB_ENTRY.embed.state).toBe('verified')
    expect(ATK_HUB_ENTRY.clientVersionObserved).toBe('3.2.37')
    expect(ATK_HUB_ENTRY.verification.evidence).toHaveLength(6)
  })

  it('型号支持等级有证据且烈空 Z1 保持 unconfirmed', () => {
    const rs7 = findHubForModel('atk.aero-rs7-rgb')
    expect(rs7?.hub.id).toBe('atk-hub')
    expect(rs7?.support.level).toBe('webhid-filter-present')
    expect(rs7?.support.connection).toBe('USB 有线')
    expect(rs7?.support.filters).toEqual([
      { vendorId: 0x373b, productId: 0x1044, usagePage: 0xff60, usage: 0x61 },
    ])
    const z1 = findHubForModel('atk.mouse-liekong-z1')
    expect(z1?.support.level).toBe('unconfirmed')
    expect(z1?.support.connection).toContain('2.4G')
    expect(z1?.support.filters).toEqual([])
    expect(findHubForModel('atk.horizon')?.support.level).toBe('unconfirmed')
    expect(findHubForModel('atk.horizon')?.support.connection).toContain('wired1K')
    expect(findHubForModel('atk.unknown')).toBeUndefined()
  })

  it('注册表条目保持来源/白名单/分区/回退/证据字段完整', () => {
    for (const hub of HUB_ENTRIES) {
      expect(hub.origin.startsWith('https://')).toBe(true)
      expect(hub.webhid.origins).toContain(hub.origin)
      expect(hub.webhid.vendorIds.length).toBeGreaterThan(0)
      expect(hub.embed.partition.startsWith('persist:')).toBe(false)
      expect(hub.externalFallback.method).toBe('system-browser')
      expect(hub.externalFallback.notice.length).toBeGreaterThan(0)
      expect(hub.verification.evidence.length).toBeGreaterThan(0)
      for (const model of hub.models) {
        expect(model.connection.length).toBeGreaterThan(0)
        expect(model.evidence.length).toBeGreaterThan(0)
      }
    }
  })

  it('registry 拒绝结构漂移、非法嵌入状态与额外字段', () => {
    expect(() =>
      hubEntrySchema.parse({ ...ATK_HUB_ENTRY, embed: { ...ATK_HUB_ENTRY.embed, state: 'maybe' } }),
    ).toThrow()
    expect(() => hubEntrySchema.parse({ ...ATK_HUB_ENTRY, rawReports: [] })).toThrow()
    expect(() =>
      hubEntrySchema.parse({
        ...ATK_HUB_ENTRY,
        models: [{ ...ATK_HUB_ENTRY.models[0], level: 'supported' }],
      }),
    ).toThrow()
  })

  it('Hub 运行状态契约接受四阶段并拒绝未知阶段', () => {
    const base = {
      hubId: null,
      phase: 'idle' as const,
      embedState: null,
      url: null,
      fallbackOpened: false,
      message: '尚未打开',
      at: '2026-12-19T00:00:00.000Z',
    }
    for (const state of [
      base,
      { ...base, hubId: 'atk-hub', phase: 'loading' as const, embedState: 'verified' as const, url: 'https://hub.atk.pro/' },
      { ...base, hubId: 'atk-hub', phase: 'ready' as const, embedState: 'verified' as const, url: 'https://hub.atk.pro/' },
      {
        ...base,
        hubId: 'atk-hub',
        phase: 'fallback' as const,
        embedState: 'fallback-only' as const,
        url: 'https://hub.atk.pro/',
        fallbackOpened: true,
      },
    ]) {
      expect(hubViewStateSchema.parse(state)).toEqual(state)
    }
    expect(() => hubViewStateSchema.parse({ ...base, phase: 'closed' })).toThrow()
    expect(() => hubViewStateSchema.parse({ ...base, extra: true })).toThrow()
  })

  it('Hub 命令输入仅接受非空 hubId 与固定字段', () => {
    expect(hubCommandInputSchema.parse({ hubId: 'atk-hub' })).toEqual({ hubId: 'atk-hub' })
    expect(() => hubCommandInputSchema.parse({ hubId: '' })).toThrow()
    expect(() => hubCommandInputSchema.parse({ hubId: 'atk-hub', extra: 1 })).toThrow()
  })
})
