import { ArrowLeft, ChevronRight, ExternalLink, Gauge, Keyboard, Lightbulb, SlidersHorizontal, User, Layers, Info } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { RouteId } from '../app/routes'
import { DeviceBrandLogo, DeviceProductVisual } from '../components/app/device-card'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { DEVICE_CONNECTION_META, DEVICE_KIND_LABEL } from '../lib/hub-view'
import { displayNameFor, groupNameFor } from '../lib/device-catalog'
import { useHubStore } from '../state/hub-store'
import { useKeyboardSupport, keyboardFeatureFlags } from '../lib/use-keyboard-support'
import { useDemoMode } from '../lib/demo-mode'
import { useI18n } from '../i18n'

const RS7_MODEL_ID = 'atk.aero-rs7-rgb'

function InfoRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-caption text-ink-3">{label}</dt>
      <dd className="min-w-0 text-right text-caption text-ink">{children}</dd>
    </div>
  )
}

function FeatureEntry({
  icon: Icon,
  title,
  description,
  onClick,
}: {
  icon: LucideIcon
  title: string
  description: string
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="detail-feature-entry"
      className="group flex w-full items-center gap-3 rounded-[12px] border border-line/80 bg-surface-2/40 px-3.5 py-3 text-left transition-colors hover:border-accent/40 hover:bg-surface-2"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line bg-surface text-ink-2 transition-colors group-hover:border-accent/40 group-hover:text-accent">
        <Icon className="size-[17px]" strokeWidth={1.8} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-ink">{title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-ink-3">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-ink-3 transition-colors group-hover:text-accent" aria-hidden />
    </button>
  )
}

