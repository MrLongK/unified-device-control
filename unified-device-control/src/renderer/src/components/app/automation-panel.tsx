import { useState } from 'react'
import { FolderOpen, Trash2 } from 'lucide-react'
import type {
  AppSettings,
  AutomationConfig,
  AutomationDeviceConfig,
  AutomationAppLink,
  ProfileDevice,
  SettingsUpdateResult,
} from '@shared/contracts'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { IconButton } from '../ui/icon-button'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Switch } from '../ui/switch'
import { Segmented, SegmentedItem, Tabs } from '../ui/tabs'
import { ParameterRow } from './parameter-row'

const EXIT_OPTIONS: Array<{ id: AutomationConfig['exitBehavior']; label: string; hint: string }> = [
  { id: 'desktop', label: '回到桌面默认', hint: '离开应用时切回桌面默认配置' },
  { id: 'keep', label: '保持当前', hint: '离开应用时保持当前配置' },
  { id: 'restore', label: '恢复进入前', hint: '离开应用时恢复进入该应用前的配置' },
]

type SavePatch = (patch: Partial<AppSettings>) => Promise<SettingsUpdateResult | null>

function normalizeProcessInput(value: string): string {
  const trimmed = value.trim().replace(/^"|"$/g, '')
  if (trimmed.length === 0) return ''
  const base = trimmed.split(/[\\/]/).pop() ?? trimmed
  return base.toLowerCase().replace(/\.exe$/i, '').trim()
}

function shortPath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.length <= 2 ? parts.join('/') : `…/${parts.slice(-2).join('/')}`
}

/** 配置中心顶部：自动切换总开关与离开应用时的策略（全局）。 */
export function AutomationGlobalCard({
  settings,
  saving,
  issue,
  onSave,
}: {
  settings: AppSettings
  saving: boolean
  issue: string | null
  onSave: SavePatch
}): React.JSX.Element {
  const automation = settings.automation
  const change = (patch: Partial<AutomationConfig>): void => {
    void onSave({ automation: { ...automation, ...patch } })
  }
  return (
    <div className="rounded-card border border-line bg-surface px-5 py-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-title font-semibold text-ink">自动切换</h2>
          <Badge tone={automation.enabled ? 'success' : 'neutral'}>{automation.enabled ? '开启' : '关闭'}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-caption text-ink-2">自动切换</span>
          <Switch
            aria-label="自动切换"
            checked={automation.enabled}
            disabled={saving}
            onCheckedChange={(checked) => change({ enabled: checked })}
          />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3">
        <span className="text-caption text-ink-2">离开应用时</span>
        <Tabs
          value={automation.exitBehavior}
          onValueChange={(value) => change({ exitBehavior: value as AutomationConfig['exitBehavior'] })}
        >
          <Segmented>
            {EXIT_OPTIONS.map((option) => (
              <SegmentedItem key={option.id} value={option.id} title={option.hint}>
                {option.label}
              </SegmentedItem>
            ))}
          </Segmented>
        </Tabs>
      </div>
      {issue && <p className="mt-3 rounded-[10px] bg-danger-soft px-3 py-2 text-caption text-danger">{issue}</p>}
    </div>
  )
}

interface DraftLink {
  label: string
  processName: string
  executablePath: string
  profileId: string
}

