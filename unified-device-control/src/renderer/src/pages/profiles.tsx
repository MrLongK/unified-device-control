import { useState } from 'react'
import { Copy, Download, MoreHorizontal, Plus, Upload } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { IconButton } from '../components/ui/icon-button'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { MOCK_PROFILES, type MockProfile } from '../data/mock'
import { useDeviceStore } from '../state/device-store'

export function ProfilesPage(): React.JSX.Element {
  const { devices } = useDeviceStore()
  const [profiles, setProfiles] = useState<MockProfile[]>(MOCK_PROFILES)
  const [message, setMessage] = useState<string | null>(null)
  const deviceLabel = (deviceKey: string): string => devices.find((device) => device.deviceKey === deviceKey)?.model ?? '未知设备'

  const apply = (id: string): void => {
    setProfiles((current) => current.map((profile) => ({ ...profile, active: profile.id === id })))
    const target = profiles.find((profile) => profile.id === id)
    setMessage(`已应用「${target?.name ?? id}」（Mock：未写入真实设备）`)
  }

  return (
    <PageShell
      title="配置中心"
      description="配置档案按设备与用途分组；应用仍只是本地演示，真实写入需回读确认。"
      actions={
        <>
          <Button size="sm" variant="ghost"><Upload className="size-3.5" />导入</Button>
          <Button size="sm" variant="secondary"><Download className="size-3.5" />导出</Button>
          <Button size="sm" variant="primary" onClick={() => setMessage('新建配置需要设备当前参数快照（Mock 演示，未落库）')}>
            <Plus className="size-3.5" />新建配置
          </Button>
        </>
      }
    >
      {message && (
        <div className="mb-4 rounded-[14px] border border-accent/25 bg-accent-soft px-4 py-2.5 text-caption text-accent-ink">{message}</div>
      )}
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 xl:col-span-9">
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {profiles.map((profile) => (
              <SectionCard
                key={profile.id}
                title={profile.name}
                description={`${deviceLabel(profile.deviceKey)} · ${profile.updatedAt}`}
                action={
                  <div className="flex items-center gap-1">
                    {profile.active && <Badge tone="success">当前</Badge>}
                    <IconButton aria-label="配置菜单"><MoreHorizontal className="size-4" /></IconButton>
                  </div>
                }
              >
                <div className="flex flex-wrap gap-1.5">
                  {profile.summary.map((item) => <Badge key={item} tone="neutral">{item}</Badge>)}
                </div>
                <div className="mt-4 flex items-center gap-2">
                  <Button size="sm" variant={profile.active ? 'soft' : 'primary'} onClick={() => apply(profile.id)}>
                    {profile.active ? '已应用' : '应用配置'}
                  </Button>
                  <Button size="sm" variant="ghost"><Copy className="size-3.5" />复制</Button>
                </div>
              </SectionCard>
            ))}

            <button
              onClick={() => setMessage('新建配置需要设备当前参数快照（Mock 演示，未落库）')}
              className="flex min-h-[168px] flex-col items-center justify-center gap-2 rounded-card border border-dashed border-line-strong bg-surface/40 text-ink-3 transition-colors hover:border-accent/40 hover:text-accent-ink"
            >
              <Plus className="size-5" />
              <span className="text-caption">从当前设备快照新建配置</span>
            </button>
          </div>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <SectionCard title="适用性说明" description="配置与型号绑定">
            <ul className="space-y-2.5 text-caption text-ink-2">
              <li>配置记录设备能力快照，换型号时逐项校验。</li>
              <li>导入时校验 schemaVersion 与参数范围。</li>
              <li>跨设备复制会标记「需重新验证」。</li>
              <li>导出内容不包含原始 HID 报文。</li>
            </ul>
          </SectionCard>
          <SectionCard title="存储" description="本地持久化（S4+ 接入）">
            <div className="space-y-2 text-caption">
              <div className="flex justify-between"><span className="text-ink-3">配置数量</span><span className="tabular">{profiles.length}</span></div>
              <div className="flex justify-between"><span className="text-ink-3">存储位置</span><span>本地 SQLite</span></div>
              <div className="flex justify-between"><span className="text-ink-3">导入格式</span><span>JSON + schema</span></div>
            </div>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
