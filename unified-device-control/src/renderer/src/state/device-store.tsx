import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type {
  Capability,
  CapabilityId,
  DeviceSummary,
  MockScenario,
  WriteAndVerifyResult,
} from '@shared/contracts'

export type WritePhase = 'idle' | 'pending' | 'success' | 'mismatch' | 'error'

export interface WriteFeedback {
  phase: WritePhase
  title: string
  detail: string
}

const IDLE: WriteFeedback = { phase: 'idle', title: '尚未写入', detail: '改动尚未提交到设备' }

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

function feedbackFor(results: WriteAndVerifyResult[]): WriteFeedback {
  const failed = results.find((result) => result.status !== 'verified')
  if (!failed) {
    return {
      phase: 'success',
      title: `${results.length} 项写入并回读一致`,
      detail: results.map((result) => result.readbackValue !== undefined ? String(result.readbackValue) : '').join(' / '),
    }
  }
  if (failed.status === 'mismatch') {
    return { phase: 'mismatch', title: '回读不一致', detail: failed.message }
  }
  return { phase: 'error', title: failed.errorCode ?? '写入失败', detail: failed.message }
}

export function DeviceStoreProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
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

  const api = window.deviceAPI

  const refresh = useCallback(async () => {
    if (!api) {
      setError('preload API 不可用')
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
  }, [api])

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
      if (!api) throw new Error('preload API 不可用')
      return api.writeCapability({ deviceKey, capabilityId, value })
    },
    [api],
  )

  const applyMouse = useCallback(async () => {
    if (!mouseKey) {
      setMouseFeedback({ phase: 'error', title: 'DEVICE_NOT_FOUND', detail: '没有可用的鼠标设备' })
      return
    }
    setMouseFeedback({ phase: 'pending', title: '正在写入', detail: 'DPI → 回报率，等待回读…' })
    try {
      const results = [
        await write(mouseKey, 'mouse.dpi', mouseDraft.dpi),
        await write(mouseKey, 'mouse.polling_rate', mouseDraft.polling),
      ]
      setMouseFeedback(feedbackFor(results))
    } catch (cause) {
      setMouseFeedback({ phase: 'error', title: '写入失败', detail: cause instanceof Error ? cause.message : String(cause) })
    }
  }, [mouseKey, mouseDraft, write])

  const applyKeyboard = useCallback(async () => {
    if (!keyboardKey) {
      setKeyboardFeedback({ phase: 'error', title: 'DEVICE_NOT_FOUND', detail: '没有可用的键盘设备' })
      return
    }
    setKeyboardFeedback({ phase: 'pending', title: '正在写入', detail: '触发点 → 快速触发，等待回读…' })
    try {
      const results = [
        await write(keyboardKey, 'keyboard.actuation', keyboardDraft.actuation),
        await write(keyboardKey, 'keyboard.rapid_trigger', keyboardDraft.rapidTrigger),
      ]
      setKeyboardFeedback(feedbackFor(results))
    } catch (cause) {
      setKeyboardFeedback({ phase: 'error', title: '写入失败', detail: cause instanceof Error ? cause.message : String(cause) })
    }
  }, [keyboardKey, keyboardDraft, write])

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
    setMouseFeedback({ phase: 'idle', title: '有未应用的改动', detail: '应用后需要回读验证才算完成' })
  }, [])

  const setKeyboardDraft = useCallback((patch: Partial<KeyboardDraft>) => {
    setKeyboardDraftState((draft) => ({ ...draft, ...patch }))
    setKeyboardFeedback({ phase: 'idle', title: '有未应用的改动', detail: '应用后需要回读验证才算完成' })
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
  if (!value) throw new Error('useDeviceStore 必须在 DeviceStoreProvider 内使用')
  return value
}
