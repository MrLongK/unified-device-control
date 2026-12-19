import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useI18n } from '../i18n'
import type { CatalogSnapshot, DeviceShowcaseItem, HidDeviceSummary, HubEntry, HubViewState, IdentityResult } from '@shared/contracts'

interface HubStoreValue {
  hubs: HubEntry[]
  hubState: HubViewState | null
  identities: IdentityResult[]
  discoveryDevices: Record<string, HidDeviceSummary>
  showcase: DeviceShowcaseItem[]
  catalog: CatalogSnapshot | null
  activeDeviceKey: string | null
  loading: boolean
  error: string | null
  actionError: string | null
  busyHubId: string | null
  refresh: () => Promise<void>
  refreshIdentity: () => Promise<void>
  openHub: (hubId: string) => Promise<void>
  openHubExternal: (hubId: string) => Promise<void>
  closeHub: (hubId: string) => Promise<void>
  setActiveDeviceKey: (key: string) => void
  applyCatalog: (snapshot: CatalogSnapshot) => void
  refreshCatalog: () => Promise<void>
}

const HubStoreContext = createContext<HubStoreValue | null>(null)

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function HubStoreProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { t } = useI18n()
  const [hubs, setHubs] = useState<HubEntry[]>([])
  const [hubState, setHubState] = useState<HubViewState | null>(null)
  const [identities, setIdentities] = useState<IdentityResult[]>([])
  const [discoveryDevices, setDiscoveryDevices] = useState<Record<string, HidDeviceSummary>>({})
  const [showcase, setShowcase] = useState<DeviceShowcaseItem[]>([])
  const [catalog, setCatalog] = useState<CatalogSnapshot | null>(null)
  const [activeDeviceKey, setActiveDeviceKeyState] = useState<string | null>(null)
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

  const loadCatalog = useCallback(async (): Promise<void> => {
    if (!api) return
    setCatalog(await api.getCatalogSnapshot())
  }, [api])

  const refreshLive = useCallback(async (): Promise<void> => {
    await Promise.all([loadIdentity(), loadShowcase(), loadCatalog()])
  }, [loadIdentity, loadShowcase, loadCatalog])

  const refresh = useCallback(async (): Promise<void> => {
    if (!api) {
      setError(t('app.preloadUnavailable'))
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
  }, [api, refreshLive, t])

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
  }, [refresh])

  useLayoutEffect(() => {
    if (!api) return
    const offHubState = api.onHubStateChanged((state) => setHubState(state))
    const offHid = api.onHidChanged(() => {
      void refreshIdentity()
    })
    const offCatalog = api.onCatalogChanged(() => {
      void loadCatalog()
    })
    return () => {
      offHubState()
      offHid()
      offCatalog()
    }
  }, [api, refreshIdentity, loadCatalog])

  useEffect(() => {
    const devices = showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard')
    if (devices.length === 0) return
    setActiveDeviceKeyState((current) => {
      if (current && devices.some((item) => item.key === current)) return current
      const connected = devices.find((item) => item.connection === 'connected')
      return (connected ?? devices[0])?.key ?? null
    })
  }, [showcase])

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
        setHubState((current) => {
          const currentAt = current ? Date.parse(current.at) : 0
          const nextAt = Date.parse(next.at)
          return current && currentAt > nextAt ? current : next
        })
        if (action === 'open' && next.phase === 'loading' && next.hubId) {
          const openedHubId = next.hubId
          let attempts = 0
          const timer = window.setInterval(() => {
            attempts += 1
            void api
              .getHubState()
              .then((latest) => {
                if (latest.hubId !== openedHubId) {
                  window.clearInterval(timer)
                  return
                }
                if (latest.phase !== 'loading') {
                  window.clearInterval(timer)
                  setHubState((current) => {
                    const currentAt = current ? Date.parse(current.at) : 0
                    const latestAt = Date.parse(latest.at)
                    return current && currentAt > latestAt ? current : latest
                  })
                }
              })
              .catch(() => window.clearInterval(timer))
            if (attempts >= 40) window.clearInterval(timer)
          }, 500)
        }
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
  const setActiveDeviceKey = useCallback((key: string): void => {
    setActiveDeviceKeyState(key)
  }, [])
  const applyCatalog = useCallback((snapshot: CatalogSnapshot): void => {
    setCatalog(snapshot)
  }, [])

  const value = useMemo<HubStoreValue>(
    () => ({
      hubs,
      hubState,
      identities,
      discoveryDevices,
      showcase,
      catalog,
      activeDeviceKey,
      loading,
      error,
      actionError,
      busyHubId,
      refresh,
      refreshIdentity,
      openHub,
      openHubExternal,
      closeHub,
      setActiveDeviceKey,
      applyCatalog,
      refreshCatalog: loadCatalog,
    }),
    [
      hubs,
      hubState,
      identities,
      discoveryDevices,
      showcase,
      catalog,
      activeDeviceKey,
      loading,
      error,
      actionError,
      busyHubId,
      refresh,
      refreshIdentity,
      openHub,
      openHubExternal,
      closeHub,
      setActiveDeviceKey,
      applyCatalog,
      loadCatalog,
    ],
  )

  return <HubStoreContext.Provider value={value}>{children}</HubStoreContext.Provider>
}

export function useHubStore(): HubStoreValue {
  const value = useContext(HubStoreContext)
  if (!value) throw new Error('useHubStore must be used within HubStoreProvider')
  return value
}
