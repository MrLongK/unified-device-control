import { useEffect, useMemo, useState } from 'react'
import type { DeviceShowcaseItem } from '@shared/contracts'
import { resolveKeyboardApi, type KeyboardFeatureSupport } from '../../lib/keyboard-api'
import { useI18n } from '../../i18n'
import { Badge } from '../ui/badge'
import { Segmented, SegmentedItem, Tabs } from '../ui/tabs'
import { SectionCard } from './section-card'
import { KeymapPanel } from './keymap-panel'
import { MagneticPanel } from './magnetic-panel'

const RS7_DEVICE_KEY = 'hid:373b:1044:atk-rs7-rgb'

type KeyboardTab = 'keymap' | 'magnetic'

/**
 * RS7 设备详情页「键盘」卡：改键 / 磁轴。
 * 是否显示与显示哪些标签由后端 getKeyboardFeatureSupport 决定（非支持型号/未验证型号不显示）；
 * 无后端（方法缺失）时整体隐藏，不显示假开关；示例数据仅在显式 Mock 开关下用于布局验证并标注。
 */
export function KeyboardSection({ item }: { item: DeviceShowcaseItem }): React.JSX.Element | null {
  const { t } = useI18n()
  const deviceKey = item.deviceKey ?? RS7_DEVICE_KEY
  const connected = item.connection === 'connected'
  const detected = useMemo(() => resolveKeyboardApi(window.deviceAPI), [])
  const [support, setSupport] = useState<KeyboardFeatureSupport | null>(null)
  const [checked, setChecked] = useState(false)
  const [tab, setTab] = useState<KeyboardTab>('keymap')

  useEffect(() => {
    let cancelled = false
    setSupport(null)
    if (!detected.support) {
      setChecked(true)
      return
    }
    setChecked(false)
    detected
      .support(deviceKey)
      .then((next) => {
        if (!cancelled) {
          setSupport(next)
          setChecked(true)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSupport(null)
          setChecked(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [detected.support, deviceKey])

  if (!checked) return null
  // 功能支持最终形状 {keymapRead,keymapWrite,magneticRead,magneticWrite}；兼容旧草案 {keymap,magnetic,verified,*Writable}。
  const legacyKeymap = support?.keymap === true && support.verified !== false
  const legacyMagnetic = support?.magnetic === true && support.verified !== false
  const keymapRead = detected.keymap !== null && (support ? (support.keymapRead ?? legacyKeymap) : true)
  const keymapWrite = keymapRead && (support ? (support.keymapWrite ?? support.keymapWritable !== false) : true)
  const magneticRead = detected.magnetic !== null && (support ? (support.magneticRead ?? legacyMagnetic) : true)
  const magneticWrite = magneticRead && (support ? (support.magneticWrite ?? support.magneticWritable !== false) : true)
  if (!keymapRead && !magneticRead) return null

  const both = keymapRead && magneticRead
  const effectiveTab: KeyboardTab = both ? tab : keymapRead ? 'keymap' : 'magnetic'
  const isMock = detected.mock

  return (
    <SectionCard
      title={t('keyboard.title')}
      action={isMock ? <Badge tone="warning">{t('keyboard.sampleData')}</Badge> : undefined}
    >
      {both && (
        <Tabs
          value={effectiveTab}
          onValueChange={(value) => {
            if (value === 'keymap' || value === 'magnetic') setTab(value)
          }}
        >
          <Segmented aria-label={t('keyboard.tabsLabel')}>
            <SegmentedItem value="keymap">{t('keyboard.tabKeymap')}</SegmentedItem>
            <SegmentedItem value="magnetic">{t('keyboard.tabMagnetic')}</SegmentedItem>
          </Segmented>
        </Tabs>
      )}
      <div className={both ? 'mt-4' : undefined}>
        {!connected ? (
          <p role="status" className="rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-2">
            {t('keyboard.disconnected')}
          </p>
        ) : effectiveTab === 'keymap' && keymapRead && detected.keymap ? (
          <KeymapPanel deviceKey={deviceKey} api={detected.keymap} readOnly={!keymapWrite} />
        ) : magneticRead && detected.magnetic ? (
          <MagneticPanel deviceKey={deviceKey} api={detected.magnetic} keymapApi={detected.keymap} readOnly={!magneticWrite} />
        ) : null}
      </div>
    </SectionCard>
  )
}
