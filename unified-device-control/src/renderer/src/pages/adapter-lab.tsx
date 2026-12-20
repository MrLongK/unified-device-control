import { useCallback, useEffect, useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import type {
  AdapterPlatformSnapshot,
  CapabilityBinding,
  CatalogUpdateStatus,
  FaultKind,
  VirtualAction,
  VirtualDeviceView,
  VirtualProfile,
} from '@shared/adapter-platform'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { capabilityLabel } from '../lib/capability-label'
import { cn } from '../lib/utils'
import { useI18n, type MessageKey } from '../i18n'

type ResultTone = 'success' | 'warning' | 'danger' | 'neutral'

interface RowResult {
  tone: ResultTone
  text: string
}

interface RangeDraft {
  min: string
  max: string
  step: string
}

type ParsedRange = { ok: true; min?: number; max?: number; step?: number } | { ok: false }

const FAULT_KINDS: readonly FaultKind[] = [
  'none',
  'write-rejected',
  'write-ignored',
  'read-timeout',
  'write-timeout',
  'device-busy',
  'invalid-data',
  'disconnect',
]

const FAULT_LABEL_KEYS: Record<FaultKind, MessageKey> = {
  none: 'lab.faultNone',
  'write-rejected': 'lab.faultWriteRejected',
  'write-ignored': 'lab.faultWriteIgnored',
  'read-timeout': 'lab.faultReadTimeout',
  'write-timeout': 'lab.faultWriteTimeout',
  'device-busy': 'lab.faultBusy',
  'invalid-data': 'lab.faultInvalidData',
  disconnect: 'lab.faultDisconnect',
}

const RESULT_TONE_CLASS: Record<ResultTone, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  neutral: 'text-ink-2',
}

function formatError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function formatValue(value: number | boolean | string | undefined): string {
  return value === undefined ? '—' : String(value)
}

function formatLogTime(at: string): string {
  if (at.length >= 19 && at[10] === 'T') return at.slice(11, 19)
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? at : date.toTimeString().slice(0, 8)
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record
  const next = { ...record }
  delete next[key]
  return next
}

function patchVirtualValue(
  snapshot: AdapterPlatformSnapshot,
  deviceKey: string,
  capabilityId: CapabilityBinding['id'],
  value: number | boolean | string,
): AdapterPlatformSnapshot {
  return {
    ...snapshot,
    virtual: {
      ...snapshot.virtual,
      devices: snapshot.virtual.devices.map((device) =>
        device.deviceKey === deviceKey
          ? { ...device, values: { ...device.values, [capabilityId]: value } }
          : device,
      ),
    },
  }
}

/**
 * 能力行以 profile 顺序为准：view.capabilities 中保留的视为启用；
 * 被 set-capability-enabled 禁用后 view 会过滤掉该能力，此时回退到 profile 声明，
 * 以便在控制台里重新启用。
 */
function buildCapabilityRows(
  profile: VirtualProfile | undefined,
  liveCapabilities: CapabilityBinding[],
): { capability: CapabilityBinding; enabled: boolean }[] {
  const liveById = new Map(liveCapabilities.map((cap) => [cap.id, cap] as const))
  const rows: { capability: CapabilityBinding; enabled: boolean }[] = []
  const seen = new Set<string>()
  for (const profileCap of profile?.capabilities ?? []) {
    const live = liveById.get(profileCap.id)
    rows.push({ capability: live ?? profileCap, enabled: Boolean(live) })
    seen.add(profileCap.id)
  }
  for (const live of liveCapabilities) {
    if (seen.has(live.id)) continue
    rows.push({ capability: live, enabled: true })
  }
  return rows
}

function parseRangeDraft(draft: RangeDraft, capability: CapabilityBinding): ParsedRange {
  const fields = ['min', 'max', 'step'] as const
  const parsed: { min?: number; max?: number; step?: number } = {}
  let provided = false
  for (const field of fields) {
    const text = draft[field].trim()
    if (text === '') continue
    const value = Number(text)
    if (!Number.isFinite(value)) return { ok: false }
    parsed[field] = value
    provided = true
  }
  if (!provided) return { ok: false }
  // 空字段按「保留当前生效值」处理；用合并后的有效范围校验，避免把非法组合提交给后端。
  const effectiveMin = parsed.min ?? capability.min
  const effectiveMax = parsed.max ?? capability.max
  const effectiveStep = parsed.step ?? capability.step
  if (effectiveMin !== undefined && effectiveMax !== undefined && effectiveMin > effectiveMax) return { ok: false }
  if (effectiveStep !== undefined && effectiveStep <= 0) return { ok: false }
  return { ok: true, ...parsed }
}

