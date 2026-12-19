import { Lock } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '../components/ui/badge'
import { Switch } from '../components/ui/switch'
import { Slider } from '../components/ui/slider'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { StatTile } from '../components/app/stat-tile'
import { WriteBar } from '../components/app/write-bar'
import { KeyboardLayout } from './keyboard-layout'
import { useDeviceStore } from '../state/device-store'
import { useI18n } from '../i18n'
import { capabilityLabel } from '../lib/capability-label'

export function KeyboardPage(): React.JSX.Element {
  const { t } = useI18n()
  const { devices, keyboardKey, keyboardDraft, setKeyboardDraft, applyKeyboard, keyboardFeedback, capabilityOf, valueOf } = useDeviceStore()
  const [selectedKey, setSelectedKey] = useState('W')
  const device = devices.find((item) => item.deviceKey === keyboardKey)
  const actuationCap = capabilityOf(keyboardKey, 'keyboard.actuation')
  const capabilities = (device?.capabilities ?? [])
    .map((id) => capabilityOf(keyboardKey, id))
    .filter((capability) => capability !== undefined)
  const actuationReadback = valueOf(keyboardKey, 'keyboard.actuation')
  const rapidReadback = valueOf(keyboardKey, 'keyboard.rapid_trigger')

  if (!device) {
    return (
      <PageShell title={t('demo.keyboard.title')} actions={<Badge tone="warning">{t('demo.badge')}</Badge>}>
        <SectionCard title={t('demo.noDeviceTitle')}>
          <p className="text-caption text-ink-3">{t('demo.keyboard.noDeviceHint')}</p>
        </SectionCard>
      </PageShell>
    )
  }

  return (
    <PageShell
      title={t('demo.keyboard.title')}
      actions={
        <>
          <Badge tone="warning">{t('demo.badge')}</Badge>
          <Badge tone="neutral">{device.brand}</Badge>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard title={t('demo.keyboard.layout')} action={<Badge tone="outline">{t('demo.keyboard.sample')}</Badge>}>
            <KeyboardLayout selectedKey={selectedKey} onSelect={setSelectedKey} />
            <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-ink-3">
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-line bg-surface-2" />{t('demo.keyboard.normalKey')}</span>
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-line bg-surface-3" />{t('demo.keyboard.modifierKey')}</span>
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-accent/40 bg-accent-soft" />{t('demo.keyboard.selectedKey')}</span>
              <span className="ml-auto">{t('demo.keyboard.selectedValue', { key: selectedKey })}</span>
            </div>
          </SectionCard>

          <SectionCard title={t('demo.keyboard.keyParams', { key: selectedKey })} action={<Badge tone="accent">{t('demo.keyboard.keyboardLevel')}</Badge>}>
            <div className="space-y-1">
              <ParameterRow
                label={t('demo.keyboard.actuation')}
                hint={<span className="tabular text-[11px] text-ink-3">{t('demo.keyboard.actuationRange', { min: actuationCap?.min ?? 0.1, max: actuationCap?.max ?? 4, step: actuationCap?.step ?? 0.1 })}</span>}
                control={
                  <div className="flex items-center gap-3">
                    <Slider
                      className="w-[220px]"
                      min={actuationCap?.min ?? 0.1}
                      max={actuationCap?.max ?? 4}
                      step={actuationCap?.step ?? 0.1}
                      value={[keyboardDraft.actuation]}
                      onValueChange={([value]) => value !== undefined && setKeyboardDraft({ actuation: value })}
                    />
                    <span className="tabular w-[64px] text-right text-caption font-medium text-ink">{keyboardDraft.actuation.toFixed(1)} mm</span>
                  </div>
                }
              />
              <ParameterRow
                label={t('demo.keyboard.rapidTrigger')}
                control={<Switch checked={keyboardDraft.rapidTrigger} onCheckedChange={(checked) => setKeyboardDraft({ rapidTrigger: checked })} />}
              />
              <ParameterRow
                label={t('demo.keyboard.rtSensitivity')}
                control={<Badge tone="outline"><Lock className="size-3" />{t('status.unverified')}</Badge>}
              />
            </div>
          </SectionCard>

          <WriteBar feedback={keyboardFeedback} onApply={() => void applyKeyboard()} applyLabel={t('demo.writeAndRead')} />
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title={t('demo.keyboard.keyboardState')}>
            <div className="grid grid-cols-2 gap-3">
              <StatTile label={t('demo.keyboard.actuationTarget')} value={keyboardDraft.actuation.toFixed(1)} unit="mm" tone="accent" />
              <StatTile label={t('demo.keyboard.actuationReadback')} value={typeof actuationReadback === 'number' ? actuationReadback.toFixed(1) : '—'} unit="mm" tone="success" />
              <StatTile label={t('demo.keyboard.rtTarget')} value={keyboardDraft.rapidTrigger ? t('demo.on') : t('demo.off')} tone={keyboardDraft.rapidTrigger ? 'success' : 'neutral'} />
              <StatTile label={t('demo.keyboard.rtReadback')} value={typeof rapidReadback === 'boolean' ? (rapidReadback ? t('demo.on') : t('demo.off')) : '—'} />
            </div>
          </SectionCard>

          <SectionCard title={t('demo.keyboard.capabilities')}>
            <ul className="space-y-2">
              {capabilities.map((capability) => (
                <li key={capability?.id} className="flex items-start justify-between gap-3 border-b border-line/70 py-2 last:border-b-0">
                  <p className={capability?.verified ? 'text-caption font-medium text-ink' : 'text-caption font-medium text-ink-3'}>{capability ? capabilityLabel(t, capability.id, capability.label) : ''}</p>
                  {capability?.verified ? (
                    <Badge tone="success" className="shrink-0">{t('status.verified')}</Badge>
                  ) : (
                    <Badge tone="outline" className="shrink-0"><Lock className="size-3" />{t('status.unverified')}</Badge>
                  )}
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
