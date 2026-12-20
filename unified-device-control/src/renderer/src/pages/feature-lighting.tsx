import type { DeviceShowcaseItem } from '@shared/contracts'
import { FeaturePage } from '../components/app/feature-page'
import { KeyboardLightingPanel } from '../components/app/keyboard-lighting-panel'
import { useI18n } from '../i18n'

/** 键盘灯光独立页面：目前 ATK RS7 RGB 仅开放只读原始值。 */
export function LightingPage({
  item,
  onBack,
}: {
  item: DeviceShowcaseItem | null
  onBack: () => void
}): React.JSX.Element {
  const { t } = useI18n()
  return (
    <FeaturePage title={t('detail.lightingTitle')} item={item} onBack={onBack}>
      {item && item.modelId === 'atk.aero-rs7-rgb' && <KeyboardLightingPanel item={item} />}
    </FeaturePage>
  )
}
