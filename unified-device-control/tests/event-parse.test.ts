import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  appSettingsSchema,
  automationConfigSchema,
  settingsChangedEventSchema,
} from '../electron/shared/contracts'
import { parseAtEvent, parseEventPayload } from '../electron/shared/event-parse'

const DEVICE = 'hid:373b:1044:atk-rs7-rgb'

const settings = {
  language: 'ja',
  autoStart: false,
  minimizeToTray: true,
  closeToTray: true,
  foregroundPollMs: 1000,
  automation: {
    enabled: true,
    exitBehavior: 'desktop',
    devices: {
      [DEVICE]: {
        desktopProfileId: 'profile-default',
        appLinks: [{ id: 'edge', processName: 'msedge', executablePath: 'C:\\Edge\\msedge.exe', profileId: 'profile-default', label: 'Edge' }],
      },
    },
  },
}

describe('preload 事件解析（CSP jitless 回归）', () => {
  it('契约模块已在创建 schema 前启用 zod jitless', () => {
    expect(z.config().jitless).toBe(true)
  })

  it('模拟 preload CSP（禁用 new Function）：复杂事件/设置 schema 仍可 safeParse，不抛 EvalError', () => {
    const OriginalFunction = globalThis.Function
    // 隔离世界 CSP：任何 new Function / Function(...) 都抛 EvalError
    globalThis.Function = function blockedFunction(): never {
      throw new EvalError('Code generation from strings disallowed for this context')
    } as unknown as FunctionConstructor
    try {
      const parsedEvent = settingsChangedEventSchema.safeParse({ settings })
      expect(parsedEvent.success).toBe(true)
      expect(parsedEvent.success && parsedEvent.data.settings.language).toBe('ja')
      expect(appSettingsSchema.safeParse(settings).success).toBe(true)
      expect(automationConfigSchema.safeParse(settings.automation).success).toBe(true)
      // 配置之后新建的 zod schema 也保持 jitless（zod 在 schema 创建时捕获该开关）
      const fresh = z.object({ a: z.string(), nested: z.object({ list: z.array(z.number()) }) }).strict()
      expect(fresh.safeParse({ a: 'x', nested: { list: [1, 2] } }).success).toBe(true)
    } finally {
      globalThis.Function = OriginalFunction
    }
  })

  it('parseEventPayload：合法 payload 返回数据；非法 payload 返回 null 且不抛出', () => {
    const ok = parseEventPayload(settingsChangedEventSchema, { settings })
    expect(ok?.settings.language).toBe('ja')
    expect(parseEventPayload(settingsChangedEventSchema, null)).toBeNull()
    expect(parseEventPayload(settingsChangedEventSchema, { settings: { language: 'fr' } })).toBeNull()
    // schema 自身抛错（模拟任意受限/异常环境）：吞掉并返回 null，不产生未捕获异常
    const throwing = {
      safeParse: (): never => {
        throw new EvalError('Code generation from strings disallowed for this context')
      },
    }
    expect(parseEventPayload(throwing, { any: true })).toBeNull()
  })

  it('parseAtEvent：仅 at 的简单事件最小结构回退', () => {
    expect(parseAtEvent({ at: '2026-12-20T00:00:00.000Z' })).toEqual({ at: '2026-12-20T00:00:00.000Z' })
    expect(parseAtEvent({ at: 'x', extra: 1 })).toEqual({ at: 'x' })
    expect(parseAtEvent(null)).toBeNull()
    expect(parseAtEvent([])).toBeNull()
    expect(parseAtEvent({ at: 123 })).toBeNull()
    expect(parseAtEvent('nope')).toBeNull()
  })
})
