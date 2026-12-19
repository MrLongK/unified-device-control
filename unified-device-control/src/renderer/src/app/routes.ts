import { Activity, Boxes, Globe, Keyboard, Layers, LayoutGrid, Mouse, Settings2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { MessageKey } from '../i18n/core'

export type RouteId = 'devices' | 'device' | 'library' | 'hub' | 'mouse' | 'keyboard' | 'profiles' | 'settings' | 'diagnostics'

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
  { id: 'device', labelKey: 'nav.deviceDetail', descriptionKey: 'nav.deviceDetail', icon: Mouse, group: 'hidden' },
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
