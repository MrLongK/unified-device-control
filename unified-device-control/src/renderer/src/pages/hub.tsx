import { AlertTriangle, ExternalLink, Globe, ShieldCheck, Slash } from 'lucide-react'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { useHubStore } from '../state/hub-store'
import {
  EMBED_STATE_LABEL,
  HUB_PHASE_META,
  LOCAL_SERVICE_STATUS_LABEL,
  SUPPORT_LEVEL_LABEL,
  formatHex4,
  hubDisplayName,
} from '../lib/hub-view'

const HARD_BOUNDARIES = [
  '独立内存 Session + 独立 WebContentsView',
  '精确来源白名单，离开即阻断并回退系统浏览器',
  '无 preload / Node integration / 应用私有 IPC',
  'WebHID 仅按来源 + VID 白名单放行，默认拒绝',
]

export function HubPage(): React.JSX.Element {
  const { hubs, hubState, loading, error, actionError, busyHubId, openHub, openHubExternal, closeHub } = useHubStore()
  const verifiedHubCount = hubs.filter((hub) => hub.embed.state === 'verified').length
  const phaseMeta = hubState ? HUB_PHASE_META[hubState.phase] : HUB_PHASE_META.idle
  const activeHubId = hubState?.hubId ?? null

  const closeActiveHub = (): void => {
    if (!activeHubId) return
    void closeHub(activeHubId)
  }

  return (
    <PageShell
      title="官方 Hub"
      description="路线 A：只登记经过核验的原厂官方 Hub；参数调整交由官方页面执行，KM Hub 只提供发现、匹配、隔离入口与状态提示。"
      actions={
        <>
          <Badge tone={verifiedHubCount > 0 ? 'success' : 'warning'}>{verifiedHubCount}/{hubs.length} 已核验</Badge>
          <Badge tone="outline">隔离 Session</Badge>
        </>
      }
    >
      {error && <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">读取失败：{error}</div>}
      {actionError && <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">操作失败：{actionError}</div>}
      {loading && hubs.length === 0 && (
        <div className="mb-4 rounded-[14px] border border-line bg-surface-2/60 px-4 py-3 text-caption text-ink-2">正在读取官方 Hub 注册表…</div>
      )}

      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-9">
          <div className="flex flex-wrap items-start gap-4 rounded-card border border-accent/20 bg-accent-soft/60 p-5">
            <span className="flex size-[38px] shrink-0 items-center justify-center rounded-[12px] bg-surface text-accent">
              <ShieldCheck className="size-[19px]" />
            </span>
            <div className="min-w-[220px] flex-1">
              <p className="text-body font-semibold text-ink">原厂 Hub 的四条硬边界</p>
              <ul className="mt-2 grid gap-1.5 text-caption text-ink-2 sm:grid-cols-2">
                {HARD_BOUNDARIES.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </div>

          {hubs.map((hub) => {
            const active = hubState?.hubId === hub.id
            const activePhase = active && hubState ? HUB_PHASE_META[hubState.phase] : null
            const pendingServiceCount = hub.localServices.filter((service) => service.status === 'unconfirmed').length
            return (
              <SectionCard
                key={hub.id}
                title={hubDisplayName(hub)}
                description={`${hub.origin} · 观测版本 ${hub.clientVersionObserved}`}
                action={
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={EMBED_STATE_LABEL[hub.embed.state].tone}>{EMBED_STATE_LABEL[hub.embed.state].label}</Badge>
                    <Badge tone="outline">核验证据 {hub.verification.evidence.length} 条</Badge>
                  </div>
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busyHubId === hub.id}
                    onClick={() => void (hub.embed.state === 'verified' ? openHub(hub.id) : openHubExternal(hub.id))}
                  >
                    <ExternalLink className="size-3.5" />
                    {hub.embed.state === 'verified' ? '打开原厂 Hub（隔离窗口）' : '系统浏览器打开'}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busyHubId === hub.id} onClick={() => void openHubExternal(hub.id)}>
                    <Globe className="size-3.5" />
                    系统浏览器打开
                  </Button>
                  {active && (hubState?.phase === 'ready' || hubState?.phase === 'loading') && (
                    <Button size="sm" variant="ghost" onClick={() => void closeHub(hub.id)}>
                      关闭 Hub 窗口
                    </Button>
                  )}
                </div>

                {active && hubState && activePhase && (
                  <div className="mt-3 flex items-start gap-2.5 rounded-[12px] border border-line/70 bg-surface-2/50 px-3 py-2.5 text-caption">
                    <StatusDot tone={activePhase.tone} pulse={hubState.phase === 'loading'} />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink">{activePhase.label} · {hubState.message}</p>
                      <p className="mt-0.5 text-[11px] text-ink-3">
                        {hubState.at}
                        {hubState.fallbackOpened ? ' · 已用系统浏览器打开' : ''}
                      </p>
                    </div>
                  </div>
                )}

                <div className="mt-4 grid gap-2 rounded-[12px] border border-line/70 bg-surface-2/40 px-3.5 py-3 text-caption sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] text-ink-3">官方来源 origin</p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-2">{hub.origin}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-ink-3">官方地址</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-ink-2">{hub.url}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-ink-3">WebHID 白名单</p>
                    <p className="mt-0.5 text-[11px] text-ink-2">
                      来源 {hub.webhid.origins.length} 个 · VID {hub.webhid.vendorIds.map((id) => formatHex4(id)).join(' / ') || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-ink-3">独立内存 Session 分区</p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-2">{hub.embed.partition}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-ink-3">本地服务依赖</p>
                    <p className="mt-0.5 text-[11px] text-ink-2">
                      {pendingServiceCount > 0 ? `${pendingServiceCount} 项未确认（见下）` : '无需本地服务'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-ink-3">外部回退方式</p>
                    <p className="mt-0.5 text-[11px] text-ink-2">{hub.externalFallback.method}</p>
                  </div>
                </div>

                <div className="mt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-caption font-semibold text-ink">型号支持等级</p>
                    <span className="text-[11px] text-ink-3">证据驱动；未确认不宣称支持</span>
                  </div>
                  <ul className="mt-2 space-y-2">
                    {hub.models.map((model) => (
                      <li key={model.modelId} className="rounded-[12px] border border-line/70 bg-surface-2/40 px-3.5 py-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-caption font-medium text-ink">{model.displayName}</p>
                            <p className="mt-0.5 font-mono text-[10px] text-ink-3">{model.modelId}</p>
                            <p className="mt-0.5 text-[11px] text-ink-3">连接方式：{model.connection}</p>
                          </div>
                          <Badge tone={SUPPORT_LEVEL_LABEL[model.level].tone}>{SUPPORT_LEVEL_LABEL[model.level].label}</Badge>
                        </div>
                        {model.filters.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {model.filters.map((filter, index) => (
                              <span
                                key={`${model.modelId}:${index}`}
                                className="rounded-[6px] border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-2"
                              >
                                WebHID {formatHex4(filter.vendorId)}:{formatHex4(filter.productId)}
                                {filter.usagePage !== undefined || filter.usage !== undefined
                                  ? ` · ${formatHex4(filter.usagePage)}/${formatHex4(filter.usage)}`
                                  : ''}
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="mt-2 text-[11px] leading-[16px] text-ink-3">{model.note}</p>
                        <details className="mt-1.5 text-[11px] text-ink-3">
                          <summary className="cursor-pointer select-none text-ink-2">型号证据（{model.evidence.length}）</summary>
                          <ul className="mt-1 space-y-0.5">
                            {model.evidence.map((line) => (
                              <li key={line}>· {line}</li>
                            ))}
                          </ul>
                        </details>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5 rounded-[12px] border border-line/70 bg-surface-2/40 px-3.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-caption font-semibold text-ink">核验结论</p>
                    <Badge tone={EMBED_STATE_LABEL[hub.embed.state].tone}>{EMBED_STATE_LABEL[hub.embed.state].label}</Badge>
                  </div>
                  <p className="mt-1.5 text-caption text-ink-2">{hub.embed.reason}</p>
                  <p className="mt-1 text-[11px] leading-[16px] text-ink-3">{hub.verification.summary}</p>
                  <p className="mt-1 text-[11px] text-ink-3">
                    核验时间 {hub.verification.checkedAt} · 核验证据 {hub.verification.evidence.length} 条 · 文档 {hub.verification.evidenceDoc}
                  </p>
                  <details className="mt-2 text-[11px] text-ink-3">
                    <summary className="cursor-pointer select-none text-ink-2">核验证据清单</summary>
                    <ol className="mt-1 list-decimal space-y-1 pl-4">
                      {hub.verification.evidence.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ol>
                  </details>
                  <details className="mt-1.5 text-[11px] text-ink-3">
                    <summary className="cursor-pointer select-none text-ink-2">WebHID 来源与过滤证据（{hub.webhid.filterEvidence.length}）</summary>
                    <ul className="mt-1 space-y-0.5">
                      {hub.webhid.filterEvidence.map((line) => (
                        <li key={line}>· {line}</li>
                      ))}
                    </ul>
                  </details>
                </div>

                <div className="mt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-caption font-semibold text-ink">本地服务依赖（实测）</p>
                    <span className="text-[11px] text-ink-3">是否影响控制交互以实测为准</span>
                  </div>
                  <ul className="mt-2 space-y-2">
                    {hub.localServices.map((service) => (
                      <li key={service.name} className="rounded-[12px] border border-line/70 bg-surface-2/40 px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-caption text-ink-2">{service.name}</span>
                          <Badge tone={LOCAL_SERVICE_STATUS_LABEL[service.status].tone}>
                            {LOCAL_SERVICE_STATUS_LABEL[service.status].label}
                          </Badge>
                        </div>
                        <p className="mt-1 text-[11px] leading-[16px] text-ink-3">{service.observation}</p>
                      </li>
                    ))}
                  </ul>
                </div>

                <p className="mt-4 text-[11px] leading-[16px] text-ink-3">外部回退：{hub.externalFallback.notice}</p>
              </SectionCard>
            )
          })}

          {!loading && hubs.length === 0 && (
            <SectionCard title="未登记原厂 Hub" description="不猜测或虚构官方地址">
              <div className="flex items-start gap-2 text-caption text-ink-2">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
                <p>当前没有任何通过来源核验的官方 Hub；参数控制不退回自研实现。</p>
              </div>
            </SectionCard>
          )}
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <SectionCard
            title="当前运行状态"
            description="独立 BaseWindow 状态广播"
            action={<Badge tone={phaseMeta.tone}>{phaseMeta.label}</Badge>}
          >
            <div className="space-y-2.5 text-caption">
              <p className="text-ink-2">{hubState?.message ?? '官方 Hub 尚未打开'}</p>
              {hubState && (
                <dl className="grid grid-cols-[74px_1fr] gap-y-1.5 text-[11px]">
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
              )}
              {activeHubId && (hubState?.phase === 'ready' || hubState?.phase === 'loading') && (
                <Button size="sm" variant="secondary" onClick={closeActiveHub}>
                  关闭 Hub 窗口
                </Button>
              )}
            </div>
          </SectionCard>

          <SectionCard title="不会发生的事" description="隔离边界">
            <ul className="space-y-2 text-caption text-ink-2">
              {['页面对话框访问本地文件', '页面调用应用私有设备 API', '页面注入任意 IPC', '应用窗口与 Hub 共享 Session'].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Slash className="mt-0.5 size-3.5 shrink-0 text-danger" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard title="白名单与权限" description="来自注册表登记">
            <div className="space-y-3 text-[11px] leading-[17px] text-ink-2">
              {hubs.map((hub) => (
                <div key={hub.id} className="space-y-1">
                  <p className="font-mono text-caption text-ink">{hub.origin}</p>
                  <p>允许来源：{hub.webhid.origins.join('、')}</p>
                  <p>VID 白名单：{hub.webhid.vendorIds.map((id) => formatHex4(id)).join('、') || '—'}</p>
                  <p>
                    嵌入分区：<span className="font-mono">{hub.embed.partition}</span>
                  </p>
                  <p>无 preload / Node integration / 任意 IPC；WebHID 仅放行上述来源与 VID，其余默认拒绝。</p>
                </div>
              ))}
              {hubs.length === 0 && <p className="text-ink-3">暂无登记项</p>}
            </div>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
