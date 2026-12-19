import { AlertTriangle, ExternalLink, Keyboard, Minus, Mouse, Moon, RefreshCw, Settings2, Square, Sun, X, Zap } from 'lucide-react'
import { useTheme } from '../design-system/theme'
import { useHubStore } from '../state/hub-store'
import { DEVICE_CONNECTION_META, HUB_PHASE_META, hubDisplayName } from '../lib/hub-view'
import { displayNameFor } from '../lib/device-catalog'
import { StatusDot } from '../components/ui/badge'
import { cn } from '../lib/utils'
import { useI18n } from '../i18n'

export function TitleBar({ onOpenSettings }: { onOpenSettings: () => void }): React.JSX.Element {
  const { resolved, toggle } = useTheme()
  const { t } = useI18n()
  const {
    error,
    actionError,
    hubs,
    hubState,
    showcase,
    catalog,
    activeDeviceKey,
    busyHubId,
    openHub,
    openHubExternal,
    closeHub,
  } = useHubStore()

  const activeDevice = showcase.find((item) => item.key === activeDeviceKey) ?? showcase[0] ?? null
  const activeConnection = activeDevice ? DEVICE_CONNECTION_META[activeDevice.connection] : null
  const connectionLabel = activeConnection ? t(activeConnection.labelKey) : ''
  const activeName = activeDevice ? displayNameFor(catalog, activeDevice.modelId, activeDevice.displayName) : ''
  const targetHub =
    hubs.find((hub) => hub.id === (activeDevice?.hubId ?? hubState?.hubId)) ??
    hubs.find((hub) => hub.embed.state === 'verified') ??
    hubs[0] ??
    null
  const storeError = error ?? actionError
  const phase = hubState?.phase ?? 'idle'
  const isActiveHub = Boolean(targetHub && hubState?.hubId === targetHub.id)
  const phaseMeta = HUB_PHASE_META[phase]
  const phaseLabel = isActiveHub ? t(phaseMeta.labelKey) : t('status.hubIdle')
  const phaseTone = isActiveHub ? phaseMeta.tone : 'neutral'
  const isLoadingHub = isActiveHub && phase === 'loading'
  const host = (hubState?.url ?? targetHub?.origin ?? '')
    .replace('https://', '')
    .replace('http://', '')
    .split('/')[0] ?? ''
  const pillText = storeError
    ? storeError
    : targetHub
      ? hubDisplayName(targetHub) + ' · ' + phaseLabel
      : t('titlebar.unregisteredHub')
  const busy = Boolean(targetHub && busyHubId === targetHub.id)

  const reloadHub = (): void => {
    if (!targetHub) return
    if (targetHub.embed.state !== 'verified') {
      void openHubExternal(targetHub.id)
      return
    }
    void (async () => {
      if (hubState?.hubId === targetHub.id && hubState.phase !== 'idle') await closeHub(targetHub.id)
      await openHub(targetHub.id)
    })()
  }
  const openExternal = (): void => {
    if (targetHub) void openHubExternal(targetHub.id)
  }
  const call = (action: 'minimize' | 'toggleMaximize' | 'close'): void => {
    const api = window.deviceAPI?.window
    if (!api) return
    if (action === 'minimize') void api.minimize()
    else if (action === 'toggleMaximize') void api.toggleMaximize()
    else void api.close()
  }
  const barButtonClass =
    'flex size-8 items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-40'

  return (
    <header className="drag-region flex h-[52px] shrink-0 items-center border-b border-line/80 bg-bg-deep/95 px-4 backdrop-blur-xl">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="flex size-[26px] items-center justify-center rounded-[8px] bg-accent text-white shadow-[0_0_20px_rgba(255,90,31,0.28)]">
            <Zap className="size-[16px] fill-current" strokeWidth={2} />
          </span>
          <span className="text-[15px] font-semibold tracking-[0.02em] text-ink">KM HUB</span>
        </div>
        <span className="h-4 w-px shrink-0 bg-line/80" />
        {activeDevice && activeConnection && (
          <div
            className="hidden min-w-0 items-center gap-2 md:flex"
            title={activeName}
          >
            {activeDevice.kind === 'keyboard' ? (
              <Keyboard className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.8} />
            ) : (
              <Mouse className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.8} />
            )}
            <span className="max-w-[150px] truncate text-caption font-medium text-ink-2">
              {activeName}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-[10px] text-ink-3">
              <StatusDot tone={activeConnection.tone} />
              {connectionLabel}
            </span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center">
        <div
          className={cn(
            'flex h-[30px] min-w-0 max-w-[380px] items-center gap-2 rounded-pill border px-3 text-caption shadow-[0_8px_28px_-16px_rgba(0,0,0,0.8)]',
            storeError ? 'border-danger/30 bg-danger-soft text-danger' : 'border-line/80 bg-surface/90 text-ink',
          )}
          title={storeError ?? hubState?.message ?? undefined}
        >
          {storeError ? (
            <AlertTriangle className="size-3.5 shrink-0" />
          ) : (
            <StatusDot tone={phaseTone} pulse={isLoadingHub} />
          )}
          <span className="truncate font-medium">{pillText}</span>
          {!storeError && host && <span className="hidden truncate text-[10px] text-ink-3 lg:inline">{host}</span>}
        </div>
      </div>

      <div className="no-drag flex flex-1 items-center justify-end gap-0.5">
        <button
          type="button"
          aria-label={t('titlebar.reloadHub')}
          title={t('titlebar.reloadHub')}
          disabled={!targetHub || busy}
          onClick={reloadHub}
          className={barButtonClass}
        >
          <RefreshCw className="size-[15px]" strokeWidth={1.8} />
        </button>
        <button
          type="button"
          aria-label={t('titlebar.openHubInBrowser')}
          title={t('titlebar.openHubInBrowser')}
          disabled={!targetHub || busy}
          onClick={openExternal}
          className={barButtonClass}
        >
          <ExternalLink className="size-[15px]" strokeWidth={1.8} />
        </button>
        <button type="button" aria-label={t('titlebar.toggleTheme')} title={t('titlebar.toggleThemeHint')} onClick={toggle} className={barButtonClass}>
          {resolved === 'dark' ? <Sun className="size-[16px]" strokeWidth={1.8} /> : <Moon className="size-[16px]" strokeWidth={1.8} />}
        </button>
        <button
          type="button"
          aria-label={t('titlebar.settings')}
          title={t('titlebar.settings')}
          onClick={onOpenSettings}
          className={barButtonClass}
        >
          <Settings2 className="size-[16px]" strokeWidth={1.8} />
        </button>
        <span className="mx-1 h-4 w-px bg-line/80" />
        <button
          type="button"
          aria-label={t('titlebar.minimize')}
          onClick={() => call('minimize')}
          className="flex h-8 w-9 items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <Minus className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label={t('titlebar.maximize')}
          onClick={() => call('toggleMaximize')}
          className="flex h-8 w-9 items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <Square className="size-3" />
        </button>
        <button
          type="button"
          aria-label={t('titlebar.close')}
          onClick={() => call('close')}
          className="flex h-8 w-9 items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-danger hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </header>
  )
}
