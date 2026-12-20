import { useMemo } from 'react'
import { Lock } from 'lucide-react'
import type { DeviceShowcaseItem } from '@shared/contracts'
import { FeaturePage } from '../components/app/feature-page'
import { SectionCard } from '../components/app/section-card'
import { MagneticPanel } from '../components/app/magnetic-panel'
import { Badge } from '../components/ui/badge'
import { useKeyboardSupport, keyboardFeatureFlags } from '../lib/use-keyboard-support'
import { useI18n } from '../i18n'

/** 磁轴设置独立页面：只负责该设备协议已验证开放的磁轴功能（Actuation/Rapid Trigger/死区/SOCD 只读等）。 */
export function MagneticPage({
  item,
  onBack,
}: {
  item: DeviceShowcaseItem | null
  onBack: () => void
}): React.JSX.Element {
  const { t } = useI18n()
  const { checked, support, mock, detected } = useKeyboardSupport(item)
  const flags = useMemo(() => keyboardFeatureFlags(detected, support), [detected, support])
  const deviceKey = item?.deviceKey ?? null
  const connected = item?.connection === 'connected'

  return (
    <FeaturePage title={t('magnetic.pageTitle')} item={item} onBack={onBack}>
      {item && (
        <>
          {mock && <Badge tone="warning" className="mb-4">{t('keyboard.sampleData')}</Badge>}
          {support && support.magneticRead === false && (
            <div className="mb-4 flex items-center gap-2 rounded-[12px] border border-line/70 bg-surface-2/50 px-4 py-2.5 text-caption text-ink-2">
              <Lock className="size-3.5 shrink-0 text-ink-3" aria-hidden />
              {t('keyboard.unsupportedFeature')}
            </div>
          )}
          <SectionCard
            title={t('magnetic.panelTitle')}
            action={flags.magneticWrite ? undefined : <Badge tone="outline"><Lock className="size-3" />{t('status.readOnly')}</Badge>}
          >
            {!checked ? (
              <div className="h-[294px] animate-pulse rounded-[12px] border border-line bg-surface-2/50 motion-reduce:animate-none" />
            ) : !connected || !deviceKey ? (
              <p role="status" className="rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-2">
                {t('keyboard.disconnected')}
              </p>
            ) : flags.magneticRead && detected.magnetic ? (
              <MagneticPanel deviceKey={deviceKey} api={detected.magnetic} keymapApi={detected.keymap} readOnly={!flags.magneticWrite} />
            ) : (
              <p className="rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-2">
                {t('keyboard.unsupportedFeature')}
              </p>
            )}
          </SectionCard>
        </>
      )}
    </FeaturePage>
  )
}
