import { useCallback, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { TitleBar } from './app/titlebar'
import { Sidebar } from './app/sidebar'
import { isRouteId, type RouteId } from './app/routes'
import { HubPage } from './pages/hub'
import { LibraryPage } from './pages/library'
import { MousePage } from './pages/mouse'
import { KeyboardPage } from './pages/keyboard'
import { ProfilesPage } from './pages/profiles'
import { SettingsPage } from './pages/settings'

function renderPage(
  route: RouteId,
  onNavigate: (next: RouteId) => void,
  capture: boolean,
): React.JSX.Element {
  switch (route) {
    case 'hub':
      return <HubPage autoOpen={!capture} />
    case 'library':
      return <LibraryPage onNavigate={onNavigate} />
    case 'mouse':
      return <MousePage />
    case 'keyboard':
      return <KeyboardPage />
    case 'profiles':
      return <ProfilesPage />
    case 'settings':
      return <SettingsPage />
  }
}

export function App({ initialRoute, capture }: { initialRoute?: string | null; capture?: boolean }): React.JSX.Element {
  const [route, setRoute] = useState<RouteId>(() => (isRouteId(initialRoute) ? initialRoute : 'hub'))
  const [sidebarExpanded, setSidebarExpanded] = useState(false)
  const navigate = useCallback((next: RouteId) => {
    setRoute(next)
  }, [])
  const page = useMemo(() => renderPage(route, navigate, Boolean(capture)), [route, navigate, capture])

  return (
    <div className="flex h-full flex-col overflow-hidden bg-bg text-ink">
      <TitleBar onOpenSettings={() => setRoute('settings')} />
      <div className="flex min-h-0 flex-1">
        <Sidebar
          route={route}
          expanded={sidebarExpanded}
          onToggle={() => setSidebarExpanded((value) => !value)}
          onNavigate={navigate}
        />
        <main
          className={
            'relative min-h-0 min-w-0 flex-1 ' + (route === 'hub' ? 'overflow-hidden' : 'overflow-y-auto')
          }
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={route}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className={route === 'hub' ? 'h-full' : 'min-h-full'}
            >
              {page}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}
