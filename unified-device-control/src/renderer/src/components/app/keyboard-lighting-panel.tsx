import { useCallback, useEffect, useState } from 'react'
import type { DeviceShowcaseItem, KeyboardLightingState } from '@shared/contracts'
import { SectionCard } from './section-card'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { useI18n, translateMessage } from '../../i18n'

type LightingPhase = 'idle' | 'reading' | 'ready' | 'failed'

/** 灯光面板（独立功能页面内容）：ATK RS7 RGB 灯光状态只读（模式名称与量纲未确认，不开放写入）。 */
export function KeyboardLightingPanel({ item }: { item: DeviceShowcaseItem }): React.JSX.Element {
  const { t } = useI18n()
  const api = window.deviceAPI
  const deviceKey = item.deviceKey
  const connected = item.connection === 'connected' && deviceKey !== null
  const [state, setState] = useState<KeyboardLightingState | null>(null)
  const [phase, setPhase] = useState<LightingPhase>('idle')
  const [message, setMessage] = useState(t('status.notRead'))
  const [detail, setDetail] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    if (!connected || !deviceKey) {
      setState(null)
      setPhase('idle')
      setMessage(t('detail.deviceNotConnected'))
      setDetail(null)
      return
    }
    setPhase('reading')
    setMessage(t('common.reading'))
    setDetail(null)
    try {
      const next = await api.readKeyboardLighting(deviceKey)
      setState(next)
      setPhase('ready')
      setMessage(t('status.readOk'))
    } catch (error) {
      setState(null)
      setPhase('failed')
      setMessage(t('status.readFailedRetry'))
      setDetail(translateMessage(t, error instanceof Error ? error.message : String(error)))
    }
  }, [api, connected, deviceKey, t])

  useEffect(() => {
    void load()
  }, [load])

  const busy = phase === 'reading'
  const colorHex = state
    ? '#' + [state.color.r, state.color.g, state.color.b].map((value) => value.toString(16).padStart(2, '0')).join('')
    : null

  return (
    <SectionCard title={t('detail.lightingTitle')} action={<Badge tone="outline">{t('status.readOnly')}</Badge>}>
      {state ? (
        <dl className="divide-y divide-line/70">
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-caption text-ink-3">{t('detail.lightingModeRaw')}</dt>
            <dd className="tabular text-caption text-ink">{state.effect}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-caption text-ink-3">{t('detail.lightingSpeedRaw')}</dt>
            <dd className="tabular text-caption text-ink">{state.speed}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-caption text-ink-3">{t('detail.lightingColor')}</dt>
            <dd className="flex items-center gap-2 text-caption text-ink">
              <span className="inline-block size-3.5 rounded-[4px] border border-line" style={{ backgroundColor: colorHex ?? 'transparent' }} aria-hidden />
              <span className="tabular">{state.color.r}, {state.color.g}, {state.color.b}</span>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-caption text-ink-3">{t('detail.lightingBrightnessRaw')}</dt>
            <dd className="tabular text-caption text-ink">{state.brightness}</dd>
          </div>
        </dl>
      ) : (
        <p className="text-caption text-ink-3">{t('detail.notRead')}</p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={!connected || busy} onClick={() => { void load() }}>
          {phase === 'reading' ? t('common.reading') : t('common.read')}
        </Button>
      </div>
      <p
        role="status"
        title={detail ?? undefined}
        className={`mt-3 rounded-[10px] px-3 py-2.5 text-caption ${
          phase === 'failed' ? 'bg-danger-soft text-danger' : 'bg-surface-2/70 text-ink-2'
        }`}
      >
        {message}
      </p>
    </SectionCard>
  )
}