export function DeviceDetailPage({
  itemKey,
  onNavigate,
}: {
  itemKey: string | null
  onNavigate: (route: RouteId) => void
}): React.JSX.Element {
  const { t } = useI18n()
  const { hubs, showcase, catalog, loading, error, busyHubId, openHub, openHubExternal } = useHubStore()
  const devices = showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard')
  // 仅按 activeDeviceKey 取设备；未找到（已断开）不回退到其它设备
  const item = (itemKey ? devices.find((candidate) => candidate.key === itemKey) : undefined) ?? null
  const { checked, support, detected } = useKeyboardSupport(item)
  const demoMode = useDemoMode()
  const flags = keyboardFeatureFlags(detected, support)
  const displayName = item ? displayNameFor(catalog, item.modelId, item.displayName) : ''
  const conflict = DEVICE_CONNECTION_META[item?.connection ?? 'disconnected']
  const conflictLabel = t(conflict.labelKey)
  const hub = item?.hubId ? hubs.find((candidate) => candidate.id === item.hubId) ?? null : null
  const hubModel = item?.modelId ? hub?.models.find((model) => model.modelId === item.modelId) ?? null : null
  const busy = !!item?.hubId && busyHubId === item.hubId
  const isRs7 = item?.modelId === RS7_MODEL_ID

  const openHubForItem = (): void => {
    if (!item?.hubId) return
    void (item.hubEmbedState === 'verified' ? openHub(item.hubId) : openHubExternal(item.hubId))
  }

  return (
    <PageShell
      title={t('detail.title')}
      actions={
        <Button type="button" size="sm" variant="secondary" onClick={() => onNavigate('devices')}>
          <ArrowLeft className="size-3.5" aria-hidden />
          {t('common.back')}
        </Button>
      }
    >
      {error && (
        <div className="mb-5 rounded-[12px] border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-caption text-danger">
          {error}
        </div>
      )}

      {loading && !item ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="h-[420px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
          <div className="h-[420px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
        </div>
      ) : !item ? (
        <SectionCard title={t('detail.notFoundTitle')}>
          <p className="mb-3 text-caption text-ink-3">{t('detail.deviceNotConnectedHint')}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate('devices')}>
            {t('detail.backHome')}
          </Button>
        </SectionCard>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
          <div className="space-y-5">
            <SectionCard
              title={displayName}
              action={<Badge tone="outline">{t(DEVICE_KIND_LABEL[item.kind])}</Badge>}
            >
              <div className="flex items-start justify-between gap-3">
                <DeviceBrandLogo asset={item.brandLogo} brand={item.brand} />
                <span className="text-[11px] text-ink-3">{item.hubName ?? t('devices.card.unregisteredHub')}</span>
              </div>
              <DeviceProductVisual item={item} className="mt-4 h-[320px] p-6" imageClassName="max-h-[280px]" />
              <div className="mt-4 flex flex-wrap items-center gap-2" title={t(conflict.hintKey)}>
                <StatusDot tone={conflict.tone} />
                <span className="text-caption font-medium text-ink">{conflictLabel}</span>
                <span className="ml-auto text-[11px] text-ink-3">{item.brand}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/70 pt-4">
                <Button
                  type="button"
                  size="sm"
                  variant="soft"
                  disabled={!item.hubId || busy}
                  onClick={openHubForItem}
                >
                  <ExternalLink className="size-3.5" aria-hidden />
                  {busy ? t('detail.opening') : t('detail.openHub')}
                </Button>
              </div>
            </SectionCard>
          </div>

          <div className="space-y-5">
            <SectionCard title={t('detail.featuresTitle')}>
              <div className="grid gap-2">
                {checked && flags.keymapRead && (
                  <FeatureEntry
                    icon={Keyboard}
                    title={t('nav.keymap')}
                    description={t('detail.feature.keymap')}
                    onClick={() => onNavigate('keymap')}
                  />
                )}
                {checked && flags.magneticRead && (
                  <FeatureEntry
                    icon={SlidersHorizontal}
                    title={t('nav.magnetic')}
                    description={t('detail.feature.magnetic')}
                    onClick={() => onNavigate('magnetic')}
                  />
                )}
                {isRs7 && (
                  <FeatureEntry
                    icon={Gauge}
                    title={t('nav.rate')}
                    description={t('detail.feature.rate')}
                    onClick={() => onNavigate('rate')}
                  />
                )}
                {isRs7 && (
                  <FeatureEntry
                    icon={Lightbulb}
                    title={t('detail.lightingTitle')}
                    description={t('detail.feature.lighting')}
                    onClick={() => onNavigate('lighting')}
                  />
                )}
                <FeatureEntry
                  icon={Layers}
                  title={t('detail.profiles')}
                  description={t('detail.feature.profiles')}
                  onClick={() => onNavigate('profiles')}
                />
                <FeatureEntry
                  icon={Info}
                  title={t('detail.infoTitle')}
                  description={t('detail.feature.info')}
                  onClick={() => onNavigate('deviceInfo')}
                />
                {item.kind === 'mouse' && demoMode && (
                  <FeatureEntry
                    icon={User}
                    title={t('detail.mouseEntry')}
                    description={t('detail.mouseEntryDescription')}
                    onClick={() => onNavigate('mouse')}
                  />
                )}
              </div>
              {item.kind === 'keyboard' && checked && !flags.keymapRead && !flags.magneticRead && !isRs7 && (
                <p className="mt-3 rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-3">
                  {t('keyboard.unsupportedFeature')}
                </p>
              )}
            </SectionCard>
            <SectionCard title={t('detail.infoTitle')}>
              <dl className="divide-y divide-line/70">
                <InfoRow label={t('detail.brand')}>{item.brand}</InfoRow>
                <InfoRow label={t('detail.kind')}>{t(DEVICE_KIND_LABEL[item.kind])}</InfoRow>
                <InfoRow label={t('detail.connection')}>{hubModel?.connection ?? '—'}</InfoRow>
                <InfoRow label={t('detail.group')}>{groupNameFor(catalog, item.modelId, t('devices.ungrouped'))}</InfoRow>
                <InfoRow label={t('detail.hub')}>{hub ? hub.name : t('detail.unregisteredHub')}</InfoRow>
              </dl>
              <div className="mt-3 flex justify-end">
                <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('deviceInfo')}>
                  {t('common.details')}
                </Button>
              </div>
            </SectionCard>
          </div>
        </div>
      )}
    </PageShell>
  )
}
