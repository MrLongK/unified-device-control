import { Info, Lock } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Input } from '../components/ui/input'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select'
import { Slider } from '../components/ui/slider'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { StatTile } from '../components/app/stat-tile'
import { WriteBar } from '../components/app/write-bar'
import { useMockStore } from '../state/mock-store'
import { formatNumber } from '../lib/utils'

const POLLING_OPTIONS = [125, 500, 1000, 8000]
const BUTTON_SLOTS = [
  { id: 'primary', label: '左键' },
  { id: 'middle', label: '中键' },
  { id: 'side1', label: '侧键 1' },
  { id: 'side2', label: '侧键 2' },
]
const BUTTON_ACTIONS = ['左键', '右键', '中键', '前进', '后退', '复制', '粘贴', '宏（未验证）', '禁用']

export function MousePage(): React.JSX.Element {
  const { mouse, updateMouse, applyMouse, mouseFeedback } = useMockStore()

  return (
    <PageShell
      title="鼠标控制"
      description="DPI 档位、回报率与按键映射；写入后由设备回读确认。"
      actions={
        <>
          <Badge tone="success">回读已验证</Badge>
          <Badge tone="neutral">Nova X1</Badge>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard
            title="DPI 档位"
            description="拖动滑块调整各档位；数值与设备真实范围同步（Mock 范围 400–6400，步进 100）"
            action={<Badge tone="accent">当前档位 {mouse.activeStage + 1}</Badge>}
          >
            <Tabs value={String(mouse.activeStage)} onValueChange={(value) => updateMouse({ activeStage: Number(value) })}>
              <Segmented className="mb-4">
                {mouse.stages.map((dpi, index) => (
                  <SegmentedItem key={index} value={String(index)}>
                    档位 {index + 1} · {formatNumber(dpi)}
                  </SegmentedItem>
                ))}
              </Segmented>

              <div className="space-y-2.5">
                {mouse.stages.map((dpi, index) => {
                  const active = index === mouse.activeStage
                  return (
                    <div
                      key={index}
                      className={
                        active
                          ? 'flex items-center gap-3 rounded-[12px] border border-accent/25 bg-accent-soft/50 px-3 py-2.5'
                          : 'flex items-center gap-3 rounded-[12px] px-3 py-2.5'
                      }
                    >
                      <button
                        onClick={() => updateMouse({ activeStage: index })}
                        className={
                          active
                            ? 'w-[68px] shrink-0 rounded-[8px] bg-accent px-2 py-1 text-caption font-medium text-white'
                            : 'w-[68px] shrink-0 rounded-[8px] border border-line bg-surface px-2 py-1 text-caption text-ink-2 hover:border-line-strong'
                        }
                      >
                        档位 {index + 1}
                      </button>
                      <Slider
                        min={400}
                        max={6400}
                        step={100}
                        value={[dpi]}
                        onValueChange={([value]) => {
                          if (value === undefined) return
                          const next = [...mouse.stages]
                          next[index] = value
                          updateMouse({ stages: next })
                        }}
                      />
                      <div className="flex w-[110px] shrink-0 items-center gap-1.5">
                        <Input
                          className="tabular h-[30px] text-right"
                          value={dpi}
                          onChange={(event) => {
                            const value = Number(event.target.value)
                            if (!Number.isFinite(value)) return
                            const next = [...mouse.stages]
                            next[index] = Math.min(6400, Math.max(400, Math.round(value / 100) * 100))
                            updateMouse({ stages: next })
                          }}
                        />
                        <span className="text-caption text-ink-3">DPI</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </Tabs>
          </SectionCard>

          <SectionCard title="回报率" description="设备侧仅支持列出档位；高于 1000 Hz 需 USB 直连">
            <Tabs value={String(mouse.polling)} onValueChange={(value) => updateMouse({ polling: Number(value) })}>
              <Segmented>
                {POLLING_OPTIONS.map((hz) => (
                  <SegmentedItem key={hz} value={String(hz)}>
                    {hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`}
                  </SegmentedItem>
                ))}
              </Segmented>
            </Tabs>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatTile label="目标值" value={formatNumber(mouse.polling)} unit="Hz" tone="accent" />
              <StatTile label="回读值" value={formatNumber(mouse.polling)} unit="Hz" tone="success" hint="Mock 一致" />
              <StatTile label="连接方式" value="2.4 GHz" hint="接收器直连" />
              <StatTile label="链路抖动" value="±0.6" unit="ms" hint="采样 60 s" />
            </div>
          </SectionCard>

          <SectionCard title="按键映射" description="未验证动作以灰色禁用，避免写入未确认语义">
            {BUTTON_SLOTS.map((slot) => (
              <ParameterRow
                key={slot.id}
                label={slot.label}
                description={slot.id === 'primary' ? '主键映射固定为左键，不可修改' : '选择该按键触发的动作'}
                control={
                  <div className="w-[180px]">
                    <Select
                      value={mouse.buttons[slot.id]}
                      onValueChange={(value) => updateMouse({ buttons: { ...mouse.buttons, [slot.id]: value } })}
                      disabled={slot.id === 'primary'}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {BUTTON_ACTIONS.map((action) => (
                          <SelectItem key={action} value={action} disabled={action === '宏（未验证）'}>
                            {action}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                }
              />
            ))}
          </SectionCard>

          <WriteBar feedback={mouseFeedback} onApply={applyMouse} />
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title="设备信息" description="只读枚举与固件信息">
            <div className="space-y-2.5 text-caption">
              {[
                ['型号', 'X1-W 无线鼠标'],
                ['连接', '2.4 GHz · Nova RX'],
                ['固件', '1.4.2'],
                ['接口', 'Usage 0x0001:0x0002 · IF 2'],
                ['电量', '78%'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <span className="text-ink-3">{label}</span>
                  <span className="tabular text-ink">{value}</span>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="未验证能力"
            description="只读展示；写入入口保持锁定"
            action={<Badge tone="outline">锁定</Badge>}
          >
            <ul className="space-y-2.5">
              {[
                ['LOD 静默高度', '需要厂商文档或抓包证据'],
                ['表面校准', '写入语义未确认'],
                ['宏与组合键', '不进入首版范围'],
              ].map(([title, detail]) => (
                <li key={title} className="flex items-start gap-2 rounded-[10px] border border-line/70 bg-surface-2/50 px-3 py-2">
                  <Lock className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
                  <div>
                    <p className="text-caption text-ink-2">{title}</p>
                    <p className="text-[11px] text-ink-3">{detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </SectionCard>

          <div className="flex items-start gap-2 rounded-[14px] border border-line bg-surface-2/60 px-3.5 py-3 text-caption text-ink-2">
            <Info className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            <p>Mock 模式不会打开设备接口。真实写入在 S6 依据已验证协议执行，并强制回读。</p>
          </div>
        </div>
      </div>
    </PageShell>
  )
}
