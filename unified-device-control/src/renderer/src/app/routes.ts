import { Boxes, Globe, Keyboard, Layers, LayoutDashboard, Mouse, Settings2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type RouteId =
  | 'dashboard'
  | 'mouse'
  | 'keyboard'
  | 'profiles'
  | 'library'
  | 'hub'
  | 'settings'

export interface RouteDef {
  id: RouteId
  label: string
  description: string
  icon: LucideIcon
  group: 'control' | 'manage' | 'system'
}

export const ROUTES: RouteDef[] = [
  { id: 'dashboard', label: '设备首页', description: '已连接设备、支持状态与最近活动', icon: LayoutDashboard, group: 'control' },
  { id: 'mouse', label: '鼠标控制', description: 'DPI、回报率与按键映射', icon: Mouse, group: 'control' },
  { id: 'keyboard', label: '磁轴键盘', description: '逐键触发点与快速触发', icon: Keyboard, group: 'control' },
  { id: 'profiles', label: '配置中心', description: '配置档案的保存、复制与切换', icon: Layers, group: 'manage' },
  { id: 'library', label: '设备库', description: '型号支持状态与能力矩阵', icon: Boxes, group: 'manage' },
  { id: 'hub', label: '官方 Hub', description: '隔离回退链路，不影响自研协议', icon: Globe, group: 'manage' },
  { id: 'settings', label: '设置与诊断', description: '外观、启动项与只读诊断', icon: Settings2, group: 'system' },
]

export const ROUTE_MAP: Record<RouteId, RouteDef> = ROUTES.reduce(
  (acc, route) => ({ ...acc, [route.id]: route }),
  {} as Record<RouteId, RouteDef>,
)

export const ROUTE_GROUPS: { id: RouteDef['group']; label: string }[] = [
  { id: 'control', label: '控制' },
  { id: 'manage', label: '管理' },
  { id: 'system', label: '系统' },
]

export function isRouteId(value: string | null | undefined): value is RouteId {
  return !!value && ROUTES.some((route) => route.id === value)
}
