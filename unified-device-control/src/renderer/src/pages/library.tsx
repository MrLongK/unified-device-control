import { useEffect, useState } from 'react'
import { AlertTriangle, Search, ShieldAlert, ShieldQuestion, UserCheck } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { useDeviceStore } from '../state/device-store'
import type { IdentityResult, SupportStatus } from '@shared/contracts'

const STATUS_META: Record<SupportStatus, { label: string; tone: 'success' | 'accent' | 'neutral' | 'outline' }> = {
  readback_verified: { label: '回读已验证', tone: 'success' },
  onboard_saved: { label: '板载已保存', tone: 'success' },
  writable: { label: '已写入待回读', tone: 'accent' },
  readable: { label: '可读取', tone: 'accent' },
  connected: { label: '只读', tone: 'neutral' },
  identified: { label: '只读 · 已识别', tone: 'neutral' },
  discovered: { label: '只发现', tone: 'outline' },
}

const IDENTITY_META: Record<IdentityResult['status'], { label: string; tone: 'success' | 'accent' | 'warning' | 'neutral' | 'outline' }> = {
  confirmed: { label: '已确认', tone: 'success' },
  identified: { label: '已识别（只读）', tone: 'accent' },
  ambiguous: { label: '需选择', tone: 'warning' },
  unknown: { label: '未识别（只读）', tone: 'outline' },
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
  const [identity, setIdentity] = useState<IdentityResult[]>([])
  const [identityLoading, setIdentityLoading] = useState(false)
  const [picking, setPicking] = useState<IdentityResult | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const refreshIdentity = (): void => {
    setIdentityLoading(true)
    void window.deviceAPI
      .getIdentityMap()
      .then((results) => setIdentity(results))
      .finally(() => setIdentityLoading(false))
  }

  useEffect(() => {
    refreshIdentity()
    const unsubscribe = window.deviceAPI.onHidChanged(() => refreshIdentity())
    return unsubscribe
  }, [])

  const entries = devices.filter((device) => {
    const meta = STATUS_META[device.supportStatus]
    const matchFilter = matchesFilter(device.supportStatus, filter)
    const matchKeyword = keyword.trim() === '' || (device.brand + device.model).toLowerCase().includes(keyword.trim().toLowerCase())
    return Boolean(meta) && matchFilter && matchKeyword
  })

  const selectCandidate = (deviceKey: string, modelId: string): void => {
    void window.deviceAPI
      .selectIdentity(deviceKey, modelId)
      .then(() => {
        setPicking(null)
        setNotice('已记录型号选择（本地 JSON）；在取得协议证据前仍保持只读')
        refreshIdentity()
      })
      .catch((error: unknown) => setNotice(`选择失败：${error instanceof Error ? error.message : String(error)}`))
  }

  return (
    <PageShell
      title="设备库"
      description="两套来源：Main Mock 服务（能力演示）与真实 HID 只读发现（身份候选）。状态来自证据等级，不来自 VID/PID 猜测。"
      actions={<Badge tone="outline">S5 身份注册</Badge>}
    >
      {notice && <div className="mb-4 rounded-[14px] border border-accent/25 bg-accent-soft px-4 py-2.5 text-caption text-accent-ink">{notice}</div>}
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
            title={`Mock 设备 · ${entries.length}`}
            description={loading ? '正在读取…' : 'Mock 服务登记的虚构设备；仅演示能力读写与回读'}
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
                        ? 'Mock 写入回读验证通过；真实型号需 S6 证据'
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

          <SectionCard
            title={`真实 HID 设备 · ${identity.length}`}
            description={identityLoading ? '正在解析身份…' : '只读枚举结果与型号规则解析；多候选必须由你选择'}
            action={<Badge tone="neutral">readOnly</Badge>}
            bodyClassName="px-0 py-0"
          >
            <ul className="divide-y divide-line/70">
              {identity.map((item) => {
                const meta = IDENTITY_META[item.status]
                return (
                  <li key={item.deviceKey} className="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1.5 px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] text-ink-3">{item.deviceKey}</p>
                      <p className="mt-1 text-body font-medium text-ink">
                        {item.modelId ? item.candidates.find((candidate) => candidate.modelId === item.modelId)?.displayName ?? item.modelId : '未识别设备'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-3">{item.note}</p>
                      {item.candidates.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {item.candidates.map((candidate) => (
                            <Badge key={candidate.modelId} tone="neutral">
                              {candidate.displayName} · {candidate.confidence}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {!item.writeAllowed && item.status !== 'unknown' && (
                        <Badge tone="outline">写入门禁</Badge>
                      )}
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      {item.status === 'ambiguous' && (
                        <Button size="sm" variant="secondary" onClick={() => setPicking(item)}>选择型号</Button>
                      )}
                      {item.status === 'identified' && (
                        <Button size="sm" variant="ghost" onClick={() => setPicking(item)}>确认型号</Button>
                      )}
                    </div>
                  </li>
                )
              })}
              {identity.length === 0 && !identityLoading && (
                <li className="px-5 py-10 text-center text-caption text-ink-3">未发现 HID 设备</li>
              )}
            </ul>
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <div className="flex items-start gap-2 rounded-[14px] border border-warning/25 bg-warning-soft px-3.5 py-3 text-caption text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <p>同一 VID 可能被多个品牌共用。本机实测 <span className="font-mono">0x373b</span> 同时出现在鼠标接收器与键盘上；规则一律联合 PID 与产品名，有歧义必须由你选择。</p>
          </div>
          <SectionCard title="状态含义" description="身份与支持状态分离">
            <ul className="space-y-2.5 text-caption">
              {[
                ['已确认', '你从候选中选定型号；仍只读，需协议证据才可写入'],
                ['已识别', '单一候选命中的置信度结果，不等于协议支持'],
                ['需选择', '多个候选命中，禁止自动选第一条'],
                ['未识别', '无规则命中，只读且不做探测性命令'],
              ].map(([label, detail]) => (
                <li key={label}>
                  <p className="font-medium text-ink">{label}</p>
                  <p className="text-[11px] text-ink-3">{detail}</p>
                </li>
              ))}
            </ul>
          </SectionCard>
          <SectionCard title="证据要求" description="进入读写的前置条件">
            <div className="flex items-start gap-2 text-caption text-ink-2">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              <p>必须附协议来源、抓包位置、测试向量与原厂 UI 对照；缺少证据则保持只读与「未验证」。</p>
            </div>
            <div className="mt-3 flex items-start gap-2 text-caption text-ink-2">
              <ShieldQuestion className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              <p>VID/PID 只作候选筛选；产品名仅为设备自报描述，不能当作握手验证。</p>
            </div>
          </SectionCard>
        </div>
      </div>

      <Dialog open={picking !== null} onOpenChange={(open) => !open && setPicking(null)}>
        <DialogContent>
          <DialogTitle>选择设备型号</DialogTitle>
          <DialogDescription>
            为 <span className="font-mono">{picking?.deviceKey}</span> 选择候选型号。选择仅记录身份，不会打开接口或写入设备。
          </DialogDescription>
          <div className="mt-4 space-y-2">
            {picking?.candidates.map((candidate) => (
              <div key={candidate.modelId} className="flex items-start justify-between gap-3 rounded-[12px] border border-line/80 bg-surface-2/50 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-caption font-medium text-ink">{candidate.displayName}</p>
                  <p className="mt-0.5 text-[11px] text-ink-3">{candidate.brand} · {candidate.kind} · 置信度 {candidate.confidence}</p>
                  <ul className="mt-1 space-y-0.5">
                    {candidate.evidence.map((line) => (
                      <li key={line} className="text-[10px] text-ink-3">· {line}</li>
                    ))}
                  </ul>
                  {candidate.note && <p className="mt-1 text-[10px] text-warning">{candidate.note}</p>}
                </div>
                <Button size="sm" variant="primary" onClick={() => selectCandidate(picking.deviceKey, candidate.modelId)}>
                  <UserCheck className="size-3.5" />
                  选择
                </Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  )
}
