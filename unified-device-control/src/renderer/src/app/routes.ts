import { Boxes, Globe, Info, Keyboard, Layers, LayoutDashboard, Mouse, Settings2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type RouteId =
  | 'dashboard'
  | 'device'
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
  group: 'devices' | 'manage' | 'legacy' | 'system'
  /** 详情等二级页面不在侧栏展示 */
  hidden?: boolean
}

export const ROUTES: RouteDef[] = [
  { id: 'dashboard', label: '设备首页', description: '已发现真实设备、原厂 Hub 匹配与入口', icon: LayoutDashboard, group: 'devices' },
  { id: 'device', label: '设备详情', description: '键鼠设备详情、官方展示资源与连接状态', icon: Info, group: 'devices', hidden: true },
  { id: 'library', label: '设备库', description: '真实 HID 设备、身份证据与原厂 Hub 兼容性', icon: Boxes, group: 'manage' },
  { id: 'hub', label: '官方 Hub', description: '原厂 Hub 注册表、核验证据与隔离入口', icon: Globe, group: 'manage' },
  { id: 'mouse', label: '鼠标控制', description: 'S6 已冻结 · Mock 参数演示，不作支持声明', icon: Mouse, group: 'legacy' },
  { id: 'keyboard', label: '磁轴键盘', description: 'S6 已冻结 · Mock 参数演示，不作支持声明', icon: Keyboard, group: 'legacy' },
  { id: 'profiles', label: '配置中心', description: 'S6 冻结演示 · Mock 配置档案（未落库）', icon: Layers, group: 'legacy' },
  { id: 'settings', label: '设置与诊断', description: '外观、启动项与只读诊断', icon: Settings2, group: 'system' },
]

export const ROUTE_MAP: Record<RouteId, RouteDef> = ROUTES.reduce(
  (acc, route) => ({ ...acc, [route.id]: route }),
  {} as Record<RouteId, RouteDef>,
)

export const ROUTE_GROUPS: { id: RouteDef['group']; label: string }[] = [
  { id: 'devices', label: '设备入口' },
  { id: 'manage', label: '管理与 Hub' },
  { id: 'legacy', label: 'S6 冻结演示' },
  { id: 'system', label: '系统' },
]

export function isRouteId(value: string | null | undefined): value is RouteId {
  return !!value && ROUTES.some((route) => route.id === value)
}
