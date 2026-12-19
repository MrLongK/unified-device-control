import { ExternalLink, Globe, Loader2, RefreshCw, X } from 'lucide-react'
import { DeviceBrandLogo } from '../components/app/device-card'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { EMBED_STATE_LABEL, HUB_PHASE_META, hubDisplayName } from '../lib/hub-view'
import { useHubStore } from '../state/hub-store'
import { useI18n, translateMessage } from '../i18n'

function InfoRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line/60 py-2.5 last:border-b-0">
      <dt className="shrink-0 text-[11px] text-ink-3">{label}</dt>
      <dd className="min-w-0 break-all text-right text-[11px] text-ink-2">{children}</dd>
    </div>
  )
}

export function HubPage(): React.JSX.Element {
  const { t } = useI18n()
  const {
    hubs,
    hubState,
    showcase,
    loading,
    error,
    actionError,
    busyHubId,
    openHub,
    openHubExternal,
    closeHub,
  } = useHubStore()
  const hub = hubs.find((candidate) => candidate.embed.state === 'verified') ?? hubs[0] ?? null
  const isActive = Boolean(hub && hubState?.hubId === hub.id)
  const phase = isActive && hubState ? hubState.phase : 'idle'
  const phaseMeta = HUB_PHASE_META[phase]
  const busy = Boolean(hub && busyHubId === hub.id)
  const brandLogo = hub ? showcase.find((item) => item.hubId === hub.id)?.brandLogo ?? null : null

  const open = (): void => {
    if (!hub) return
    if (hub.embed.state === 'verified') void openHub(hub.id)
    else void openHubExternal(hub.id)
  }
  const openExternal = (): void => {
    if (hub) void openHubExternal(hub.id)
  }
  const close = (): void => {
    if (hub && isActive && phase !== 'idle') void closeHub(hub.id)
  }
  const reload = (): void => {
    if (!hub) return
    if (hub.embed.state !== 'verified') {
      void openHubExternal(hub.id)
      return
    }
    void (async () => {
      if (hubState?.hubId === hub.id && hubState.phase !== 'idle') await closeHub(hub.id)
      await openHub(hub.id)
    })()
  }

  const embedMeta = hub ? EMBED_STATE_LABEL[hub.embed.state] : null

  return (
    <div className="mx-auto w-full max-w-[1280px] px-6 py-7 lg:px-8">
      <div className="mb-6">
        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-ink-3">
          <span className="h-px w-5 bg-accent" />
          {t('hub.eyebrow')}
        </div>
        <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-ink">{t('hub.title')}</h1>
      </div>

      {(error || actionError) && (
        <div className="mb-5 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">
          {translateMessage(t, error ?? actionError)}
        </div>
      )}

      {loading && !hub ? (
        <div className="h-[360px] animate-pulse rounded-[22px] border border-line bg-surface-2/60 motion-reduce:animate-none" />
      ) : !hub ? (
        <div className="rounded-[22px] border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
          <p className="text-body font-medium text-ink">{t('hub.notRegistered')}</p>
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.9fr)]">
          <section className="rounded-[22px] border border-line/80 bg-surface p-6 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                {brandLogo ? (
                  <DeviceBrandLogo asset={brandLogo} brand={hub.brand} />
                ) : (
                  <span className="flex h-[34px] min-w-[72px] items-center justify-center rounded-[10px] border border-line/70 bg-white px-2.5 text-[11px] font-semibold tracking-[0.08em] text-[#3C4449]">
                    {hub.brand}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-ink-3">{hub.brand}</p>
                  <h2 className="mt-0.5 truncate text-[24px] font-semibold tracking-[-0.025em] text-ink">
                    {hubDisplayName(hub)}
                  </h2>
                </div>
              </div>
              {embedMeta && <Badge tone={embedMeta.tone}>{t(embedMeta.labelKey)}</Badge>}
            </div>

            {hub.embed.state !== 'verified' && (
              <p className="mt-4 text-caption text-ink-3">{hub.externalFallback.notice}</p>
            )}

            <dl className="mt-5">
              <InfoRow label={t('hub.officialAddress')}>{hub.origin}</InfoRow>
            </dl>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              {hub.embed.state === 'verified' ? (
                <Button type="button" size="md" variant="primary" disabled={busy || phase === 'loading'} onClick={open}>
                  {busy || phase === 'loading' ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  ) : (
                    <ExternalLink className="size-3.5" aria-hidden />
                  )}
                  {busy || phase === 'loading' ? t('hub.opening') : t('detail.openHub')}
                </Button>
              ) : (
                <Button type="button" size="md" variant="primary" disabled={busy} onClick={openExternal}>
                  <ExternalLink className="size-3.5" aria-hidden />
                  {t('hub.openInBrowser')}
                </Button>
              )}
              {hub.embed.state === 'verified' && (
                <Button type="button" size="md" variant="secondary" disabled={busy} onClick={openExternal}>
                  <Globe className="size-3.5" aria-hidden />
                  {t('hub.openInSystemBrowser')}
                </Button>
              )}
              {isActive && phase === 'ready' && (
                <Button type="button" size="md" variant="secondary" disabled={busy} onClick={reload}>
                  <RefreshCw className="size-3.5" aria-hidden />
                  {t('hub.reload')}
                </Button>
              )}
              {isActive && phase !== 'idle' && (
                <Button type="button" size="md" variant="ghost" disabled={busy} onClick={close}>
                  <X className="size-3.5" aria-hidden />
                  {t('common.close')}
                </Button>
              )}
            </div>
          </section>

          <section className="rounded-[22px] border border-line/80 bg-surface p-6 shadow-card">
            <p className="text-[11px] text-ink-3">{t('hub.runState')}</p>
            <div className="mt-3 flex items-center gap-2">
              <StatusDot tone={phaseMeta.tone} pulse={phase === 'loading'} />
              <span className="text-title font-semibold text-ink">{t(phaseMeta.labelKey)}</span>
            </div>
            <div className="mt-5 border-t border-line/70 pt-4">
              <p className="text-[11px] text-ink-3">{t('hub.supportedModels')}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {hub.models.map((model) => (
                  <span
                    key={model.modelId}
                    className="rounded-[8px] border border-line/70 bg-surface px-2 py-1 text-[10px] text-ink-2"
                    title={model.note}
                  >
                    {model.displayName}
                  </span>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
