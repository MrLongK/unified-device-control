import { useCallback, useEffect, useState } from 'react'
import type { DeviceShowcaseItem, ProfileActionResult, ProfilesSnapshot } from '@shared/contracts'
import { SectionCard } from './section-card'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { useI18n, translateMessage } from '../../i18n'

// 四档 1000/2000/4000/8000 均经真机 E4 验证（见证据 §7.2.1）
const RATE_OPTIONS = [1000, 2000, 4000, 8000] as const

type RatePhase = 'idle' | 'reading' | 'applying' | 'ready' | 'verified' | 'pending' | 'failed'

/** 回报率面板（独立功能页面内容）：选择档位后保存到当前配置并写入设备，回读确认；未连接时保存为待同步。 */
export function KeyboardRatePanel({ item }: { item: DeviceShowcaseItem }): React.JSX.Element {
  const { t } = useI18n()
  const api = window.deviceAPI
  const deviceKey = item.deviceKey
  const connected = item.connection === 'connected' && deviceKey !== null
  const [rate, setRate] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [phase, setPhase] = useState<RatePhase>('idle')
  const [message, setMessage] = useState(t('status.notRead'))
  const [detail, setDetail] = useState<string | null>(null)

  const activeValueOf = useCallback(
    (snapshot: ProfilesSnapshot): { value: number | null; sync: string | null } => {
      if (!deviceKey) return { value: null, sync: null }
      const device = snapshot.devices.find((entry) => entry.deviceKey === deviceKey)
      const active = device?.profiles.find((profile) => profile.isActive)
      const record = active?.values.find((value) => value.capabilityId === 'keyboard.polling_rate')
      return {
        value: record && typeof record.value === 'number' ? record.value : null,
        sync: record?.sync ?? null,
      }
    },
    [deviceKey],
  )

  const load = useCallback(async (): Promise<void> => {
    setPhase('reading')
    setMessage(t('common.reading'))
    setDetail(null)
    try {
      if (!deviceKey) {
        setRate(null)
        setSelected(null)
        setPhase('failed')
        setMessage(t('detail.deviceNotConnected'))
        return
      }
      let snapshot = await api.getProfilesSnapshot()
      let local = activeValueOf(snapshot)
      let syncResult: ProfileActionResult | null = null
      if (connected && (local.sync === 'pending' || local.sync === 'failed')) {
        syncResult = await api.syncProfile(deviceKey)
        if (syncResult) {
          snapshot = syncResult.snapshot
          local = activeValueOf(snapshot)
        }
      }
      if (connected) {
        const readback = await api.readKeyboardReportRate(deviceKey)
        if (typeof readback.value === 'number') {
          setRate(readback.value)
          setSelected(readback.value)
        }
      } else {
        setRate(null)
        setSelected(local.value)
      }
      if (syncResult && !syncResult.ok) {
        setPhase('failed')
        setMessage(translateMessage(t, syncResult.message))
        setDetail(syncResult.result?.message ? translateMessage(t, syncResult.result.message) : null)
      } else if (!connected) {
        if (local.sync === 'pending') {
          setPhase('pending')
          setMessage(t('status.waitingConnection'))
        } else if (local.sync === 'failed') {
          setPhase('failed')
          setMessage(t('status.syncFailed'))
        } else {
          setPhase('idle')
          setMessage(t('status.disconnected'))
        }
      } else {
        setPhase('ready')
        setMessage(t('status.readOk'))
      }
    } catch (error) {
      setRate(null)
      setPhase('failed')
      setMessage(t('status.readFailedRetry'))
      setDetail(translateMessage(t, error instanceof Error ? error.message : String(error)))
    }
  }, [api, activeValueOf, connected, deviceKey, t])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    return api.onHidChanged(() => {
      void load()
    })
  }, [api, load])

  const select = async (hz: number): Promise<void> => {
    if (!deviceKey) return
    if (phase === 'reading' || phase === 'applying') return
    setSelected(hz)
    setPhase('applying')
    setMessage(t('status.syncing'))
    setDetail(null)
    try {
      const result = await api.setProfileValue({
        deviceKey,
        capabilityId: 'keyboard.polling_rate',
        value: hz,
      })
      if (typeof result.result?.readbackValue === 'number') setRate(result.result.readbackValue)
      if (result.ok) {
        if (connected) setRate(hz)
        setPhase(connected ? 'verified' : 'pending')
        setMessage(translateMessage(t, result.message))
        setDetail(result.result?.message ? translateMessage(t, result.result.message) : null)
      } else {
        setPhase('failed')
        setMessage(translateMessage(t, result.message))
        setDetail(result.result?.message ? translateMessage(t, result.result.message) : null)
        if (typeof result.result?.beforeValue === 'number') setRate(result.result.beforeValue)
      }
    } catch (error) {
      setPhase('failed')
      setMessage(t('status.syncFailedRetry'))
      setDetail(translateMessage(t, error instanceof Error ? error.message : String(error)))
    }
  }

  const busy = phase === 'reading' || phase === 'applying'

  return (
    <SectionCard title={t('detail.rateTitle')} action={<Badge tone="success">{t('status.writeVerified')}</Badge>}>
      <div>
        <p className="text-caption text-ink-3">{t('common.current')}</p>
        <p className="mt-1 text-title font-semibold text-ink">{rate !== null ? `${rate} Hz` : '—'}</p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t('detail.rateOptionsLabel')}>
        {RATE_OPTIONS.map((hz) => (
          <Button
            key={hz}
            type="button"
            size="sm"
            variant={selected === hz ? 'primary' : 'secondary'}
            aria-pressed={selected === hz}
            disabled={busy}
            onClick={() => {
              void select(hz)
            }}
          >
            {hz} Hz
          </Button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            void load()
          }}
        >
          {phase === 'reading' ? t('common.reading') : t('common.refresh')}
        </Button>
      </div>
      <p
        role="status"
        title={detail ?? undefined}
        className={`mt-4 rounded-[10px] px-3 py-2.5 text-caption ${
          phase === 'failed'
            ? 'bg-danger-soft text-danger'
            : phase === 'verified'
              ? 'bg-success-soft text-success'
              : phase === 'pending'
                ? 'bg-warning-soft text-warning'
                : 'bg-surface-2/70 text-ink-2'
        }`}
      >
        {message}
      </p>
    </SectionCard>
  )
}
