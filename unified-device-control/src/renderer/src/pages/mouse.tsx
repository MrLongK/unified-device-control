import { Info, Lock } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { Slider } from '../components/ui/slider'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { StatTile } from '../components/app/stat-tile'
import { WriteBar } from '../components/app/write-bar'
import { useDeviceStore } from '../state/device-store'
import { formatNumber } from '../lib/utils'

const DPI_PRESETS = [800, 1600, 3200, 6400]

export function MousePage(): React.JSX.Element {
  const { devices, mouseKey, mouseDraft, setMouseDraft, applyMouse, mouseFeedback, capabilityOf, valueOf } = useDeviceStore()
  const device = devices.find((item) => item.deviceKey === mouseKey)
  const dpiCap = capabilityOf(mouseKey, 'mouse.dpi')
  const pollingCap = capabilityOf(mouseKey, 'mouse.polling_rate')
  const dpiReadback = valueOf(mouseKey, 'mouse.dpi')
  const pollingReadback = valueOf(mouseKey, 'mouse.polling_rate')
  const mapping = valueOf(mouseKey, 'mouse.button_mapping')
  const options = pollingCap?.options ?? [125, 500, 1000, 8000]
  const unverified = (device?.capabilities ?? [])
    .map((id) => capabilityOf(mouseKey, id))
    .filter((capability) => capability !== undefined && !capability.verified)

  if (!device) {
    return (
      <PageShell title="鼠标控制" description="未发现可用鼠标设备">
        <SectionCard title="无设备" description="Mock 服务没有返回已连接的鼠标">
          <p className="text-caption text-ink-3">请在设置页把「Nova X1」重新连接（Mock 开关）后重试。</p>
        </SectionCard>
      </PageShell>
    )
  }

  const mappingRows = typeof mapping === 'string' ? mapping.split(';').map((pair) => pair.split('=')) : []

  return (
    <PageShell
      title="鼠标控制"
      description="DPI 与回报率通过 typed IPC 写入 Mock 设备，并按回读结果落地状态。"
      actions={
        <>
          <Badge tone={device.supportStatus === 'readback_verified' ? 'success' : 'neutral'}>
            {device.supportStatus === 'readback_verified' ? '回读已验证' : device.supportStatus}
          </Badge>
          <Badge tone="neutral">{device.brand}</Badge>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard
            title="DPI"
            description={`范围 ${dpiCap?.min ?? 400}–${dpiCap?.max ?? 6400}，步进 ${dpiCap?.step ?? 100}（来自 Main 能力定义）`}
            action={<Badge tone="accent">目标 {formatNumber(mouseDraft.dpi)}</Badge>}
          >
            <div className="flex flex-wrap items-center gap-2">
              {DPI_PRESETS.map((preset) => (
                <button
                  key={preset}
                  onClick={() => setMouseDraft({ dpi: preset })}
                  className={mouseDraft.dpi === preset ? 'rounded-[9px] border border-accent/40 bg-accent-soft px-3 py-1 text-caption font-medium text-accent-ink' : 'rounded-[9px] border border-line bg-surface px-3 py-1 text-caption text-ink-2 hover:border-line-strong'}
                >
                  {formatNumber(preset)}
                </button>
              ))}
              <span className="ml-auto text-[11px] text-ink-3">
                设备回读：<span className="tabular text-ink">{typeof dpiReadback === 'number' ? formatNumber(dpiReadback) : '—'}</span> DPI
              </span>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <Slider
                min={dpiCap?.min ?? 400}
                max={dpiCap?.max ?? 6400}
                step={dpiCap?.step ?? 100}
                value={[mouseDraft.dpi]}
                onValueChange={([value]) => value !== undefined && setMouseDraft({ dpi: value })}
              />
              <Input
                className="tabular h-[30px] w-[92px] text-right"
                value={mouseDraft.dpi}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  if (Number.isFinite(value)) setMouseDraft({ dpi: value })
                }}
              />
              <span className="text-caption text-ink-3">DPI</span>
            </div>
          </SectionCard>

          <SectionCard title="回报率" description="设备侧档位由能力定义提供；高于 1000 Hz 需 USB 直连">
            <Tabs value={String(mouseDraft.polling)} onValueChange={(value) => setMouseDraft({ polling: Number(value) })}>
              <Segmented>
                {options.map((hz) => (
                  <SegmentedItem key={hz} value={String(hz)}>{hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`}</SegmentedItem>
                ))}
              </Segmented>
            </Tabs>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatTile label="目标值" value={formatNumber(mouseDraft.polling)} unit="Hz" tone="accent" />
              <StatTile label="回读值" value={typeof pollingReadback === 'number' ? formatNumber(pollingReadback) : '—'} unit="Hz" tone="success" hint="最近一次读取" />
              <StatTile label="连接方式" value={device.connection.split('·')[0]?.trim() ?? device.connection} />
              <StatTile label="链路" value="IPC · Mock" hint="无真实 HID 访问" />
            </div>
          </SectionCard>

          <SectionCard title="按键映射" description="映射能力当前为只读且未验证，界面不提供写入入口" action={<Badge tone="outline">只读</Badge>}>
            {mappingRows.length > 0 ? (
              mappingRows.map(([slot, action], index) => (
                <ParameterRow
                  key={`${slot ?? 'slot'}-${index}`}
                  label={slot ?? `slot-${index}`}
                  description="来自设备读取值（Mock）"
                  control={<Badge tone="neutral">{action ?? '—'}</Badge>}
                />
              ))
            ) : (
              <p className="text-caption text-ink-3">没有可用的映射读取结果</p>
            )}
          </SectionCard>

          <WriteBar feedback={mouseFeedback} onApply={() => void applyMouse()} applyLabel="写入 DPI 与回报率并回读" />
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title="设备信息" description="来自 IPC 的 DeviceSummary">
            <div className="space-y-2.5 text-caption">
              {[
                ['设备键', device.deviceKey],
                ['型号', device.model],
                ['连接', device.connection],
                ['支持状态', device.supportStatus],
                ['能力数', String(device.capabilities.length)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <span className="text-ink-3">{label}</span>
                  <span className="tabular truncate text-ink">{value}</span>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard title="未验证能力" description="只读展示；写入入口保持锁定" action={<Badge tone="outline">锁定</Badge>}>
            <ul className="space-y-2.5">
              {unverified.length > 0 ? unverified.map((capability) => (
                <li key={capability?.id} className="flex items-start gap-2 rounded-[10px] border border-line/70 bg-surface-2/50 px-3 py-2">
                  <Lock className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
                  <div>
                    <p className="text-caption text-ink-2">{capability?.label}</p>
                    <p className="text-[11px] text-ink-3">{capability?.access === 'read-only' ? '只读能力' : '缺少验证证据'}</p>
                  </div>
                </li>
              )) : <li className="text-caption text-ink-3">无未验证能力</li>}
            </ul>
          </SectionCard>

          <div className="flex items-start gap-2 rounded-[14px] border border-line bg-surface-2/60 px-3.5 py-3 text-caption text-ink-2">
            <Info className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            <p>本页为 Mock 参数演示，写入只作用于 Mock 传输层；真实设备写入仅在设备详情页对已验证能力开放（当前：RS7 回报率），并强制回读。</p>
          </div>
        </div>
      </div>
    </PageShell>
  )
}
