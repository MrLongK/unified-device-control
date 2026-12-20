import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import type {
  DeviceShowcaseItem,
  KeyboardLightingState,
  ProfileActionResult,
  ProfilesSnapshot,
} from '@shared/contracts'
import type { RouteId } from '../app/routes'
import { DeviceBrandLogo, DeviceProductVisual } from '../components/app/device-card'
import { KeyboardSection } from '../components/app/keyboard-section'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { DEVICE_CONNECTION_META, DEVICE_KIND_LABEL, formatLastSeen } from '../lib/hub-view'
import { customNameFor, displayNameFor, groupNameFor } from '../lib/device-catalog'
import { useHubStore } from '../state/hub-store'
import { useI18n, translateMessage } from '../i18n'

function InfoRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-caption text-ink-3">{label}</dt>
      <dd className="min-w-0 text-right text-caption text-ink">{children}</dd>
    </div>
  )
}

const RS7_MODEL_ID = 'atk.aero-rs7-rgb'
const RS7_DEVICE_KEY = 'hid:373b:1044:atk-rs7-rgb'
// 四档 1000/2000/4000/8000 均经真机 E4 验证（见证据 §7.2.1）
const RATE_OPTIONS = [1000, 2000, 4000, 8000] as const

type RatePhase = 'idle' | 'reading' | 'applying' | 'ready' | 'verified' | 'pending' | 'failed'

/** ATK RS7 RGB：选择档位后自动保存到当前配置并自动写入设备，回读确认；未连接时保存为待同步。 */
function KeyboardRateSection({ item }: { item: DeviceShowcaseItem }): React.JSX.Element {
  const { t } = useI18n()
  const api = window.deviceAPI
  const deviceKey = item.deviceKey ?? RS7_DEVICE_KEY
  const connected = item.connection === 'connected'
  const [rate, setRate] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [phase, setPhase] = useState<RatePhase>('idle')
  const [message, setMessage] = useState(t('status.notRead'))
  const [detail, setDetail] = useState<string | null>(null)

  const activeValueOf = useCallback(
    (snapshot: ProfilesSnapshot): { value: number | null; sync: string | null } => {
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

type LightingPhase = 'idle' | 'reading' | 'ready' | 'failed'

/** ATK RS7 RGB：灯光状态只读（模式名称与量纲未确认，不开放写入）。 */
function KeyboardLightingSection({ item }: { item: DeviceShowcaseItem }): React.JSX.Element {
  const { t } = useI18n()
  const api = window.deviceAPI
  const deviceKey = item.deviceKey
  const connected = item.connection === 'connected'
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

export function DeviceDetailPage({
  itemKey,
  onNavigate,
}: {
  itemKey: string | null
  onNavigate: (route: RouteId) => void
}): React.JSX.Element {
  const { t, formatDate } = useI18n()
  const { hubs, showcase, catalog, loading, error, busyHubId, openHub, openHubExternal } = useHubStore()
  const devices = showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard')
  const item = (itemKey ? devices.find((candidate) => candidate.key === itemKey) : undefined) ?? devices[0] ?? null
  const customName = customNameFor(catalog, item?.modelId)
  const displayName = item ? displayNameFor(catalog, item.modelId, item.displayName) : ''
  const conflict = DEVICE_CONNECTION_META[item?.connection ?? 'disconnected']
  const conflictLabel = t(conflict.labelKey)
  const hub = item?.hubId ? hubs.find((candidate) => candidate.id === item.hubId) ?? null : null
  const support = item?.modelId ? hub?.models.find((model) => model.modelId === item.modelId) ?? null : null
  const busy = !!item?.hubId && busyHubId === item.hubId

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
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="h-[420px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
          <div className="h-[420px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
        </div>
      ) : !item ? (
        <SectionCard title={t('detail.notFoundTitle')}>
          <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate('devices')}>
            {t('detail.backHome')}
          </Button>
        </SectionCard>
      ) : (
        <>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
          <div className="space-y-5">
            <SectionCard
              title={displayName}
              action={<Badge tone="outline">{t(DEVICE_KIND_LABEL[item.kind])}</Badge>}
            >
              <div className="flex items-start justify-between gap-3">
                <DeviceBrandLogo asset={item.brandLogo} brand={item.brand} />
                <span className="text-[11px] text-ink-3">{item.hubName ?? t('devices.card.unregisteredHub')}</span>
              </div>
              <DeviceProductVisual item={item} className="mt-4 h-[340px] p-6" imageClassName="max-h-[300px]" />
              <div className="mt-4 flex flex-wrap items-center gap-2" title={t(conflict.hintKey)}>
                <StatusDot tone={conflict.tone} />
                <span className="text-caption font-medium text-ink">{conflictLabel}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/70 pt-4">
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
                <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('profiles')}>
                  {t('detail.profiles')}
                </Button>
              </div>
            </SectionCard>
          </div>

          <div className="space-y-5">
            {item.modelId === RS7_MODEL_ID && <KeyboardRateSection item={item} />}
            {item.modelId === RS7_MODEL_ID && <KeyboardLightingSection item={item} />}
            <SectionCard title={t('detail.infoTitle')}>
              <dl className="divide-y divide-line/70">
                <InfoRow label={t('detail.name')}>{displayName}</InfoRow>
                {customName && <InfoRow label={t('detail.officialName')}>{item.displayName}</InfoRow>}
                <InfoRow label={t('detail.brand')}>{item.brand}</InfoRow>
                <InfoRow label={t('detail.kind')}>{t(DEVICE_KIND_LABEL[item.kind])}</InfoRow>
                <InfoRow label={t('detail.status')}>
                  <span className="inline-flex items-center gap-2">
                    <StatusDot tone={conflict.tone} />
                    {conflictLabel}
                  </span>
                </InfoRow>
                <InfoRow label={t('detail.connection')}>{support?.connection ?? '—'}</InfoRow>
                <InfoRow label={t('detail.group')}>{groupNameFor(catalog, item.modelId, t('devices.ungrouped'))}</InfoRow>
                <InfoRow label={t('detail.hub')}>{item.hubName ?? t('detail.unregisteredHub')}</InfoRow>
                {item.lastSeenAt && <InfoRow label={t('detail.lastSeen')}>{formatLastSeen(item.lastSeenAt, formatDate)}</InfoRow>}
              </dl>
            </SectionCard>
          </div>
        </div>
        {item.modelId === RS7_MODEL_ID && (
          <div className="mt-5">
            <KeyboardSection key={item.key} item={item} />
          </div>
        )}
        </>
      )}
    </PageShell>
  )
}
