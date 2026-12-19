import { useMemo } from 'react'
import { Keyboard, Mouse, PanelLeftClose, PanelLeftOpen, ShieldCheck } from 'lucide-react'
import { useHubStore } from '../state/hub-store'
import { DEVICE_CONNECTION_META } from '../lib/hub-view'
import { ROUTES, type RouteDef, type RouteId } from './routes'
import { StatusDot } from '../components/ui/badge'
import { cn } from '../lib/utils'

function RouteButton({
  item,
  active,
  expanded,
  verifiedHub,
  onNavigate,
}: {
  item: RouteDef
  active: boolean
  expanded: boolean
  verifiedHub: boolean
  onNavigate: (route: RouteId) => void
}): React.JSX.Element {
  const Icon = item.icon
  return (
    <li>
      <button
        type="button"
        title={expanded ? item.description : item.label}
        onClick={() => onNavigate(item.id)}
        className={cn(
          'group flex h-[38px] w-full items-center rounded-[10px] text-body transition-colors duration-150',
          expanded ? 'gap-3 px-3 text-left' : 'justify-center px-0',
          active
            ? 'bg-accent-soft font-medium text-accent-ink'
            : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        )}
      >
        <Icon
          className={cn('size-[17px] shrink-0', active ? 'text-accent' : 'text-ink-3 group-hover:text-ink-2')}
          strokeWidth={1.8}
        />
        {expanded && <span className="truncate">{item.label}</span>}
        {expanded && item.id === 'hub' && (
          <span
            className={cn('ml-auto size-1.5 rounded-full', verifiedHub ? 'bg-success' : 'bg-warning')}
            title={verifiedHub ? '原厂 Hub 已核验' : '原厂 Hub 未核验'}
          />
        )}
      </button>
    </li>
  )
}

