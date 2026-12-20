import type { DeviceShowcaseItem } from '@shared/contracts'
import { FeaturePage } from '../components/app/feature-page'
import { SectionCard } from '../components/app/section-card'
import { StatusDot } from '../components/ui/badge'
import { DEVICE_CONNECTION_META, DEVICE_KIND_LABEL, formatLastSeen } from '../lib/hub-view'
import { customNameFor, displayNameFor, groupNameFor } from '../lib/device-catalog'
import { useHubStore } from '../state/hub-store'
import { useI18n } from '../i18n'

function InfoRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-caption text-ink-3">{label}</dt>
      <dd className="min-w-0 text-right text-caption text-ink">{children}</dd>
    </div>
  )
}

/** 设备信息独立页面：基础信息、分组、原厂 Hub 与连接方式；不包含功能设置控件。 */
export function DeviceInfoPage({
  item,
  onBack,
}: {
  item: DeviceShowcaseItem | null
  onBack: () => void
}): React.JSX.Element {
  const { t, formatDate } = useI18n()
  const { hubs, catalog } = useHubStore()
  const hub = item?.hubId ? hubs.find((candidate) => candidate.id === item.hubId) ?? null : null
  const support = item?.modelId ? hub?.models.find((model) => model.modelId === item.modelId) ?? null : null
  const conflict = DEVICE_CONNECTION_META[item?.connection ?? 'disconnected']
  const customName = item ? customNameFor(catalog, item.modelId) : null
  const displayName = item ? displayNameFor(catalog, item.modelId, item.displayName) : ''

  return (
    <FeaturePage title={t('detail.infoTitle')} item={item} onBack={onBack}>
      {item && (
        <SectionCard title={t('detail.infoTitle')}>
          <dl className="divide-y divide-line/70">
            <InfoRow label={t('detail.name')}>{displayName}</InfoRow>
            {customName && <InfoRow label={t('detail.officialName')}>{item.displayName}</InfoRow>}
            <InfoRow label={t('detail.brand')}>{item.brand}</InfoRow>
            <InfoRow label={t('detail.kind')}>{t(DEVICE_KIND_LABEL[item.kind])}</InfoRow>
            <InfoRow label={t('detail.status')}>
              <span className="inline-flex items-center gap-2">
                <StatusDot tone={conflict.tone} />
                {t(conflict.labelKey)}
              </span>
            </InfoRow>
            <InfoRow label={t('detail.connection')}>{support?.connection ?? '—'}</InfoRow>
            <InfoRow label={t('detail.group')}>{groupNameFor(catalog, item.modelId, t('devices.ungrouped'))}</InfoRow>
            <InfoRow label={t('detail.hub')}>{item.hubName ?? t('detail.unregisteredHub')}</InfoRow>
            <InfoRow label={t('detail.modelId')}><span className="font-mono text-[11px] text-ink-3">{item.modelId}</span></InfoRow>
            {item.lastSeenAt && <InfoRow label={t('detail.lastSeen')}>{formatLastSeen(item.lastSeenAt, formatDate)}</InfoRow>}
          </dl>
        </SectionCard>
      )}
    </FeaturePage>
  )
}
