import { ExternalLink, Globe, ShieldCheck, Slash } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { MOCK_HUBS } from '../data/mock'

export function HubPage(): React.JSX.Element {
  return (
    <PageShell
      title="官方 Hub"
      description="独立隔离的原厂网页工具回退入口；不计入自研协议支持数量，也不向页面暴露任何本地能力。"
      actions={<Badge tone="warning">S8 接入前仅展示</Badge>}
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-9">
          <div className="flex flex-wrap items-start gap-4 rounded-card border border-accent/20 bg-accent-soft/60 p-5">
            <span className="flex size-[38px] shrink-0 items-center justify-center rounded-[12px] bg-surface text-accent">
              <ShieldCheck className="size-[19px]" />
            </span>
            <div className="min-w-[220px] flex-1">
              <p className="text-body font-semibold text-ink">隔离回退链路的四条硬约束</p>
              <ul className="mt-2 grid gap-1.5 text-caption text-ink-2 sm:grid-cols-2">
                <li>独立 WebContentsView 与独立 Session</li>
                <li>精确 origin 白名单，离开即阻断</li>
                <li>无 Node integration、无任意 IPC</li>
                <li>设备权限默认拒绝，仅按需放行</li>
              </ul>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {MOCK_HUBS.map((hub) => (
              <SectionCard
                key={hub.id}
                title={hub.brand}
                description={hub.modelScope}
                action={<Badge tone="outline">未核验</Badge>}
              >
                <div className="space-y-2.5 text-caption">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-ink-3">来源域名</span>
                    <span className="font-mono text-ink">{hub.origin}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-ink-3">权限需求</span>
                    <span className="text-ink">{hub.permission}</span>
                  </div>
                </div>
                <div className="mt-4 flex items-center gap-2">
                  <Button size="sm" variant="secondary" disabled>
                    <ExternalLink className="size-3.5" />
                    打开 Hub
                  </Button>
                  <span className="text-[11px] text-ink-3">S8 接入隔离窗口后启用</span>
                </div>
              </SectionCard>
            ))}
          </div>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <SectionCard title="核验清单" description="上线前必须人工确认">
            <ul className="space-y-2 text-caption text-ink-2">
              {['域名归属与证书', '适用设备清单', 'WebHID 权限行为', '离开白名单后的阻断方式'].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Globe className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </SectionCard>
          <SectionCard title="不会发生的事" description="安全边界">
            <ul className="space-y-2 text-caption text-ink-2">
              {['页面对话框访问本地文件', '页面调用应用私有设备 API', '页面注入任意 IPC', '应用窗口与 Hub 共享 Session'].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Slash className="mt-0.5 size-3.5 shrink-0 text-danger" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
