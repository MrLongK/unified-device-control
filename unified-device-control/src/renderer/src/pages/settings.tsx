import { Switch } from '../components/ui/switch'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { ResourcePanel } from '../components/app/resource-panel'
import { AdapterPanel } from '../components/app/adapter-panel'
import { useTheme, type ThemeMode } from '../design-system/theme'
import { useHubStore } from '../state/hub-store'
import { useAppSettings } from '../state/settings-store'
import { useDemoMode, setDemoModeEnabled } from '../lib/demo-mode'
import { LANGUAGES, LANGUAGE_LABELS, translateMessage, useI18n, type Language } from '../i18n'
import type { SettingsPatch } from '@shared/contracts'

export function SettingsPage(): React.JSX.Element {
  const { t } = useI18n()
  const { mode, setMode } = useTheme()
  const { catalog, applyCatalog } = useHubStore()
  const demoMode = useDemoMode()
  const { settings, loading, error, saving, issue, update } = useAppSettings()
  const language: Language = settings?.language ?? 'zh-Hans'

  const updateSearch = async (patch: { autoExpand?: boolean; autoOpen?: boolean }): Promise<void> => {
    try {
      const result = await window.deviceAPI.updateCatalogSearch(patch)
      applyCatalog(result.snapshot)
    } catch {
      // 保存失败时保持原开关状态
    }
  }

  const change = (patch: SettingsPatch): void => {
    void update(patch)
  }

  return (
    <PageShell title={t('settings.title')}>
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          {(error || issue) && (
            <div className="rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-2.5 text-caption text-danger">
              {translateMessage(t, issue ?? error)}
            </div>
          )}

          <SectionCard title={t('settings.appearance')}>
            <ParameterRow
              label={t('settings.theme')}
              control={
                <Tabs value={mode} onValueChange={(value) => setMode(value as ThemeMode)}>
                  <Segmented aria-label={t('settings.theme')}>
                    <SegmentedItem value="light">{t('settings.themeLight')}</SegmentedItem>
                    <SegmentedItem value="dark">{t('settings.themeDark')}</SegmentedItem>
                    <SegmentedItem value="system">{t('settings.themeSystem')}</SegmentedItem>
                  </Segmented>
                </Tabs>
              }
            />
            <ParameterRow
              label={t('settings.language')}
              control={
                <Tabs
                  value={language}
                  onValueChange={(value) => {
                    if (value !== language) change({ language: value as Language })
                  }}
                >
                  <Segmented aria-label={t('settings.language')}>
                    {LANGUAGES.map((lang) => (
                      <SegmentedItem key={lang} value={lang}>
                        {LANGUAGE_LABELS[lang]}
                      </SegmentedItem>
                    ))}
                  </Segmented>
                </Tabs>
              }
            />
          </SectionCard>

          <SectionCard title={t('settings.device')}>
            <ParameterRow
              label={t('settings.searchAutoExpand')}
              control={
                <Switch
                  aria-label={t('settings.searchAutoExpand')}
                  checked={catalog?.search.autoExpand ?? true}
                  onCheckedChange={(checked) => {
                    void updateSearch({ autoExpand: checked })
                  }}
                />
              }
            />
            <ParameterRow
              label={t('settings.searchAutoOpen')}
              control={
                <Switch
                  aria-label={t('settings.searchAutoOpen')}
                  checked={catalog?.search.autoOpen ?? false}
                  onCheckedChange={(checked) => {
                    void updateSearch({ autoOpen: checked })
                  }}
                />
              }
            />
          </SectionCard>

          <SectionCard title={t('settings.startup')}>
            <ParameterRow
              label={t('settings.launchAtStartup')}
              control={
                <Switch
                  aria-label={t('settings.launchAtStartup')}
                  checked={settings?.autoStart ?? false}
                  disabled={saving || loading || !settings}
                  onCheckedChange={(checked) => change({ autoStart: checked })}
                />
              }
            />
            <ParameterRow
              label={t('settings.minimizeToTray')}
              control={
                <Switch
                  aria-label={t('settings.minimizeToTray')}
                  checked={settings?.minimizeToTray ?? true}
                  disabled={saving || loading || !settings}
                  onCheckedChange={(checked) => change({ minimizeToTray: checked })}
                />
              }
            />
            <ParameterRow
              label={t('settings.closeToTray')}
              control={
                <Switch
                  aria-label={t('settings.closeToTray')}
                  checked={settings?.closeToTray ?? true}
                  disabled={saving || loading || !settings}
                  onCheckedChange={(checked) => change({ closeToTray: checked })}
                />
              }
            />
          </SectionCard>

          <SectionCard title={t('settings.demo')} description={t('settings.demoHint')}>
            <ParameterRow
              label={t('settings.demoEnable')}
              control={
                <Switch
                  aria-label={t('settings.demoEnable')}
                  checked={demoMode}
                  onCheckedChange={(checked) => setDemoModeEnabled(checked)}
                />
              }
            />
          </SectionCard>

          <SectionCard title={t('settings.autoSwitch')}>
            <ParameterRow
              label={t('settings.autoSwitchFront')}
              control={
                <Switch
                  aria-label={t('settings.autoSwitch')}
                  checked={settings?.automation.enabled ?? false}
                  disabled={saving || loading || !settings}
                  onCheckedChange={(checked) => {
                    if (!settings) return
                    change({ automation: { ...settings.automation, enabled: checked } })
                  }}
                />
              }
            />
          </SectionCard>

          <ResourcePanel />

          <AdapterPanel />
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title={t('settings.about')}>
            <div className="space-y-2 text-caption">
              <div className="flex justify-between"><span className="text-ink-3">{t('settings.version')}</span><span className="tabular">0.1.0</span></div>
              <div className="flex justify-between"><span className="text-ink-3">{t('settings.data')}</span><span>{t('settings.dataLocal')}</span></div>
            </div>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
