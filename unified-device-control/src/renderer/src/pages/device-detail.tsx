import { ArrowLeft, ChevronRight, ExternalLink, Gauge, Info, Keyboard, Layers, Lightbulb, SlidersHorizontal, User } from 'lucide-react'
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

/** 设备概况字段：紧凑的两列基础信息（标签在上、值在下）。 */
function OverviewField({ label, children, title }: { label: string; children: React.ReactNode; title?: string }): React.JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] leading-4 text-ink-3">{label}</dt>
      <dd className="mt-0.5 truncate text-caption font-medium text-ink" title={title}>
        {children}
      </dd>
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

/**
 * 设备详情：左侧为「设备展示 + 设备概况」一体化模块，右侧只列当前设备支持的功能入口。
 * 完整识别/硬件/连接参数放二级页面（deviceInfo），这里只保留品牌/类型/连接方式/分组四项概况。
 */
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
  const connectionText = hubModel?.connection ?? '—'
  const groupText = item ? groupNameFor(catalog, item.modelId, t('devices.ungrouped')) : ''
  // 功能入口数量：仅用于判断右卡内容较少时是否显示底部说明（不参与门控）
  const featureCount =
    (checked && flags.keymapRead ? 1 : 0) +
    (checked && flags.magneticRead ? 1 : 0) +
    (isRs7 ? 2 : 0) +
    2 +
    (item?.kind === 'mouse' && demoMode ? 1 : 0)
  const showUnsupportedNote =
    item?.kind === 'keyboard' && checked && !flags.keymapRead && !flags.magneticRead && !isRs7
  const showVerifiedOnlyNote = !showUnsupportedNote && featureCount <= 3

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
        <div className="grid gap-5 lg:grid-cols-2 xl:gap-6">
          <div className="h-[560px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
          <div className="h-[560px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
        </div>
      ) : !item ? (
        <SectionCard title={t('detail.notFoundTitle')}>
          <p className="mb-3 text-caption text-ink-3">{t('detail.deviceNotConnectedHint')}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate('devices')}>
            {t('detail.backHome')}
          </Button>
        </SectionCard>
      ) : (
        <div className="grid items-stretch gap-5 lg:grid-cols-2 xl:gap-6" data-testid="detail-columns">
          {/* 左右两卡等宽、等高：同一网格行拉伸，右卡功能列表在卡内垂直居中（功能少时不偏上） */}
          {/* 左：设备展示 + 设备概况（同一卡片） */}
          <SectionCard
            title={displayName}
            action={<Badge tone="outline">{t(DEVICE_KIND_LABEL[item.kind])}</Badge>}
          >
            <div className="flex items-center justify-between gap-3">
              <DeviceBrandLogo asset={item.brandLogo} brand={item.brand} />
              <span className="text-[11px] text-ink-3">{item.hubName ?? t('devices.card.unregisteredHub')}</span>
            </div>

            <DeviceProductVisual item={item} className="mt-3 h-[240px] p-5" imageClassName="max-h-[200px]" />

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-caption font-medium text-ink" title={t(conflict.hintKey)}>
                <StatusDot tone={conflict.tone} />
                {conflictLabel}
              </span>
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

            <div className="mt-5 border-t border-line/70 pt-4" data-testid="detail-overview">
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-caption font-medium text-ink-2">{t('detail.overviewTitle')}</h4>
                <button
                  type="button"
                  data-testid="detail-more-params"
                  onClick={() => onNavigate('deviceInfo')}
                  className="inline-flex items-center gap-0.5 rounded-[8px] px-1.5 py-0.5 text-caption font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-accent"
                >
                  {t('detail.moreParams')}
                  <ChevronRight className="size-3.5" aria-hidden />
                </button>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3">
                <OverviewField label={t('detail.brand')}>{item.brand}</OverviewField>
                <OverviewField label={t('detail.kind')}>{t(DEVICE_KIND_LABEL[item.kind])}</OverviewField>
                <OverviewField label={t('detail.connection')} title={connectionText}>
                  {connectionText}
                </OverviewField>
                <OverviewField label={t('detail.group')} title={groupText}>
                  {groupText}
                </OverviewField>
              </dl>
            </div>
          </SectionCard>

          {/* 右：只列当前设备实际支持的功能入口；与左卡等高，列表在可用空间内垂直居中 */}
          <SectionCard title={t('detail.featuresTitle')} className="flex flex-col" bodyClassName="flex flex-1 flex-col">
            <div className="my-auto" data-testid="detail-features-body">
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
            {showUnsupportedNote && (
              <p className="mt-3 rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-3">
                {t('keyboard.unsupportedFeature')}
              </p>
            )}
            </div>
            {showVerifiedOnlyNote && (
              <p
                data-testid="detail-verified-only-note"
                className="mt-4 border-t border-line/60 pt-3 text-[11px] leading-4 text-ink-3"
              >
                {t('detail.verifiedOnlyNote')}
              </p>
            )}
          </SectionCard>
        </div>
      )}
    </PageShell>
  )
}
