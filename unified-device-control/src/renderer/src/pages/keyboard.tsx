import { Info, Lock } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Switch } from '../components/ui/switch'
import { Slider } from '../components/ui/slider'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { StatTile } from '../components/app/stat-tile'
import { WriteBar } from '../components/app/write-bar'
import { KeyboardLayout } from './keyboard-layout'
import { useMockStore } from '../state/mock-store'

const CAPABILITY_ROWS = [
  { label: '触发点（逐键）', state: 'verified', detail: '已读取验证 · 0.1–4.0 mm / 0.1 mm' },
  { label: '快速触发（RT）', state: 'verified', detail: '已读取验证 · 灵敏度 0.1–1.0 mm' },
  { label: 'DKS 动态键程', state: 'unverified', detail: '未验证：缺少协议证据' },
  { label: 'SOCD 清洁', state: 'unverified', detail: '未验证：缺少协议证据' },
  { label: '键位映射', state: 'unverified', detail: '未验证：布局矩阵未确认' },
] as const

export function KeyboardPage(): React.JSX.Element {
  const { keyboard, updateKeyboard, applyKeyboard, keyboardFeedback } = useMockStore()

  return (
    <PageShell
      title="磁轴键盘控制"
      description="逐键触发点与快速触发；键盘布局为示例矩阵，未做实机验证。"
      actions={
        <>
          <Badge tone="warning">布局未验证</Badge>
          <Badge tone="neutral">Aero 75</Badge>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard
            title="键盘布局"
            description="点击按键选择要配置的键；示例 65% 布局，S6 将按真实矩阵替换"
            action={<Badge tone="outline">Mock 布局</Badge>}
          >
            <KeyboardLayout selectedKey={keyboard.selectedKey} onSelect={(key) => updateKeyboard({ selectedKey: key })} />
            <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-ink-3">
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-line bg-surface-2" />常规键</span>
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-line bg-surface-3" />修饰键</span>
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-accent/40 bg-accent-soft" />已选择</span>
              <span className="ml-auto">已选择：<span className="font-medium text-ink">{keyboard.selectedKey}</span></span>
            </div>
          </SectionCard>

          <SectionCard
            title={`按键参数 · ${keyboard.selectedKey}`}
            description="逐键独立参数；切换按键不会影响其他键"
            action={<Badge tone="accent">逐键生效</Badge>}
          >
            <div className="space-y-1">
              <ParameterRow
                label="触发点"
                description="按下深度到达该值即触发"
                hint={<span className="tabular text-[11px] text-ink-3">范围 0.1–4.0 mm · 步进 0.1 mm</span>}
                control={
                  <div className="flex items-center gap-3">
                    <Slider
                      className="w-[220px]"
                      min={0.1}
                      max={4}
                      step={0.1}
                      value={[keyboard.actuation]}
                      onValueChange={([value]) => value !== undefined && updateKeyboard({ actuation: value })}
                    />
                    <span className="tabular w-[64px] text-right text-caption font-medium text-ink">
                      {keyboard.actuation.toFixed(1)} mm
                    </span>
                  </div>
                }
              />
              <ParameterRow
                label="快速触发（Rapid Trigger）"
                description="松开即重置，适合连续按键"
                control={<Switch checked={keyboard.rapidTrigger} onCheckedChange={(checked) => updateKeyboard({ rapidTrigger: checked })} />}
              />
              <ParameterRow
                label="RT 灵敏度"
                description="触发与重置之间的最小位移差"
                control={
                  <div className="flex items-center gap-3">
                    <Slider
                      className="w-[220px]"
                      min={0.1}
                      max={1}
                      step={0.05}
                      disabled={!keyboard.rapidTrigger}
                      value={[keyboard.rtSensitivity]}
                      onValueChange={([value]) => value !== undefined && updateKeyboard({ rtSensitivity: value })}
                    />
                    <span className="tabular w-[64px] text-right text-caption font-medium text-ink">
                      {keyboard.rtSensitivity.toFixed(2)} mm
                    </span>
                  </div>
                }
              />
            </div>
          </SectionCard>

          <WriteBar feedback={keyboardFeedback} onApply={applyKeyboard} applyLabel="写入触发点并回读" />
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title="键盘状态" description="当前读取结果">
            <div className="grid grid-cols-2 gap-3">
              <StatTile label="触发点" value={keyboard.actuation.toFixed(1)} unit="mm" tone="accent" />
              <StatTile label="RT" value={keyboard.rapidTrigger ? '开启' : '关闭'} tone={keyboard.rapidTrigger ? 'success' : 'neutral'} />
              <StatTile label="灵敏度" value={keyboard.rtSensitivity.toFixed(2)} unit="mm" />
              <StatTile label="连接" value="USB-C" hint="有线" />
            </div>
          </SectionCard>

          <SectionCard title="能力矩阵" description="未验证 ≠ 不支持，需要协议证据后再开放">
            <ul className="space-y-2">
              {CAPABILITY_ROWS.map((row) => (
                <li key={row.label} className="flex items-start justify-between gap-3 border-b border-line/70 py-2 last:border-b-0">
                  <div>
                    <p className={row.state === 'verified' ? 'text-caption font-medium text-ink' : 'text-caption font-medium text-ink-3'}>
                      {row.label}
                    </p>
                    <p className="text-[11px] text-ink-3">{row.detail}</p>
                  </div>
                  {row.state === 'verified' ? (
                    <Badge tone="success" className="shrink-0">已验证</Badge>
                  ) : (
                    <Badge tone="outline" className="shrink-0">
                      <Lock className="size-3" />
                      未验证
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          </SectionCard>

          <div className="flex items-start gap-2 rounded-[14px] border border-line bg-surface-2/60 px-3.5 py-3 text-caption text-ink-2">
            <Info className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            <p>键盘布局与按键矩阵需与实机一致才能写入；未验证映射一律不提交。</p>
          </div>
        </div>
      </div>
    </PageShell>
  )
}
