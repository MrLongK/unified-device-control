import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink, Globe, Search, UserCheck } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { useHubStore } from '../state/hub-store'
import { EMBED_STATE_LABEL, hubDisplayName, toRealDeviceViews, type RealDeviceView } from '../lib/hub-view'
import { customNameFor, displayNameFor } from '../lib/device-catalog'
import { useI18n, translateMessage, type MessageKey } from '../i18n'
import type { IdentityResult } from '@shared/contracts'
import type { RouteId } from '../app/routes'

const FILTERS: { id: string; labelKey: MessageKey }[] = [
  { id: 'all', labelKey: 'library.filter.all' },
  { id: 'matched', labelKey: 'library.filter.matched' },
  { id: 'unconfirmed', labelKey: 'library.filter.unconfirmed' },
  { id: 'unmatched', labelKey: 'library.filter.unmatched' },
]

/** 是否为键鼠类设备：已识别键鼠，或名称明显为键鼠的未登记/未识别设备。 */
export function isKeyboardOrMouseView(view: RealDeviceView): boolean {
  if (view.kind === 'mouse' || view.kind === 'keyboard') return true
  const text = `${view.displayName} ${view.productName ?? ''}`.toLowerCase()
  return /keyboard|mouse|键盘|鼠标/.test(text)
}

/** 分区：键鼠型号在前（已匹配优先）；其余 HID 收进后置「其他 HID」区。 */
export function partitionLibraryViews(views: RealDeviceView[]): {
  primary: RealDeviceView[]
  others: RealDeviceView[]
} {
  const primary = views.filter(isKeyboardOrMouseView)
  const others = views.filter((view) => !isKeyboardOrMouseView(view))
  // 已匹配优先；其余保持原顺序（稳定排序）
  primary.sort((a, b) => Number(Boolean(b.match)) - Number(Boolean(a.match)))
  return { primary, others }
}

