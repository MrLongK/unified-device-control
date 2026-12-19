import { Boxes, Globe, Keyboard, Layers, LayoutGrid, Mouse, Settings2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type RouteId = 'devices' | 'device' | 'library' | 'hub' | 'mouse' | 'keyboard' | 'profiles' | 'settings'

export interface RouteDef {
  id: RouteId
  label: string
  description: string
  icon: LucideIcon
  group: 'workspace' | 'legacy' | 'system' | 'hidden'
}

export const ROUTES: RouteDef[] = [
  { id: 'devices', label: '设备', description: 'KM Hub 自己的设备展示页（鼠标 / 键盘）', icon: LayoutGrid, group: 'workspace' },
  { id: 'library', label: '设备库', description: '真实 HID 发现、身份与兼容性', icon: Boxes, group: 'workspace' },
  { id: 'hub', label: '原厂 Hub', description: '独立隔离窗口打开经过核验的官方 Hub', icon: Globe, group: 'workspace' },
  { id: 'device', label: '设备详情', description: '设备详情与官方资源', icon: Mouse, group: 'hidden' },
  { id: 'mouse', label: '鼠标控制', description: 'S6 已冻结 · Mock 参数演示，不作支持声明', icon: Mouse, group: 'legacy' },
  { id: 'keyboard', label: '磁轴键盘', description: 'S6 已冻结 · Mock 参数演示，不作支持声明', icon: Keyboard, group: 'legacy' },
  { id: 'profiles', label: '配置中心', description: 'S6 冻结演示 · Mock 配置档案（未落库）', icon: Layers, group: 'legacy' },
  { id: 'settings', label: '设置与诊断', description: '外观、启动项与只读诊断', icon: Settings2, group: 'system' },
]

export const ROUTE_MAP: Record<RouteId, RouteDef> = ROUTES.reduce(
  (acc, route) => ({ ...acc, [route.id]: route }),
  {} as Record<RouteId, RouteDef>,
)

export const ROUTE_GROUPS: { id: Exclude<RouteDef['group'], 'hidden'>; label: string }[] = [
  { id: 'workspace', label: '工作区' },
  { id: 'legacy', label: 'S6 冻结演示' },
  { id: 'system', label: '系统' },
]

export function isRouteId(value: string | null | undefined): value is RouteId {
  return !!value && ROUTES.some((route) => route.id === value)
}
