import { ArrowLeft, ExternalLink, ShieldCheck } from 'lucide-react'
import type { DeviceShowcaseItem } from '@shared/contracts'
import type { RouteId } from '../app/routes'
import { DeviceBrandLogo, DeviceProductVisual } from '../components/app/device-card'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import {
  DEVICE_CONNECTION_META,
  DEVICE_KIND_LABEL,
  EMBED_STATE_LABEL,
  SUPPORT_LEVEL_LABEL,
  formatLastSeen,
} from '../lib/hub-view'
import { useHubStore } from '../state/hub-store'

function InfoRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-caption text-ink-3">{label}</dt>
      <dd className="min-w-0 text-right text-caption text-ink">{children}</dd>
    </div>
  )
}

function assetStatusLabel(asset: DeviceShowcaseItem['brandLogo']): string {
  if (asset.status === 'loaded') return '已加载官方资源'
  if (asset.status === 'missing') return '未登记官方资源（占位）'
  return '加载失败（占位）'
}

export function DeviceDetailPage({
  itemKey,
  onNavigate,
}: {
  itemKey: string | null
  onNavigate: (route: RouteId) => void
}): React.JSX.Element {
  const { hubs, showcase, loading, error, busyHubId, openHub, openHubExternal } = useHubStore()
  const devices = showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard')
  const item = (itemKey ? devices.find((candidate) => candidate.key === itemKey) : undefined) ?? devices[0] ?? null
  const conflict = DEVICE_CONNECTION_META[item?.connection ?? 'disconnected']
  const hub = item?.hubId ? hubs.find((candidate) => candidate.id === item.hubId) ?? null : null
  const support = item?.modelId ? hub?.models.find((model) => model.modelId === item.modelId) ?? null : null
  const busy = !!item?.hubId && busyHubId === item.hubId

  const openHubForItem = (): void => {
    if (!item?.hubId) return
    void (item.hubEmbedState === 'verified' ? openHub(item.hubId) : openHubExternal(item.hubId))
  }

  return (
    <PageShell
      title="设备详情"
      description="名称、产品图与品牌 Logo 来自官方资源；连接状态来自 KM Hub 自己的 HID 只读发现。"
      actions={
        <>
          <Button type="button" size="sm" variant="secondary" onClick={() => onNavigate('dashboard')}>
            <ArrowLeft className="size-3.5" aria-hidden />
            返回首页
          </Button>
          {item?.hubId && (
            <Button type="button" size="sm" variant="primary" disabled={busy} onClick={openHubForItem}>
              <ExternalLink className="size-3.5" aria-hidden />
              {busy ? '打开中…' : '打开原厂 Hub'}
            </Button>
          )}
        </>
      }
    >
      {error && (
        <div className="mb-5 rounded-[12px] border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-caption text-danger">
          {error}
        </div>
      )}

      {loading && !item ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="h-[420px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
          <div className="h-[420px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
        </div>
      ) : !item ? (
        <SectionCard title="未找到设备" description="当前没有可展示的鼠标或键盘型号。">
          <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate('dashboard')}>
            返回设备首页
          </Button>
        </SectionCard>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
          <div className="space-y-5">
            <SectionCard
              title={item.displayName}
              description="官方展示名称与产品图来自原厂 Web Hub 资源（失败时使用占位，不影响发现）。"
              action={<Badge tone="outline">{DEVICE_KIND_LABEL[item.kind]}</Badge>}
            >
              <div className="flex items-start justify-between gap-3">
                <DeviceBrandLogo asset={item.brandLogo} brand={item.brand} />
                <span className="text-[11px] text-ink-3">{item.hubName ?? '未登记原厂 Hub'}</span>
              </div>
              <DeviceProductVisual item={item} className="mt-4 h-[340px] p-6" imageClassName="max-h-[300px]" />
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1" title={conflict.hint}>
                <span className="flex items-center gap-2">
                  <StatusDot tone={conflict.tone} />
                  <span className="text-caption font-medium text-ink">{conflict.label}</span>
                </span>
                <span className="text-caption text-ink-3">{conflict.hint}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/70 pt-4">
                <Button
                  type="button"
                  size="sm"
                  variant="soft"
                  disabled={!item.hubId || busy}
                  onClick={openHubForItem}
                >
                  <ExternalLink className="size-3.5" aria-hidden />
                  {busy ? '打开中…' : '打开原厂 Hub'}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('library')}>
                  在设备库查看
                </Button>
              </div>
            </SectionCard>
          </div>

          <div className="space-y-5">
            <SectionCard title="设备信息" description="统一展示结构与 HID 状态字段">
              <dl className="divide-y divide-line/70">
                <InfoRow label="展示名称">{item.displayName}</InfoRow>
                <InfoRow label="型号 ID">
                  <span className="font-mono text-[11px]">{item.modelId ?? '—'}</span>
                </InfoRow>
                <InfoRow label="类型">{DEVICE_KIND_LABEL[item.kind]}</InfoRow>
                <InfoRow label="品牌">{item.brand}</InfoRow>
                <InfoRow label="连接状态">
                  <span className="inline-flex items-center gap-2">
                    <StatusDot tone={conflict.tone} />
                    {conflict.label}
                  </span>
                </InfoRow>
                <InfoRow label="设备键">
                  <span className="font-mono text-[11px]">{item.deviceKey ?? '当前未在 HID 枚举中出现'}</span>
                </InfoRow>
                <InfoRow label="上次 HID 发现">{formatLastSeen(item.lastSeenAt)}</InfoRow>
                <InfoRow label="原厂 Hub">{item.hubName ?? '未登记'}</InfoRow>
                <InfoRow label="内嵌状态">
                  {item.hubEmbedState ? EMBED_STATE_LABEL[item.hubEmbedState].label : '—'}
                </InfoRow>
                <InfoRow label="连接方式">{support?.connection ?? '—'}</InfoRow>
                <InfoRow label="支持等级">
                  {support ? (
                    <Badge tone={SUPPORT_LEVEL_LABEL[support.level].tone}>
                      {SUPPORT_LEVEL_LABEL[support.level].label}
                    </Badge>
                  ) : (
                    '—'
                  )}
                </InfoRow>
              </dl>
            </SectionCard>

            <SectionCard title="官方资源与判定" description="HubAssetService（主进程）解析，Renderer 不直接访问网络">
              <dl className="divide-y divide-line/70">
                <InfoRow label="品牌 Logo">{assetStatusLabel(item.brandLogo)}</InfoRow>
                <InfoRow label="产品图">{assetStatusLabel(item.productImage)}</InfoRow>
              </dl>
              {(item.brandLogo.error ?? item.productImage.error) && (
                <p className="mt-2 line-clamp-2 text-[11px] text-ink-3">{item.brandLogo.error ?? item.productImage.error}</p>
              )}
              <p className="mt-3 flex items-start gap-2 rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <span>
                  连接状态只依据 KM Hub 自己的 HID 只读发现与发现历史：当前枚举到为已连接；无线型号曾发现但当前缺席为休眠；
                  其余为未连接。原厂 Hub 页面或图片不会改变这里的判定。
                </span>
              </p>
            </SectionCard>
          </div>
        </div>
      )}
    </PageShell>
  )
}
