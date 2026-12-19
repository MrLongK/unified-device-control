import { useMemo } from 'react'
import { Boxes, CircleHelp, Keyboard, Mouse, ShieldCheck } from 'lucide-react'
import { useHubStore } from '../state/hub-store'
import { toRealDeviceViews } from '../lib/hub-view'
import { ROUTE_GROUPS, ROUTES, type RouteId } from './routes'
import { StatusDot } from '../components/ui/badge'
import { cn } from '../lib/utils'

export function Sidebar({ route, onNavigate }: { route: RouteId; onNavigate: (route: RouteId) => void }): React.JSX.Element {
  const { hubs, identities, discoveryDevices, loading } = useHubStore()
  const views = useMemo(
    () => toRealDeviceViews(hubs, identities, discoveryDevices),
    [hubs, identities, discoveryDevices],
  )
  const verifiedHubCount = hubs.filter((hub) => hub.embed.state === 'verified').length

  return (
    <aside className="flex w-[232px] shrink-0 flex-col border-r border-line/80 bg-surface-2/40 px-3 pb-3">
      <nav className="flex-1 overflow-y-auto pt-4">
        {ROUTE_GROUPS.map((group) => (
          <div key={group.id} className="mb-4">
            <p className="px-2 pb-1.5 text-[10px] font-semibold tracking-[0.16em] text-ink-3 uppercase">{group.label}</p>
            <ul className="space-y-0.5">
              {ROUTES.filter((item) => item.group === group.id).map((item) => {
                const active = route === item.id
                const Icon = item.icon
                return (
                  <li key={item.id}>
                    <button
                      onClick={() => onNavigate(item.id)}
                      className={cn(
                        'flex h-[34px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-body transition-colors duration-150',
                        active ? 'bg-accent-soft font-medium text-accent-ink' : 'text-ink-2 hover:bg-surface hover:text-ink',
                      )}
                    >
                      <Icon className={cn('size-4 shrink-0', active ? 'text-accent' : 'text-ink-3')} />
                      <span className="truncate">{item.label}</span>
                      {item.id === 'hub' && (
                        <span className="ml-auto rounded-[5px] border border-line-strong/70 px-1 text-[10px] text-ink-3">
                          {verifiedHubCount > 0 ? '已核验' : '回退'}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}

        <div>
          <div className="flex items-center justify-between px-2 pb-1.5">
            <p className="text-[10px] font-semibold tracking-[0.16em] text-ink-3 uppercase">已发现设备</p>
            <span className="text-[10px] text-ink-3">{views.length}</span>
          </div>
          <ul className="space-y-0.5">
            {views.map((view) => {
              const Icon = view.kind === 'keyboard' ? Keyboard : view.kind === 'mouse' ? Mouse : Boxes
              const dotTone =
                view.identity.status === 'confirmed'
                  ? 'success'
                  : view.identity.status === 'identified'
                    ? 'accent'
                    : view.identity.status === 'ambiguous'
                      ? 'warning'
                      : 'neutral'
              return (
                <li key={view.deviceKey}>
                  <button
                    onClick={() => onNavigate('library')}
                    className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-surface"
                  >
                    <span className="flex size-[26px] shrink-0 items-center justify-center rounded-[8px] border border-line bg-surface text-ink-2">
                      <Icon className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <StatusDot tone={dotTone} />
                        <span className="truncate text-caption font-medium text-ink">{view.brand}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-ink-3">{view.displayName}</span>
                    </span>
                  </button>
                </li>
              )
            })}
            {views.length === 0 && (
              <li className="px-2.5 py-2 text-[11px] text-ink-3">{loading ? '正在只读枚举…' : '暂无真实 HID 设备'}</li>
            )}
          </ul>
        </div>
      </nav>

      <div className="mt-3 rounded-[14px] border border-line bg-surface p-3">
        <div className="flex items-center gap-2 text-caption font-medium text-ink">
          <ShieldCheck className="size-4 text-success" />
          路线 A · 原厂 Hub 优先
        </div>
        <p className="mt-1.5 text-[11px] leading-[16px] text-ink-3">
          KM Hub 只读发现与型号匹配；参数调整交还原厂官方 Hub。
        </p>
        <div className="mt-2 flex items-center gap-1 text-[11px] text-ink-3">
          <CircleHelp className="size-3.5" />
          S7 · 真实 HID 只读 + 隔离 Session
        </div>
      </div>
    </aside>
  )
}
