import { useState } from 'react'
import { AlertTriangle, Search, ShieldAlert } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { MOCK_CATALOG, type CatalogEntry } from '../data/mock'

const STATUS_META: Record<CatalogEntry['status'], { label: string; tone: 'success' | 'accent' | 'neutral' | 'outline' }> = {
  readback_verified: { label: '回读已验证', tone: 'success' },
  readable: { label: '可读取', tone: 'accent' },
  readonly: { label: '只读', tone: 'neutral' },
  unsupported: { label: '未适配', tone: 'outline' },
}

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'readback_verified', label: '已验证' },
  { id: 'readonly', label: '只读' },
  { id: 'unsupported', label: '未适配' },
] as const

export function LibraryPage(): React.JSX.Element {
  const [filter, setFilter] = useState<string>('all')
  const [keyword, setKeyword] = useState('')

  const entries = MOCK_CATALOG.filter((entry) => {
    const matchFilter = filter === 'all' || entry.status === filter
    const matchKeyword = keyword.trim() === '' || (entry.brand + entry.model).toLowerCase().includes(keyword.trim().toLowerCase())
    return matchFilter && matchKeyword
  })

  return (
    <PageShell
      title="设备库"
      description="型号支持状态与能力矩阵；状态来自证据等级，不来自 VID/PID 猜测。"
      actions={<Badge tone="outline">Catalog v0 · Mock</Badge>}
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-9">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={filter} onValueChange={setFilter}>
              <Segmented>
                {FILTERS.map((item) => (
                  <SegmentedItem key={item.id} value={item.id}>{item.label}</SegmentedItem>
                ))}
              </Segmented>
            </Tabs>
            <div className="relative ml-auto w-[240px]">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <Input className="pl-8" placeholder="搜索品牌或型号" value={keyword} onChange={(event) => setKeyword(event.target.value)} />
            </div>
          </div>

          <SectionCard
            title={`型号列表 · ${entries.length}`}
            description="每行的状态与能力均需对应可复现证据"
            bodyClassName="px-0 py-0"
          >
            <ul className="divide-y divide-line/70">
              {entries.map((entry) => {
                const meta = STATUS_META[entry.status]
                return (
                  <li key={entry.id} className="grid grid-cols-[36px_1fr_auto] items-start gap-x-4 gap-y-1.5 px-5 py-3.5">
                    <div className="flex size-[36px] items-center justify-center rounded-[11px] border border-line bg-surface-2 text-caption font-semibold text-ink-2">
                      {entry.brand.slice(0, 1)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-body font-medium text-ink">{entry.model}</p>
                      <p className="mt-0.5 text-[11px] text-ink-3">
                        {entry.brand} · <span className="tabular font-mono">{entry.vidPid}</span>
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {entry.capabilities.length > 0 ? (
                          entry.capabilities.map((cap) => <Badge key={cap} tone="neutral">{cap}</Badge>)
                        ) : (
                          <span className="text-[11px] text-ink-3">无已验证能力</span>
                        )}
                      </div>
                    </div>
                    <Badge tone={meta.tone} className="mt-0.5 shrink-0">{meta.label}</Badge>
                    <p className="col-start-2 col-span-2 text-[11px] text-ink-3">{entry.note}</p>
                  </li>
                )
              })}
              {entries.length === 0 && (
                <li className="px-5 py-10 text-center text-caption text-ink-3">没有匹配的型号</li>
              )}
            </ul>
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <div className="flex items-start gap-2 rounded-[14px] border border-warning/25 bg-warning-soft px-3.5 py-3 text-caption text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <p>同一 VID 可能被多个品牌共用。本机 S0 实测已见 <span className="tabular font-mono">0x373b</span> 同时出现在鼠标接收器与键盘上，因此 VID 不能单独判定品牌或型号。</p>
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
