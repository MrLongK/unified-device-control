import { Activity, Boxes, Globe, Keyboard, Layers, LayoutGrid, Mouse, Settings2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type RouteId = 'devices' | 'device' | 'library' | 'hub' | 'mouse' | 'keyboard' | 'profiles' | 'settings' | 'diagnostics'

export interface RouteDef {
  id: RouteId
  label: string
  description: string
  icon: LucideIcon
  group: 'workspace' | 'legacy' | 'system' | 'hidden'
}

export const ROUTES: RouteDef[] = [
  { id: 'devices', label: '设备', description: '我的设备', icon: LayoutGrid, group: 'workspace' },
  { id: 'library', label: '设备库', description: '设备与兼容性', icon: Boxes, group: 'workspace' },
  { id: 'hub', label: '原厂 Hub', description: '原厂官方入口', icon: Globe, group: 'workspace' },
  { id: 'profiles', label: '配置中心', description: '每设备配置档案', icon: Layers, group: 'workspace' },
  { id: 'device', label: '设备详情', description: '设备详情', icon: Mouse, group: 'hidden' },
  { id: 'mouse', label: '鼠标控制', description: '演示数据', icon: Mouse, group: 'legacy' },
  { id: 'keyboard', label: '磁轴键盘', description: '演示数据', icon: Keyboard, group: 'legacy' },
  { id: 'settings', label: '设置', description: '外观与启动', icon: Settings2, group: 'system' },
  { id: 'diagnostics', label: '诊断', description: '设备扫描与诊断', icon: Activity, group: 'system' },
]

export const ROUTE_MAP: Record<RouteId, RouteDef> = ROUTES.reduce(
  (acc, route) => ({ ...acc, [route.id]: route }),
  {} as Record<RouteId, RouteDef>,
)

export const ROUTE_GROUPS: { id: Exclude<RouteDef['group'], 'hidden'>; label: string }[] = [
  { id: 'workspace', label: '工作区' },
  { id: 'legacy', label: '功能演示' },
  { id: 'system', label: '系统' },
]

export function isRouteId(value: string | null | undefined): value is RouteId {
  return !!value && ROUTES.some((route) => route.id === value)
}
