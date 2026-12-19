import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppSettings, SettingsPatch, SettingsUpdateResult } from '@shared/contracts'

export interface AppSettingsState {
  settings: AppSettings | null
  loading: boolean
  error: string | null
  saving: boolean
  /** 最近一次保存失败的首条问题（短句），成功后清除 */
  issue: string | null
  update: (patch: SettingsPatch) => Promise<SettingsUpdateResult | null>
  refresh: () => Promise<void>
}

/** 应用设置：读取、订阅 changes、保存（失败时不改本地状态并给出首条原因）。 */
export function useAppSettings(): AppSettingsState {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [issue, setIssue] = useState<string | null>(null)
  const mounted = useRef(true)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await window.deviceAPI.getSettings()
      if (mounted.current) {
        setSettings(next)
        setError(null)
      }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const off = window.deviceAPI.onSettingsChanged((event) => {
      if (mounted.current) setSettings(event.settings)
    })
    return () => {
      mounted.current = false
      off()
    }
  }, [refresh])

  const update = useCallback(async (patch: SettingsPatch): Promise<SettingsUpdateResult | null> => {
    setSaving(true)
    setIssue(null)
    try {
      const result = await window.deviceAPI.updateSettings(patch)
      if (mounted.current) {
        setSettings(result.settings)
        if (!result.ok) setIssue(result.issues[0]?.message ?? result.message)
      }
      return result
    } catch (cause) {
      if (mounted.current) setIssue(cause instanceof Error ? cause.message : String(cause))
      return null
    } finally {
      if (mounted.current) setSaving(false)
    }
  }, [])

  return { settings, loading, error, saving, issue, update, refresh }
}
