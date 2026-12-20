import { Activity, Boxes, Globe, Keyboard, Layers, LayoutGrid, Mouse, Settings2, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { MessageKey } from '../i18n/core'

export type RouteId =
  | 'devices'
  | 'device'
  | 'deviceInfo'
  | 'keymap'
  | 'magnetic'
  | 'rate'
  | 'lighting'
  | 'library'
  | 'hub'
  | 'mouse'
  | 'keyboard'
  | 'profiles'
  | 'settings'
  | 'diagnostics'
  | 'adapterLab'

export interface RouteDef {
  id: RouteId
  labelKey: MessageKey
  descriptionKey: MessageKey
  icon: LucideIcon
  group: 'workspace' | 'legacy' | 'system' | 'hidden'
}

export const ROUTES: RouteDef[] = [
  { id: 'devices', labelKey: 'nav.devices', descriptionKey: 'nav.devicesDescription', icon: LayoutGrid, group: 'workspace' },
  { id: 'library', labelKey: 'nav.library', descriptionKey: 'nav.libraryDescription', icon: Boxes, group: 'workspace' },
  { id: 'hub', labelKey: 'nav.hub', descriptionKey: 'nav.hubDescription', icon: Globe, group: 'workspace' },
  { id: 'profiles', labelKey: 'nav.profiles', descriptionKey: 'nav.profilesDescription', icon: Layers, group: 'workspace' },
  // 设备上下文驱动的独立功能页面：由设备详情页进入，不在全局导航重复列出
  { id: 'device', labelKey: 'nav.deviceDetail', descriptionKey: 'nav.deviceDetail', icon: Mouse, group: 'hidden' },
  { id: 'deviceInfo', labelKey: 'nav.deviceInfo', descriptionKey: 'nav.deviceInfo', icon: Mouse, group: 'hidden' },
  { id: 'keymap', labelKey: 'nav.keymap', descriptionKey: 'nav.keymap', icon: Keyboard, group: 'hidden' },
  { id: 'magnetic', labelKey: 'nav.magnetic', descriptionKey: 'nav.magnetic', icon: Keyboard, group: 'hidden' },
  { id: 'rate', labelKey: 'nav.rate', descriptionKey: 'nav.rate', icon: Activity, group: 'hidden' },
  { id: 'lighting', labelKey: 'nav.lighting', descriptionKey: 'nav.lighting', icon: Activity, group: 'hidden' },
  // 开发者测试台：仅由诊断页入口进入，不出现在全局导航
  { id: 'adapterLab', labelKey: 'nav.adapterLab', descriptionKey: 'nav.adapterLabDescription', icon: Wrench, group: 'hidden' },
  // 演示页：仅开发构建或用户主动开启演示模式时出现在侧栏
  { id: 'mouse', labelKey: 'nav.mouse', descriptionKey: 'nav.mouseDescription', icon: Mouse, group: 'legacy' },
  { id: 'keyboard', labelKey: 'nav.keyboard', descriptionKey: 'nav.keyboardDescription', icon: Keyboard, group: 'legacy' },
  { id: 'settings', labelKey: 'nav.settings', descriptionKey: 'nav.settingsDescription', icon: Settings2, group: 'system' },
  { id: 'diagnostics', labelKey: 'nav.diagnostics', descriptionKey: 'nav.diagnosticsDescription', icon: Activity, group: 'system' },
]

export const ROUTE_MAP: Record<RouteId, RouteDef> = ROUTES.reduce(
  (acc, route) => ({ ...acc, [route.id]: route }),
  {} as Record<RouteId, RouteDef>,
)

export const ROUTE_GROUPS: { id: Exclude<RouteDef['group'], 'hidden'>; labelKey: MessageKey }[] = [
  { id: 'workspace', labelKey: 'nav.group.workspace' },
  { id: 'legacy', labelKey: 'nav.group.legacy' },
  { id: 'system', labelKey: 'nav.group.system' },
]

export function isRouteId(value: string | null | undefined): value is RouteId {
  return !!value && ROUTES.some((route) => route.id === value)
}
