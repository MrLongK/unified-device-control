import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Switch } from '../components/ui/switch'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { useDeviceStore } from '../state/device-store'
import type { HidDiagnosticsSnapshot, HidDiscoverySnapshot, MockScenario } from '@shared/contracts'
import { useI18n, type MessageKey } from '../i18n'
import { mockDeviceModel } from '../lib/mock-labels'
import { useDemoMode } from '../lib/demo-mode'

const SCENARIOS: { id: MockScenario; labelKey: MessageKey; hintKey: MessageKey }[] = [
  { id: 'ok', labelKey: 'diag.scenario.ok', hintKey: 'diag.scenario.okHint' },
  { id: 'mismatch', labelKey: 'diag.scenario.mismatch', hintKey: 'diag.scenario.mismatchHint' },
  { id: 'timeout', labelKey: 'diag.scenario.timeout', hintKey: 'diag.scenario.timeoutHint' },
]

export function DiagnosticsPage({ onOpenLab }: { onOpenLab?: () => void } = {}): React.JSX.Element {
  const { t, formatDate } = useI18n()
  const { devices, scenario, setScenario, setDeviceConnected } = useDeviceStore()
  const demoMode = useDemoMode()
  const [diagnostics, setDiagnostics] = useState<HidDiagnosticsSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [discovery, setDiscovery] = useState<HidDiscoverySnapshot | null>(null)
  const [discoveryLoading, setDiscoveryLoading] = useState(false)
  const [lastHidEvent, setLastHidEvent] = useState<string | null>(null)

  const refresh = (): void => {
    setLoading(true)
    void window.deviceAPI
      .getHidDiagnostics()
      .then((snapshot) => setDiagnostics(snapshot))
      .finally(() => setLoading(false))
  }

  const refreshDiscovery = (): void => {
    setDiscoveryLoading(true)
    void window.deviceAPI
      .getHidDiscovery()
      .then((snapshot) => setDiscovery(snapshot))
      .finally(() => setDiscoveryLoading(false))
  }

  useEffect(() => {
    refresh()
    refreshDiscovery()
    const unsubscribe = window.deviceAPI.onHidChanged((event) => {
      const count = event.deviceKeys.length
      setLastHidEvent(
        t('diag.hidEvent', {
          action: event.reason === 'added' ? t('diag.hidAdded') : t('diag.hidRemoved'),
          count,
          time: event.at.slice(11, 19),
        }),
      )
      refreshDiscovery()
    })
    return unsubscribe
  }, [])

  return (
    <PageShell
      title={t('diag.title')}
      actions={
        <Button size="sm" variant="secondary" onClick={refresh} disabled={loading}>
          <RotateCcw className="size-3.5" />
          {loading ? t('common.refreshing') : t('common.refresh')}
        </Button>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-9">
          <SectionCard
            title={t('diag.deviceScan')}
            action={
              <div className="flex items-center gap-2">
                <Badge tone="success">{t('diag.readOnly')}</Badge>
                <Button size="sm" variant="secondary" onClick={refreshDiscovery} disabled={discoveryLoading}>
                  <RotateCcw className="size-3.5" />
                  {discoveryLoading ? t('common.scanning') : t('common.scan')}
                </Button>
              </div>
            }
          >
            {discovery ? (
              <>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    [t('diag.devices'), String(discovery.deviceCount)],
                    [t('diag.interfaces'), String(discovery.interfaceCount)],
                    [t('diag.locked'), String(discovery.locks.length)],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-[12px] border border-line/80 bg-surface-2/60 px-3 py-2">
                      <p className="text-[11px] text-ink-3">{label}</p>
                      <p className="tabular mt-0.5 text-[15px] font-semibold text-ink">{value}</p>
                    </div>
                  ))}
                </div>
                <ul className="mt-3 max-h-[260px] divide-y divide-line/70 overflow-y-auto rounded-[12px] border border-line/70">
                  {discovery.devices.map((device) => (
                    <li key={device.deviceKey} className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="tabular shrink-0 font-mono text-[11px] text-ink-3">
                          0x{device.vendorId.toString(16).padStart(4, '0')}:0x{device.productId.toString(16).padStart(4, '0')}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-caption text-ink">{device.product ?? device.manufacturer ?? t('diag.unnamedDevice')}</span>
                        <Badge tone="neutral">{t('diag.interfaceCount', { count: device.interfaceCount })}</Badge>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] text-ink-3">{device.deviceKey}</span>
                        {device.interfaces.map((item, index) => (
                          <span key={index} className="rounded-[5px] border border-line/70 px-1 font-mono text-[10px] text-ink-3">
                            {item.usagePage ?? '?'}:{item.usage ?? '?'}
                          </span>
                        ))}
                      </div>
                    </li>
                  ))}
                  {discovery.devices.length === 0 && <li className="px-3 py-6 text-center text-caption text-ink-3">{t('diag.noDevices')}</li>}
                </ul>
                {discovery.warnings.length > 0 && (
                  <p className="mt-2 text-[11px] text-warning">{discovery.warnings.join('；')}</p>
                )}
                <p className="mt-2 text-[11px] text-ink-3">
                  {t('diag.snapshotLine', { time: formatDate(discovery.capturedAt) })}
                  {lastHidEvent ? ` ${t('diag.lastEvent', { event: lastHidEvent })}` : ''}
                </p>
              </>
            ) : (
              <p className="text-caption text-ink-3">{t('diag.scanningDots')}</p>
            )}
          </SectionCard>

          <SectionCard
            title={t('diag.diagnosticsTitle')}
            action={<Badge tone="neutral">{diagnostics ? t('diag.interfaceCountBadge', { count: diagnostics.interfaceCount }) : t('diag.reading')}</Badge>}
          >
            {diagnostics ? (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ['Electron', diagnostics.runtime.electron],
                    ['Node', diagnostics.runtime.node],
                    ['node-hid', diagnostics.transport.version],
                    [t('diag.platform'), `${diagnostics.runtime.platform}/${diagnostics.runtime.arch}`],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-[12px] border border-line/80 bg-surface-2/60 px-3 py-2">
                      <p className="text-[11px] text-ink-3">{label}</p>
                      <p className="tabular mt-0.5 font-mono text-[12px] text-ink">{value}</p>
                    </div>
                  ))}
                </div>
                <ul className="mt-3 max-h-[220px] divide-y divide-line/70 overflow-y-auto rounded-[12px] border border-line/70">
                  {diagnostics.interfaces.slice(0, 40).map((item, index) => (
                    <li key={index} className="flex items-center gap-3 px-3 py-2 text-caption">
                      <span className="tabular shrink-0 font-mono text-[11px] text-ink-3">
                        0x{item.vendorId.toString(16).padStart(4, '0')}:0x{item.productId.toString(16).padStart(4, '0')}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink">{item.product ?? item.manufacturer ?? t('diag.unnamedInterface')}</span>
                      <span className="tabular shrink-0 text-[11px] text-ink-3">usage {item.usagePage ?? '?'}:{item.usage ?? '?'}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-ink-3">{t('diag.snapshotOnly', { time: formatDate(diagnostics.capturedAt) })}</p>
              </>
            ) : (
              <p className="text-caption text-ink-3">{t('diag.readingDots')}</p>
            )}
          </SectionCard>

          {onOpenLab && (
            <SectionCard
              title={t('lab.diagEntryTitle')}
              action={
                <Button size="sm" variant="secondary" data-testid="lab-open" onClick={onOpenLab}>
                  {t('lab.open')}
                </Button>
              }
            >
              <p className="text-caption text-ink-3">{t('lab.diagEntryHint')}</p>
            </SectionCard>
          )}

          {demoMode && (
          <SectionCard title={t('diag.demoControl')} action={<Badge tone="neutral">{t('diag.demoBadge')}</Badge>}>
            <p className="mb-2 text-caption text-ink-3">{t('diag.demoNote')}</p>
            <Tabs value={scenario} onValueChange={(value) => void setScenario(value as MockScenario)}>
              <Segmented className="mb-3">
                {SCENARIOS.map((item) => <SegmentedItem key={item.id} value={item.id}>{t(item.labelKey)}</SegmentedItem>)}
              </Segmented>
            </Tabs>
            <p className="mb-3 text-caption text-ink-3">{t(SCENARIOS.find((item) => item.id === scenario)?.hintKey ?? 'diag.scenario.okHint')}</p>
            {devices.map((device) => (
              <ParameterRow
                key={device.deviceKey}
                label={`${device.brand} · ${mockDeviceModel(t, device.deviceKey, device.model)}`}
                control={<Switch checked={device.connected} onCheckedChange={(checked) => void setDeviceConnected(device.deviceKey, checked)} />}
              />
            ))}
          </SectionCard>
          )}
        </div>
      </div>
    </PageShell>
  )
}