export function Sidebar({
  route,
  expanded,
  onToggle,
  onNavigate,
}: {
  route: RouteId
  expanded: boolean
  onToggle: () => void
  onNavigate: (route: RouteId) => void
}): React.JSX.Element {
  const { hubs, showcase, activeDeviceKey, setActiveDeviceKey, loading } = useHubStore()
  const devices = useMemo(
    () => showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard'),
    [showcase],
  )
  const verifiedHubCount = hubs.filter((hub) => hub.embed.state === 'verified').length
  const verifiedHub = verifiedHubCount > 0
  const workspaceRoutes = ROUTES.filter((item) => item.group === 'workspace')
  const legacyRoutes = ROUTES.filter((item) => item.group === 'legacy')
  const systemRoutes = ROUTES.filter((item) => item.group === 'system')

  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col border-r border-line/70 bg-bg-deep transition-[width] duration-200 ease-out',
        expanded ? 'w-[216px]' : 'w-[58px]',
      )}
    >
      <div
        className={cn(
          'flex shrink-0 items-center pb-2 pt-3',
          expanded ? 'justify-between px-3' : 'justify-center',
        )}
      >
        {expanded && (
          <span className="pl-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">导航</span>
        )}
        <button
          type="button"
          aria-label={expanded ? '收起导航' : '展开导航'}
          title={expanded ? '收起导航' : '展开导航'}
          onClick={onToggle}
          className="flex size-8 items-center justify-center rounded-[9px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
        >
          {expanded ? (
            <PanelLeftClose className="size-[17px]" strokeWidth={1.8} />
          ) : (
            <PanelLeftOpen className="size-[17px]" strokeWidth={1.8} />
          )}
        </button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {expanded && (
          <p className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">工作区</p>
        )}
        <ul className="space-y-1">
          {workspaceRoutes.map((item) => (
            <RouteButton
              key={item.id}
              item={item}
              active={route === item.id}
              expanded={expanded}
              verifiedHub={verifiedHub}
              onNavigate={onNavigate}
            />
          ))}
        </ul>

        <div className={cn('my-3 h-px bg-line/70', expanded ? 'mx-2' : 'mx-auto w-6')} />

        {expanded && (
          <div className="flex items-center justify-between px-3 pb-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">键鼠设备</p>
            <span className="text-[10px] text-ink-3">{devices.length}</span>
          </div>
        )}
        <ul className="space-y-1">
          {devices.map((item) => {
            const Icon = item.kind === 'keyboard' ? Keyboard : Mouse
            const meta = DEVICE_CONNECTION_META[item.connection]
            const active = item.key === activeDeviceKey
            const tooltip = item.brand + ' ' + item.displayName + ' · ' + meta.label
            return (
              <li key={item.key}>
                <button
                  type="button"
                  title={tooltip}
                  onClick={() => {
                    setActiveDeviceKey(item.key)
                    onNavigate('devices')
                  }}
                  className={cn(
                    'group relative flex w-full items-center transition-colors duration-150',
                    expanded ? 'gap-2.5 rounded-[10px] px-2.5 py-2 text-left' : 'justify-center rounded-[11px] px-0 py-2',
                    active ? 'bg-accent-soft text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                  )}
                >
                  <span
                    className={cn(
                      'relative flex shrink-0 items-center justify-center rounded-[9px] border',
                      expanded ? 'size-8' : 'size-9',
                      active
                        ? 'border-accent/45 bg-accent/10 text-accent'
                        : 'border-line bg-surface-2/60 text-ink-2',
                    )}
                  >
                    <Icon className="size-[17px]" strokeWidth={1.8} />
                    {!expanded && (
                      <span className="absolute -right-0.5 -top-0.5 flex size-[10px] items-center justify-center rounded-full bg-bg-deep">
                        <StatusDot tone={meta.tone} />
                      </span>
                    )}
                  </span>
                  {expanded && (
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-caption font-medium text-ink">{item.displayName}</span>
                        <span className="ml-auto flex shrink-0 items-center gap-1 text-[10px] text-ink-3">
                          <StatusDot tone={meta.tone} />
                          {meta.label}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-3">
                        {item.brand}
                        {item.hubName ? ' · ' + item.hubName : ''}
                      </span>
                    </span>
                  )}
                </button>
              </li>
            )
          })}
          {expanded && devices.length === 0 && (
            <li className="px-3 py-2 text-[11px] text-ink-3">
              {loading ? '正在读取设备…' : '暂无鼠标或键盘设备'}
            </li>
          )}
        </ul>

        {expanded && legacyRoutes.length > 0 && (
          <>
            <p className="px-3 pb-1.5 pt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">
              参数演示（Mock）
            </p>
            <ul className="space-y-1">
              {legacyRoutes.map((item) => (
                <RouteButton
                  key={item.id}
                  item={item}
                  active={route === item.id}
                  expanded={expanded}
                  verifiedHub={verifiedHub}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </>
        )}

        {expanded && systemRoutes.length > 0 && (
          <>
            <p className="px-3 pb-1.5 pt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">
              系统
            </p>
            <ul className="space-y-1">
              {systemRoutes.map((item) => (
                <RouteButton
                  key={item.id}
                  item={item}
                  active={route === item.id}
                  expanded={expanded}
                  verifiedHub={verifiedHub}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </>
        )}

        {!expanded && systemRoutes.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-line/60 pt-3">
            {systemRoutes.map((item) => (
              <RouteButton
                key={item.id}
                item={item}
                active={route === item.id}
                expanded={expanded}
                verifiedHub={verifiedHub}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        )}
      </nav>

      <div className={cn('border-t border-line/60 px-2 py-3', expanded ? '' : 'flex justify-center')}>
        {expanded ? (
          <div className="px-2 text-[10px] leading-[16px] text-ink-3">
            <div className="flex items-center gap-1.5 text-ink-2">
              <ShieldCheck className="size-3.5 text-success" />
              HID 只读发现
            </div>
            <p className="mt-1">参数调整交还原厂 Hub · v0.1.0</p>
          </div>
        ) : (
          <span title="HID 只读发现 · 参数调整交还原厂 Hub">
            <ShieldCheck className="size-4 text-success" />
          </span>
        )}
      </div>
    </aside>
  )
}
