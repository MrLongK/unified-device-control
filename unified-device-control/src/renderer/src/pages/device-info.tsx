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
    <div className="flex items-start justify-between gap-4 border-b border-line/70 py-2.5 last:border-b-0">
      <dt className="shrink-0 text-caption text-ink-3">{label}</dt>
      <dd className="min-w-0 break-words text-right text-caption text-ink">{children}</dd>
    </div>
  )
}

/**
 * 设备信息（二级页面）：完整设备识别、硬件类型与连接信息。
 * 由设备详情「更多设备参数」或功能入口进入；不包含任何功能设置控件。
 */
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
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <SectionCard title={t('detail.identitySection')}>
            <dl>
              <InfoRow label={t('detail.name')}>{displayName}</InfoRow>
              {customName && <InfoRow label={t('detail.officialName')}>{item.displayName}</InfoRow>}
              <InfoRow label={t('detail.brand')}>{item.brand}</InfoRow>
              <InfoRow label={t('detail.kind')}>{t(DEVICE_KIND_LABEL[item.kind])}</InfoRow>
              <InfoRow label={t('detail.modelId')}>
                <span className="font-mono text-[11px] text-ink-3">{item.modelId}</span>
              </InfoRow>
              <InfoRow label={t('detail.group')}>{groupNameFor(catalog, item.modelId, t('devices.ungrouped'))}</InfoRow>
            </dl>
          </SectionCard>
          <SectionCard title={t('detail.connectionSection')}>
            <dl>
              <InfoRow label={t('detail.status')}>
                <span className="inline-flex items-center gap-2">
                  <StatusDot tone={conflict.tone} />
                  {t(conflict.labelKey)}
                </span>
              </InfoRow>
              <InfoRow label={t('detail.connection')}>{support?.connection ?? '—'}</InfoRow>
              <InfoRow label={t('detail.hub')}>{item.hubName ?? t('detail.unregisteredHub')}</InfoRow>
              {item.lastSeenAt && (
                <InfoRow label={t('detail.lastSeen')}>{formatLastSeen(item.lastSeenAt, formatDate)}</InfoRow>
              )}
            </dl>
          </SectionCard>
        </div>
      )}
    </FeaturePage>
  )
}
