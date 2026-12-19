import { useCallback, useEffect, useState } from 'react'
import { Copy, Download, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { IconButton } from '../components/ui/icon-button'
import { Input } from '../components/ui/input'
import { Switch } from '../components/ui/switch'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { AutomationDeviceCard, AutomationGlobalCard } from '../components/app/automation-panel'
import { useAppSettings } from '../state/settings-store'
import { useI18n, messageKeyFromText, translateMessage, type MessageKey, type Translate } from '../i18n'
import { capabilityLabel } from '../lib/capability-label'
import { profileDisplayName } from '../lib/profile-labels'
import type {
  ProfileActionResult,
  ProfileBackupEntry,
  ProfileBackupSettings,
  ProfileDevice,
  ProfilesSnapshot,
  ProfileView,
} from '@shared/contracts'

const ACTIVE_STATUS_META: Record<'pending' | 'applied' | 'failed', { labelKey: MessageKey; tone: 'success' | 'warning' | 'danger' }> = {
  applied: { labelKey: 'status.applied', tone: 'success' },
  pending: { labelKey: 'status.pending', tone: 'warning' },
  failed: { labelKey: 'status.syncFailed', tone: 'danger' },
}

const REASON_KEYS: Record<ProfileBackupEntry['reason'], MessageKey> = {
  change: 'profiles.backupReason.change',
  periodic: 'profiles.backupReason.periodic',
  manual: 'profiles.backupReason.manual',
  restore: 'profiles.backupReason.restore',
}

function valueText(device: ProfileDevice, value: number | boolean): string {
  if (device.capability.unit === 'hz' && typeof value === 'number') return `${value} Hz`
  return String(value)
}

function profileSummary(device: ProfileDevice, profile: ProfileView, t: Translate): string {
  const values = profile.values.filter((value) => value.capabilityId === device.capability.id)
  if (values.length === 0) return t('profiles.noParams')
  const capabilityName = capabilityLabel(t, device.capability.id, device.capability.label)
  return values.map((value) => `${capabilityName} ${valueText(device, value.value)}`).join(' · ')
}

export function ProfilesPage(): React.JSX.Element {
  const { t, formatDate } = useI18n()
  const api = window.deviceAPI
  /** 备份时间：本地化短格式（月/日 时:分，24 小时制），非法值原样返回。 */
  const formatTime = (at: string): string =>
    formatDate(at, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  const [snapshot, setSnapshot] = useState<ProfilesSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [nameDialog, setNameDialog] = useState<{
    mode: 'create' | 'rename'
    deviceKey: string
    profileId?: string
    value: string
  } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ deviceKey: string; profile: ProfileView } | null>(null)
  const [restoreTarget, setRestoreTarget] = useState<ProfileBackupEntry | null>(null)
  const [retainDraft, setRetainDraft] = useState('7')
  const [showAllBackups, setShowAllBackups] = useState(false)
  const { settings, saving: settingsSaving, issue: settingsIssue, update: updateSettings } = useAppSettings()

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await api.getProfilesSnapshot()
      setSnapshot(next)
      setRetainDraft(String(next.backupSettings.retain))
      setError(null)
    } catch (cause) {
      setError(translateMessage(t, cause instanceof Error ? cause.message : String(cause)))
    }
  }, [api, t])

  useEffect(() => {
    void refresh()
    const offProfile = api.onProfileChanged(() => {
      void refresh()
    })
    const offHid = api.onHidChanged(() => {
      void refresh()
    })
    return () => {
      offProfile()
      offHid()
    }
  }, [api, refresh])

  const run = async (action: () => Promise<ProfileActionResult>): Promise<ProfileActionResult | null> => {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      setSnapshot(result.snapshot)
      setRetainDraft(String(result.snapshot.backupSettings.retain))
      if (messageKeyFromText(result.message)?.key !== 'message.profile.cancelled') {
        setNotice({ ok: result.ok, text: translateMessage(t, result.message) })
      }
      return result
    } catch (cause) {
      setError(translateMessage(t, cause instanceof Error ? cause.message : String(cause)))
      return null
    } finally {
      setBusy(false)
    }
  }

  const submitName = async (): Promise<void> => {
    if (!nameDialog) return
    const value = nameDialog.value.trim()
    if (!value) return
    const result =
      nameDialog.mode === 'create'
        ? await run(() => api.createProfile(nameDialog.deviceKey, value))
        : await run(() => api.renameProfile(nameDialog.deviceKey, nameDialog.profileId ?? '', value))
    if (result?.ok) setNameDialog(null)
  }

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    const result = await run(() => api.deleteProfile(deleteTarget.deviceKey, deleteTarget.profile.id))
    if (result?.ok) setDeleteTarget(null)
  }

  const confirmRestore = async (): Promise<void> => {
    if (!restoreTarget) return
    const result = await run(() => api.restoreProfileBackup(restoreTarget.id))
    if (result?.ok) setRestoreTarget(null)
  }

  const updateBackup = async (patch: Partial<ProfileBackupSettings>): Promise<void> => {
    await run(() => api.updateProfileBackupSettings(patch))
  }

  const commitRetain = async (): Promise<void> => {
    const current = snapshot?.backupSettings.retain ?? 7
    const parsed = Number(retainDraft)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
      setNotice({ ok: false, text: t('profiles.retainInvalid') })
      setRetainDraft(String(current))
      return
    }
    if (parsed !== current) await updateBackup({ retain: parsed })
  }

  const devices = snapshot?.devices ?? []
  const backupSettings = snapshot?.backupSettings ?? null
  const backups = snapshot?.backups ?? []
  const visibleBackups = showAllBackups ? backups : backups.slice(0, 5)

  return (
    <PageShell title={t('profiles.title')}>
      {error && (
        <div className="mb-4 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-2.5 text-caption text-danger">{error}</div>
      )}
      {notice && (
        <div
          className={`mb-4 rounded-[14px] border px-4 py-2.5 text-caption ${
            notice.ok ? 'border-success/25 bg-success-soft text-success' : 'border-danger/25 bg-danger-soft text-danger'
          }`}
        >
          {notice.text}
        </div>
      )}

      {settings && (
        <div className="mb-5">
          <AutomationGlobalCard settings={settings} saving={settingsSaving} issue={settingsIssue} onSave={updateSettings} />
        </div>
      )}

      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-6 xl:col-span-9">
          {snapshot === null ? (
            <div className="h-[220px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
          ) : devices.length === 0 ? (
            <SectionCard title={t('profiles.noProfilesTitle')}>
              <p className="text-caption text-ink-3">{t('profiles.unsupported')}</p>
            </SectionCard>
          ) : (
            devices.map((device) => {
              const active = device.profiles.find((profile) => profile.isActive)
              const failure = active?.values.find((value) => value.error)?.error
              return (
                <div key={device.deviceKey} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <h2 className="truncate text-title font-semibold text-ink">{device.displayName}</h2>
                      <Badge tone={device.connected ? 'success' : 'neutral'}>
                        {device.connected ? t('status.connected') : t('status.disconnected')}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          void run(() => api.importProfile(device.deviceKey))
                        }}
                      >
                        <Upload className="size-3.5" aria-hidden />
                        {t('common.import')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          void run(() => api.exportProfile(device.deviceKey))
                        }}
                      >
                        <Download className="size-3.5" aria-hidden />
                        {t('common.export')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={busy}
                        onClick={() => setNameDialog({ mode: 'create', deviceKey: device.deviceKey, value: '' })}
                      >
                        <Plus className="size-3.5" aria-hidden />
                        {t('profiles.newProfile')}
                      </Button>
                    </div>
                  </div>

                  {active && (active.status === 'pending' || active.status === 'failed') && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-[12px] border px-3.5 py-2.5 text-caption ${
                        active.status === 'failed' ? 'border-danger/25 bg-danger-soft text-danger' : 'border-warning/25 bg-warning-soft text-warning'
                      }`}
                    >
                      <span>
                        {active.status === 'failed'
                          ? failure
                            ? t('profiles.syncFailedWithReason', { reason: translateMessage(t, failure) })
                            : t('status.syncFailed')
                          : device.connected
                            ? t('profiles.waitingSync')
                            : t('profiles.waitingConnection')}
                      </span>
                      {device.connected && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            void run(() => api.syncProfile(device.deviceKey))
                          }}
                        >
                          {t('profiles.retrySync')}
                        </Button>
                      )}
                    </div>
                  )}

                  {settings && (
                    <AutomationDeviceCard device={device} settings={settings} saving={settingsSaving} onSave={updateSettings} />
                  )}

                  <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                    {device.profiles.map((profile) => (
                      <SectionCard
                        key={profile.id}
                        title={profileDisplayName(t, profile.name)}
                        description={profileSummary(device, profile, t)}
                        action={
                          <div className="flex shrink-0 items-center gap-1">
                            {profile.isActive ? (
                              <>
                                <Badge tone="success">{t('profiles.current')}</Badge>
                                {profile.status !== 'local-only' && (
                                  <Badge tone={ACTIVE_STATUS_META[profile.status].tone}>
                                    {t(ACTIVE_STATUS_META[profile.status].labelKey)}
                                  </Badge>
                                )}
                              </>
                            ) : (
                              profile.isDefault && <Badge tone="outline">{t('profiles.default')}</Badge>
                            )}
                          </div>
                        }
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!profile.isActive && (
                            <Button
                              type="button"
                              size="sm"
                              variant="primary"
                              disabled={busy}
                              onClick={() => {
                                void run(() => api.activateProfile(device.deviceKey, profile.id))
                              }}
                            >
                              {t('profiles.apply')}
                            </Button>
                          )}
                          {!profile.isDefault && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => {
                                void run(() => api.setDefaultProfile(device.deviceKey, profile.id))
                              }}
                            >
                              {t('profiles.setDefault')}
                            </Button>
                          )}
                          <IconButton
                            aria-label={t('profiles.copyProfile')}
                            title={t('profiles.copyProfile')}
                            disabled={busy}
                            onClick={() => {
                              void run(() => api.duplicateProfile(device.deviceKey, profile.id))
                            }}
                          >
                            <Copy className="size-4" />
                          </IconButton>
                          <IconButton
                            aria-label={t('profiles.renameProfile')}
                            title={t('profiles.renameProfile')}
                            disabled={busy}
                            onClick={() =>
                              setNameDialog({
                                mode: 'rename',
                                deviceKey: device.deviceKey,
                                profileId: profile.id,
                                value: profileDisplayName(t, profile.name),
                              })
                            }
                          >
                            <Pencil className="size-4" />
                          </IconButton>
                          <IconButton
                            aria-label={t('profiles.deleteProfile')}
                            title={t('profiles.deleteProfile')}
                            tone="danger"
                            disabled={busy || device.profiles.length <= 1}
                            onClick={() => setDeleteTarget({ deviceKey: device.deviceKey, profile })}
                          >
                            <Trash2 className="size-4" />
                          </IconButton>
                        </div>
                      </SectionCard>
                    ))}
                  </div>
                </div>
              )
            })
          )}
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-3">
          <SectionCard title={t('profiles.backupsTitle')} action={<Badge tone="outline">{backups.length}</Badge>}>
            {backupSettings && (
              <>
                <div className="flex items-center justify-between gap-3 py-2">
                  <span className="text-caption text-ink-2">{t('profiles.backupOnChange')}</span>
                  <Switch
                    checked={backupSettings.onChange}
                    onCheckedChange={(checked) => {
                      void updateBackup({ onChange: checked })
                    }}
                  />
                </div>
                <div className="flex items-center justify-between gap-3 py-2">
                  <span className="text-caption text-ink-2">{t('profiles.backupPeriodic')}</span>
                  <Switch
                    checked={backupSettings.periodic}
                    onCheckedChange={(checked) => {
                      void updateBackup({ periodic: checked })
                    }}
                  />
                </div>
                {backupSettings.periodic && (
                  <div className="py-2">
                    <p className="text-caption text-ink-2">{t('profiles.backupInterval')}</p>
                    <Tabs
                      value={String(backupSettings.intervalMinutes)}
                      onValueChange={(value) => {
                        void updateBackup({ intervalMinutes: Number(value) })
                      }}
                    >
                      <Segmented className="mt-2">
                        <SegmentedItem value="15">{t('profiles.minutes', { count: 15 })}</SegmentedItem>
                        <SegmentedItem value="30">{t('profiles.minutes', { count: 30 })}</SegmentedItem>
                        <SegmentedItem value="60">{t('profiles.minutes', { count: 60 })}</SegmentedItem>
                      </Segmented>
                    </Tabs>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 py-2">
                  <span className="text-caption text-ink-2">{t('profiles.retain')}</span>
                  <div className="flex items-center gap-1.5">
                    <Input
                      className="tabular h-[30px] w-[56px] text-right"
                      inputMode="numeric"
                      aria-label={t('profiles.retain')}
                      value={retainDraft}
                      onChange={(event) => setRetainDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          void commitRetain()
                        }
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={busy || retainDraft === String(backupSettings.retain)}
                      onClick={() => {
                        void commitRetain()
                      }}
                    >
                      {t('common.save')}
                    </Button>
                  </div>
                </div>
              </>
            )}
            <div className="mt-2 border-t border-line/70 pt-3">
              <p className="text-[11px] text-ink-3">{t('profiles.recentBackups')}</p>
              {backups.length === 0 ? (
                <p className="mt-2 text-caption text-ink-3">{t('profiles.noBackups')}</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {visibleBackups.map((backup) => (
                    <li key={backup.id} className="flex items-center justify-between gap-2 text-caption">
                      <span className="min-w-0 truncate text-ink-2">
                        {formatTime(backup.at)} · {t(REASON_KEYS[backup.reason])}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setRestoreTarget(backup)}
                      >
                        {t('profiles.restore')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {backups.length > 5 && (
                <div className="mt-2 flex justify-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowAllBackups((current) => !current)}
                  >
                    {showAllBackups ? t('profiles.collapseAll') : t('profiles.expandAll', { count: backups.length })}
                  </Button>
                </div>
              )}
            </div>
          </SectionCard>
        </div>
      </div>

      <Dialog open={nameDialog !== null} onOpenChange={(open) => !open && setNameDialog(null)}>
        <DialogContent>
          <DialogTitle>{nameDialog?.mode === 'rename' ? t('profiles.renameDialogTitle') : t('profiles.newDialogTitle')}</DialogTitle>
          <DialogDescription>
            {nameDialog?.mode === 'rename' ? t('profiles.renameDialogDesc') : t('profiles.newDialogDesc')}
          </DialogDescription>
          <Input
            className="mt-4"
            autoFocus
            maxLength={24}
            placeholder={t('profiles.namePlaceholder')}
            value={nameDialog?.value ?? ''}
            onChange={(event) =>
              setNameDialog((current) => (current ? { ...current, value: event.target.value } : current))
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submitName()
              }
            }}
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setNameDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={busy || !nameDialog?.value.trim()}
              onClick={() => {
                void submitName()
              }}
            >
              {t('common.confirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogTitle>{t('profiles.deleteDialogTitle')}</DialogTitle>
          <DialogDescription>
            {t('profiles.deleteDialogDesc', { name: deleteTarget ? profileDisplayName(t, deleteTarget.profile.name) : '' })}
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setDeleteTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => { void confirmDelete() }}>
              {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={restoreTarget !== null} onOpenChange={(open) => !open && setRestoreTarget(null)}>
        <DialogContent>
          <DialogTitle>{t('profiles.restoreDialogTitle')}</DialogTitle>
          <DialogDescription>
            {t('profiles.restoreDialogDesc', { time: restoreTarget ? formatTime(restoreTarget.at) : '', count: restoreTarget?.profileCount ?? 0 })}
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setRestoreTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" size="sm" variant="primary" disabled={busy} onClick={() => { void confirmRestore() }}>
              {t('profiles.restore')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  )
}
