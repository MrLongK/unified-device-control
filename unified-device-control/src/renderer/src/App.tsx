import { useCallback, useMemo, useState } from 'react'
import { motion } from 'motion/react'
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
import { useHubStore } from './state/hub-store'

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
  const { activeDeviceKey, setActiveDeviceKey } = useHubStore()
  const [sidebarExpanded, setSidebarExpanded] = useState(false)
  const navigate = useCallback((next: RouteId) => {
    setRoute(next)
  }, [])
  // 设备详情页的当前设备统一由 HubStore.activeDeviceKey 决定：侧栏设备项、卡片点击、搜索定位都写同一状态，避免各入口打开不同设备。
  const openDevice = useCallback((key: string) => {
    setActiveDeviceKey(key)
    setRoute('device')
  }, [setActiveDeviceKey])
  const page = useMemo(
    () => renderPage(route, navigate, activeDeviceKey, openDevice),
    [route, navigate, activeDeviceKey, openDevice],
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
          {/* 不使用 AnimatePresence 的退出等待：窗口被遮挡/隐藏时 rAF 被节流会让新页面迟迟不渲染；仅保留入场动画。 */}
          <motion.div
            key={route}
            initial={capture ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: capture ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="min-h-full"
          >
            {page}
          </motion.div>
        </main>
      </div>
    </div>
  )
}
