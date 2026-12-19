import { useCallback, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { TitleBar } from './app/titlebar'
import { Sidebar } from './app/sidebar'
import { isRouteId, type RouteId } from './app/routes'
import { DevicesPage } from './pages/devices'
import { DeviceDetailPage } from './pages/device-detail'
import { HubPage } from './pages/hub'
import { LibraryPage } from './pages/library'
import { MousePage } from './pages/mouse'
import { KeyboardPage } from './pages/keyboard'
import { ProfilesPage } from './pages/profiles'
import { SettingsPage } from './pages/settings'
import { DiagnosticsPage } from './pages/diagnostics'

function renderPage(
  route: RouteId,
  onNavigate: (next: RouteId) => void,
  deviceKey: string | null,
  onOpenDevice: (deviceKey: string) => void,
): React.JSX.Element {
  switch (route) {
    case 'devices':
      return <DevicesPage onOpenDevice={onOpenDevice} />
    case 'device':
      return <DeviceDetailPage itemKey={deviceKey} onNavigate={onNavigate} />
    case 'library':
      return <LibraryPage onNavigate={onNavigate} />
    case 'hub':
      return <HubPage />
    case 'mouse':
      return <MousePage />
    case 'keyboard':
      return <KeyboardPage />
    case 'profiles':
      return <ProfilesPage />
    case 'settings':
      return <SettingsPage />
    case 'diagnostics':
      return <DiagnosticsPage />
  }
}

export function App({ initialRoute, capture }: { initialRoute?: string | null; capture?: boolean }): React.JSX.Element {
  const [route, setRoute] = useState<RouteId>(() => (isRouteId(initialRoute) ? initialRoute : 'devices'))
  const [deviceKey, setDeviceKey] = useState<string | null>(null)
  const [sidebarExpanded, setSidebarExpanded] = useState(false)
  const navigate = useCallback((next: RouteId) => {
    setRoute(next)
  }, [])
  const openDevice = useCallback((key: string) => {
    setDeviceKey(key)
    setRoute('device')
  }, [])
  const page = useMemo(
    () => renderPage(route, navigate, deviceKey, openDevice),
    [route, navigate, deviceKey, openDevice],
  )

  return (
    <div className="flex h-full flex-col overflow-hidden bg-bg text-ink">
      <TitleBar onOpenSettings={() => setRoute('settings')} />
      <div className="flex min-h-0 flex-1">
        <Sidebar
          route={route === 'device' ? 'devices' : route}
          expanded={sidebarExpanded}
          onToggle={() => setSidebarExpanded((value) => !value)}
          onNavigate={navigate}
        />
        <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={route}
              initial={capture ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: capture ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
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
