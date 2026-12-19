import { useMemo, useState } from 'react'
import { ExternalLink, Globe, Search, UserCheck } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { useHubStore } from '../state/hub-store'
import { EMBED_STATE_LABEL, hubDisplayName, toRealDeviceViews } from '../lib/hub-view'
import { customNameFor, displayNameFor } from '../lib/device-catalog'
import type { IdentityResult } from '@shared/contracts'
import type { RouteId } from '../app/routes'

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'matched', label: '已匹配' },
  { id: 'unconfirmed', label: '未确认' },
  { id: 'unmatched', label: '未匹配' },
] as const

export function LibraryPage({ onNavigate }: { onNavigate: (route: RouteId) => void }): React.JSX.Element {
  const {
    hubs,
    identities,
    discoveryDevices,
    catalog,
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
  // 设备库展示全部真实 HID 设备（含未识别/未登记/其他类别），不再以 kind 过滤隐藏设备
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
    const haystack = `${view.brand} ${view.displayName} ${customNameFor(catalog, view.modelId) ?? ''} ${view.productName ?? ''} ${view.modelId ?? ''}`.toLowerCase()
    return haystack.includes(normalizedKeyword)
  })

  const selectCandidate = (deviceKey: string, modelId: string): void => {
    void window.deviceAPI
      .selectIdentity(deviceKey, modelId)
      .then(() => {
        setPicking(null)
        setNotice('已记录型号选择')
        void refreshIdentity()
      })
      .catch((error: unknown) => setNotice(`选择失败：${error instanceof Error ? error.message : String(error)}`))
  }

  const pickingView = picking ? views.find((view) => view.deviceKey === picking.deviceKey) : undefined
  const pickingName = pickingView
    ? displayNameFor(catalog, pickingView.modelId, pickingView.displayName)
    : '该设备'

  return (
    <PageShell
      title="设备库"
      actions={<Badge tone="outline">{hubs.length} 个原厂 Hub</Badge>}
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
                placeholder="搜索品牌或型号"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
            </div>
          </div>

          <SectionCard title={`设备 · ${filtered.length}`} bodyClassName="px-0 py-0">
            <ul className="divide-y divide-line/70">
              {filtered.map((view) => {
                const match = view.match
                return (
                  <li key={view.deviceKey} className="px-5 py-4">
                    <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2">
                      <div className="flex size-[36px] items-center justify-center rounded-[11px] border border-line bg-surface-2 text-caption font-semibold text-ink-2">
                        {view.brand.slice(0, 1)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-body font-medium text-ink">{displayNameFor(catalog, view.modelId, view.displayName)}</p>
                          <Badge tone={view.identityTone}>{view.identityLabel}</Badge>
                          {match && <Badge tone={view.supportTone}>{view.supportLabel}</Badge>}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-ink-3">
                          {view.brand}{match ? ` · ${hubDisplayName(match.hub)}` : ''}
                        </p>
                      </div>
                      <div className="flex max-w-[230px] shrink-0 flex-col items-end gap-1.5">
                        {match &&
                          (match.hub.embed.state === 'verified' ? (
                            <Button
                              size="sm"
                              variant="soft"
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
                              浏览器打开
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
          <SectionCard title="原厂 Hub" action={<Badge tone="outline">{hubs.length}</Badge>}>
            <div className="space-y-2.5">
              {hubs.map((hub) => (
                <div key={hub.id} className="rounded-[12px] border border-line/70 bg-surface-2/40 px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 truncate text-caption font-medium text-ink">{hubDisplayName(hub)}</p>
                    <Badge tone={EMBED_STATE_LABEL[hub.embed.state].tone} className="shrink-0">
                      {EMBED_STATE_LABEL[hub.embed.state].label}
                    </Badge>
                  </div>
                  <p className="mt-1.5 truncate font-mono text-[10px] text-ink-3">{hub.origin}</p>
                  <div className="mt-2 flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyHubId === hub.id}
                      onClick={() => void (hub.embed.state === 'verified' ? openHub(hub.id) : openHubExternal(hub.id))}
                    >
                      <ExternalLink className="size-3.5" />
                      打开
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onNavigate('hub')}>
                      详情
                    </Button>
                  </div>
                </div>
              ))}
              {hubs.length === 0 && <p className="text-caption text-ink-3">暂无原厂 Hub</p>}
            </div>
          </SectionCard>
        </div>
      </div>

      <Dialog open={picking !== null} onOpenChange={(open) => !open && setPicking(null)}>
        <DialogContent>
          <DialogTitle>选择型号</DialogTitle>
          <DialogDescription>为 {pickingName} 选择型号</DialogDescription>
          <div className="mt-4 space-y-2">
            {picking?.candidates.map((candidate) => (
              <div key={candidate.modelId} className="flex items-center justify-between gap-3 rounded-[12px] border border-line/80 bg-surface-2/50 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-caption font-medium text-ink">{candidate.displayName}</p>
                  <p className="mt-0.5 text-[11px] text-ink-3">{candidate.brand}</p>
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
