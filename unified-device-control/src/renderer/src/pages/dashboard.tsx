import { ArrowRight, CheckCircle2, CircleDot, Mouse, Radio, ShieldCheck, Keyboard, Zap, Clock3 } from 'lucide-react'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { StatTile } from '../components/app/stat-tile'
import { DeviceGlyph } from '../components/app/device-glyph'
import { MOCK_ACTIVITY, SUPPORT_STATUS_LABEL, type SupportStatusKey } from '../data/mock'
import { useMockStore } from '../state/mock-store'
import { formatNumber } from '../lib/utils'
import type { RouteId } from '../app/routes'

const LADDER: SupportStatusKey[] = [
  'discovered',
  'identified',
  'connected',
  'readable',
  'writable',
  'readback_verified',
  'onboard_saved',
]

export function DashboardPage({ onNavigate }: { onNavigate: (route: RouteId) => void }): React.JSX.Element {
  const { devices, profiles, mouse } = useMockStore()
  const mouseDevice = devices.find((device) => device.kind === 'mouse')
  const keyboardDevice = devices.find((device) => device.kind === 'keyboard')
  const receiver = devices.find((device) => device.kind === 'receiver')
  const activeProfile = profiles.find((profile) => profile.active)
  const reached = LADDER.indexOf(mouseDevice?.status ?? 'connected')

  return (
    <PageShell
      title="设备首页"
      description="已连接设备、验证状态与最近一次读写结果。所有数据为 Mock 演示，不代表真实型号支持声明。"
      actions={
        <>
          <Badge tone="neutral">只读诊断已开启</Badge>
          <Button size="sm" onClick={() => onNavigate('mouse')}>
            打开主设备控制
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <div className="grid grid-cols-3 gap-4">
            {[mouseDevice, keyboardDevice, receiver].filter(Boolean).map((device) => (
              <button
                key={device!.id}
                onClick={() => onNavigate(device!.kind === 'keyboard' ? 'keyboard' : 'mouse')}
                className="group flex items-center gap-3 rounded-card border border-line bg-surface p-4 text-left shadow-card transition-transform duration-150 hover:-translate-y-0.5"
              >
                <DeviceGlyph kind={device!.kind} />
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-body font-semibold text-ink">
                    <StatusDot tone={device!.status === 'readback_verified' ? 'success' : 'accent'} />
                    {device!.name}
                  </p>
                  <p className="mt-0.5 truncate text-caption text-ink-3">{device!.model}</p>
                </div>
              </button>
            ))}
          </div>

          <SectionCard
            title="主设备"
            description="当前控制对象与最近一次回读验证结果"
            action={<Badge tone="success">回读已验证</Badge>}
          >
            <div className="flex flex-wrap items-start gap-5">
              <DeviceGlyph kind="mouse" className="size-[54px] rounded-[16px]" />
              <div className="min-w-[200px] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[19px] font-semibold tracking-[-0.02em]">{mouseDevice?.name ?? 'Nova X1'}</h2>
                  <Badge tone="neutral">{mouseDevice?.connection}</Badge>
                  <Badge tone="accent">固件 {mouseDevice?.firmware}</Badge>
                </div>
                <p className="mt-1 text-caption text-ink-3">{mouseDevice?.model} · 电量 {mouseDevice?.battery}%</p>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <StatTile label={`DPI · 档位 ${mouse.activeStage + 1}`} value={formatNumber(mouse.stages[mouse.activeStage] ?? 1600)} tone="accent" />
                  <StatTile label="回报率" value={formatNumber(mouse.polling)} unit="Hz" />
                  <StatTile label="触发点" value="0.8" unit="mm" hint="键盘" />
                  <StatTile label="当前配置" value={activeProfile?.name ?? '未选择'} />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Button size="sm" variant="primary" onClick={() => onNavigate('mouse')}>
                  进入控制
                  <ArrowRight className="size-3.5" />
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onNavigate('profiles')}>
                  切换配置
                </Button>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="验证阶梯"
            description="只有到达「回读已验证」才视为可写入完成；其余状态仅供展示"
            action={<Badge tone="neutral">鼠标 · Nova X1</Badge>}
          >
            <div className="flex items-center">
              {LADDER.map((status, index) => {
                const done = index <= reached
                const current = index === reached
                return (
                  <div key={status} className="flex flex-1 items-center last:flex-none">
                    <div className="flex flex-col items-center gap-1.5">
                      <span
                        className={
                          current
                            ? 'flex size-[22px] items-center justify-center rounded-full bg-accent text-white'
                            : done
                              ? 'flex size-[22px] items-center justify-center rounded-full bg-success-soft text-success'
                              : 'flex size-[22px] items-center justify-center rounded-full border border-line bg-surface-2 text-ink-3'
                        }
                      >
                        {done && !current ? <CheckCircle2 className="size-3.5" /> : <CircleDot className="size-3" />}
                      </span>
                      <span className={current ? 'text-[11px] font-medium text-accent-ink' : 'text-[11px] text-ink-3'}>
                        {SUPPORT_STATUS_LABEL[status]}
                      </span>
                    </div>
                    {index < LADDER.length - 1 && (
                      <div className={`mx-2 mb-4 h-px flex-1 ${done ? 'bg-success/40' : 'bg-line'}`} />
                    )}
                  </div>
                )
              })}
            </div>
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title="最近活动" description="写入与回读记录" action={<Badge tone="outline">3 条</Badge>}>
            <ul className="space-y-3">
              {MOCK_ACTIVITY.map((item) => (
                <li key={item.id} className="flex gap-2.5">
                  <StatusDot tone={item.tone === 'success' ? 'success' : item.tone === 'warning' ? 'warning' : 'neutral'} />
                  <div className="min-w-0 flex-1">
                    <p className="text-caption font-medium text-ink">{item.title}</p>
                    <p className="mt-0.5 truncate text-[11px] text-ink-3">{item.detail}</p>
                  </div>
                  <span className="shrink-0 text-[11px] text-ink-3">{item.time}</span>
                </li>
              ))}
            </ul>
            <button className="mt-3 flex items-center gap-1 text-caption text-accent hover:underline" onClick={() => onNavigate('settings')}>
              <Clock3 className="size-3.5" />
              查看诊断日志
            </button>
          </SectionCard>

          <SectionCard title="安全边界" description="写入路径的硬性约束">
            <ul className="space-y-2.5 text-caption text-ink-2">
              {[
                ['未验证型号不进入写入路径', ShieldCheck],
                ['写入后必须回读目标值并比对', CheckCircle2],
                ['未知设备只读，不做探测性命令', Zap],
                ['官方 Hub 隔离运行，不计入自研支持', Radio],
              ].map(([text, Icon]) => (
                <li key={text as string} className="flex items-start gap-2">
                  {(() => {
                    const Component = Icon as typeof ShieldCheck
                    return <Component className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
                  })()}
                  <span>{text as string}</span>
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard title="设备提示" description="需要人工确认的项">
            <div className="flex items-start gap-2 rounded-[12px] border border-warning/25 bg-warning-soft px-3 py-2.5 text-caption text-warning">
              <Keyboard className="mt-0.5 size-3.5 shrink-0" />
              <p>Aero 75 当前为只读状态，触发点写入需 S6 的实机回读证据后才能开放。</p>
            </div>
            <button className="mt-3 flex items-center gap-1 text-caption text-accent hover:underline" onClick={() => onNavigate('library')}>
              <Mouse className="size-3.5" />
              查看设备库
            </button>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
