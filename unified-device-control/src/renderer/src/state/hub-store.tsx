import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { DeviceShowcaseItem, HidDeviceSummary, HubEntry, HubViewState, IdentityResult } from '@shared/contracts'

interface HubStoreValue {
  hubs: HubEntry[]
  hubState: HubViewState | null
  identities: IdentityResult[]
  discoveryDevices: Record<string, HidDeviceSummary>
  showcase: DeviceShowcaseItem[]
  loading: boolean
  error: string | null
  actionError: string | null
  busyHubId: string | null
  refresh: () => Promise<void>
  refreshIdentity: () => Promise<void>
  openHub: (hubId: string) => Promise<void>
  openHubExternal: (hubId: string) => Promise<void>
  closeHub: (hubId: string) => Promise<void>
}

const HubStoreContext = createContext<HubStoreValue | null>(null)

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function HubStoreProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [hubs, setHubs] = useState<HubEntry[]>([])
  const [hubState, setHubState] = useState<HubViewState | null>(null)
  const [identities, setIdentities] = useState<IdentityResult[]>([])
  const [discoveryDevices, setDiscoveryDevices] = useState<Record<string, HidDeviceSummary>>({})
  const [showcase, setShowcase] = useState<DeviceShowcaseItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyHubId, setBusyHubId] = useState<string | null>(null)
  const api = window.deviceAPI

  const loadIdentity = useCallback(async (): Promise<void> => {
    if (!api) return
    const [identityMap, discovery] = await Promise.all([api.getIdentityMap(), api.getHidDiscovery()])
    const map: Record<string, HidDeviceSummary> = {}
    for (const device of discovery.devices) map[device.deviceKey] = device
    setIdentities(identityMap)
    setDiscoveryDevices(map)
  }, [api])

  const loadShowcase = useCallback(async (): Promise<void> => {
    if (!api) return
    setShowcase(await api.getHubShowcase())
  }, [api])

  const refreshLive = useCallback(async (): Promise<void> => {
    await Promise.all([loadIdentity(), loadShowcase()])
  }, [loadIdentity, loadShowcase])

  const refresh = useCallback(async (): Promise<void> => {
    if (!api) {
      setError('preload API 不可用')
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const [entries, state] = await Promise.all([api.listHubs(), api.getHubState(), refreshLive()])
      setHubs(entries)
      setHubState(state)
      setError(null)
    } catch (cause) {
      setError(messageOf(cause))
    } finally {
      setLoading(false)
    }
  }, [api, refreshLive])

  const refreshIdentity = useCallback(async (): Promise<void> => {
    try {
      await refreshLive()
      setError(null)
    } catch (cause) {
      setError(messageOf(cause))
    }
  }, [refreshLive])

  useEffect(() => {
    void refresh()
    if (!api) return
    const offHubState = api.onHubStateChanged((state) => setHubState(state))
    const offHid = api.onHidChanged(() => {
      void refreshIdentity()
    })
    return () => {
      offHubState()
      offHid()
    }
  }, [api, refresh, refreshIdentity])

  const runHubAction = useCallback(
    async (action: 'open' | 'external' | 'close', hubId: string): Promise<void> => {
      if (!api) return
      setActionError(null)
      setBusyHubId(hubId)
      try {
        const next =
          action === 'open'
            ? await api.openHub(hubId)
            : action === 'external'
              ? await api.openHubExternal(hubId)
              : await api.closeHub(hubId)
        setHubState(next)
      } catch (cause) {
        setActionError(messageOf(cause))
      } finally {
        setBusyHubId(null)
      }
    },
    [api],
  )

  const openHub = useCallback((hubId: string): Promise<void> => runHubAction('open', hubId), [runHubAction])
  const openHubExternal = useCallback(
    (hubId: string): Promise<void> => runHubAction('external', hubId),
    [runHubAction],
  )
  const closeHub = useCallback((hubId: string): Promise<void> => runHubAction('close', hubId), [runHubAction])

  const value = useMemo<HubStoreValue>(
    () => ({
      hubs,
      hubState,
      identities,
      discoveryDevices,
      showcase,
      loading,
      error,
      actionError,
      busyHubId,
      refresh,
      refreshIdentity,
      openHub,
      openHubExternal,
      closeHub,
    }),
    [
      hubs,
      hubState,
      identities,
      discoveryDevices,
      showcase,
      loading,
      error,
      actionError,
      busyHubId,
      refresh,
      refreshIdentity,
      openHub,
      openHubExternal,
      closeHub,
    ],
  )

  return <HubStoreContext.Provider value={value}>{children}</HubStoreContext.Provider>
}

export function useHubStore(): HubStoreValue {
  const value = useContext(HubStoreContext)
  if (!value) throw new Error('useHubStore 必须在 HubStoreProvider 内使用')
  return value
}
