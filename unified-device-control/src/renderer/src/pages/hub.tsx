import { ExternalLink, Globe, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react'
import { DeviceBrandLogo } from '../components/app/device-card'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { EMBED_STATE_LABEL, HUB_PHASE_META, hubDisplayName } from '../lib/hub-view'
import { useHubStore } from '../state/hub-store'

function InfoRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line/60 py-2.5 last:border-b-0">
      <dt className="shrink-0 text-[11px] text-ink-3">{label}</dt>
      <dd className="min-w-0 break-all text-right text-[11px] text-ink-2">{children}</dd>
    </div>
  )
}

export function HubPage(): React.JSX.Element {
  const {
    hubs,
    hubState,
    showcase,
    loading,
    error,
    actionError,
    busyHubId,
    openHub,
    openHubExternal,
    closeHub,
  } = useHubStore()
  const hub = hubs.find((candidate) => candidate.embed.state === 'verified') ?? hubs[0] ?? null
  const isActive = Boolean(hub && hubState?.hubId === hub.id)
  const phase = isActive && hubState ? hubState.phase : 'idle'
  const phaseMeta = HUB_PHASE_META[phase]
  const busy = Boolean(hub && busyHubId === hub.id)
  const brandLogo = hub ? showcase.find((item) => item.hubId === hub.id)?.brandLogo ?? null : null

  const open = (): void => {
    if (!hub) return
    if (hub.embed.state === 'verified') void openHub(hub.id)
    else void openHubExternal(hub.id)
  }
  const openExternal = (): void => {
    if (hub) void openHubExternal(hub.id)
  }
  const close = (): void => {
    if (hub && isActive && phase !== 'idle') void closeHub(hub.id)
  }
  const reload = (): void => {
    if (!hub) return
    if (hub.embed.state !== 'verified') {
      void openHubExternal(hub.id)
      return
    }
    void (async () => {
      if (hubState?.hubId === hub.id && hubState.phase !== 'idle') await closeHub(hub.id)
      await openHub(hub.id)
    })()
  }

  return (
    <div className="mx-auto w-full max-w-[1280px] px-6 py-7 lg:px-8">
      <div className="mb-6">
        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-ink-3">
          <span className="h-px w-5 bg-accent" />
          KM HUB · ORIGINAL HUB
        </div>
        <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-ink">原厂 Hub</h1>
        <p className="mt-2 max-w-[720px] text-caption leading-5 text-ink-3">
          原厂 Hub 通过独立隔离窗口打开，不占用 KM Hub 主界面；本页只负责入口、运行状态提示与只读边界说明。
        </p>
      </div>

      {(error || actionError) && (
        <div className="mb-5 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">
          {error ?? actionError}
        </div>
      )}

      {loading && !hub ? (
        <div className="h-[360px] animate-pulse rounded-[22px] border border-line bg-surface-2/60 motion-reduce:animate-none" />
      ) : !hub ? (
        <div className="rounded-[22px] border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
          <p className="text-body font-medium text-ink">未登记原厂 Hub</p>
          <p className="mt-2 text-caption text-ink-3">当前注册表中没有可用的原厂 Hub 条目。</p>
        </div>
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.9fr)]">
            <section className="rounded-[22px] border border-line/80 bg-surface p-6 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  {brandLogo ? (
                    <DeviceBrandLogo asset={brandLogo} brand={hub.brand} />
                  ) : (
                    <span className="flex h-[34px] min-w-[72px] items-center justify-center rounded-[10px] border border-line/70 bg-white px-2.5 text-[11px] font-semibold tracking-[0.08em] text-[#3C4449]">
                      {hub.brand}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-ink-3">{hub.brand} · 官方原厂入口</p>
                    <h2 className="mt-0.5 truncate text-[24px] font-semibold tracking-[-0.025em] text-ink">
                      {hubDisplayName(hub)}
                    </h2>
                  </div>
                </div>
                <Badge tone={EMBED_STATE_LABEL[hub.embed.state].tone}>{EMBED_STATE_LABEL[hub.embed.state].label}</Badge>
              </div>

              <p className="mt-5 text-caption leading-6 text-ink-2">
                {hub.embed.state === 'verified'
                  ? '官方页面已经核验，可在独立隔离窗口中打开。窗口内不注入 preload、Node 或私有 IPC；KM Hub 自身保持 HID 只读，参数调整在官方页面内由你手动完成。'
                  : hub.externalFallback.notice}
              </p>

              <dl className="mt-5">
                <InfoRow label="官方地址">{hub.origin}</InfoRow>
                <InfoRow label="观察到的客户端版本">{hub.clientVersionObserved}</InfoRow>
                <InfoRow label="独立会话分区">{hub.embed.partition}</InfoRow>
                <InfoRow label="核验时间">{hub.verification.checkedAt}</InfoRow>
                <InfoRow label="核验摘要">{hub.verification.summary}</InfoRow>
              </dl>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                {hub.embed.state === 'verified' ? (
                  <Button type="button" size="md" variant="primary" disabled={busy || phase === 'loading'} onClick={open}>
                    {busy || phase === 'loading' ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <ExternalLink className="size-3.5" aria-hidden />
                    )}
                    {busy || phase === 'loading' ? '正在打开…' : '打开原厂 Hub 窗口'}
                  </Button>
                ) : (
                  <Button type="button" size="md" variant="primary" disabled={busy} onClick={openExternal}>
                    <ExternalLink className="size-3.5" aria-hidden />
                    在系统浏览器打开
                  </Button>
                )}
                {hub.embed.state === 'verified' && (
                  <Button type="button" size="md" variant="secondary" disabled={busy} onClick={openExternal}>
                    <Globe className="size-3.5" aria-hidden />
                    系统浏览器打开
                  </Button>
                )}
                {isActive && phase === 'ready' && (
                  <Button type="button" size="md" variant="secondary" disabled={busy} onClick={reload}>
                    <RefreshCw className="size-3.5" aria-hidden />
                    重新载入窗口
                  </Button>
                )}
                {isActive && phase !== 'idle' && (
                  <Button type="button" size="md" variant="ghost" disabled={busy} onClick={close}>
                    <X className="size-3.5" aria-hidden />
                    关闭原厂 Hub
                  </Button>
                )}
              </div>

              <div className="mt-5 flex items-start gap-2 border-t border-line/70 pt-4 text-[11px] leading-[17px] text-ink-3">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
                <span>原厂 Hub 始终是独立入口，不会覆盖 KM Hub 界面；KM Hub 不向官方页面注入脚本，也不在后台发起任何 HID 写入。</span>
              </div>
            </section>

            <section className="rounded-[22px] border border-line/80 bg-surface p-6 shadow-card">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-3">运行状态</p>
              <div className="mt-3 flex items-center gap-2">
                <StatusDot tone={phaseMeta.tone} pulse={phase === 'loading'} />
                <span className="text-title font-semibold text-ink">{phaseMeta.label}</span>
              </div>
              <p className="mt-3 min-h-[56px] text-caption leading-5 text-ink-2">
                {isActive
                  ? hubState?.message ?? phaseMeta.label
                  : hub.embed.state === 'verified'
                    ? '尚未打开原厂 Hub。点击左侧按钮后，官方页面会在独立隔离窗口中加载。'
                    : hub.externalFallback.notice}
              </p>
              <div className="mt-4 border-t border-line/70 pt-4">
                <p className="text-[11px] leading-[18px] text-ink-3">
                  独立窗口与主界面解耦：关闭原厂 Hub 不会退出 KM Hub，也不会改变 KM Hub 自己的 HID 只读发现与设备展示。加载失败或未核验时自动回退系统浏览器。
                </p>
              </div>
              <div className="mt-4 rounded-[14px] border border-line/70 bg-surface-2/50 p-3">
                <p className="text-[10px] uppercase tracking-[0.16em] text-ink-3">已登记支持范围</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {hub.models.map((model) => (
                    <span
                      key={model.modelId}
                      className="rounded-[8px] border border-line/70 bg-surface px-2 py-1 text-[10px] text-ink-2"
                      title={model.note}
                    >
                      {model.displayName}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <div className="rounded-[18px] border border-line/70 bg-surface/60 p-4">
              <ShieldCheck className="size-4 text-success" />
              <h3 className="mt-2 text-caption font-medium text-ink">只读发现边界</h3>
              <p className="mt-1 text-[11px] leading-[18px] text-ink-3">
                设备发现与身份识别保持只读；原生写入仅对已通过真实设备读取→写入→回读→重连验证的具体能力开放（当前：ATK RS7 RGB 回报率），其它型号与能力仍只读。
              </p>
            </div>
            <div className="rounded-[18px] border border-line/70 bg-surface/60 p-4">
              <Globe className="size-4 text-accent" />
              <h3 className="mt-2 text-caption font-medium text-ink">隔离会话</h3>
              <p className="mt-1 text-[11px] leading-[18px] text-ink-3">
                原厂 Hub 使用独立内存 Session 分区，最小权限配置且无 preload / Node / 私有 IPC；来源与 VID 白名单保持生效。
              </p>
            </div>
            <div className="rounded-[18px] border border-line/70 bg-surface/60 p-4">
              <ExternalLink className="size-4 text-ink-2" />
              <h3 className="mt-2 text-caption font-medium text-ink">外部打开兜底</h3>
              <p className="mt-1 text-[11px] leading-[18px] text-ink-3">
                打开失败、未通过核验或无可用窗口时，回退到系统浏览器打开官方地址，不把网页伪装成桌面客户端。
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