export function AdapterLabPage(): React.JSX.Element {
  const { t } = useI18n()
  // 稳定引用：避免 contextBridge 每次返回新代理时触发加载 effect 重跑
  const api = useMemo(() => window.deviceAPI.adapterPlatform, [])

  const [snapshot, setSnapshot] = useState<AdapterPlatformSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null)
  const [selectedDeviceKey, setSelectedDeviceKey] = useState<string | null>(null)
  const [capResults, setCapResults] = useState<Record<string, RowResult>>({})
  const [targetDrafts, setTargetDrafts] = useState<Record<string, string>>({})
  const [boolDrafts, setBoolDrafts] = useState<Record<string, boolean>>({})
  const [rangeDrafts, setRangeDrafts] = useState<Record<string, RangeDraft>>({})
  const [faultKind, setFaultKind] = useState<FaultKind>('none')
  const [faultScope, setFaultScope] = useState<string>('all')
  const [catalogUpdate, setCatalogUpdate] = useState<CatalogUpdateStatus | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null)

  const applySnapshot = useCallback((next: AdapterPlatformSnapshot, preferDeviceKey?: string | null): void => {
    setSnapshot(next)
    if (next.catalogUpdate) {
      setCatalogUpdate(next.catalogUpdate)
      setCatalogError(null)
    }
    setSelectedProfileId((previous) => {
      if (previous && next.virtual.profiles.some((profile) => profile.profileId === previous)) return previous
      return next.virtual.profiles[0]?.profileId ?? null
    })
    setSelectedDeviceKey((previous) => {
      const candidate = preferDeviceKey === undefined ? previous : preferDeviceKey
      if (candidate && next.virtual.devices.some((device) => device.deviceKey === candidate)) return candidate
      return null
    })
  }, [])

  const loadSnapshot = useCallback(async (): Promise<void> => {
    setLoadError(null)
    try {
      const next = await api.snapshot()
      applySnapshot(next)
    } catch (cause) {
      setLoadError(formatError(cause))
    }
  }, [api, applySnapshot])

  const loadCatalogStatus = useCallback(async (): Promise<void> => {
    try {
      const status = await api.catalogUpdate({ action: 'status' })
      setCatalogUpdate(status)
      setCatalogError(null)
    } catch (cause) {
      setCatalogError(formatError(cause))
    }
  }, [api])

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    setActionError(null)
    try {
      await Promise.all([loadSnapshot(), loadCatalogStatus()])
    } finally {
      setLoading(false)
    }
  }, [loadCatalogStatus, loadSnapshot])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const syncSnapshotQuiet = async (preferDeviceKey?: string | null): Promise<void> => {
    try {
      const next = await api.snapshot()
      applySnapshot(next, preferDeviceKey)
    } catch {
      // 同步通信日志失败不影响已显示的读写结果
    }
  }

  const patchValue = (deviceKey: string, capabilityId: CapabilityBinding['id'], value: number | boolean | string): void => {
    setSnapshot((previous) => (previous ? patchVirtualValue(previous, deviceKey, capabilityId, value) : previous))
  }

  const setCapResult = (key: string, result: RowResult): void => {
    setCapResults((previous) => ({ ...previous, [key]: result }))
  }

  const runVirtual = useCallback(
    async (
      action: VirtualAction,
      options: { preferDeviceKey?: string | null; selectNew?: boolean; resetLocal?: boolean } = {},
    ): Promise<AdapterPlatformSnapshot | null> => {
      setBusy(action.action)
      setActionError(null)
      try {
        // 每次 virtual() 都返回最新快照，直接作为页面唯一数据源。
        const next = await api.virtual(action)
        if (options.resetLocal) {
          setSnapshot(next)
          if (next.catalogUpdate) {
            setCatalogUpdate(next.catalogUpdate)
            setCatalogError(null)
          }
          setSelectedDeviceKey(null)
          setSelectedProfileId((previous) => {
            if (previous && next.virtual.profiles.some((profile) => profile.profileId === previous)) return previous
            return next.virtual.profiles[0]?.profileId ?? null
          })
          setCapResults({})
          setTargetDrafts({})
          setBoolDrafts({})
          setRangeDrafts({})
          setFaultKind('none')
          setFaultScope('all')
        } else if (options.selectNew) {
          const known = new Set(snapshot?.virtual.devices.map((device) => device.deviceKey) ?? [])
          const added = next.virtual.devices.find((device) => !known.has(device.deviceKey))
          applySnapshot(next, added?.deviceKey)
        } else {
          applySnapshot(next, options.preferDeviceKey)
        }
        return next
      } catch (cause) {
        setActionError(formatError(cause))
        return null
      } finally {
        setBusy(null)
      }
    },
    [api, applySnapshot, snapshot],
  )

  /* ---------------- 虚拟设备操作 ---------------- */

  const onAddVirtual = async (): Promise<void> => {
    if (!selectedProfileId || busy !== null) return
    await runVirtual({ action: 'add', profileId: selectedProfileId }, { selectNew: true })
  }

  // 行内操作按钮不改变当前选中设备；仅当被操作的设备正好是选中设备时才随快照保持或清除。
  const onToggleConnection = async (device: VirtualDeviceView): Promise<void> => {
    if (busy !== null) return
    await runVirtual({ action: 'set-connected', deviceKey: device.deviceKey, connected: !device.connected })
  }

  const onRemoveVirtual = async (deviceKey: string): Promise<void> => {
    if (busy !== null) return
    await runVirtual({ action: 'remove', deviceKey })
  }

  const onToggleCapability = async (
    deviceKey: string,
    capabilityId: CapabilityBinding['id'],
    nextEnabled: boolean,
  ): Promise<void> => {
    if (busy !== null) return
    await runVirtual(
      { action: 'set-capability-enabled', deviceKey, capabilityId, enabled: nextEnabled },
      { preferDeviceKey: deviceKey },
    )
  }

  const onApplyRange = async (
    deviceKey: string,
    capability: CapabilityBinding,
    draft: RangeDraft,
  ): Promise<void> => {
    if (busy !== null || capability.kind !== 'numeric') return
    const key = `${deviceKey}/${capability.id}`
    const parsed = parseRangeDraft(draft, capability)
    if (!parsed.ok) {
      setCapResult(key, { tone: 'danger', text: t('lab.rangeInvalid') })
      return
    }
    const action: VirtualAction = {
      action: 'set-capability-range',
      deviceKey,
      capabilityId: capability.id,
      ...(parsed.min !== undefined ? { min: parsed.min } : {}),
      ...(parsed.max !== undefined ? { max: parsed.max } : {}),
      ...(parsed.step !== undefined ? { step: parsed.step } : {}),
    }
    setBusy('set-capability-range')
    setActionError(null)
    try {
      const next = await api.virtual(action)
      applySnapshot(next, deviceKey)
      setRangeDrafts((previous) => withoutKey(previous, key))
      setCapResult(key, { tone: 'success', text: t('lab.rangeApplied') })
    } catch (cause) {
      setCapResult(key, { tone: 'danger', text: t('lab.actionFailed', { message: formatError(cause) }) })
    } finally {
      setBusy(null)
    }
  }

  /* ---------------- 能力读写 ---------------- */

  const onReadCapability = async (deviceKey: string, capabilityId: CapabilityBinding['id']): Promise<void> => {
    if (busy !== null) return
    const key = `${deviceKey}/${capabilityId}`
    setBusy('read')
    setActionError(null)
    try {
      const result = await api.read({ deviceKey, capabilityId })
      if (result.ok) {
        setCapResult(key, { tone: 'success', text: t('lab.readOk', { value: formatValue(result.value) }) })
        const value = result.value
        if (value !== undefined) patchValue(deviceKey, capabilityId, value)
        await syncSnapshotQuiet(deviceKey)
        if (value !== undefined) patchValue(deviceKey, capabilityId, value)
      } else {
        setCapResult(key, { tone: 'danger', text: t('lab.readFailed', { message: result.message }) })
        await syncSnapshotQuiet(deviceKey)
      }
    } catch (cause) {
      setCapResult(key, { tone: 'danger', text: t('lab.readFailed', { message: formatError(cause) }) })
    } finally {
      setBusy(null)
    }
  }

  const onWriteCapability = async (
    deviceKey: string,
    capability: CapabilityBinding,
    rawTarget: string | boolean,
  ): Promise<void> => {
    if (busy !== null || capability.kind === 'mapping' || !capability.write) return
    const key = `${deviceKey}/${capability.id}`
    let value: number | boolean
    if (capability.kind === 'numeric') {
      const text = typeof rawTarget === 'string' ? rawTarget.trim() : ''
      const parsed = Number(text)
      if (text === '' || !Number.isFinite(parsed)) {
        setCapResult(key, { tone: 'danger', text: t('lab.invalidNumber') })
        return
      }
      value = parsed
    } else {
      value = typeof rawTarget === 'boolean' ? rawTarget : false
    }
    setBusy('write')
    setActionError(null)
    try {
      const result = await api.write({ deviceKey, capabilityId: capability.id, value })
      let tone: ResultTone
      let text: string
      if (result.status === 'verified') {
        tone = 'success'
        text = result.simulated ? t('lab.simulatedWriteOk') : t('lab.writeOk')
      } else if (result.status === 'mismatch') {
        tone = 'warning'
        text = t('lab.writeMismatch')
      } else if (result.status === 'rejected') {
        tone = 'danger'
        text = t('lab.writeRejected', { message: result.message })
      } else {
        tone = 'danger'
        text = t('lab.writeError', { message: result.message })
      }
      setCapResult(key, { tone, text })
      // 写入/回读得到的实际值立即反映到当前值显示；稍后快照同步后再次覆盖，避免旧快照回退显示。
      const readback = result.readbackValue
      const shown = readback !== undefined ? readback : result.status === 'verified' ? value : undefined
      if (shown !== undefined) patchValue(deviceKey, capability.id, shown)
      if (result.status === 'verified' || result.status === 'mismatch') {
        setTargetDrafts((previous) => withoutKey(previous, key))
        setBoolDrafts((previous) => withoutKey(previous, key))
      }
      await syncSnapshotQuiet(deviceKey)
      if (shown !== undefined) patchValue(deviceKey, capability.id, shown)
    } catch (cause) {
      setCapResult(key, { tone: 'danger', text: t('lab.writeError', { message: formatError(cause) }) })
    } finally {
      setBusy(null)
    }
  }

  /* ---------------- 故障注入 / 日志 / 目录更新 ---------------- */

  const onInjectFault = async (device: VirtualDeviceView): Promise<void> => {
    if (busy !== null) return
    const capabilityIds = new Set<string>(device.capabilities.map((cap) => cap.id))
    const scope = faultScope !== 'all' && capabilityIds.has(faultScope) ? faultScope : 'all'
    await runVirtual(
      {
        action: 'set-fault',
        deviceKey: device.deviceKey,
        kind: faultKind,
        ...(scope !== 'all' ? { capabilityId: scope as CapabilityBinding['id'] } : {}),
      },
      { preferDeviceKey: device.deviceKey },
    )
  }

  const onClearFault = async (deviceKey: string): Promise<void> => {
    if (busy !== null) return
    await runVirtual({ action: 'clear-fault', deviceKey }, { preferDeviceKey: deviceKey })
  }

  const onClearLogs = async (): Promise<void> => {
    if (busy !== null) return
    await runVirtual({ action: 'clear-logs' })
  }

  const onReset = async (): Promise<void> => {
    if (busy !== null) return
    await runVirtual({ action: 'reset' }, { resetLocal: true })
  }

  const onCatalogUpdate = async (action: 'check' | 'apply' | 'rollback'): Promise<void> => {
    if (busy !== null) return
    setBusy(`catalog-${action}`)
    setCatalogError(null)
    setActionError(null)
    try {
      const status = await api.catalogUpdate({ action })
      setCatalogUpdate(status)
      if (action !== 'check') await loadSnapshot()
    } catch (cause) {
      setCatalogError(formatError(cause))
    } finally {
      setBusy(null)
    }
  }

  /* ---------------- 派生视图 ---------------- */

  const selectedVirtual = useMemo(
    () => snapshot?.virtual.devices.find((device) => device.deviceKey === selectedDeviceKey) ?? null,
    [snapshot, selectedDeviceKey],
  )
  const selectedProfile = useMemo(
    () => snapshot?.virtual.profiles.find((profile) => profile.profileId === selectedVirtual?.profileId) ?? null,
    [snapshot, selectedVirtual],
  )
  const capabilityRows = useMemo(
    () => (selectedVirtual ? buildCapabilityRows(selectedProfile ?? undefined, selectedVirtual.capabilities) : []),
    [selectedProfile, selectedVirtual],
  )
  const effectiveFaultScope =
    selectedVirtual && faultScope !== 'all' && selectedVirtual.capabilities.some((cap) => cap.id === faultScope)
      ? faultScope
      : 'all'
  const virtualByKey = useMemo(
    () => new Map((snapshot?.virtual.devices ?? []).map((device) => [device.deviceKey, device] as const)),
    [snapshot],
  )
  const recentLogs = useMemo(() => (snapshot?.virtual.logs ?? []).slice(-50).reverse(), [snapshot])
  const updateStatus = catalogUpdate ?? snapshot?.catalogUpdate ?? null

  const shellActions = (
    <>
      <Badge tone="warning">{t('lab.devOnly')}</Badge>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        data-testid="lab-refresh"
        disabled={loading || busy !== null}
        onClick={() => void refresh()}
      >
        <RotateCcw className="size-3.5" />
        {loading ? t('common.refreshing') : t('lab.refresh')}
      </Button>
    </>
  )

  if (!snapshot) {
    return (
      <PageShell title={t('lab.title')} actions={shellActions}>
        <SectionCard title={t('lab.unifiedTitle')}>
          {loading ? (
            <div data-testid="lab-loading" className="space-y-2">
              {[0, 1, 2].map((index) => (
                <div key={index} className="h-10 animate-pulse rounded-[12px] bg-surface-2" />
              ))}
              <p className="pt-1 text-caption text-ink-3">{t('common.loading')}</p>
            </div>
          ) : (
            <div className="space-y-3">
              <p
                data-testid="lab-load-error"
                className="rounded-[12px] border border-danger/25 bg-danger-soft px-3 py-2.5 text-caption text-danger"
              >
                {t('lab.loadFailed', { message: loadError ?? t('common.retry') })}
              </p>
              <Button type="button" size="sm" variant="secondary" data-testid="lab-retry" onClick={() => void refresh()}>
                {t('common.retry')}
              </Button>
            </div>
          )}
        </SectionCard>
      </PageShell>
    )
  }

  return (
    <PageShell title={t('lab.title')} actions={shellActions}>
      {(loadError || actionError) && (
        <div
          data-testid="lab-error"
          className="mb-5 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-2.5 text-caption text-danger"
        >
          {loadError ? t('lab.loadFailed', { message: loadError }) : ''}
          {loadError && actionError ? ' · ' : ''}
          {actionError ? t('lab.actionFailed', { message: actionError }) : ''}
        </div>
      )}
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          {/* a) 统一设备 */}
          <SectionCard
            title={t('lab.unifiedTitle')}
            description={t('lab.unifiedHint')}
            action={
              <Badge tone="outline">
                {t('lab.catalogSummary', {
                  version: snapshot.catalog.catalogVersion,
                  models: snapshot.catalog.modelCount,
                  protocols: snapshot.catalog.protocolCount,
                  adapters: snapshot.adapters.length,
                })}
              </Badge>
            }
          >
            <ul data-testid="lab-unified-list" className="space-y-2">
              {snapshot.devices.map((device) => {
                const virtualView = virtualByKey.get(device.deviceKey)
                const hasFault = device.fault === true || (virtualView?.faults.length ?? 0) > 0
                return (
                  <li
                    key={device.deviceKey}
                    data-testid="lab-unified-device"
                    data-source={device.source}
                    data-device-key={device.deviceKey}
                    className="rounded-[12px] border border-line/80 bg-surface-2/50 px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 truncate text-body font-medium text-ink">{device.displayName}</span>
                      <Badge tone={device.source === 'virtual' ? 'accent' : 'neutral'}>
                        {device.source === 'virtual' ? t('lab.virtualDevice') : t('lab.realDevice')}
                      </Badge>
                      {hasFault && <Badge tone="warning">{t('lab.faultBadge')}</Badge>}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone="outline">model {device.modelId ?? '—'}</Badge>
                      <Badge tone="outline">protocol {device.protocolFamily}</Badge>
                      <Badge tone="outline">adapter {device.adapterId}</Badge>
                      <Badge tone="outline">{t('lab.capabilityCount', { count: device.capabilities.length })}</Badge>
                      <Badge tone="outline">{device.verificationLevel}</Badge>
                    </div>
                  </li>
                )
              })}
              {snapshot.devices.length === 0 && (
                <li className="rounded-[12px] border border-dashed border-line px-3 py-6 text-center text-caption text-ink-3">
                  {t('lab.noUnified')}
                </li>
              )}
            </ul>
          </SectionCard>

          {/* b) 虚拟设备 */}
          <SectionCard title={t('lab.virtualTitle')}>
            <p className="mb-1.5 text-caption text-ink-3">{t('lab.profiles')}</p>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('lab.profiles')}>
              {snapshot.virtual.profiles.map((profile) => {
                const selected = profile.profileId === selectedProfileId
                return (
                  <Button
                    key={profile.profileId}
                    type="button"
                    size="sm"
                    variant={selected ? 'primary' : 'secondary'}
                    data-testid={`lab-profile-${profile.profileId}`}
                    aria-pressed={selected}
                    disabled={busy !== null}
                    onClick={() => setSelectedProfileId(profile.profileId)}
                  >
                    {profile.displayName}
                  </Button>
                )
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="primary"
                data-testid="lab-add-virtual"
                disabled={!selectedProfileId || busy !== null}
                onClick={() => void onAddVirtual()}
              >
                {t('lab.addVirtual')}
              </Button>
              <span className="font-mono text-[11px] text-ink-3">{selectedProfileId ?? '—'}</span>
            </div>
            {snapshot.virtual.devices.length === 0 ? (
              <p className="mt-3 rounded-[12px] border border-dashed border-line px-3 py-5 text-center text-caption text-ink-3">
                {t('lab.noVirtual')}
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {snapshot.virtual.devices.map((device) => {
                  const selected = device.deviceKey === selectedDeviceKey
                  return (
                    <li
                      key={device.deviceKey}
                      data-testid="lab-virtual-device"
                      data-device-key={device.deviceKey}
                      data-profile-id={device.profileId}
                      data-connected={String(device.connected)}
                      data-selected={String(selected)}
                      onClick={() => setSelectedDeviceKey(device.deviceKey)}
                      className={cn(
                        'cursor-pointer rounded-[12px] border px-3 py-2.5 transition-colors',
                        selected
                          ? 'border-accent/40 bg-accent-soft/40'
                          : 'border-line/80 bg-surface-2/50 hover:border-line-strong',
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-body font-medium text-ink">{device.displayName}</span>
                            <Badge tone="accent">{t('lab.virtualDevice')}</Badge>
                            {device.faults.length > 0 && <Badge tone="warning">{t('lab.faultBadge')}</Badge>}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] text-ink-3">{device.deviceKey}</span>
                            <span className="inline-flex items-center gap-1.5 text-caption text-ink-2">
                              <StatusDot tone={device.connected ? 'success' : 'neutral'} />
                              {device.connected ? t('lab.connected') : t('lab.disconnected')}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            data-testid="lab-toggle-connection"
                            disabled={busy !== null}
                            onClick={(event) => {
                              event.stopPropagation()
                              void onToggleConnection(device)
                            }}
                          >
                            {device.connected ? t('lab.disconnect') : t('lab.connect')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            data-testid="lab-remove-virtual"
                            disabled={busy !== null}
                            onClick={(event) => {
                              event.stopPropagation()
                              void onRemoveVirtual(device.deviceKey)
                            }}
                          >
                            {t('lab.remove')}
                          </Button>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </SectionCard>

          {/* c) 能力与参数 */}
          <SectionCard title={t('lab.capabilitiesTitle')}>
            {!selectedVirtual ? (
              <p className="rounded-[12px] border border-dashed border-line px-3 py-6 text-center text-caption text-ink-3">
                {t('lab.selectVirtualHint')}
              </p>
            ) : capabilityRows.length === 0 ? (
              <p className="rounded-[12px] border border-dashed border-line px-3 py-6 text-center text-caption text-ink-3">
                {t('lab.noCapabilities')}
              </p>
            ) : (
              <div className="space-y-2.5">
                {capabilityRows.map(({ capability: cap, enabled }) => {
                  const deviceKey = selectedVirtual.deviceKey
                  const rowKey = `${deviceKey}/${cap.id}`
                  const currentValue = selectedVirtual.values[cap.id]
                  const result = capResults[rowKey]
                  const targetText = targetDrafts[rowKey] ?? (typeof currentValue === 'number' ? String(currentValue) : '')
                  const boolTarget = boolDrafts[rowKey] ?? (typeof currentValue === 'boolean' ? currentValue : false)
                  const rangeDraft: RangeDraft = rangeDrafts[rowKey] ?? {
                    min: cap.min !== undefined ? String(cap.min) : '',
                    max: cap.max !== undefined ? String(cap.max) : '',
                    step: cap.step !== undefined ? String(cap.step) : '',
                  }
                  return (
                    <div
                      key={cap.id}
                      data-testid="lab-capability-row"
                      data-capability-id={cap.id}
                      className="rounded-[12px] border border-line/80 bg-surface-2/50 p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-body font-medium text-ink">{capabilityLabel(t, cap.id, cap.id)}</span>
                        <span className="font-mono text-[11px] text-ink-3">{cap.id}</span>
                        <Badge tone={cap.access === 'read-only' ? 'neutral' : 'accent'}>
                          {cap.access === 'read-only' ? t('lab.accessReadOnly') : t('lab.accessReadWrite')}
                        </Badge>
                        <Badge tone="outline">{cap.level}</Badge>
                        {cap.simulatedOnly && <Badge tone="accent">{t('lab.simulated')}</Badge>}
                        <Button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          size="sm"
                          variant={enabled ? 'soft' : 'secondary'}
                          data-testid="lab-capability-enabled"
                          className="ml-auto"
                          disabled={busy !== null}
                          onClick={() => void onToggleCapability(deviceKey, cap.id, !enabled)}
                        >
                          {enabled ? t('lab.enabled') : t('lab.disabled')}
                        </Button>
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                        <span className="text-caption text-ink-2">
                          {t('lab.currentValue')}: <span className="font-mono text-ink">{formatValue(currentValue)}</span>
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          data-testid="lab-read"
                          disabled={!enabled || !cap.read || busy !== null}
                          onClick={() => void onReadCapability(deviceKey, cap.id)}
                        >
                          {t('lab.read')}
                        </Button>
                        {cap.kind === 'numeric' ? (
                          <label className="flex items-center gap-1.5 text-caption text-ink-3">
                            {t('lab.target')}
                            <Input
                              type="number"
                              step="any"
                              data-testid="lab-target"
                              value={targetText}
                              disabled={busy !== null}
                              aria-label={`${t('lab.target')} (${cap.id})`}
                              onChange={(event) =>
                                setTargetDrafts((previous) => ({ ...previous, [rowKey]: event.target.value }))
                              }
                              className="h-[28px] w-[108px]"
                            />
                          </label>
                        ) : cap.kind === 'boolean' ? (
                          <span className="flex items-center gap-1.5 text-caption text-ink-3">
                            {t('lab.target')}
                            <Button
                              type="button"
                              size="sm"
                              variant={boolTarget ? 'soft' : 'secondary'}
                              data-testid="lab-target"
                              aria-pressed={boolTarget}
                              title={boolTarget ? t('lab.booleanTrue') : t('lab.booleanFalse')}
                              disabled={busy !== null}
                              onClick={() => setBoolDrafts((previous) => ({ ...previous, [rowKey]: !boolTarget }))}
                            >
                              {String(boolTarget)}
                            </Button>
                          </span>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          data-testid="lab-write"
                          disabled={cap.kind === 'mapping' || !cap.write || !enabled || busy !== null}
                          onClick={() => void onWriteCapability(deviceKey, cap, cap.kind === 'numeric' ? targetText : boolTarget)}
                        >
                          {t('lab.write')}
                        </Button>
                      </div>
                      {cap.kind === 'numeric' && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <span className="text-caption text-ink-3">{t('lab.range')}</span>
                          {(['min', 'max', 'step'] as const).map((field) => (
                            <label key={field} className="flex items-center gap-1 text-[11px] text-ink-3">
                              {field}
                              <Input
                                type="number"
                                step="any"
                                data-testid={`lab-range-${field}`}
                                value={rangeDraft[field]}
                                disabled={busy !== null}
                                aria-label={`${t('lab.range')} ${field} (${cap.id})`}
                                onChange={(event) =>
                                  setRangeDrafts((previous) => ({
                                    ...previous,
                                    [rowKey]: { ...rangeDraft, [field]: event.target.value },
                                  }))
                                }
                                className="h-[28px] w-[84px]"
                              />
                            </label>
                          ))}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            data-testid="lab-apply-range"
                            disabled={!enabled || busy !== null}
                            onClick={() => void onApplyRange(deviceKey, cap, rangeDraft)}
                          >
                            {t('lab.applyRange')}
                          </Button>
                        </div>
                      )}
                      {result && (
                        <p
                          data-testid="lab-capability-result"
                          role="status"
                          className={cn('mt-2 text-caption', RESULT_TONE_CLASS[result.tone])}
                        >
                          {result.text}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>

          {/* d) 资源更新（签名校验） */}
          <SectionCard
            title={t('lab.catalogUpdateTitle')}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-testid="lab-catalog-update-check"
                  disabled={busy !== null}
                  onClick={() => void onCatalogUpdate('check')}
                >
                  {t('lab.catalogUpdateCheck')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  data-testid="lab-catalog-update-apply"
                  disabled={busy !== null}
                  onClick={() => void onCatalogUpdate('apply')}
                >
                  {t('lab.catalogUpdateApply')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-testid="lab-catalog-update-rollback"
                  disabled={busy !== null}
                  onClick={() => void onCatalogUpdate('rollback')}
                >
                  {t('lab.catalogUpdateRollback')}
                </Button>
              </div>
            }
          >
            {updateStatus ? (
              <div className="space-y-1.5 text-caption text-ink-2">
                <p>{t('lab.catalogUpdateVersion', { version: updateStatus.currentVersion })}</p>
                <p>{t('lab.catalogUpdateState', { state: updateStatus.state })}</p>
                <p>{t('lab.catalogUpdateSignature', { signature: updateStatus.signature })}</p>
                <p className="rounded-[10px] border border-line/80 bg-surface-2/60 px-2.5 py-1.5 text-ink-2">
                  {t('lab.catalogUpdateMessage', { message: updateStatus.message })}
                </p>
                {catalogError && (
                  <p className="text-danger">{t('lab.actionFailed', { message: catalogError })}</p>
                )}
              </div>
            ) : catalogError ? (
              <p className="text-caption text-danger">{t('lab.actionFailed', { message: catalogError })}</p>
            ) : (
              <p className="text-caption text-ink-3">{t('common.loading')}</p>
            )}
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          {/* e) 故障注入 */}
          <SectionCard title={t('lab.faultTitle')}>
            {!selectedVirtual ? (
              <p className="rounded-[12px] border border-dashed border-line px-3 py-6 text-center text-caption text-ink-3">
                {t('lab.selectVirtualHint')}
              </p>
            ) : (
              <div className="space-y-3">
                <div>
                  <p className="mb-1.5 text-caption text-ink-3">{t('lab.faultKind')}</p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('lab.faultKind')}>
                    {FAULT_KINDS.map((kind) => {
                      const selected = kind === faultKind
                      return (
                        <Button
                          key={kind}
                          type="button"
                          size="sm"
                          variant={selected ? 'primary' : 'secondary'}
                          data-testid={`lab-fault-${kind}`}
                          aria-pressed={selected}
                          disabled={busy !== null}
                          onClick={() => setFaultKind(kind)}
                        >
                          {t(FAULT_LABEL_KEYS[kind])}
                        </Button>
                      )
                    })}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-caption text-ink-3" htmlFor="lab-fault-scope">
                    {t('lab.faultScope')}
                  </label>
                  <select
                    id="lab-fault-scope"
                    data-testid="lab-fault-scope"
                    value={effectiveFaultScope}
                    disabled={busy !== null}
                    onChange={(event) => setFaultScope(event.target.value)}
                    className="h-[32px] w-full rounded-control border border-line bg-surface px-2.5 text-caption text-ink transition-colors hover:border-line-strong focus:border-accent/50 focus:outline-none disabled:opacity-45"
                  >
                    <option value="all">{t('lab.faultScopeAll')}</option>
                    {selectedVirtual.capabilities.map((cap) => (
                      <option key={cap.id} value={cap.id}>
                        {cap.id}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    data-testid="lab-inject-fault"
                    disabled={busy !== null}
                    onClick={() => void onInjectFault(selectedVirtual)}
                  >
                    {t('lab.injectFault')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    data-testid="lab-clear-fault"
                    disabled={busy !== null}
                    onClick={() => void onClearFault(selectedVirtual.deviceKey)}
                  >
                    {t('lab.clearFault')}
                  </Button>
                </div>
                <div>
                  <p className="mb-1.5 text-caption text-ink-3">
                    {t('lab.activeFaults', { count: selectedVirtual.faults.length })}
                  </p>
                  {selectedVirtual.faults.length === 0 ? (
                    <p className="rounded-[12px] border border-dashed border-line px-3 py-3 text-center text-caption text-ink-3">
                      {t('lab.faultEmpty')}
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {selectedVirtual.faults.map((fault, index) => (
                        <li
                          key={`${fault.kind}-${fault.capabilityId ?? 'all'}-${index}`}
                          className="flex flex-wrap items-center gap-2 rounded-[10px] border border-warning/25 bg-warning-soft/60 px-2.5 py-2"
                        >
                          <Badge tone="warning">{t(FAULT_LABEL_KEYS[fault.kind])}</Badge>
                          <span className="font-mono text-[11px] text-ink-2">
                            {fault.capabilityId ?? t('lab.faultScopeAll')}
                          </span>
                          {fault.remaining !== null && (
                            <span className="ml-auto text-[11px] text-ink-3">×{fault.remaining}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <p className="text-[11px] text-ink-3">{t('lab.faultHint')}</p>
              </div>
            )}
          </SectionCard>

          {/* f) 通信日志 */}
          <SectionCard
            title={t('lab.logsTitle')}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-testid="lab-clear-logs"
                  disabled={busy !== null}
                  onClick={() => void onClearLogs()}
                >
                  {t('lab.clearLogs')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  data-testid="lab-reset"
                  title={t('lab.resetConfirm')}
                  disabled={busy !== null}
                  onClick={() => void onReset()}
                >
                  {t('lab.reset')}
                </Button>
              </div>
            }
          >
            <ul data-testid="lab-logs" className="max-h-[560px] space-y-1.5 overflow-y-auto">
              {recentLogs.map((entry, index) => (
                <li
                  key={`${entry.at}-${entry.deviceKey}-${entry.operation}-${index}`}
                  data-testid="lab-log-entry"
                  className="rounded-[10px] border border-line/80 bg-surface-2/50 px-2.5 py-2"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="tabular font-mono text-[11px] text-ink-3">{formatLogTime(entry.at)}</span>
                    <Badge tone="outline">{entry.operation}</Badge>
                    {entry.capabilityId && (
                      <span className="font-mono text-[11px] text-ink-3">{entry.capabilityId}</span>
                    )}
                    <Badge
                      tone={entry.ok ? 'success' : 'danger'}
                      aria-label={entry.ok ? t('lab.logOk') : t('lab.logFail')}
                      title={entry.ok ? t('lab.logOk') : t('lab.logFail')}
                    >
                      {entry.ok ? 'ok' : 'fail'}
                    </Badge>
                    {entry.value !== undefined && (
                      <span className="ml-auto font-mono text-[11px] text-ink-2">= {String(entry.value)}</span>
                    )}
                  </div>
                  <p className="mt-1 break-words text-caption text-ink-2">{entry.message}</p>
                </li>
              ))}
              {recentLogs.length === 0 && (
                <li className="rounded-[12px] border border-dashed border-line px-3 py-5 text-center text-caption text-ink-3">
                  {t('lab.noLogs')}
                </li>
              )}
            </ul>
            <p className="mt-2 text-[11px] text-ink-3">{t('lab.resetConfirm')}</p>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
