import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { TitleBar } from './app/titlebar'
import { Sidebar } from './app/sidebar'
import { isRouteId, type RouteId } from './app/routes'
import { DevicesPage } from './pages/devices'
import { DeviceDetailPage } from './pages/device-detail'
import { DeviceInfoPage } from './pages/device-info'
import { KeymapPage } from './pages/feature-keymap'
import { MagneticPage } from './pages/feature-magnetic'
import { RatePage } from './pages/feature-rate'
import { LightingPage } from './pages/feature-lighting'
import { HubPage } from './pages/hub'
import { LibraryPage } from './pages/library'
import { MousePage } from './pages/mouse'
import { KeyboardPage } from './pages/keyboard'
import { ProfilesPage } from './pages/profiles'
import { SettingsPage } from './pages/settings'
import { DiagnosticsPage } from './pages/diagnostics'
import { AdapterLabPage } from './pages/adapter-lab'
import { useHubStore } from './state/hub-store'
import { useShowcaseItem } from './lib/use-showcase-item'
import { useDemoMode } from './lib/demo-mode'

function renderPage(
  route: RouteId,
  onNavigate: (next: RouteId) => void,
  activeDeviceKey: string | null,
  onOpenDevice: (deviceKey: string) => void,
): React.JSX.Element {
  switch (route) {
    case 'devices':
      return <DevicesPage onOpenDevice={onOpenDevice} />
    case 'device':
      return <DeviceDetailPage itemKey={activeDeviceKey} onNavigate={onNavigate} />
    case 'deviceInfo':
      return <DeviceInfoRoute itemKey={activeDeviceKey} onNavigate={onNavigate} />
    case 'keymap':
      return <KeymapRoute itemKey={activeDeviceKey} onNavigate={onNavigate} />
    case 'magnetic':
      return <MagneticRoute itemKey={activeDeviceKey} onNavigate={onNavigate} />
    case 'rate':
      return <RateRoute itemKey={activeDeviceKey} onNavigate={onNavigate} />
    case 'lighting':
      return <LightingRoute itemKey={activeDeviceKey} onNavigate={onNavigate} />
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
      return <DiagnosticsPage onOpenLab={() => onNavigate('adapterLab')} />
    case 'adapterLab':
      return <AdapterLabPage />
  }
}

function DeviceInfoRoute({ itemKey, onNavigate }: { itemKey: string | null; onNavigate: (r: RouteId) => void }): React.JSX.Element {
  const item = useShowcaseItem(itemKey)
  return <DeviceInfoPage item={item} onBack={() => onNavigate('device')} />
}
function KeymapRoute({ itemKey, onNavigate }: { itemKey: string | null; onNavigate: (r: RouteId) => void }): React.JSX.Element {
  const item = useShowcaseItem(itemKey)
  return <KeymapPage item={item} onBack={() => onNavigate('device')} />
}
function MagneticRoute({ itemKey, onNavigate }: { itemKey: string | null; onNavigate: (r: RouteId) => void }): React.JSX.Element {
  const item = useShowcaseItem(itemKey)
  return <MagneticPage item={item} onBack={() => onNavigate('device')} />
}
function RateRoute({ itemKey, onNavigate }: { itemKey: string | null; onNavigate: (r: RouteId) => void }): React.JSX.Element {
  const item = useShowcaseItem(itemKey)
  return <RatePage item={item} onBack={() => onNavigate('device')} />
}
function LightingRoute({ itemKey, onNavigate }: { itemKey: string | null; onNavigate: (r: RouteId) => void }): React.JSX.Element {
  const item = useShowcaseItem(itemKey)
  return <LightingPage item={item} onBack={() => onNavigate('device')} />
}

export function App({
  initialRoute,
  initialDeviceKey,
  capture,
}: {
  initialRoute?: string | null
  /** 可选：按首页展示 key 指定当前设备（深链/截图/测试用；不存在时保持默认） */
  initialDeviceKey?: string | null
  capture?: boolean
}): React.JSX.Element {
  const [route, setRoute] = useState<RouteId>(() => (isRouteId(initialRoute) ? initialRoute : 'devices'))
  const { activeDeviceKey, setActiveDeviceKey, showcase } = useHubStore()
  useEffect(() => {
    if (!initialDeviceKey) return
    if (showcase.some((item) => item.key === initialDeviceKey)) setActiveDeviceKey(initialDeviceKey)
  }, [initialDeviceKey, showcase, setActiveDeviceKey])
  const demoMode = useDemoMode()
  // 正式构建未开启演示模式时，直接访问演示路由一律回到设备首页
  const effectiveRoute: RouteId = !demoMode && (route === 'mouse' || route === 'keyboard') ? 'devices' : route
  const [sidebarExpanded, setSidebarExpanded] = useState(false)
  const navigate = useCallback((next: RouteId) => {
    setRoute(next)
  }, [])
  // 设备详情/功能页的当前设备统一由 HubStore.activeDeviceKey 决定：侧栏设备项、卡片点击、搜索定位都写同一状态，避免各入口打开不同设备。
  const openDevice = useCallback((key: string) => {
    setActiveDeviceKey(key)
    setRoute('device')
  }, [setActiveDeviceKey])
  // 设备子页面（概览/信息/改键/磁轴/回报率/灯光）都归属侧栏「设备」入口
  const sidebarRoute: RouteId = ['device', 'deviceInfo', 'keymap', 'magnetic', 'rate', 'lighting'].includes(effectiveRoute)
    ? 'devices'
    : effectiveRoute
  const page = useMemo(
    () => renderPage(effectiveRoute, navigate, activeDeviceKey, openDevice),
    [effectiveRoute, navigate, activeDeviceKey, openDevice],
  )

  return (
    <div className="flex h-full flex-col overflow-hidden bg-bg text-ink">
      <TitleBar onOpenSettings={() => setRoute('settings')} />
      <div className="flex min-h-0 flex-1">
        <Sidebar
          route={sidebarRoute}
          expanded={sidebarExpanded}
          onToggle={() => setSidebarExpanded((value) => !value)}
          onNavigate={navigate}
        />
        <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
          {/* 不使用 AnimatePresence 的退出等待：窗口被遮挡/隐藏时 rAF 被节流会让新页面迟迟不渲染；仅保留入场动画。 */}
          <motion.div
            key={effectiveRoute}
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
