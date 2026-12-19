import { ExternalLink, FolderInput, GripVertical, ImageOff, Keyboard, Mouse, Pencil } from 'lucide-react'
import type { DeviceShowcaseItem } from '@shared/contracts'
import { Badge, StatusDot } from '../ui/badge'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { DEVICE_CONNECTION_META, DEVICE_KIND_LABEL, formatLastSeen } from '../../lib/hub-view'
import { cn } from '../../lib/utils'
import { useI18n } from '../../i18n'

export function DeviceBrandLogo({
  asset,
  brand,
}: {
  asset: DeviceShowcaseItem['brandLogo']
  brand: string
}): React.JSX.Element {
  const { t } = useI18n()
  return (
    <div
      data-testid="device-brand-logo"
      title={t('devices.card.officialLogoTitle', { brand })}
      data-official-logo-alt={brand + ' Logo'}
      className="flex h-[34px] min-w-[72px] max-w-[132px] items-center justify-center rounded-[10px] border border-line/70 bg-white px-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]"
    >
      {asset.status === 'loaded' && asset.dataUrl ? (
        <img
          src={asset.dataUrl}
          alt={brand + ' Logo'}
          className="max-h-[20px] max-w-[104px] object-contain"
          draggable={false}
        />
      ) : (
        <span className="truncate text-[11px] font-semibold tracking-[0.08em] text-[#3C4449]">{brand}</span>
      )}
    </div>
  )
}

export function DeviceProductPlaceholder({ kind }: { kind: DeviceShowcaseItem['kind'] }): React.JSX.Element {
  const { t } = useI18n()
  const Icon = kind === 'mouse' ? Mouse : Keyboard
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#8A919B]">
      <Icon className="size-12" strokeWidth={1.25} aria-hidden />
      <span className="flex items-center gap-1 text-[11px]">
        <ImageOff className="size-3.5" aria-hidden />
        {t('devices.card.productImageUnavailable')}
      </span>
    </div>
  )
}

export function DeviceProductVisual({
  item,
  className,
  imageClassName,
}: {
  item: DeviceShowcaseItem
  className?: string
  imageClassName?: string
}): React.JSX.Element {
  const { t } = useI18n()
  return (
    <div
      className={cn(
        'flex items-center justify-center overflow-hidden rounded-[18px] border border-line/60 bg-[radial-gradient(circle_at_50%_28%,#ffffff_0%,#f1f3f7_58%,#e7eaf1_100%)]',
        className,
      )}
    >
      {item.productImage.status === 'loaded' && item.productImage.dataUrl ? (
        <img
          src={item.productImage.dataUrl}
          alt={t('devices.card.productImageAlt', { name: item.displayName })}
          className={cn(
            'max-h-full max-w-full object-contain drop-shadow-[0_18px_26px_rgba(24,30,46,0.22)]',
            imageClassName,
          )}
          draggable={false}
        />
      ) : (
        <DeviceProductPlaceholder kind={item.kind} />
      )}
    </div>
  )
}

export function DeviceCard({
  item,
  busy = false,
  displayName,
  officialName,
  highlighted = false,
  onOpenCard,
  onOpenHub,
  onRename,
  onMove,
}: {
  item: DeviceShowcaseItem
  busy?: boolean
  displayName?: string
  officialName?: string
  highlighted?: boolean
  onOpenCard: () => void
  onOpenHub: () => void
  onRename?: () => void
  onMove?: () => void
}): React.JSX.Element {
  const { t, formatDate } = useI18n()
  const connection = DEVICE_CONNECTION_META[item.connection]
  const connectionLabel = t(connection.labelKey)
  const name = displayName ?? item.displayName
  const official = officialName ?? item.displayName
  return (
    <article
      role="button"
      tabIndex={0}
      data-testid="home-device-card"
      data-device-kind={item.kind}
      data-device-name={name}
      aria-label={t('devices.card.viewDetails', { name, status: connectionLabel })}
      onClick={onOpenCard}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpenCard()
        }
      }}
      className={cn(
        'group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-[22px] border border-line/80 bg-surface/95 shadow-card transition-[transform,border-color,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-float focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35',
        highlighted && 'border-accent/60 ring-2 ring-accent/40',
      )}
    >
      <div className="flex items-center justify-between gap-3 px-5 pt-5">
        <DeviceBrandLogo asset={item.brandLogo} brand={item.brand} />
        <div className="flex items-center gap-1.5">
          <Badge tone="outline">{t(DEVICE_KIND_LABEL[item.kind])}</Badge>
          <span title={t('devices.card.dragHint')} aria-hidden>
            <GripVertical className="size-3.5 cursor-grab text-ink-3" />
          </span>
        </div>
      </div>

      <DeviceProductVisual
        item={item}
        className="mx-5 mt-4 h-[232px] p-5"
        imageClassName="transition-transform duration-300 ease-out motion-safe:group-hover:scale-[1.03]"
      />

      <div className="flex flex-1 flex-col px-5 pb-5 pt-4">
        <h3 className="truncate text-[20px] font-semibold tracking-[-0.02em] text-ink">{name}</h3>
        {official !== name && (
          <p className="mt-0.5 truncate text-[11px] text-ink-3">{official}</p>
        )}
        <div className="mt-1.5 flex min-h-[20px] items-center gap-2" title={t(connection.hintKey)}>
          <StatusDot tone={connection.tone} />
          <span className="text-caption text-ink-2">{connectionLabel}</span>
          {item.connection === 'sleeping' && item.lastSeenAt && (
            <span className="ml-auto truncate text-[11px] text-ink-3">
              {t('devices.card.lastSeen', { time: formatLastSeen(item.lastSeenAt, formatDate) })}
            </span>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-line/70 pt-3">
          <span className="min-w-0 truncate text-[11px] text-ink-3">{item.hubName ?? t('devices.card.unregisteredHub')}</span>
          <div className="flex shrink-0 items-center gap-0.5">
            {onRename && (
              <IconButton
                aria-label={t('devices.card.rename')}
                title={t('devices.card.rename')}
                onClick={(event) => {
                  event.stopPropagation()
                  onRename()
                }}
                onKeyDown={(event) => event.stopPropagation()}
              >
                <Pencil className="size-3.5" />
              </IconButton>
            )}
            {onMove && (
              <IconButton
                aria-label={t('devices.card.moveToGroup')}
                title={t('devices.card.moveToGroup')}
                onClick={(event) => {
                  event.stopPropagation()
                  onMove()
                }}
                onKeyDown={(event) => event.stopPropagation()}
              >
                <FolderInput className="size-3.5" />
              </IconButton>
            )}
            <Button
              type="button"
              size="sm"
              variant="soft"
              disabled={busy || !item.hubId}
              onClick={(event) => {
                event.stopPropagation()
                onOpenHub()
              }}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <ExternalLink className="size-3.5" aria-hidden />
              {busy ? t('devices.card.opening') : t('devices.card.openHub')}
            </Button>
          </div>
        </div>
      </div>
    </article>
  )
}
