import { useMemo } from 'react'
import { Keyboard, Mouse, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useHubStore } from '../state/hub-store'
import { DEVICE_CONNECTION_META } from '../lib/hub-view'
import { catalogGroupFor, displayNameFor } from '../lib/device-catalog'
import { useI18n } from '../i18n'
import { ROUTES, type RouteDef, type RouteId } from './routes'
import { useDemoMode } from '../lib/demo-mode'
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
  const { t } = useI18n()
  const Icon = item.icon
  return (
    <li>
      <button
        type="button"
        title={expanded ? t(item.descriptionKey) : t(item.labelKey)}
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
        {expanded && <span className="truncate">{t(item.labelKey)}</span>}
        {expanded && item.id === 'hub' && (
          <span
            className={cn('ml-auto size-1.5 rounded-full', verifiedHub ? 'bg-success' : 'bg-warning')}
            title={t(verifiedHub ? 'nav.hubVerified' : 'nav.hubUnverified')}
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
  const { t } = useI18n()
  const { hubs, showcase, catalog, activeDeviceKey, setActiveDeviceKey, loading } = useHubStore()
  const demoMode = useDemoMode()
  const devices = useMemo(
    () => showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard'),
    [showcase],
  )
  const verifiedHubCount = hubs.filter((hub) => hub.embed.state === 'verified').length
  const verifiedHub = verifiedHubCount > 0
  const workspaceRoutes = ROUTES.filter((item) => item.group === 'workspace')
  // 演示页（Mock 示例数据）只在开发构建或用户主动开启演示模式时出现
  const legacyRoutes = demoMode ? ROUTES.filter((item) => item.group === 'legacy') : []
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
          <span className="pl-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">{t('nav.navigation')}</span>
        )}
        <button
          type="button"
          aria-label={t(expanded ? 'nav.collapse' : 'nav.expand')}
          title={t(expanded ? 'nav.collapse' : 'nav.expand')}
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
          <p className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">{t('nav.group.workspace')}</p>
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
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">{t('nav.keyboardMousePanel')}</p>
            <span className="text-[10px] text-ink-3">{devices.length}</span>
          </div>
        )}
        <ul className="space-y-1">
          {devices.map((item) => {
            const Icon = item.kind === 'keyboard' ? Keyboard : Mouse
            const meta = DEVICE_CONNECTION_META[item.connection]
            const metaLabel = t(meta.labelKey)
            const active = item.key === activeDeviceKey
            const name = displayNameFor(catalog, item.modelId, item.displayName)
            const group = catalogGroupFor(catalog, item.modelId)
            // 悬停提示只显示名称与状态，不再前置品牌（官方名称已含品牌，自定义名称保持原样）
            const tooltip = name + ' · ' + metaLabel
            return (
              <li key={item.key}>
                <button
                  type="button"
                  title={tooltip}
                  onClick={() => {
                    setActiveDeviceKey(item.key)
                    onNavigate('device')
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
                        <span className="truncate text-caption font-medium text-ink">{name}</span>
                        <span className="ml-auto flex shrink-0 items-center gap-1 text-[10px] text-ink-3">
                          <StatusDot tone={meta.tone} />
                          {metaLabel}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-3">
                        {group ? group.name : item.hubName ?? ''}
                      </span>
                    </span>
                  )}
                </button>
              </li>
            )
          })}
          {expanded && devices.length === 0 && (
            <li className="px-3 py-2 text-[11px] text-ink-3">
              {loading ? t('nav.readingDevices') : t('nav.noDevices')}
            </li>
          )}
        </ul>

        {expanded && legacyRoutes.length > 0 && (
          <>
            <p className="px-3 pb-1.5 pt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">
              {t('nav.group.legacy')}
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
              {t('nav.group.system')}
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

      <div className="border-t border-line/60 px-3 py-3">
        <p className="text-[10px] text-ink-3">{expanded ? 'KM Hub v0.1.0' : 'v0.1'}</p>
      </div>
    </aside>
  )
}
