import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

export type ThemeMode = 'light' | 'dark' | 'system'
type ResolvedTheme = 'light' | 'dark'

interface ThemeContextValue {
  mode: ThemeMode
  resolved: ResolvedTheme
  setMode: (mode: ThemeMode) => void
  toggle: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)
const STORAGE_KEY = 'udc-theme'

function systemTheme(): ResolvedTheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function readStoredMode(): ThemeMode {
  const stored = localStorage.getItem(STORAGE_KEY)
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
}

function applyResolved(resolved: ResolvedTheme, mode: ThemeMode): void {
  const root = document.documentElement
  root.classList.toggle('dark', resolved === 'dark')
  root.style.colorScheme = resolved
  document.body?.setAttribute('data-theme-mode', mode)
}

export function ThemeProvider({
  children,
  forcedMode,
}: {
  children: React.ReactNode
  forcedMode?: ResolvedTheme
}): React.JSX.Element {
  const [mode, setModeState] = useState<ThemeMode>(() => readStoredMode())
  const [system, setSystem] = useState<ResolvedTheme>(() => systemTheme())
  const resolved: ResolvedTheme = forcedMode ?? (mode === 'system' ? system : mode)

  useEffect(() => {
    const listener = (event: MediaQueryListEvent): void => setSystem(event.matches ? 'dark' : 'light')
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    query.addEventListener('change', listener)
    return () => query.removeEventListener('change', listener)
  }, [])

  useEffect(() => {
    applyResolved(resolved, mode)
  }, [resolved, mode])

  const setMode = useCallback((next: ThemeMode) => {
    localStorage.setItem(STORAGE_KEY, next)
    setModeState(next)
  }, [])

  const toggle = useCallback(() => {
    setModeState((current) => {
      const currentResolved: ResolvedTheme = current === 'system' ? systemTheme() : current
      const next: ThemeMode = currentResolved === 'dark' ? 'light' : 'dark'
      localStorage.setItem(STORAGE_KEY, next)
      return next
    })
  }, [])

  const value = useMemo(() => ({ mode, resolved, setMode, toggle }), [mode, resolved, setMode, toggle])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme 必须在 ThemeProvider 内使用')
  return value
}
