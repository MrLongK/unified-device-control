import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type {
  Capability,
  CapabilityId,
  DeviceSummary,
  ErrorCode,
  MockScenario,
  WriteAndVerifyResult,
} from '@shared/contracts'
import type { MessageKey, Translate } from '../i18n/core'
import { useI18n, translateMessage } from '../i18n'

export type WritePhase = 'idle' | 'pending' | 'success' | 'mismatch' | 'error'

/** 演示页写入反馈：文案由字典键（titleKey/detailKey）或动态文本（titleText/detailText）组成，由 WriteBar 按当前语言渲染。 */
export interface WriteFeedback {
  phase: WritePhase
  titleKey?: MessageKey
  titleVars?: Record<string, string | number>
  titleText?: string
  detailKey?: MessageKey
  detailVars?: Record<string, string | number>
  detailText?: string
}

const IDLE: WriteFeedback = {
  phase: 'idle',
  titleKey: 'demo.feedback.idleTitle',
  detailKey: 'demo.feedback.idleDetail',
}

const ERROR_KEY: Record<ErrorCode, MessageKey> = {
  DEVICE_NOT_FOUND: 'error.DEVICE_NOT_FOUND',
  DEVICE_AMBIGUOUS: 'error.DEVICE_AMBIGUOUS',
  DEVICE_NOT_VERIFIED: 'error.DEVICE_NOT_VERIFIED',
  INTERFACE_BUSY: 'error.INTERFACE_BUSY',
  PROTOCOL_TIMEOUT: 'error.PROTOCOL_TIMEOUT',
  WRITE_REJECTED: 'error.WRITE_REJECTED',
  READBACK_MISMATCH: 'error.READBACK_MISMATCH',
}

export type ValueMap = Record<string, number | boolean | string>

export interface MouseDraft {
  dpi: number
  polling: number
}

export interface KeyboardDraft {
  actuation: number
  rapidTrigger: boolean
}

interface DeviceStoreValue {
  devices: DeviceSummary[]
  capabilities: Record<string, Capability[]>
  values: ValueMap
  loading: boolean
  error: string | null
  scenario: MockScenario
  mouseKey?: string
  keyboardKey?: string
  mouseDraft: MouseDraft
  keyboardDraft: KeyboardDraft
  mouseFeedback: WriteFeedback
  keyboardFeedback: WriteFeedback
  refresh: () => Promise<void>
  setMouseDraft: (patch: Partial<MouseDraft>) => void
  setKeyboardDraft: (patch: Partial<KeyboardDraft>) => void
  applyMouse: () => Promise<void>
  applyKeyboard: () => Promise<void>
  setScenario: (scenario: MockScenario) => Promise<void>
  setDeviceConnected: (deviceKey: string, connected: boolean) => Promise<void>
  valueOf: (deviceKey: string | undefined, capabilityId: CapabilityId) => number | boolean | string | undefined
  capabilityOf: (deviceKey: string | undefined, capabilityId: CapabilityId) => Capability | undefined
}

const DeviceStoreContext = createContext<DeviceStoreValue | null>(null)

function valueKey(deviceKey: string, capabilityId: CapabilityId): string {
  return `${deviceKey}|${capabilityId}`
}

function feedbackFor(results: WriteAndVerifyResult[], t: Translate): WriteFeedback {
  const failed = results.find((result) => result.status !== 'verified')
  if (!failed) {
    return {
      phase: 'success',
      titleKey: 'demo.feedback.verified',
      titleVars: { count: results.length },
      detailText: results.map((result) => result.readbackValue !== undefined ? String(result.readbackValue) : '').join(' / '),
    }
  }
  // 主进程返回的固定消息在渲染层映射（已知 → 当前语言；未知/技术信息 → 原文）
  const message = translateMessage(t, failed.message)
  if (failed.status === 'mismatch') {
    return { phase: 'mismatch', titleKey: 'demo.feedback.mismatchTitle', detailText: message }
  }
  return {
    phase: 'error',
    titleKey: failed.errorCode ? ERROR_KEY[failed.errorCode] ?? 'demo.feedback.writeFailed' : 'demo.feedback.writeFailed',
    detailText: message,
  }
}