export function LibraryPage({ onNavigate }: { onNavigate: (route: RouteId) => void }): React.JSX.Element {
  const { t } = useI18n()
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
  const [showOthers, setShowOthers] = useState(false)
  const [picking, setPicking] = useState<IdentityResult | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // 设备库展示全部真实 HID 设备（含未识别/未登记/其他类别），不按 kind 过滤隐藏设备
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
  const { primary, others } = useMemo(() => partitionLibraryViews(filtered), [filtered])
  const otherUnknownCount = others.filter((view) => view.identity.status === 'unknown').length
  // 「其他 HID」默认折叠；搜索或筛选时自动展开，保证结果可见
  const othersExpanded = showOthers || normalizedKeyword !== '' || filter !== 'all'

  const selectCandidate = (deviceKey: string, modelId: string): void => {
    void window.deviceAPI
      .selectIdentity(deviceKey, modelId)
      .then(() => {
        setPicking(null)
        setNotice(t('library.selectedNotice'))
        void refreshIdentity()
      })
      .catch((error: unknown) => {
        setNotice(t('library.selectFailed', { error: translateMessage(t, error instanceof Error ? error.message : String(error)) }))
      })
  }

  const pickingView = picking ? views.find((view) => view.deviceKey === picking.deviceKey) : undefined
  const pickingName = pickingView
    ? displayNameFor(catalog, pickingView.modelId, pickingView.displayName)
    : t('library.thisDevice')

  const viewName = (view: RealDeviceView): string => {
    if (view.displayNameKey) return t(view.displayNameKey, view.displayNameKeyVars)
    return displayNameFor(catalog, view.modelId, view.displayName) || t('status.unidentifiedDevice')
  }
  const viewBrand = (view: RealDeviceView): string => (view.brandKey ? t(view.brandKey) : view.brand)

  const renderRow = (view: RealDeviceView): React.JSX.Element => {
    const match = view.match
    return (
      <li key={view.deviceKey} className="px-5 py-4">
        <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2">
          <div className="flex size-[36px] items-center justify-center rounded-[11px] border border-line bg-surface-2 text-caption font-semibold text-ink-2">
            {(viewBrand(view).slice(0, 1) || '?').toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-body font-medium text-ink">{viewName(view)}</p>
              <Badge tone={view.identityTone}>{t(view.identityLabelKey)}</Badge>
              {match && <Badge tone={view.supportTone}>{t(view.supportLabelKey)}</Badge>}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-ink-3">
              {[viewBrand(view), match ? hubDisplayName(match.hub) : ''].filter(Boolean).join(' · ')}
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
                  {t('library.openHub', { name: match.hub.name })}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busyHubId === match.hub.id}
                  onClick={() => void openHubExternal(match.hub.id)}
                >
                  <Globe className="size-3.5" />
                  {t('library.browserOpen')}
                </Button>
              ))}
            {view.identity.status === 'ambiguous' && (
              <Button size="sm" variant="secondary" onClick={() => setPicking(view.identity)}>
                {t('library.selectModel')}
              </Button>
            )}
            {view.identity.status === 'identified' && (
              <Button size="sm" variant="ghost" onClick={() => setPicking(view.identity)}>
                {t('library.confirmModel')}
              </Button>
            )}
          </div>
        </div>
      </li>
    )
  }

  return (
    <PageShell
      title={t('library.title')}
      actions={<Badge tone="outline">{t('library.hubCount', { count: hubs.length })}</Badge>}
    >
      {notice && <div className="mb-4 rounded-[14px] border border-accent/25 bg-accent-soft px-4 py-2.5 text-caption text-accent-ink">{notice}</div>}
      {error && <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">{t('library.readFailed', { error: translateMessage(t, error) })}</div>}
      {actionError && <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">{t('library.actionFailed', { error: translateMessage(t, actionError) })}</div>}

      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-9">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={filter} onValueChange={setFilter}>
              <Segmented>
                {FILTERS.map((item) => (
                  <SegmentedItem key={item.id} value={item.id}>{t(item.labelKey)}</SegmentedItem>
                ))}
              </Segmented>
            </Tabs>
            <div className="relative ml-auto w-[260px]">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <Input
                className="pl-8"
                placeholder={t('library.searchPlaceholder')}
                aria-label={t('library.searchPlaceholder')}
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
            </div>
          </div>

          <SectionCard title={t('library.sectionTitle', { count: filtered.length })} bodyClassName="px-0 py-0">
            <ul className="divide-y divide-line/70" data-testid="library-primary-list">
              {primary.map((view) => renderRow(view))}
              {primary.length === 0 && (
                <li className="px-5 py-10 text-center text-caption text-ink-3">
                  {filtered.length === 0 ? t('library.noMatch') : t('library.noPrimary')}
                </li>
              )}
            </ul>
          </SectionCard>

          {others.length > 0 && (
            <section
              className="rounded-card border border-line/70 bg-surface/60 shadow-card"
              data-testid="other-hid-section"
              data-others-count={others.length}
            >
              <button
                type="button"
                aria-expanded={othersExpanded}
                aria-label={t('library.otherHidToggle')}
                onClick={() => setShowOthers((current) => !current)}
                className="flex w-full items-center gap-2 px-4 py-3 text-left"
              >
                {othersExpanded ? (
                  <ChevronDown className="size-4 shrink-0 text-ink-3" aria-hidden />
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                )}
                <span className="text-caption font-medium text-ink">{t('library.otherHidTitle', { count: others.length })}</span>
                {!othersExpanded && otherUnknownCount > 0 && (
                  <Badge tone="outline">{t('library.otherHidUnknown', { count: otherUnknownCount })}</Badge>
                )}
              </button>
              {othersExpanded && (
                <ul className="divide-y divide-line/70 border-t border-line/70" data-testid="library-other-list">
                  {others.map((view) => renderRow(view))}
                </ul>
              )}
            </section>
          )}
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <SectionCard title={t('library.hubSection')} action={<Badge tone="outline">{hubs.length}</Badge>}>
            <div className="space-y-2.5">
              {hubs.map((hub) => {
                const embedMeta = EMBED_STATE_LABEL[hub.embed.state]
                return (
                  <div key={hub.id} className="rounded-[12px] border border-line/70 bg-surface-2/40 px-3 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-caption font-medium text-ink">{hubDisplayName(hub)}</p>
                      <Badge tone={embedMeta.tone} className="shrink-0">
                        {t(embedMeta.labelKey)}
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
                        {t('common.open')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => onNavigate('hub')}>
                        {t('common.details')}
                      </Button>
                    </div>
                  </div>
                )
              })}
              {hubs.length === 0 && <p className="text-caption text-ink-3">{t('library.noHubs')}</p>}
            </div>
          </SectionCard>
        </div>
      </div>

      <Dialog open={picking !== null} onOpenChange={(open) => !open && setPicking(null)}>
        <DialogContent>
          <DialogTitle>{t('library.selectModelTitle')}</DialogTitle>
          <DialogDescription>{t('library.selectModelDesc', { name: pickingName })}</DialogDescription>
          <div className="mt-4 space-y-2">
            {picking?.candidates.map((candidate) => (
              <div key={candidate.modelId} className="flex items-center justify-between gap-3 rounded-[12px] border border-line/80 bg-surface-2/50 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-caption font-medium text-ink">{candidate.displayName}</p>
                  <p className="mt-0.5 text-[11px] text-ink-3">{candidate.brand}</p>
                </div>
                <Button size="sm" variant="primary" onClick={() => selectCandidate(picking.deviceKey, candidate.modelId)}>
                  <UserCheck className="size-3.5" />
                  {t('library.select')}
                </Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  )
}
