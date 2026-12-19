import { useMemo, useState } from 'react'
import { AlertTriangle, ExternalLink, Globe, Search, ShieldAlert, ShieldQuestion, UserCheck } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { useHubStore } from '../state/hub-store'
import { EMBED_STATE_LABEL, hubDisplayName, toRealDeviceViews } from '../lib/hub-view'
import type { IdentityResult } from '@shared/contracts'
import type { RouteId } from '../app/routes'

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'matched', label: '已匹配 Hub' },
  { id: 'unconfirmed', label: '支持未确认' },
  { id: 'unmatched', label: '未匹配' },
] as const

export function LibraryPage({ onNavigate }: { onNavigate: (route: RouteId) => void }): React.JSX.Element {
  const {
    hubs,
    identities,
    discoveryDevices,
    loading,
    error,
    actionError,
    busyHubId,
    refreshIdentity,
    openHub,
    openHubExternal,
  } = useHubStore()
  const [filter, setFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [picking, setPicking] = useState<IdentityResult | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const views = useMemo(
    () => toRealDeviceViews(hubs, identities, discoveryDevices),
    [hubs, identities, discoveryDevices],
  )
  const normalizedKeyword = keyword.trim().toLowerCase()

  const filtered = views.filter((view) => {
    if (filter === 'matched' && !view.match) return false
    if (filter === 'unconfirmed' && view.match?.support.level !== 'unconfirmed') return false
    if (filter === 'unmatched' && view.match) return false
    if (normalizedKeyword === '') return true
    const haystack = `${view.brand} ${view.displayName} ${view.productName ?? ''} ${view.modelId ?? ''} ${view.vendorHex}:${view.productHex} ${view.deviceKey}`.toLowerCase()
    return haystack.includes(normalizedKeyword)
  })

  const selectCandidate = (deviceKey: string, modelId: string): void => {
    void window.deviceAPI
      .selectIdentity(deviceKey, modelId)
      .then(() => {
        setPicking(null)
        setNotice('已记录型号选择（本地 JSON）；参数控制仍交还原厂 Hub，写入保持禁用')
        void refreshIdentity()
      })
      .catch((error: unknown) => setNotice(`选择失败：${error instanceof Error ? error.message : String(error)}`))
  }

  const verifiedHubCount = hubs.filter((hub) => hub.embed.state === 'verified').length

  return (
    <PageShell
      title="设备库"
      description="真实 HID 设备来自 Main 进程只读枚举；型号经 S5 规则解析后按原厂 Hub 注册表匹配兼容性。支持等级由证据决定，不来自 VID/PID 猜测。"
      actions={
        <>
          <Badge tone="outline">真实 HID · readOnly</Badge>
          <Badge tone={verifiedHubCount > 0 ? 'success' : 'neutral'}>
            {verifiedHubCount}/{hubs.length} 原厂 Hub 已核验
          </Badge>
        </>
      }
    >
      {notice && <div className="mb-4 rounded-[14px] border border-accent/25 bg-accent-soft px-4 py-2.5 text-caption text-accent-ink">{notice}</div>}
      {error && <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">读取失败：{error}</div>}
      {actionError && <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">操作失败：{actionError}</div>}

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
            <div className="relative ml-auto w-[260px]">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <Input
                className="pl-8"
                placeholder="搜索品牌、型号或 VID:PID"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
            </div>
          </div>

          <SectionCard
            title={`真实 HID 设备 · ${filtered.length}`}
            description={
              loading && views.length === 0
                ? '正在读取只读枚举与身份规则…'
                : `共 ${views.length} 台；身份来自 Main 进程规则解析，Hub 匹配来自注册表证据`
            }
            action={<Badge tone="neutral">writeAllowed=false</Badge>}
            bodyClassName="px-0 py-0"
          >
            <ul className="divide-y divide-line/70">
              {filtered.map((view) => {
                const match = view.match
                return (
                  <li key={view.deviceKey} className="px-5 py-4">
                    <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2">
                      <div className="flex size-[36px] items-center justify-center rounded-[11px] border border-line bg-surface-2 text-caption font-semibold text-ink-2">
                        {view.brand.slice(0, 1)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-body font-medium text-ink">{view.displayName}</p>
                          <Badge tone={view.identityTone}>{view.identityLabel}</Badge>
                          <Badge tone={view.supportTone}>{view.supportLabel}</Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] text-ink-3">
                          {view.brand} · <span className="font-mono">{view.vendorHex}:{view.productHex}</span> · <span className="font-mono">{view.deviceKey}</span>
                        </p>
                        <p className="mt-1.5 text-caption text-ink-2">{view.compatibility}</p>
                        <p className="mt-0.5 text-[11px] leading-[16px] text-ink-3">{view.supportNote}</p>
                        <p className="mt-0.5 text-[11px] leading-[16px] text-ink-3">{view.identityNote}</p>
                        {view.candidate?.note && <p className="mt-0.5 text-[11px] leading-[16px] text-warning">{view.candidate.note}</p>}
                        {view.evidence.length > 0 && (
                          <details className="mt-1.5 text-[11px] text-ink-3">
                            <summary className="cursor-pointer select-none text-ink-2">证据（{view.evidence.length}）</summary>
                            <ul className="mt-1 space-y-0.5">
                              {view.evidence.map((line) => (
                                <li key={line}>· {line}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                        <p className="mt-1 text-[11px] text-ink-3">{view.readOnlyNote}</p>
                      </div>
                      <div className="flex max-w-[230px] shrink-0 flex-col items-end gap-1.5">
                        {match &&
                          (match.hub.embed.state === 'verified' ? (
                            <Button
                              size="sm"
                              variant={match.support.level === 'webhid-filter-present' ? 'soft' : 'secondary'}
                              disabled={busyHubId === match.hub.id}
                              onClick={() => void openHub(match.hub.id)}
                            >
                              <ExternalLink className="size-3.5" />
                              打开 {match.hub.name}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busyHubId === match.hub.id}
                              onClick={() => void openHubExternal(match.hub.id)}
                            >
                              <Globe className="size-3.5" />
                              系统浏览器打开
                            </Button>
                          ))}
                        {view.identity.status === 'ambiguous' && (
                          <Button size="sm" variant="secondary" onClick={() => setPicking(view.identity)}>
                            选择型号
                          </Button>
                        )}
                        {view.identity.status === 'identified' && (
                          <Button size="sm" variant="ghost" onClick={() => setPicking(view.identity)}>
                            确认型号
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                )
              })}
              {filtered.length === 0 && (
                <li className="px-5 py-10 text-center text-caption text-ink-3">没有匹配的设备</li>
              )}
            </ul>
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <div className="flex items-start gap-2 rounded-[14px] border border-warning/25 bg-warning-soft px-3.5 py-3 text-caption text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <p>
              同一 VID 可能被多个品牌共用。本机实测 <span className="font-mono">0x373b</span> 同时出现在鼠标接收器、RS7 键盘与 Horizon 上；规则联合 PID 与产品名，有歧义必须由你选择。
            </p>
          </div>

          <SectionCard
            title="原厂 Hub 注册表"
            description="已登记来源与内嵌状态"
            action={<Badge tone={verifiedHubCount > 0 ? 'success' : 'outline'}>{hubs.length}</Badge>}
          >
            <div className="space-y-2.5">
              {hubs.map((hub) => (
                <div key={hub.id} className="rounded-[12px] border border-line/70 bg-surface-2/40 px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-caption font-medium text-ink">{hubDisplayName(hub)}</p>
                      <p className="truncate font-mono text-[10px] text-ink-3">{hub.origin}</p>
                    </div>
                    <Badge tone={EMBED_STATE_LABEL[hub.embed.state].tone} className="shrink-0">
                      {EMBED_STATE_LABEL[hub.embed.state].label}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-[11px] text-ink-3">
                    v{hub.clientVersionObserved} · WebHID {hub.webhid.supported ? '运行时可用' : '未确认'} · 核验证据 {hub.verification.evidence.length} 条
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyHubId === hub.id}
                      onClick={() => void (hub.embed.state === 'verified' ? openHub(hub.id) : openHubExternal(hub.id))}
                    >
                      <ExternalLink className="size-3.5" />
                      打开 Hub
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onNavigate('hub')}>
                      核验详情
                    </Button>
                  </div>
                </div>
              ))}
              {hubs.length === 0 && <p className="text-caption text-ink-3">注册表为空</p>}
            </div>
          </SectionCard>

          <SectionCard title="兼容性图例" description="身份状态与支持等级分离">
            <ul className="space-y-2.5 text-caption">
              {[
                {
                  badge: '官方过滤器已登记',
                  tone: 'accent' as const,
                  text: '官方前端存在 WebHID 过滤器且运行时枚举到设备；真实控制链路尚未验收。',
                },
                {
                  badge: '支持未确认',
                  tone: 'warning' as const,
                  text: '登记不完整或页面未展示对应型号；不得宣称支持。',
                },
                {
                  badge: '未匹配 Hub',
                  tone: 'outline' as const,
                  text: '待选择或未识别设备：无型号候选或未登记 Hub 条目，保持只读。',
                },
              ].map((item) => (
                <li key={item.badge}>
                  <Badge tone={item.tone}>{item.badge}</Badge>
                  <p className="mt-1 text-[11px] leading-[16px] text-ink-3">{item.text}</p>
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard title="证据要求" description="写入仍禁用">
            <div className="flex items-start gap-2 text-caption text-ink-2">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              <p>型号支持必须有官方来源与运行证据；缺证据保持只读与「未确认」。</p>
            </div>
            <div className="mt-3 flex items-start gap-2 text-caption text-ink-2">
              <ShieldQuestion className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              <p>VID/PID 与产品名只作候选筛选；参数控制与写入交还原厂官方 Hub。</p>
            </div>
          </SectionCard>
        </div>
      </div>

      <Dialog open={picking !== null} onOpenChange={(open) => !open && setPicking(null)}>
        <DialogContent>
          <DialogTitle>选择设备型号</DialogTitle>
          <DialogDescription>
            为 <span className="font-mono">{picking?.deviceKey}</span> 选择候选型号。选择仅记录身份（本地 JSON），不会打开接口或写入设备。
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
