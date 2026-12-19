import { useMemo } from 'react'
import { ArrowRight, Boxes, CheckCircle2, ExternalLink, Globe, Radio, ShieldCheck, Zap } from 'lucide-react'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { StatTile } from '../components/app/stat-tile'
import { DeviceGlyph } from '../components/app/device-glyph'
import { useHubStore } from '../state/hub-store'
import {
  EMBED_STATE_LABEL,
  HUB_PHASE_META,
  LOCAL_SERVICE_STATUS_LABEL,
  hubDisplayName,
  SUPPORT_LEVEL_LABEL,
  toRealDeviceViews,
} from '../lib/hub-view'
import type { RouteId } from '../app/routes'

const BOUNDARIES = [
  ['统一入口：只读发现、型号匹配与官方 Hub 入口；参数控制归原厂 Hub', ShieldCheck],
  ['未验证型号不宣称支持、不进入写入路径（writeAllowed=false）', CheckCircle2],
  ['独立内存 Session + 独立 WebContentsView，无 preload / 私有 IPC', Zap],
  ['WebHID 仅按来源 + VID 白名单逐项放行；未核验或失败回退系统浏览器', Radio],
] as const

export function DashboardPage({ onNavigate }: { onNavigate: (route: RouteId) => void }): React.JSX.Element {
  const {
    hubs,
    hubState,
    identities,
    discoveryDevices,
    loading,
    error,
    actionError,
    busyHubId,
    openHub,
    openHubExternal,
    closeHub,
  } = useHubStore()
  const views = useMemo(
    () => toRealDeviceViews(hubs, identities, discoveryDevices),
    [hubs, identities, discoveryDevices],
  )
  const verifiedHubs = hubs.filter((hub) => hub.embed.state === 'verified')
  const primaryHub = verifiedHubs[0] ?? hubs[0] ?? null
  const identifiedCount = views.filter((view) => view.identity.status === 'identified' || view.identity.status === 'confirmed').length
  const matchedCount = views.filter((view) => view.match !== null).length
  const unconfirmedModels = hubs.flatMap((hub) =>
    hub.models.filter((model) => model.level === 'unconfirmed').map((model) => ({ hub, model })),
  )
  const pendingServices = hubs.flatMap((hub) =>
    hub.localServices.filter((service) => service.status === 'unconfirmed').map((service) => ({ hub, service })),
  )
  const phaseMeta = hubState ? HUB_PHASE_META[hubState.phase] : HUB_PHASE_META.idle
  const primaryIsVerified = primaryHub?.embed.state === 'verified'
  const activeHubId = hubState?.hubId ?? null

  const openPrimary = (): void => {
    if (!primaryHub) return
    const id = primaryHub.id
    void (primaryIsVerified ? openHub(id) : openHubExternal(id))
  }

  const closeActiveHub = (): void => {
    if (!activeHubId) return
    void closeHub(activeHubId)
  }

  return (
    <PageShell
      title="设备首页"
      description="路线 A：KM Hub 负责真实 HID 发现、型号匹配与官方 Hub 入口；DPI、回报率、按键、灯光与磁轴等参数交还原厂官方 Hub。"
      actions={
        <>
          <Badge tone={verifiedHubs.length > 0 ? 'success' : 'warning'}>
            {verifiedHubs.length}/{hubs.length} 官方 Hub 已核验
          </Badge>
          <Button size="sm" variant="secondary" onClick={() => onNavigate('library')}>
            进入设备库
          </Button>
          {primaryHub && (
            <Button size="sm" variant="primary" disabled={busyHubId === primaryHub.id} onClick={openPrimary}>
              <ExternalLink className="size-3.5" />
              {primaryIsVerified ? `打开 ${primaryHub.name}` : `外部打开 ${primaryHub.name}`}
            </Button>
          )}
        </>
      }
    >
      {error && <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">读取失败：{error}</div>}
      {actionError && <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">操作失败：{actionError}</div>}

      <div className="mb-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatTile label="真实 HID 设备" value={views.length} hint="Main 只读枚举" tone="accent" />
        <StatTile label="已识别 / 已确认" value={identifiedCount} hint={`共 ${views.length} 台`} />
        <StatTile label="已匹配原厂 Hub" value={matchedCount} hint="按型号与注册表匹配" />
        <StatTile label="官方 Hub 已核验" value={verifiedHubs.length} hint={`共登记 ${hubs.length} 个`} tone={verifiedHubs.length > 0 ? 'success' : 'warning'} />
      </div>

      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard
            title="真实 HID 设备"
            description="来自 Main 进程只读枚举与 S5 型号规则解析；不打开接口、不发送写入"
            action={<Badge tone="outline">{views.length} 台 · readOnly</Badge>}
          >
            {loading && views.length === 0 ? (
              <p className="text-caption text-ink-3">正在通过 IPC 进行只读枚举与身份解析…</p>
            ) : views.length === 0 ? (
              <p className="text-caption text-ink-3">未发现真实 HID 设备</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {views.map((view) => {
                  const match = view.match
                  return (
                    <article key={view.deviceKey} className="flex flex-col rounded-[16px] border border-line/80 bg-surface p-4">
                      <div className="flex items-start gap-3">
                        {view.kind === 'mouse' || view.kind === 'keyboard' ? (
                          <DeviceGlyph kind={view.kind} />
                        ) : (
                          <div className="flex size-[42px] shrink-0 items-center justify-center rounded-[13px] border border-line bg-gradient-to-br from-surface-2 to-surface-3 text-ink-2">
                            <Boxes className="size-[20px]" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-body font-semibold text-ink">{view.brand}</p>
                            <Badge tone={view.identityTone}>{view.identityLabel}</Badge>
                          </div>
                          <p className="mt-0.5 truncate text-caption text-ink-2">{view.displayName}</p>
                          <p className="mt-1 font-mono text-[11px] text-ink-3">
                            {view.vendorHex}:{view.productHex} · {view.productSlug}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex-1 rounded-[12px] border border-line/70 bg-surface-2/50 px-3 py-2.5 text-[11px] leading-[17px] text-ink-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-ink">Hub 匹配</span>
                          <Badge tone={view.supportTone}>{view.supportLabel}</Badge>
                          {match && <Badge tone="outline">{match.hub.brand} {match.hub.name}</Badge>}
                        </div>
                        <p className="mt-1.5">{view.compatibility}</p>
                        <p className="mt-1 text-ink-3">{view.supportNote}</p>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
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
                              系统浏览器打开 {match.hub.name}
                            </Button>
                          ))}
                        <Button size="sm" variant="ghost" onClick={() => onNavigate('library')}>
                          查看兼容性
                          <ArrowRight className="size-3.5" />
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="原厂 Hub 注册表"
            description="已登记官方来源、核验状态与型号支持等级"
            action={
              <Button size="sm" variant="ghost" onClick={() => onNavigate('hub')}>
                查看注册表
                <ArrowRight className="size-3.5" />
              </Button>
            }
          >
            <div className="space-y-3">
              {hubs.map((hub) => {
                const active = hubState?.hubId === hub.id
                const activePhase = active && hubState ? HUB_PHASE_META[hubState.phase] : null
                return (
                  <div key={hub.id} className="rounded-[16px] border border-line/80 bg-surface p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-body font-semibold text-ink">{hubDisplayName(hub)}</h3>
                          <Badge tone={EMBED_STATE_LABEL[hub.embed.state].tone}>{EMBED_STATE_LABEL[hub.embed.state].label}</Badge>
                          <Badge tone="outline">v{hub.clientVersionObserved}</Badge>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-ink-3">{hub.origin}</p>
                        <p className="mt-1.5 text-caption text-ink-2">
                          WebHID：{hub.webhid.supported ? '运行时可用' : '未确认'} · 型号 {hub.models.length} 条 · 核验证据 {hub.verification.evidence.length} 条
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busyHubId === hub.id}
                          onClick={() => void (hub.embed.state === 'verified' ? openHub(hub.id) : openHubExternal(hub.id))}
                        >
                          <ExternalLink className="size-3.5" />
                          打开原厂 Hub
                        </Button>
                        <Button size="sm" variant="secondary" disabled={busyHubId === hub.id} onClick={() => void openHubExternal(hub.id)}>
                          <Globe className="size-3.5" />
                          系统浏览器打开
                        </Button>
                      </div>
                    </div>

                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {hub.models.map((model) => (
                        <div
                          key={model.modelId}
                          className="flex items-start justify-between gap-2 rounded-[12px] border border-line/70 bg-surface-2/50 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-caption font-medium text-ink">{model.displayName}</p>
                            <p className="mt-0.5 font-mono text-[10px] text-ink-3">{model.modelId}</p>
                          </div>
                          <Badge tone={SUPPORT_LEVEL_LABEL[model.level].tone} className="shrink-0">
                            {SUPPORT_LEVEL_LABEL[model.level].label}
                          </Badge>
                        </div>
                      ))}
                    </div>

                    {active && hubState && activePhase && (
                      <div className="mt-3 flex items-start gap-2.5 rounded-[12px] border border-line/70 bg-surface-2/50 px-3 py-2.5 text-[11px] text-ink-2">
                        <StatusDot tone={activePhase.tone} pulse={hubState.phase === 'loading'} />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-ink">
                            {activePhase.label} · {hubState.message}
                          </p>
                          <p className="mt-0.5 text-ink-3">
                            {hubState.at}
                            {hubState.fallbackOpened ? ' · 已用系统浏览器打开' : ''}
                          </p>
                        </div>
                        {(hubState.phase === 'ready' || hubState.phase === 'loading') && (
                          <Button size="sm" variant="ghost" onClick={() => void closeHub(hub.id)}>
                            关闭窗口
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              {hubs.length === 0 && <p className="text-caption text-ink-3">官方 Hub 注册表为空或尚未读取</p>}
            </div>
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard
            title="原厂 Hub 运行状态"
            description="独立 BaseWindow 状态广播"
            action={<Badge tone={phaseMeta.tone}>{phaseMeta.label}</Badge>}
          >
            {hubState ? (
              <div className="space-y-2.5 text-caption">
                <p className="text-ink-2">{hubState.message}</p>
                <dl className="grid grid-cols-[76px_1fr] gap-y-1.5 text-[11px]">
                  <dt className="text-ink-3">目标 Hub</dt>
                  <dd className="font-mono text-ink-2">{hubState.hubId ?? '—'}</dd>
                  <dt className="text-ink-3">阶段</dt>
                  <dd className="text-ink-2">{phaseMeta.label}</dd>
                  <dt className="text-ink-3">嵌入状态</dt>
                  <dd className="text-ink-2">{hubState.embedState ?? '—'}</dd>
                  <dt className="text-ink-3">回退打开</dt>
                  <dd className="text-ink-2">{hubState.fallbackOpened ? '已在系统浏览器打开' : '否'}</dd>
                  <dt className="text-ink-3">更新时间</dt>
                  <dd className="font-mono text-ink-3">{hubState.at}</dd>
                </dl>
                {activeHubId && (hubState.phase === 'ready' || hubState.phase === 'loading') && (
                  <Button size="sm" variant="secondary" onClick={closeActiveHub}>
                    关闭 Hub 窗口
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-caption text-ink-3">尚未读取到 Hub 状态。</p>
            )}
          </SectionCard>

          <SectionCard title="路线 A 边界" description="KM Hub 只做入口与匹配">
            <ul className="space-y-2.5 text-caption text-ink-2">
              {BOUNDARIES.map(([text, Icon]) => (
                <li key={text} className="flex items-start gap-2">
                  <Icon className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard
            title="未确认与只读"
            description="注册表证据不足项，不宣称支持"
            action={<Badge tone="warning">{unconfirmedModels.length + pendingServices.length} 项</Badge>}
          >
            <div className="space-y-3 text-caption">
              <div>
                <p className="font-medium text-ink">型号支持未确认</p>
                {unconfirmedModels.length === 0 ? (
                  <p className="mt-1 text-[11px] text-ink-3">无</p>
                ) : (
                  <ul className="mt-1.5 space-y-2">
                    {unconfirmedModels.map(({ hub, model }) => (
                      <li key={`${hub.id}:${model.modelId}`}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-caption font-medium text-ink-2">{model.displayName}</span>
                          <Badge tone="warning">{SUPPORT_LEVEL_LABEL[model.level].label}</Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] leading-[16px] text-ink-3">{model.note}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="font-medium text-ink">本地服务依赖</p>
                {pendingServices.length === 0 ? (
                  <p className="mt-1 text-[11px] text-ink-3">无</p>
                ) : (
                  <ul className="mt-1.5 space-y-1.5">
                    {pendingServices.map(({ hub, service }) => (
                      <li key={`${hub.id}:${service.name}`} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] text-ink-2">{service.name}</span>
                        <Badge tone={LOCAL_SERVICE_STATUS_LABEL[service.status].tone}>
                          {LOCAL_SERVICE_STATUS_LABEL[service.status].label}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1.5 text-[11px] leading-[16px] text-ink-3">
                  已实测加载与设备枚举不依赖本地服务；点击设备后的控制交互未验证。
                </p>
              </div>
            </div>
          </SectionCard>

          {primaryHub && (
            <SectionCard
              title="最近一次核验"
              description={primaryHub.verification.evidenceDoc}
              action={<Badge tone="neutral">{primaryHub.verification.evidence.length} 条证据</Badge>}
            >
              <p className="text-caption leading-[19px] text-ink-2">{primaryHub.verification.summary}</p>
              <p className="mt-2 text-[11px] text-ink-3">核验时间 {primaryHub.verification.checkedAt}</p>
            </SectionCard>
          )}
        </div>
      </div>
    </PageShell>
  )
}
