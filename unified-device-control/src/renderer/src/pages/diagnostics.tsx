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

const SCENARIOS: { id: MockScenario; label: string; hint: string }[] = [
  { id: 'ok', label: '正常', hint: '写入成功并回读一致' },
  { id: 'mismatch', label: '回读不一致', hint: '演示失败态与保留确认值' },
  { id: 'timeout', label: '响应超时', hint: '演示错误码与重试策略' },
]

export function DiagnosticsPage(): React.JSX.Element {
  const { devices, scenario, setScenario, setDeviceConnected } = useDeviceStore()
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
      setLastHidEvent(`${event.reason === 'added' ? '新增' : '移除'} ${event.deviceKeys.length} 个设备（${event.at.slice(11, 19)}）`)
      refreshDiscovery()
    })
    return unsubscribe
  }, [])

  return (
    <PageShell
      title="诊断"
      actions={
        <Button size="sm" variant="secondary" onClick={refresh} disabled={loading}>
          <RotateCcw className="size-3.5" />
          {loading ? '刷新中…' : '刷新'}
        </Button>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-9">
          <SectionCard
            title="设备扫描"
            action={
              <div className="flex items-center gap-2">
                <Badge tone="success">只读</Badge>
                <Button size="sm" variant="secondary" onClick={refreshDiscovery} disabled={discoveryLoading}>
                  <RotateCcw className="size-3.5" />
                  {discoveryLoading ? '扫描中…' : '扫描'}
                </Button>
              </div>
            }
          >
            {discovery ? (
              <>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    ['设备', String(discovery.deviceCount)],
                    ['接口', String(discovery.interfaceCount)],
                    ['已锁定', String(discovery.locks.length)],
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
                        <span className="min-w-0 flex-1 truncate text-caption text-ink">{device.product ?? device.manufacturer ?? '未命名设备'}</span>
                        <Badge tone="neutral">{device.interfaceCount} 接口</Badge>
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
                  {discovery.devices.length === 0 && <li className="px-3 py-6 text-center text-caption text-ink-3">未发现设备</li>}
                </ul>
                {discovery.warnings.length > 0 && (
                  <p className="mt-2 text-[11px] text-warning">{discovery.warnings.join('；')}</p>
                )}
                <p className="mt-2 text-[11px] text-ink-3">
                  快照 {new Date(discovery.capturedAt).toLocaleString('zh-CN')} · 每 4s 轮询。
                  {lastHidEvent ? ` 最近事件：${lastHidEvent}` : ''}
                </p>
              </>
            ) : (
              <p className="text-caption text-ink-3">正在扫描…</p>
            )}
          </SectionCard>

          <SectionCard
            title="诊断信息"
            action={<Badge tone="neutral">{diagnostics ? `${diagnostics.interfaceCount} 个接口` : '读取中'}</Badge>}
          >
            {diagnostics ? (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ['Electron', diagnostics.runtime.electron],
                    ['Node', diagnostics.runtime.node],
                    ['node-hid', diagnostics.transport.version],
                    ['平台', `${diagnostics.runtime.platform}/${diagnostics.runtime.arch}`],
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
                      <span className="min-w-0 flex-1 truncate text-ink">{item.product ?? item.manufacturer ?? '未命名接口'}</span>
                      <span className="tabular shrink-0 text-[11px] text-ink-3">usage {item.usagePage ?? '?'}:{item.usage ?? '?'}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-ink-3">快照 {new Date(diagnostics.capturedAt).toLocaleString('zh-CN')}</p>
              </>
            ) : (
              <p className="text-caption text-ink-3">正在读取…</p>
            )}
          </SectionCard>

          <SectionCard title="演示控制" action={<Badge tone="neutral">演示</Badge>}>
            <p className="mb-2 text-caption text-ink-3">仅影响演示页的写入结果与设备连接状态。</p>
            <Tabs value={scenario} onValueChange={(value) => void setScenario(value as MockScenario)}>
              <Segmented className="mb-3">
                {SCENARIOS.map((item) => <SegmentedItem key={item.id} value={item.id}>{item.label}</SegmentedItem>)}
              </Segmented>
            </Tabs>
            <p className="mb-3 text-caption text-ink-3">{SCENARIOS.find((item) => item.id === scenario)?.hint}</p>
            {devices.map((device) => (
              <ParameterRow
                key={device.deviceKey}
                label={`${device.brand} · ${device.model}`}
                control={<Switch checked={device.connected} onCheckedChange={(checked) => void setDeviceConnected(device.deviceKey, checked)} />}
              />
            ))}
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
