import { useState } from 'react'
import { AlertTriangle, Search, ShieldAlert } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { useDeviceStore } from '../state/device-store'
import type { SupportStatus } from '@shared/contracts'

const STATUS_META: Record<SupportStatus, { label: string; tone: 'success' | 'accent' | 'neutral' | 'outline' }> = {
  readback_verified: { label: '回读已验证', tone: 'success' },
  onboard_saved: { label: '板载已保存', tone: 'success' },
  writable: { label: '已写入待回读', tone: 'accent' },
  readable: { label: '可读取', tone: 'accent' },
  connected: { label: '只读', tone: 'neutral' },
  identified: { label: '只读 · 已识别', tone: 'neutral' },
  discovered: { label: '只发现', tone: 'outline' },
}

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'verified', label: '已验证' },
  { id: 'readonly', label: '只读' },
  { id: 'other', label: '其他' },
] as const

function matchesFilter(status: SupportStatus, filter: string): boolean {
  if (filter === 'all') return true
  if (filter === 'verified') return status === 'readback_verified' || status === 'onboard_saved'
  if (filter === 'readonly') return status === 'connected' || status === 'identified' || status === 'discovered'
  return !['readback_verified', 'onboard_saved', 'connected', 'identified', 'discovered'].includes(status)
}

export function LibraryPage(): React.JSX.Element {
  const { devices, capabilities, loading } = useDeviceStore()
  const [filter, setFilter] = useState<string>('all')
  const [keyword, setKeyword] = useState('')

  const entries = devices.filter((device) => {
    const meta = STATUS_META[device.supportStatus]
    const matchFilter = matchesFilter(device.supportStatus, filter)
    const matchKeyword = keyword.trim() === '' || (device.brand + device.model).toLowerCase().includes(keyword.trim().toLowerCase())
    return Boolean(meta) && matchFilter && matchKeyword
  })

  return (
    <PageShell
      title="设备库"
      description="型号支持状态与能力矩阵；状态来自 Main 服务登记的证据等级，不来自 VID/PID 猜测。"
      actions={<Badge tone="outline">S3 Mock 目录</Badge>}
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-9">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={filter} onValueChange={setFilter}>
              <Segmented>
                {FILTERS.map((item) => <SegmentedItem key={item.id} value={item.id}>{item.label}</SegmentedItem>)}
              </Segmented>
            </Tabs>
            <div className="relative ml-auto w-[240px]">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <Input className="pl-8" placeholder="搜索品牌或型号" value={keyword} onChange={(event) => setKeyword(event.target.value)} />
            </div>
          </div>

          <SectionCard
            title={`型号列表 · ${entries.length}`}
            description={loading ? '正在读取…' : '每行的状态与能力均需对应可复现证据'}
            bodyClassName="px-0 py-0"
          >
            <ul className="divide-y divide-line/70">
              {entries.map((device) => {
                const meta = STATUS_META[device.supportStatus]
                const capabilityLabels = (capabilities[device.deviceKey] ?? []).map((capability) => capability.label)
                return (
                  <li key={device.deviceKey} className="grid grid-cols-[36px_1fr_auto] items-start gap-x-4 gap-y-1.5 px-5 py-3.5">
                    <div className="flex size-[36px] items-center justify-center rounded-[11px] border border-line bg-surface-2 text-caption font-semibold text-ink-2">
                      {device.brand.slice(0, 1)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-body font-medium text-ink">{device.model}</p>
                      <p className="mt-0.5 text-[11px] text-ink-3">{device.brand} · <span className="font-mono">{device.deviceKey}</span></p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {capabilityLabels.length > 0
                          ? capabilityLabels.map((label) => <Badge key={label} tone="neutral">{label}</Badge>)
                          : <span className="text-[11px] text-ink-3">无登记能力</span>}
                      </div>
                    </div>
                    <Badge tone={meta.tone} className="mt-0.5 shrink-0">{meta.label}</Badge>
                    <p className="col-start-2 col-span-2 text-[11px] text-ink-3">
                      {device.supportStatus === 'readback_verified'
                        ? '已通过写入回读验证（Mock 结果；真实型号需 S6 证据）'
                        : device.supportStatus === 'readable'
                          ? '读取已验证，写入未验证（S6 待补证据）'
                          : '只读展示；写入需实机抓包与回读证据'}
                    </p>
                  </li>
                )
              })}
              {entries.length === 0 && <li className="px-5 py-10 text-center text-caption text-ink-3">没有匹配的型号</li>}
            </ul>
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <div className="flex items-start gap-2 rounded-[14px] border border-warning/25 bg-warning-soft px-3.5 py-3 text-caption text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <p>同一 VID 可能被多个品牌共用。本机 S0 实测已见 <span className="font-mono">0x373b</span> 同时出现在鼠标接收器与键盘上，因此 VID 不能单独判定品牌或型号。</p>
          </div>
          <SectionCard title="状态含义" description="与合同 SupportStatus 对齐">
            <ul className="space-y-2.5 text-caption">
              {[
                ['回读已验证', '写入后回读一致，必要行为检查通过'],
                ['可读取', '读取并解析成功，写入未验证'],
                ['只读', '仅允许读取，禁止写入'],
                ['未适配', '无协议证据，仅展示枚举信息'],
              ].map(([label, detail]) => (
                <li key={label}>
                  <p className="font-medium text-ink">{label}</p>
                  <p className="text-[11px] text-ink-3">{detail}</p>
                </li>
              ))}
            </ul>
          </SectionCard>
          <SectionCard title="证据要求" description="进入设备库的门槛">
            <div className="flex items-start gap-2 text-caption text-ink-2">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              <p>必须附协议来源、抓包位置、测试向量与原厂 UI 对照；缺少证据则保持「未适配」。</p>
            </div>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
