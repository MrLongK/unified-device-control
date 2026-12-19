import { useCallback, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { TitleBar } from './app/titlebar'
import { Sidebar } from './app/sidebar'
import { ROUTE_MAP, isRouteId, type RouteId } from './app/routes'
import { DashboardPage } from './pages/dashboard'
import { DeviceDetailPage } from './pages/device-detail'
import { MousePage } from './pages/mouse'
import { KeyboardPage } from './pages/keyboard'
import { ProfilesPage } from './pages/profiles'
import { LibraryPage } from './pages/library'
import { HubPage } from './pages/hub'
import { SettingsPage } from './pages/settings'

function renderPage(
  route: RouteId,
  onNavigate: (next: RouteId) => void,
  onOpenDevice: (itemKey: string) => void,
  deviceKey: string | null,
): React.JSX.Element {
  switch (route) {
    case 'dashboard':
      return <DashboardPage onNavigate={onNavigate} onOpenDevice={onOpenDevice} />
    case 'device':
      return <DeviceDetailPage itemKey={deviceKey} onNavigate={onNavigate} />
    case 'mouse':
      return <MousePage />
    case 'keyboard':
      return <KeyboardPage />
    case 'profiles':
      return <ProfilesPage />
    case 'library':
      return <LibraryPage onNavigate={onNavigate} />
    case 'hub':
      return <HubPage />
    case 'settings':
      return <SettingsPage />
  }
}

export function App({ initialRoute }: { initialRoute?: string | null; capture?: boolean }): React.JSX.Element {
  const [route, setRoute] = useState<RouteId>(() => (isRouteId(initialRoute) ? initialRoute : 'dashboard'))
  const [deviceKey, setDeviceKey] = useState<string | null>(null)

  const navigate = useCallback((next: RouteId) => {
    setRoute(next)
  }, [])
  const openDevice = useCallback((itemKey: string) => {
    setDeviceKey(itemKey)
    setRoute('device')
  }, [])
  const page = useMemo(
    () => renderPage(route, navigate, openDevice, deviceKey),
    [route, navigate, openDevice, deviceKey],
  )

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TitleBar pageLabel={ROUTE_MAP[route].label} onOpenSettings={() => setRoute('settings')} />
      <div className="flex min-h-0 flex-1">
        <Sidebar route={route} onNavigate={navigate} onOpenDevice={openDevice} />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={route}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="min-h-full"
            >
              {page}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}
