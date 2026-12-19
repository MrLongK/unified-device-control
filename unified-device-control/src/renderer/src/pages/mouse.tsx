import { Lock } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { Slider } from '../components/ui/slider'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { StatTile } from '../components/app/stat-tile'
import { WriteBar } from '../components/app/write-bar'
import { useDeviceStore } from '../state/device-store'
import { useI18n, formatNumber as formatNumberFor, type MessageKey } from '../i18n'
import { capabilityLabel } from '../lib/capability-label'
import { mockConnectionLabel, mockDeviceModel } from '../lib/mock-labels'

const DPI_PRESETS = [800, 1600, 3200, 6400]

/** 演示映射的槽位与动作标记 → 字典键（Main 的 Mock 数据仍保留原标记，界面按当前语言展示）。 */
const SLOT_KEYS: Record<string, MessageKey> = {
  primary: 'demo.mouse.slot.primary',
  middle: 'demo.mouse.slot.middle',
  side1: 'demo.mouse.slot.side1',
  side2: 'demo.mouse.slot.side2',
}
const ACTION_KEYS: Record<string, MessageKey> = {
  '左键': 'demo.mouse.action.left',
  '右键': 'demo.mouse.action.right',
  '中键': 'demo.mouse.action.middle',
  '后退': 'demo.mouse.action.back',
  '前进': 'demo.mouse.action.forward',
}

const SUPPORT_LABEL_KEY: Record<string, MessageKey> = {
  discovered: 'status.discovered',
  identified: 'status.identified',
  connected: 'status.connected',
  readable: 'status.readable',
  writable: 'status.writable',
  readback_verified: 'status.readbackVerified',
  onboard_saved: 'status.onboardSaved',
}

