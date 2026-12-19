import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { TitleBar } from './app/titlebar'
import { Sidebar } from './app/sidebar'
import { ROUTE_MAP, isRouteId, type RouteId } from './app/routes'
import { DashboardPage } from './pages/dashboard'
import { MousePage } from './pages/mouse'
import { KeyboardPage } from './pages/keyboard'
import { ProfilesPage } from './pages/profiles'
import { LibraryPage } from './pages/library'
import { HubPage } from './pages/hub'
import { SettingsPage } from './pages/settings'

function renderPage(route: RouteId, onNavigate: (next: RouteId) => void): React.JSX.Element {
  switch (route) {
    case 'dashboard':
      return <DashboardPage onNavigate={onNavigate} />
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
  const page = useMemo(() => renderPage(route, setRoute), [route])

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TitleBar pageLabel={ROUTE_MAP[route].label} onOpenSettings={() => setRoute('settings')} />
      <div className="flex min-h-0 flex-1">
        <Sidebar route={route} onNavigate={setRoute} />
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