/** 每设备的自动切换区：桌面默认配置 + 关联应用列表。 */
export function AutomationDeviceCard({
  device,
  settings,
  saving,
  onSave,
}: {
  device: ProfileDevice
  settings: AppSettings
  saving: boolean
  onSave: SavePatch
}): React.JSX.Element {
  const automation = settings.automation
  const deviceCfg: AutomationDeviceConfig = automation.devices[device.deviceKey] ?? { appLinks: [] }
  const links = deviceCfg.appLinks ?? []
  const [dialogOpen, setDialogOpen] = useState(false)
  const [draft, setDraft] = useState<DraftLink>({
    label: '',
    processName: '',
    executablePath: '',
    profileId: device.profiles[0]?.id ?? '',
  })
  const [pickNote, setPickNote] = useState<string | null>(null)

  const persist = (nextLinks: AutomationAppLink[], nextCfg?: Partial<AutomationDeviceConfig>): void => {
    const nextDeviceCfg: AutomationDeviceConfig = {
      ...deviceCfg,
      ...(nextCfg ?? {}),
      appLinks: nextLinks,
    }
    const next: AutomationConfig = {
      ...automation,
      devices: { ...automation.devices, [device.deviceKey]: nextDeviceCfg },
    }
    void onSave({ automation: next })
  }

  const changeDesktop = (value: string): void => {
    const nextCfg: Partial<AutomationDeviceConfig> = value === '__default__'
      ? { appLinks: links }
      : { desktopProfileId: value, appLinks: links }
    if (value === '__default__') {
      const copy: AutomationDeviceConfig = { appLinks: links }
      void onSave({
        automation: {
          ...automation,
          devices: { ...automation.devices, [device.deviceKey]: copy },
        },
      })
      return
    }
    persist(links, nextCfg)
  }

  const openAdd = (): void => {
    setDraft({
      label: '',
      processName: '',
      executablePath: '',
      profileId: device.profiles[0]?.id ?? '',
    })
    setPickNote(null)
    setDialogOpen(true)
  }

  const pick = async (): Promise<void> => {
    try {
      const picked = await window.deviceAPI.pickExecutable()
      if (!picked) {
        setPickNote('已取消')
        return
      }
      setDraft((current) => ({
        ...current,
        label: picked.label,
        processName: picked.processName,
        executablePath: picked.executablePath,
      }))
      setPickNote(null)
    } catch {
      setPickNote('无法读取所选程序')
    }
  }

  const canAdd = normalizeProcessInput(draft.processName).length > 0 && draft.profileId.length > 0 && links.length < 64

  const addLink = (): void => {
    if (!canAdd) return
    const processName = normalizeProcessInput(draft.processName)
    const link: AutomationAppLink = {
      id: `link-${Date.now().toString(36)}`,
      processName,
      profileId: draft.profileId,
      ...(draft.executablePath.trim().length > 0 ? { executablePath: draft.executablePath.trim() } : {}),
      ...(draft.label.trim().length > 0 ? { label: draft.label.trim().slice(0, 48) } : {}),
    }
    persist([...links, link])
    setDialogOpen(false)
  }

  const removeLink = (id: string): void => {
    persist(links.filter((link) => link.id !== id))
  }

  const profileName = (id: string): string =>
    device.profiles.find((profile) => profile.id === id)?.name ?? '已删除的配置'

  const selectedDesktop = deviceCfg.desktopProfileId ?? '__default__'
  const desktopValue = device.profiles.some((profile) => profile.id === selectedDesktop) ? selectedDesktop : '__default__'

  return (
    <div className="rounded-card border border-line bg-surface px-5 py-4 shadow-card">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption font-medium text-ink-2">自动切换</p>
        <Badge tone={automation.enabled ? 'success' : 'neutral'}>{automation.enabled ? '开启' : '关闭'}</Badge>
      </div>
      <ParameterRow
        label="桌面默认配置"
        control={
          <Select value={desktopValue} onValueChange={changeDesktop} disabled={saving}>
            <SelectTrigger className="w-[200px]" aria-label="桌面默认配置">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">档案默认</SelectItem>
              {device.profiles.map((profile) => (
                <SelectItem key={profile.id} value={profile.id}>
                  {profile.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      <div className="mt-3 border-t border-line/70 pt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-caption text-ink-2">关联应用</p>
          <Button type="button" size="sm" variant="secondary" disabled={saving || links.length >= 64} onClick={openAdd}>
            <FolderOpen className="size-3.5" aria-hidden />
            添加应用
          </Button>
        </div>
        {links.length === 0 ? (
          <p className="text-caption text-ink-3">暂无关联</p>
        ) : (
          <ul className="divide-y divide-line/60">
            {links.map((link, index) => (
              <li key={link.id ?? `${link.processName}-${index}`} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-caption text-ink" title={link.executablePath ?? link.processName}>
                    {link.label || link.processName}
                  </p>
                  <p className="truncate text-[11px] text-ink-3">
                    {link.executablePath ? shortPath(link.executablePath) : link.processName}
                  </p>
                </div>
                <Select
                  value={link.profileId}
                  onValueChange={(value) => {
                    persist(links.map((item) => (item.id === link.id ? { ...item, profileId: value } : item)))
                  }}
                  disabled={saving}
                >
                  <SelectTrigger className="h-[28px] w-[150px] text-[11px]" aria-label="使用配置">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {device.profiles.map((profile) => (
                      <SelectItem key={profile.id} value={profile.id}>
                        {profile.name}
                      </SelectItem>
                    ))}
                    {!device.profiles.some((profile) => profile.id === link.profileId) && (
                      <SelectItem value={link.profileId}>{profileName(link.profileId)}</SelectItem>
                    )}
                  </SelectContent>
                </Select>
                <IconButton
                  aria-label="删除关联"
                  title="删除关联"
                  tone="danger"
                  disabled={saving}
                  onClick={() => removeLink(link.id ?? '')}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={(open) => setDialogOpen(open)}>
        <DialogContent>
          <DialogTitle>添加应用</DialogTitle>
          <DialogDescription>选择应用并指定要切换到的配置</DialogDescription>
          <div className="mt-4 space-y-3">
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="secondary" onClick={() => { void pick() }}>
                <FolderOpen className="size-3.5" aria-hidden />
                选择程序
              </Button>
              {pickNote && <span className="text-[11px] text-ink-3">{pickNote}</span>}
            </div>
            <div>
              <p className="mb-1 text-[11px] text-ink-3">应用名称</p>
              <Input
                placeholder="例如 记事本"
                maxLength={48}
                value={draft.label}
                onChange={(event) => setDraft((current) => ({ ...current, label: event.target.value }))}
              />
            </div>
            <div>
              <p className="mb-1 text-[11px] text-ink-3">进程名</p>
              <Input
                placeholder="例如 notepad"
                maxLength={128}
                value={draft.processName}
                onChange={(event) => setDraft((current) => ({ ...current, processName: event.target.value }))}
              />
            </div>
            <div>
              <p className="mb-1 text-[11px] text-ink-3">可执行文件路径</p>
              <Input
                placeholder="例如 C:\\Windows\\System32\\notepad.exe"
                maxLength={1024}
                value={draft.executablePath}
                onChange={(event) => setDraft((current) => ({ ...current, executablePath: event.target.value }))}
              />
            </div>
            <div>
              <p className="mb-1 text-[11px] text-ink-3">使用配置</p>
              <Select
                value={draft.profileId}
                onValueChange={(value) => setDraft((current) => ({ ...current, profileId: value }))}
              >
                <SelectTrigger aria-label="使用配置">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {device.profiles.map((profile) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      {profile.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button type="button" size="sm" variant="primary" disabled={!canAdd || saving} onClick={addLink}>
              添加
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
