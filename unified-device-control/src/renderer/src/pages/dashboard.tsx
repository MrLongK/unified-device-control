import { useMemo } from 'react'
import { AlertTriangle, CircleHelp, ExternalLink, Globe, Keyboard, Mouse, ShieldCheck } from 'lucide-react'
import type { DeviceShowcaseItem } from '@shared/contracts'
import type { RouteId } from '../app/routes'
import { DeviceCard } from '../components/app/device-card'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { StatTile } from '../components/app/stat-tile'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import {
  DEVICE_KIND_LABEL,
  EMBED_STATE_LABEL,
  HUB_PHASE_META,
  SUPPORT_LEVEL_LABEL,
  formatLastSeen,
  hubDisplayName,
} from '../lib/hub-view'
import { useHubStore } from '../state/hub-store'

const BOUNDARIES = [
  {
    title: '只读发现',
    body: 'KM Hub 只枚举 HID 设备，不打开接口、不做 HID 写入；参数调整交还原厂 Hub。',
  },
  {
    title: '官方资源',
    body: '名称、产品图与品牌 Logo 来自审核过的原厂资源；加载失败使用占位，不影响发现与卡片。',
  },
  {
    title: '隔离会话',
    body: '原厂 Hub 使用独立内存 Session 与独立视图；无预加载、Node 与私有 IPC。',
  },
  {
    title: '未确认不宣称',
    body: '未确认型号与本地服务依赖不标注为已支持；首页只展示鼠标与键盘卡片。',
  },
] as const

