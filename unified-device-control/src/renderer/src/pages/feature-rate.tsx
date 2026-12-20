import type { DeviceShowcaseItem } from '@shared/contracts'
import { FeaturePage } from '../components/app/feature-page'
import { KeyboardRatePanel } from '../components/app/keyboard-rate-panel'
import { useI18n } from '../i18n'

/** 回报率独立页面：只负责回报率读取、档位设置、应用与回读验证。 */
export function RatePage({
  item,
  onBack,
}: {
  item: DeviceShowcaseItem | null
  onBack: () => void
}): React.JSX.Element {
  const { t } = useI18n()
  return (
    <FeaturePage title={t('nav.rate')} item={item} onBack={onBack}>
      {item && item.modelId === 'atk.aero-rs7-rgb' && <KeyboardRatePanel item={item} />}
    </FeaturePage>
  )
}
