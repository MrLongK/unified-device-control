import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import {
  KEYBOARD_DEFAULTS,
  MOUSE_DEFAULTS,
  MOCK_DEVICES,
  MOCK_PROFILES,
  type KeyboardState,
  type MockDevice,
  type MockProfile,
  type MouseState,
} from '../data/mock'

export type Scenario = 'ok' | 'mismatch' | 'timeout'
export type WritePhase = 'idle' | 'pending' | 'success' | 'mismatch' | 'error'

export interface WriteFeedback {
  phase: WritePhase
  title: string
  detail: string
}

const IDLE: WriteFeedback = { phase: 'idle', title: '尚未写入', detail: 'S2 Mock：所有写入均为模拟，不触碰真实设备' }

interface MockStoreValue {
  devices: MockDevice[]
  profiles: MockProfile[]
  mouse: MouseState
  keyboard: KeyboardState
  scenario: Scenario
  setScenario: (scenario: Scenario) => void
  updateMouse: (patch: Partial<MouseState>) => void
  updateKeyboard: (patch: Partial<KeyboardState>) => void
  mouseFeedback: WriteFeedback
  keyboardFeedback: WriteFeedback
  applyMouse: () => void
  applyKeyboard: () => void
  applyProfile: (id: string) => void
  createProfile: () => void
  notice: string | null
  clearNotice: () => void
}

const MockStoreContext = createContext<MockStoreValue | null>(null)

const SCENARIO_RESULT: Record<Scenario, Pick<WriteFeedback, 'phase' | 'title' | 'detail'>> = {
  ok: { phase: 'success', title: '写入成功并回读一致', detail: '目标值与设备回读值一致' },
  mismatch: { phase: 'mismatch', title: '回读不一致', detail: '设备回读值与目标值不同，保留最后一次确认值' },
  timeout: { phase: 'error', title: '设备响应超时', detail: '不再连续重发；请检查连接后重试' },
}

export function MockStoreProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [mouse, setMouse] = useState<MouseState>(MOUSE_DEFAULTS)
  const [keyboard, setKeyboard] = useState<KeyboardState>(KEYBOARD_DEFAULTS)
  const [scenario, setScenario] = useState<Scenario>('ok')
  const [mouseFeedback, setMouseFeedback] = useState<WriteFeedback>(IDLE)
  const [keyboardFeedback, setKeyboardFeedback] = useState<WriteFeedback>(IDLE)
  const [notice, setNotice] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<MockProfile[]>(MOCK_PROFILES)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const devices = MOCK_DEVICES

  const updateMouse = useCallback((patch: Partial<MouseState>) => {
    setMouse((current) => ({ ...current, ...patch }))
    setMouseFeedback({ phase: 'idle', title: '有未应用的改动', detail: '应用后需要回读验证才算完成' })
  }, [])

  const updateKeyboard = useCallback((patch: Partial<KeyboardState>) => {
    setKeyboard((current) => ({ ...current, ...patch }))
    setKeyboardFeedback({ phase: 'idle', title: '有未应用的改动', detail: '应用后需要回读验证才算完成' })
  }, [])

  const schedule = useCallback(
    (setter: (value: WriteFeedback) => void, pendingTitle: string) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      setter({ phase: 'pending', title: pendingTitle, detail: '正在写入并等待设备回读…' })
      timerRef.current = setTimeout(() => {
        setter(SCENARIO_RESULT[scenario])
      }, 900)
    },
    [scenario],
  )

  const applyMouse = useCallback(() => {
    schedule(setMouseFeedback, `正在写入 ${mouse.stages[mouse.activeStage] ?? 1600} DPI`)
  }, [mouse, schedule])

  const applyKeyboard = useCallback(() => {
    schedule(setKeyboardFeedback, `正在写入触发点 ${keyboard.actuation.toFixed(1)} mm`)
  }, [keyboard, schedule])

  const applyProfile = useCallback((id: string) => {
    setProfiles((current) => current.map((item) => ({ ...item, active: item.id === id })))
    const profile = profiles.find((item) => item.id === id)
    setNotice(`已应用到「${profile?.name ?? id}」（Mock：未写入真实设备）`)
  }, [profiles])

  const createProfile = useCallback(() => {
    setNotice('新建配置需要设备当前参数快照（Mock 演示，未落库）')
  }, [])

  const clearNotice = useCallback(() => setNotice(null), [])

  const value = useMemo<MockStoreValue>(
    () => ({
      devices,
      profiles,
      mouse,
      keyboard,
      scenario,
      setScenario,
      updateMouse,
      updateKeyboard,
      mouseFeedback,
      keyboardFeedback,
      applyMouse,
      applyKeyboard,
      applyProfile,
      createProfile,
      notice,
      clearNotice,
    }),
    [devices, profiles, mouse, keyboard, scenario, updateMouse, updateKeyboard, mouseFeedback, keyboardFeedback, applyMouse, applyKeyboard, applyProfile, createProfile, notice, clearNotice],
  )

  return <MockStoreContext.Provider value={value}>{children}</MockStoreContext.Provider>
}

export function useMockStore(): MockStoreValue {
  const value = useContext(MockStoreContext)
  if (!value) throw new Error('useMockStore 必须在 MockStoreProvider 内使用')
  return value
}