export function DashboardPage({
  onNavigate,
  onOpenDevice,
}: {
  onNavigate: (route: RouteId) => void
  onOpenDevice: (itemKey: string) => void
}): React.JSX.Element {
  const { hubs, hubState, showcase, loading, error, actionError, busyHubId, openHub, openHubExternal } =
    useHubStore()

  const devices = useMemo(
    () => showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard'),
    [showcase],
  )
  const connectedCount = devices.filter((item) => item.connection === 'connected').length
  const sleepingCount = devices.filter((item) => item.connection === 'sleeping').length
  const disconnectedCount = devices.filter((item) => item.connection === 'disconnected').length
  const mouseCount = devices.filter((item) => item.kind === 'mouse').length
  const keyboardCount = devices.length - mouseCount

  const verifiedHubs = hubs.filter((hub) => hub.embed.state === 'verified')
  const primaryHub = verifiedHubs[0] ?? hubs[0] ?? null
  const embedMeta = primaryHub ? EMBED_STATE_LABEL[primaryHub.embed.state] : null
  const runtimeMeta = HUB_PHASE_META[hubState?.phase ?? 'idle']
  const busyPrimary = primaryHub ? busyHubId === primaryHub.id : false

  const allowedModelIds = useMemo(
    () => new Set(devices.map((item) => item.modelId).filter((id): id is string => Boolean(id))),
    [devices],
  )
  const hubModels = primaryHub ? primaryHub.models.filter((model) => allowedModelIds.has(model.modelId)) : []
  const unconfirmedModels = hubs.flatMap((hub) =>
    hub.models
      .filter((model) => allowedModelIds.has(model.modelId) && model.level === 'unconfirmed')
      .map((model) => ({ hub, model })),
  )
  const pendingServices = primaryHub?.localServices.filter((item) => item.status === 'unconfirmed') ?? []
  const unconfirmedCount = unconfirmedModels.length + pendingServices.length

  const openPrimaryHub = (): void => {
    if (!primaryHub) return
    void (primaryHub.embed.state === 'verified'
      ? openHub(primaryHub.id)
      : openHubExternal(primaryHub.id))
  }
  const openPrimaryExternal = (): void => {
    if (primaryHub) void openHubExternal(primaryHub.id)
  }
  const openDeviceHub = (item: DeviceShowcaseItem): void => {
    if (!item.hubId) return
    void (item.hubEmbedState === 'verified' ? openHub(item.hubId) : openHubExternal(item.hubId))
  }

  return (
    <PageShell
      title="设备首页"
      description="路线 A：KM Hub 只读发现与型号匹配，参数调整交还原厂官方 Hub。首页只展示鼠标与键盘。"
      actions={
        <>
          <Badge tone={verifiedHubs.length > 0 ? 'success' : 'warning'}>
            {verifiedHubs.length}/{hubs.length} 已核验
          </Badge>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={!primaryHub || busyHubId !== null}
            onClick={openPrimaryHub}
          >
            <ExternalLink className="size-3.5" aria-hidden />
            {busyPrimary ? '打开中…' : '打开原厂 Hub'}
          </Button>
        </>
      }
    >
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-[12px] border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-caption text-danger">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          {error}
        </div>
      )}
      {actionError && (
        <div className="mb-4 flex items-center gap-2 rounded-[12px] border border-warning/25 bg-warning-soft px-3.5 py-2.5 text-caption text-warning">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          {actionError}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="展示设备" value={devices.length} unit="台" hint="仅鼠标 / 键盘" tone="accent" />
        <StatTile label="已连接" value={connectedCount} unit="台" hint="当前 HID 只读发现" tone="success" />
        <StatTile label="休眠" value={sleepingCount} unit="台" hint="曾发现但当前缺席（无线）" tone="warning" />
        <StatTile label="未连接" value={disconnectedCount} unit="台" hint="当前未发现" />
      </div>

      <SectionCard
        className="mt-5"
        title="键鼠设备"
        description="仅展示鼠标与键盘；名称、产品图与品牌 Logo 来自官方 Web Hub 资源，连接状态来自 KM Hub HID 发现。"
        action={
          <Badge tone="outline">
            {mouseCount} {DEVICE_KIND_LABEL.mouse} · {keyboardCount} {DEVICE_KIND_LABEL.keyboard}
          </Badge>
        }
      >
        {loading && devices.length === 0 ? (
          <div className="grid gap-5 md:grid-cols-2" aria-label="正在加载键鼠设备">
            {[0, 1].map((key) => (
              <div
                key={key}
                className="h-[370px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : devices.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-[14px] border border-dashed border-line py-14 text-center">
            <div className="flex items-center gap-2 text-ink-3">
              <Mouse className="size-5" strokeWidth={1.5} aria-hidden />
              <Keyboard className="size-5" strokeWidth={1.5} aria-hidden />
            </div>
            <p className="text-caption text-ink-2">未发现可展示的鼠标或键盘型号</p>
            <p className="text-[11px] text-ink-3">
              只展示已登记原厂 Hub 且身份规则归类为鼠标/键盘的设备；耳机与其他类型不显示。
            </p>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {devices.map((item) => (
              <DeviceCard
                key={item.key}
                item={item}
                busy={Boolean(item.hubId) && busyHubId === item.hubId}
                onOpenCard={() => onOpenDevice(item.key)}
                onOpenHub={() => openDeviceHub(item)}
              />
            ))}
          </div>
        )}
      </SectionCard>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
        <div className="space-y-5">
          <SectionCard
            title="原厂 Hub 入口"
            description="注册表、内嵌核验状态与官方入口；KM Hub 不代管页面内参数写入。"
            action={embedMeta && <Badge tone={embedMeta.tone}>{embedMeta.label}</Badge>}
          >
            {loading && !primaryHub ? (
              <div className="h-36 animate-pulse rounded-[12px] bg-surface-2/60 motion-reduce:animate-none" />
            ) : primaryHub ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-line bg-surface-2/60 text-accent">
                      <Globe className="size-[18px]" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-title font-semibold tracking-[-0.01em] text-ink">
                        {hubDisplayName(primaryHub)}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-ink-3">
                        <span className="font-mono">{primaryHub.origin}</span> · 运行态 {runtimeMeta.label}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={busyPrimary}
                    onClick={openPrimaryHub}
                  >
                    <ExternalLink className="size-3.5" aria-hidden />
                    {busyPrimary ? '打开中…' : '打开原厂 Hub'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busyPrimary}
                    onClick={openPrimaryExternal}
                  >
                    <Globe className="size-3.5" aria-hidden />
                    系统浏览器打开
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('hub')}>
                    Hub 详情
                  </Button>
                </div>

                <div className="mt-4 border-t border-line/70 pt-3">
                  <p className="text-[11px] font-semibold tracking-[0.12em] text-ink-3 uppercase">
                    键鼠型号（首页仅显示鼠标 / 键盘）
                  </p>
                  {hubModels.length === 0 ? (
                    <p className="mt-2 text-caption text-ink-3">当前没有已登记的鼠标或键盘型号。</p>
                  ) : (
                    <ul className="mt-2.5 space-y-2">
                      {hubModels.map((model) => {
                        const level = SUPPORT_LEVEL_LABEL[model.level]
                        return (
                          <li
                            key={model.modelId}
                            className="flex items-start justify-between gap-3 rounded-[11px] border border-line/70 bg-surface-2/40 px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-caption font-medium text-ink">{model.displayName}</p>
                              <p className="mt-0.5 truncate text-[11px] text-ink-3">
                                <span className="font-mono">{model.modelId}</span> · {model.connection}
                              </p>
                            </div>
                            <Badge tone={level.tone}>{level.label}</Badge>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <p className="text-caption text-ink-3">未登记原厂 Hub。</p>
            )}
          </SectionCard>

          <SectionCard
            title="核验与边界"
            description={primaryHub ? primaryHub.verification.summary : '未登记原厂 Hub'}
            action={
              <Badge tone="outline">
                <ShieldCheck className="size-3" aria-hidden />
                只读边界
              </Badge>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {BOUNDARIES.map((boundary) => (
                <div
                  key={boundary.title}
                  className="rounded-[12px] border border-line/70 bg-surface-2/40 px-3.5 py-3"
                >
                  <p className="text-caption font-medium text-ink">{boundary.title}</p>
                  <p className="mt-1 text-[11px] leading-[17px] text-ink-3">{boundary.body}</p>
                </div>
              ))}
            </div>
            {primaryHub && (
              <p className="mt-3 text-[11px] text-ink-3">
                核验证据 {primaryHub.verification.evidence.length} 条 · 最近核验{' '}
                {formatLastSeen(primaryHub.verification.checkedAt)} ·{' '}
                <button
                  type="button"
                  className="text-accent-ink underline-offset-2 hover:underline"
                  onClick={() => onNavigate('library')}
                >
                  查看设备库
                </button>
              </p>
            )}
          </SectionCard>
        </div>

        <div className="space-y-5">
          <SectionCard
            title="原厂 Hub 运行态"
            description="独立会话状态广播；无预加载、Node 与私有 IPC"
            action={
              <Badge tone={runtimeMeta.tone}>
                <StatusDot tone={runtimeMeta.tone} />
                {runtimeMeta.label}
              </Badge>
            }
          >
            <dl className="divide-y divide-line/70 text-caption">
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-ink-3">当前 Hub</dt>
                <dd className="truncate text-ink">
                  {hubState?.hubId
                    ? primaryHub && hubState.hubId === primaryHub.id
                      ? hubDisplayName(primaryHub)
                      : hubState.hubId
                    : '未打开'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-ink-3">内嵌状态</dt>
                <dd className="text-ink">
                  {hubState?.embedState ? EMBED_STATE_LABEL[hubState.embedState].label : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="shrink-0 text-ink-3">目标地址</dt>
                <dd className="min-w-0 truncate font-mono text-[11px] text-ink-2">{hubState?.url ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-ink-3">最近更新</dt>
                <dd className="text-ink">{formatLastSeen(hubState?.at)}</dd>
              </div>
            </dl>
            {hubState?.message && (
              <p className="mt-2 rounded-[10px] bg-surface-2/70 px-3 py-2 text-[11px] leading-[17px] text-ink-2">
                {hubState.message}
              </p>
            )}
            {primaryHub && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="mt-3"
                disabled={busyPrimary}
                onClick={openPrimaryExternal}
              >
                <Globe className="size-3.5" aria-hidden />
                系统浏览器打开
              </Button>
            )}
          </SectionCard>

          <SectionCard
            title="未确认与只读"
            description="未确认项保留登记与实测记录，不宣称支持。"
            action={<Badge tone={unconfirmedCount > 0 ? 'warning' : 'neutral'}>{unconfirmedCount} 项</Badge>}
          >
            {unconfirmedModels.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold tracking-[0.12em] text-ink-3 uppercase">未确认型号</p>
                <ul className="mt-2 space-y-2.5">
                  {unconfirmedModels.map(({ hub, model }) => (
                    <li key={hub.id + ':' + model.modelId}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-caption font-medium text-ink">{model.displayName}</span>
                        <Badge tone="warning">未确认</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-[16px] text-ink-3">{model.note}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {pendingServices.length > 0 && (
              <div className={unconfirmedModels.length > 0 ? 'mt-4' : ''}>
                <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.12em] text-ink-3 uppercase">
                  <CircleHelp className="size-3.5" aria-hidden />
                  本地服务依赖
                </p>
                <ul className="mt-2 space-y-2.5">
                  {pendingServices.map((service) => (
                    <li key={service.name}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] text-ink-2">{service.name}</span>
                        <Badge tone="warning">未确认</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-[16px] text-ink-3">{service.observation}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {unconfirmedCount === 0 && <p className="text-caption text-ink-3">当前没有未确认型号或本地服务记录。</p>}
            <p className="mt-3 border-t border-line/70 pt-3 text-[11px] leading-[17px] text-ink-3">
              只读边界不变：KM Hub 不提供参数写入，S6 冻结资产未启用；连接状态来自本机 HID 只读枚举与发现历史。
            </p>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
