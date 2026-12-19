import { Switch } from '../components/ui/switch'
import { Badge } from '../components/ui/badge'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { useTheme, type ThemeMode } from '../design-system/theme'
import { useHubStore } from '../state/hub-store'

export function SettingsPage(): React.JSX.Element {
  const { mode, setMode } = useTheme()
  const { catalog, applyCatalog } = useHubStore()

  const updateSearch = async (patch: { autoExpand?: boolean; autoOpen?: boolean }): Promise<void> => {
    try {
      const result = await window.deviceAPI.updateCatalogSearch(patch)
      applyCatalog(result.snapshot)
    } catch {
      // 保存失败时保持原开关状态
    }
  }

  return (
    <PageShell title="设置">
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard title="外观">
            <ParameterRow
              label="主题"
              control={
                <Tabs value={mode} onValueChange={(value) => setMode(value as ThemeMode)}>
                  <Segmented>
                    <SegmentedItem value="light">浅色</SegmentedItem>
                    <SegmentedItem value="dark">深色</SegmentedItem>
                    <SegmentedItem value="system">跟随系统</SegmentedItem>
                  </Segmented>
                </Tabs>
              }
            />
            <ParameterRow label="语言" control={<Badge tone="neutral">简体中文</Badge>} />
          </SectionCard>

          <SectionCard title="设备">
            <ParameterRow
              label="搜索时展开分组"
              control={
                <Switch
                  checked={catalog?.search.autoExpand ?? true}
                  onCheckedChange={(checked) => {
                    void updateSearch({ autoExpand: checked })
                  }}
                />
              }
            />
            <ParameterRow
              label="搜索时打开设备页"
              control={
                <Switch
                  checked={catalog?.search.autoOpen ?? false}
                  onCheckedChange={(checked) => {
                    void updateSearch({ autoOpen: checked })
                  }}
                />
              }
            />
          </SectionCard>

          <SectionCard title="启动与行为">
            <ParameterRow label="开机启动" control={<Badge tone="outline">暂未开放</Badge>} />
            <ParameterRow label="最小化到托盘" control={<Badge tone="outline">暂未开放</Badge>} />
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title="关于">
            <div className="space-y-2 text-caption">
              <div className="flex justify-between"><span className="text-ink-3">版本</span><span className="tabular">0.1.0</span></div>
              <div className="flex justify-between"><span className="text-ink-3">数据</span><span>仅保存在本机</span></div>
            </div>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
