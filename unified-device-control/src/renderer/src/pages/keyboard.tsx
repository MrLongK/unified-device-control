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

export function KeyboardPage(): React.JSX.Element {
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
      <PageShell title="磁轴键盘" actions={<Badge tone="warning">演示数据</Badge>}>
        <SectionCard title="无设备">
          <p className="text-caption text-ink-3">请连接键盘，或在诊断页切换演示设备状态后重试。</p>
        </SectionCard>
      </PageShell>
    )
  }

  return (
    <PageShell
      title="磁轴键盘"
      actions={
        <>
          <Badge tone="warning">演示数据</Badge>
          <Badge tone="neutral">{device.brand}</Badge>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard title="键盘布局" action={<Badge tone="outline">示例</Badge>}>
            <KeyboardLayout selectedKey={selectedKey} onSelect={setSelectedKey} />
            <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-ink-3">
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-line bg-surface-2" />常规键</span>
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-line bg-surface-3" />修饰键</span>
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-accent/40 bg-accent-soft" />已选择</span>
              <span className="ml-auto">已选择：<span className="font-medium text-ink">{selectedKey}</span></span>
            </div>
          </SectionCard>

          <SectionCard title={`按键参数 · ${selectedKey}`} action={<Badge tone="accent">整机</Badge>}>
            <div className="space-y-1">
              <ParameterRow
                label="触发点"
                hint={<span className="tabular text-[11px] text-ink-3">范围 {actuationCap?.min ?? 0.1}–{actuationCap?.max ?? 4} mm · 步进 {actuationCap?.step ?? 0.1} mm</span>}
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
                label="快速触发"
                control={<Switch checked={keyboardDraft.rapidTrigger} onCheckedChange={(checked) => setKeyboardDraft({ rapidTrigger: checked })} />}
              />
              <ParameterRow
                label="RT 灵敏度"
                control={<Badge tone="outline"><Lock className="size-3" />未验证</Badge>}
              />
            </div>
          </SectionCard>

          <WriteBar feedback={keyboardFeedback} onApply={() => void applyKeyboard()} applyLabel="写入并回读" />
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title="键盘状态">
            <div className="grid grid-cols-2 gap-3">
              <StatTile label="触发点目标" value={keyboardDraft.actuation.toFixed(1)} unit="mm" tone="accent" />
              <StatTile label="回读触发点" value={typeof actuationReadback === 'number' ? actuationReadback.toFixed(1) : '—'} unit="mm" tone="success" />
              <StatTile label="RT 目标" value={keyboardDraft.rapidTrigger ? '开启' : '关闭'} tone={keyboardDraft.rapidTrigger ? 'success' : 'neutral'} />
              <StatTile label="RT 回读" value={typeof rapidReadback === 'boolean' ? (rapidReadback ? '开启' : '关闭') : '—'} />
            </div>
          </SectionCard>

          <SectionCard title="能力">
            <ul className="space-y-2">
              {capabilities.map((capability) => (
                <li key={capability?.id} className="flex items-start justify-between gap-3 border-b border-line/70 py-2 last:border-b-0">
                  <p className={capability?.verified ? 'text-caption font-medium text-ink' : 'text-caption font-medium text-ink-3'}>{capability?.label}</p>
                  {capability?.verified ? (
                    <Badge tone="success" className="shrink-0">已验证</Badge>
                  ) : (
                    <Badge tone="outline" className="shrink-0"><Lock className="size-3" />未验证</Badge>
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
