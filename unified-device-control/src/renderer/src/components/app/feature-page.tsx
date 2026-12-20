import { ArrowLeft } from 'lucide-react'
import type { DeviceShowcaseItem } from '@shared/contracts'
import { DeviceBrandLogo } from './device-card'
import { PageShell } from './page-shell'
import { SectionCard } from './section-card'
import { StatusDot } from '../ui/badge'
import { Button } from '../ui/button'
import { DEVICE_CONNECTION_META } from '../../lib/hub-view'
import { customNameFor, displayNameFor } from '../../lib/device-catalog'
import { useHubStore } from '../../state/hub-store'
import { useI18n } from '../../i18n'

/**
 * 独立功能页面统一外壳：沿用 KM Hub 的 PageShell（标题/间距/动作区）与卡片语言，
 * 顶部固定展示当前操作设备上下文（名称 + 连接状态），不堆叠其它功能的设置控件。
 */
export function FeaturePage({
  title,
  item,
  onBack,
  children,
}: {
  title: string
  item: DeviceShowcaseItem | null
  onBack: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const { t } = useI18n()
  const { catalog } = useHubStore()
  const meta = DEVICE_CONNECTION_META[item?.connection ?? 'disconnected']
  const name = item ? displayNameFor(catalog, item.modelId, item.displayName) : ''
  const custom = item ? customNameFor(catalog, item.modelId) : null

  return (
    <PageShell
      title={title}
      actions={
        <Button type="button" size="sm" variant="secondary" onClick={onBack}>
          <ArrowLeft className="size-3.5" aria-hidden />
          {t('common.back')}
        </Button>
      }
    >
      {item ? (
        <>
          <section
            className="mb-5 flex flex-wrap items-center gap-3 rounded-card border border-line/80 bg-surface/85 px-4 py-3 shadow-card"
            data-testid="feature-device-context"
          >
            <DeviceBrandLogo asset={item.brandLogo} brand={item.brand} />
            <div className="min-w-0">
              <p className="truncate text-title font-semibold text-ink">{name}</p>
              {custom && custom !== item.displayName && (
                <p className="mt-0.5 truncate text-caption text-ink-3">{item.displayName}</p>
              )}
            </div>
            <span className="ml-auto inline-flex items-center gap-2 text-caption text-ink-2" title={t(meta.hintKey)}>
              <StatusDot tone={meta.tone} />
              {t(meta.labelKey)}
            </span>
          </section>
          {children}
        </>
      ) : (
        <SectionCard title={t('detail.notFoundTitle')}>
          <Button type="button" variant="secondary" size="sm" onClick={onBack}>
            {t('detail.backHome')}
          </Button>
        </SectionCard>
      )}
    </PageShell>
  )
}
