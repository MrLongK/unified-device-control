import { ExternalLink, Loader2, ShieldCheck } from 'lucide-react'
import type { DeviceShowcaseItem } from '@shared/contracts'
import { DeviceCard } from '../components/app/device-card'
import { Button } from '../components/ui/button'
import { DEVICE_CONNECTION_META, HUB_PHASE_META, hubDisplayName } from '../lib/hub-view'
import { useHubStore } from '../state/hub-store'

export function DevicesPage({ onOpenDevice }: { onOpenDevice: (deviceKey: string) => void }): React.JSX.Element {
  const {
    hubs,
    hubState,
    showcase,
    setActiveDeviceKey,
    loading,
    error,
    actionError,
    busyHubId,
    openHub,
    openHubExternal,
  } = useHubStore()
  const devices = showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard')
  const primaryHub = hubs.find((hub) => hub.embed.state === 'verified') ?? hubs[0] ?? null
  const activeHubState = primaryHub && hubState?.hubId === primaryHub.id ? hubState : null
  const phaseMeta = HUB_PHASE_META[activeHubState?.phase ?? 'idle']
  const primaryBusy = Boolean(primaryHub && busyHubId === primaryHub.id)
  const opening = primaryBusy || activeHubState?.phase === 'loading'

  const openPrimaryHub = (): void => {
    if (!primaryHub) return
    if (primaryHub.embed.state === 'verified') void openHub(primaryHub.id)
    else void openHubExternal(primaryHub.id)
  }
  const openHubFor = (item: DeviceShowcaseItem): void => {
    if (!item.hubId) return
    setActiveDeviceKey(item.key)
    if (item.hubEmbedState === 'verified') void openHub(item.hubId)
    else void openHubExternal(item.hubId)
  }
  const primaryLabel = primaryHub
    ? primaryHub.embed.state === 'verified'
      ? opening
        ? '打开中…'
        : '打开原厂 Hub'
      : '系统浏览器打开'
    : '原厂 Hub 未登记'

  return (
    <div className="mx-auto w-full max-w-[1360px] px-6 py-7 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-ink-3">
            <span className="h-px w-5 bg-accent" />
            KM HUB · DEVICES
          </div>
          <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-ink">我的设备</h1>
          <p className="mt-2 max-w-[620px] text-caption leading-5 text-ink-3">
            仅展示鼠标与键盘；名称、产品图和品牌 Logo 来自原厂 Hub 官方资源，连接状态来自 KM Hub 自己的 HID 只读发现。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-pill border border-line/80 bg-surface/60 px-3 py-1.5 text-[11px] text-ink-2">
            <ShieldCheck className="size-3.5 text-success" />
            HID 只读发现
          </span>
          <span className="inline-flex items-center rounded-pill border border-line/80 bg-surface/60 px-3 py-1.5 text-[11px] text-ink-3">
            {devices.length} 台鼠标 / 键盘
          </span>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={primaryBusy || !primaryHub || opening}
            onClick={openPrimaryHub}
            title={activeHubState?.message ?? (primaryHub ? phaseMeta.label : undefined)}
          >
            {opening ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <ExternalLink className="size-3.5" aria-hidden />
            )}
            {primaryLabel}
          </Button>
        </div>
      </div>

      {(error || actionError) && (
        <div className="mb-5 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-caption text-danger">
          {error ?? actionError}
        </div>
      )}

      {loading && devices.length === 0 ? (
        <div className="grid gap-5 md:grid-cols-2">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="h-[430px] animate-pulse rounded-[22px] border border-line bg-surface-2/60 motion-reduce:animate-none"
            />
          ))}
        </div>
      ) : devices.length === 0 ? (
        <div className="rounded-[22px] border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
          <p className="text-body font-medium text-ink">暂未发现鼠标或键盘</p>
          <p className="mx-auto mt-2 max-w-[420px] text-caption leading-5 text-ink-3">
            请连接设备后重试；KM Hub 只进行 HID 只读发现，不会打开设备接口或发送写入报文。
          </p>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {devices.map((item) => (
            <DeviceCard
              key={item.key}
              item={item}
              busy={Boolean(item.hubId && busyHubId === item.hubId)}
              onOpenCard={() => {
                setActiveDeviceKey(item.key)
                onOpenDevice(item.key)
              }}
              onOpenHub={() => openHubFor(item)}
            />
          ))}
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-5 text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <span className={activeHubState?.phase === 'ready' ? 'text-success' : 'text-ink-3'}>{hubDisplayName(primaryHub ?? { brand: 'ATK', name: 'HUB' })}</span>
          <span>·</span>
          <span>{phaseMeta.label}</span>
        </span>
        <span>·</span>
        <span>连接状态：{devices.length > 0 ? DEVICE_CONNECTION_META[devices[0]?.connection ?? 'disconnected'].label : '无设备'}</span>
        <span>·</span>
        <span>未确认能力不对外宣称支持</span>
      </div>
    </div>
  )
}