export function DeviceStoreProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { t } = useI18n()
  const [devices, setDevices] = useState<DeviceSummary[]>([])
  const [capabilities, setCapabilities] = useState<Record<string, Capability[]>>({})
  const [values, setValues] = useState<ValueMap>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [scenario, setScenarioState] = useState<MockScenario>('ok')
  const [mouseDraft, setMouseDraftState] = useState<MouseDraft>({ dpi: 1600, polling: 1000 })
  const [keyboardDraft, setKeyboardDraftState] = useState<KeyboardDraft>({ actuation: 0.8, rapidTrigger: true })
  const [mouseFeedback, setMouseFeedback] = useState<WriteFeedback>(IDLE)
  const [keyboardFeedback, setKeyboardFeedback] = useState<WriteFeedback>(IDLE)
  const initialisedDrafts = useRef(false)
  const inFlight = useRef<Promise<void> | null>(null)
  const preloadError = t('app.preloadUnavailable')

  const api = window.deviceAPI

  const refresh = useCallback(async () => {
    if (!api) {
      setError(preloadError)
      setLoading(false)
      return
    }
    const load = async (): Promise<void> => {
      setLoading(true)
      try {
        const nextDevices = await api.listDevices()
        const caps: Record<string, Capability[]> = {}
        const pairs = await Promise.all(
          nextDevices.map(async (device) => {
            const list = await api.listCapabilities(device.deviceKey)
            const reads = await Promise.all(
              list.map(async (capability) => {
                try {
                  const value = await api.readCapability({ deviceKey: device.deviceKey, capabilityId: capability.id })
                  return [valueKey(device.deviceKey, capability.id), value.value] as const
                } catch {
                  return null
                }
              }),
            )
            return { device, list, reads }
          }),
        )
        const nextValues: ValueMap = {}
        for (const { device, list, reads } of pairs) {
          caps[device.deviceKey] = list
          for (const read of reads) if (read) nextValues[read[0]] = read[1]
        }
        setDevices(nextDevices)
        setCapabilities(caps)
        setValues(nextValues)
        setError(null)
        if (!initialisedDrafts.current) {
          initialisedDrafts.current = true
          const mouse = nextDevices.find((device) => device.kind === 'mouse')
          const keyboard = nextDevices.find((device) => device.kind === 'keyboard')
          const dpi = mouse ? nextValues[valueKey(mouse.deviceKey, 'mouse.dpi')] : undefined
          const polling = mouse ? nextValues[valueKey(mouse.deviceKey, 'mouse.polling_rate')] : undefined
          const actuation = keyboard ? nextValues[valueKey(keyboard.deviceKey, 'keyboard.actuation')] : undefined
          const rapid = keyboard ? nextValues[valueKey(keyboard.deviceKey, 'keyboard.rapid_trigger')] : undefined
          if (typeof dpi === 'number') setMouseDraftState((draft) => ({ ...draft, dpi }))
          if (typeof polling === 'number') setMouseDraftState((draft) => ({ ...draft, polling }))
          if (typeof actuation === 'number') setKeyboardDraftState((draft) => ({ ...draft, actuation }))
          if (typeof rapid === 'boolean') setKeyboardDraftState((draft) => ({ ...draft, rapidTrigger: rapid }))
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setLoading(false)
      }
    }
    inFlight.current = load().finally(() => {
      inFlight.current = null
    })
    await inFlight.current
  }, [api, preloadError])

  useEffect(() => {
    void refresh()
    if (!api) return
    const unsubscribe = api.onDeviceChanged((event) => {
      if (event.reason === 'value-changed' && event.capabilityId && event.value !== undefined) {
        setValues((current) => ({ ...current, [valueKey(event.deviceKey, event.capabilityId as CapabilityId)]: event.value as number | boolean }))
        return
      }
      void refresh()
    })
    return unsubscribe
  }, [api, refresh])

  const mouseKey = devices.find((device) => device.kind === 'mouse' && device.connected)?.deviceKey
  const keyboardKey = devices.find((device) => device.kind === 'keyboard' && device.connected)?.deviceKey

  const write = useCallback(
    async (deviceKey: string, capabilityId: CapabilityId, value: number | boolean): Promise<WriteAndVerifyResult> => {
      if (!api) throw new Error(preloadError)
      return api.writeCapability({ deviceKey, capabilityId, value })
    },
    [api, preloadError],
  )

  const applyMouse = useCallback(async () => {
    if (!mouseKey) {
      setMouseFeedback({ phase: 'error', titleKey: 'error.DEVICE_NOT_FOUND', detailKey: 'app.noMouseDevice' })
      return
    }
    setMouseFeedback({ phase: 'pending', titleKey: 'demo.feedback.pendingTitle', detailKey: 'demo.feedback.mousePendingDetail' })
    try {
      const results = [
        await write(mouseKey, 'mouse.dpi', mouseDraft.dpi),
        await write(mouseKey, 'mouse.polling_rate', mouseDraft.polling),
      ]
      setMouseFeedback(feedbackFor(results, t))
    } catch (cause) {
      setMouseFeedback({ phase: 'error', titleKey: 'demo.feedback.writeFailed', detailText: translateMessage(t, cause instanceof Error ? cause.message : String(cause)) })
    }
  }, [mouseKey, mouseDraft, write, t])

  const applyKeyboard = useCallback(async () => {
    if (!keyboardKey) {
      setKeyboardFeedback({ phase: 'error', titleKey: 'error.DEVICE_NOT_FOUND', detailKey: 'app.noKeyboardDevice' })
      return
    }
    setKeyboardFeedback({ phase: 'pending', titleKey: 'demo.feedback.pendingTitle', detailKey: 'demo.feedback.keyboardPendingDetail' })
    try {
      const results = [
        await write(keyboardKey, 'keyboard.actuation', keyboardDraft.actuation),
        await write(keyboardKey, 'keyboard.rapid_trigger', keyboardDraft.rapidTrigger),
      ]
      setKeyboardFeedback(feedbackFor(results, t))
    } catch (cause) {
      setKeyboardFeedback({ phase: 'error', titleKey: 'demo.feedback.writeFailed', detailText: translateMessage(t, cause instanceof Error ? cause.message : String(cause)) })
    }
  }, [keyboardKey, keyboardDraft, write, t])

  const setScenario = useCallback(async (next: MockScenario) => {
    if (!api) return
    await api.mock.setScenario(next)
    setScenarioState(next)
  }, [api])

  const setDeviceConnected = useCallback(async (deviceKey: string, connected: boolean) => {
    if (!api) return
    await api.mock.setDeviceConnected(deviceKey, connected)
    await refresh()
  }, [api, refresh])

  const setMouseDraft = useCallback((patch: Partial<MouseDraft>) => {
    setMouseDraftState((draft) => ({ ...draft, ...patch }))
    setMouseFeedback({ phase: 'idle', titleKey: 'demo.feedback.changedTitle', detailKey: 'demo.feedback.changedDetail' })
  }, [])

  const setKeyboardDraft = useCallback((patch: Partial<KeyboardDraft>) => {
    setKeyboardDraftState((draft) => ({ ...draft, ...patch }))
    setKeyboardFeedback({ phase: 'idle', titleKey: 'demo.feedback.changedTitle', detailKey: 'demo.feedback.changedDetail' })
  }, [])

  const valueOf = useCallback(
    (deviceKey: string | undefined, capabilityId: CapabilityId) =>
      deviceKey ? values[valueKey(deviceKey, capabilityId)] : undefined,
    [values],
  )

  const capabilityOf = useCallback(
    (deviceKey: string | undefined, capabilityId: CapabilityId) =>
      deviceKey ? capabilities[deviceKey]?.find((capability) => capability.id === capabilityId) : undefined,
    [capabilities],
  )

  const value = useMemo<DeviceStoreValue>(
    () => ({
      devices,
      capabilities,
      values,
      loading,
      error,
      scenario,
      mouseKey,
      keyboardKey,
      mouseDraft,
      keyboardDraft,
      mouseFeedback,
      keyboardFeedback,
      refresh,
      setMouseDraft,
      setKeyboardDraft,
      applyMouse,
      applyKeyboard,
      setScenario,
      setDeviceConnected,
      valueOf,
      capabilityOf,
    }),
    [devices, capabilities, values, loading, error, scenario, mouseKey, keyboardKey, mouseDraft, keyboardDraft, mouseFeedback, keyboardFeedback, refresh, setMouseDraft, setKeyboardDraft, applyMouse, applyKeyboard, setScenario, setDeviceConnected, valueOf, capabilityOf],
  )

  return <DeviceStoreContext.Provider value={value}>{children}</DeviceStoreContext.Provider>
}

export function useDeviceStore(): DeviceStoreValue {
  const value = useContext(DeviceStoreContext)
  if (!value) throw new Error('useDeviceStore must be used within DeviceStoreProvider')
  return value
}