export function MousePage(): React.JSX.Element {
  const { t, language } = useI18n()
  const { devices, mouseKey, mouseDraft, setMouseDraft, applyMouse, mouseFeedback, capabilityOf, valueOf } = useDeviceStore()
  const device = devices.find((item) => item.deviceKey === mouseKey)
  const dpiCap = capabilityOf(mouseKey, 'mouse.dpi')
  const pollingCap = capabilityOf(mouseKey, 'mouse.polling_rate')
  const dpiReadback = valueOf(mouseKey, 'mouse.dpi')
  const pollingReadback = valueOf(mouseKey, 'mouse.polling_rate')
  const mapping = valueOf(mouseKey, 'mouse.button_mapping')
  const options = pollingCap?.options ?? [125, 500, 1000, 8000]
  const unverified = (device?.capabilities ?? [])
    .map((id) => capabilityOf(mouseKey, id))
    .filter((capability) => capability !== undefined && !capability.verified)

  if (!device) {
    return (
      <PageShell title={t('demo.mouse.title')} actions={<Badge tone="warning">{t('demo.badge')}</Badge>}>
        <SectionCard title={t('demo.noDeviceTitle')}>
          <p className="text-caption text-ink-3">{t('demo.mouse.noDeviceHint')}</p>
        </SectionCard>
      </PageShell>
    )
  }

  const mappingRows = typeof mapping === 'string' ? mapping.split(';').map((pair) => pair.split('=')) : []
  const supportLabel = SUPPORT_LABEL_KEY[device.supportStatus] ? t(SUPPORT_LABEL_KEY[device.supportStatus] as MessageKey) : device.supportStatus
  const fmt = (value: number): string => formatNumberFor(language, value)
  const slotLabel = (slot: string, index: number): string => {
    const key = SLOT_KEYS[slot]
    return key ? t(key) : slot || `slot-${index}`
  }
  const actionLabel = (action: string | undefined): string => {
    if (!action) return '—'
    const key = ACTION_KEYS[action]
    return key ? t(key) : action
  }

  return (
    <PageShell
      title={t('demo.mouse.title')}
      actions={
        <>
          <Badge tone="warning">{t('demo.badge')}</Badge>
          <Badge tone="neutral">{device.brand}</Badge>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard
            title={t('demo.dmi')}
            action={<Badge tone="accent">{t('demo.dpiTarget', { value: fmt(mouseDraft.dpi) })}</Badge>}
          >
            <div className="flex flex-wrap items-center gap-2">
              {DPI_PRESETS.map((preset) => (
                <button
                  key={preset}
                  onClick={() => setMouseDraft({ dpi: preset })}
                  className={mouseDraft.dpi === preset ? 'rounded-[9px] border border-accent/40 bg-accent-soft px-3 py-1 text-caption font-medium text-accent-ink' : 'rounded-[9px] border border-line bg-surface px-3 py-1 text-caption text-ink-2 hover:border-line-strong'}
                >
                  {fmt(preset)}
                </button>
              ))}
              <span className="ml-auto text-[11px] text-ink-3">
                {t('demo.dpiCurrent', { value: typeof dpiReadback === 'number' ? fmt(dpiReadback) : '—' })}
              </span>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <Slider
                min={dpiCap?.min ?? 400}
                max={dpiCap?.max ?? 6400}
                step={dpiCap?.step ?? 100}
                value={[mouseDraft.dpi]}
                onValueChange={([value]) => value !== undefined && setMouseDraft({ dpi: value })}
              />
              <Input
                className="tabular h-[30px] w-[92px] text-right"
                value={mouseDraft.dpi}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  if (Number.isFinite(value)) setMouseDraft({ dpi: value })
                }}
              />
              <span className="text-caption text-ink-3">{t('demo.dmi')}</span>
            </div>
          </SectionCard>

          <SectionCard title={t('demo.pollingRate')}>
            <Tabs value={String(mouseDraft.polling)} onValueChange={(value) => setMouseDraft({ polling: Number(value) })}>
              <Segmented>
                {options.map((hz) => (
                  <SegmentedItem key={hz} value={String(hz)}>{hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`}</SegmentedItem>
                ))}
              </Segmented>
            </Tabs>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatTile label={t('demo.targetValue')} value={fmt(mouseDraft.polling)} unit="Hz" tone="accent" />
              <StatTile label={t('demo.readbackValue')} value={typeof pollingReadback === 'number' ? fmt(pollingReadback) : '—'} unit="Hz" tone="success" />
              <StatTile label={t('demo.connection')} value={mockConnectionLabel(t, device.connection).split('·')[0]?.trim() ?? mockConnectionLabel(t, device.connection)} />
            </div>
          </SectionCard>

          <SectionCard title={t('demo.buttonMapping')} action={<Badge tone="outline">{t('status.readOnly')}</Badge>}>
            {mappingRows.length > 0 ? (
              mappingRows.map(([slot, action], index) => (
                <ParameterRow
                  key={`${slot ?? 'slot'}-${index}`}
                  label={slotLabel(slot ?? '', index)}
                  control={<Badge tone="neutral">{actionLabel(action)}</Badge>}
                />
              ))
            ) : (
              <p className="text-caption text-ink-3">{t('demo.noMapping')}</p>
            )}
          </SectionCard>

          <WriteBar feedback={mouseFeedback} onApply={() => void applyMouse()} applyLabel={t('demo.writeAndRead')} />
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title={t('demo.deviceInfo')}>
            <div className="space-y-2.5 text-caption">
              {[
                [t('demo.model'), mockDeviceModel(t, device.deviceKey, device.model)],
                [t('demo.connectionShort'), mockConnectionLabel(t, device.connection)],
                [t('demo.status'), supportLabel],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <span className="text-ink-3">{label}</span>
                  <span className="tabular truncate text-ink">{value}</span>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard title={t('demo.unverifiedCapabilities')} action={<Badge tone="outline">{t('demo.writeNotSupported')}</Badge>}>
            <ul className="space-y-2.5">
              {unverified.length > 0 ? unverified.map((capability) => (
                <li key={capability?.id} className="flex items-start gap-2 rounded-[10px] border border-line/70 bg-surface-2/50 px-3 py-2">
                  <Lock className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
                  <div>
                    <p className="text-caption text-ink-2">{capability ? capabilityLabel(t, capability.id, capability.label) : ''}</p>
                    <p className="text-[11px] text-ink-3">{capability?.access === 'read-only' ? t('status.readOnly') : t('status.unverified')}</p>
                  </div>
                </li>
              )) : <li className="text-caption text-ink-3">{t('demo.none')}</li>}
            </ul>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
