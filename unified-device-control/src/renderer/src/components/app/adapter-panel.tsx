import { useCallback, useEffect, useState } from 'react'
import type {
  AdapterApplyResult,
  AdapterListView,
  AdapterPreviewView,
  AdapterUpdateInfo,
  ResourcePermission,
} from '@shared/contracts'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { SectionCard } from './section-card'
import { useI18n, translateMessage, messageKeyFromText, type MessageKey } from '../../i18n'
import { capabilityLabel } from '../../lib/capability-label'

type Notice = { key?: MessageKey; vars?: Record<string, string | number>; text?: string }

const PERMISSION_KEYS: Record<ResourcePermission, MessageKey> = {
  identity: 'adapter.perm.identity',
  display: 'adapter.perm.display',
  read: 'adapter.perm.read',
  write: 'adapter.perm.write',
}

function permissionText(t: ReturnType<typeof useI18n>['t'], permissions: ResourcePermission[]): string {
  return permissions.map((item) => t(PERMISSION_KEYS[item])).join(t('adapter.listSeparator'))
}

function sourceLabel(t: ReturnType<typeof useI18n>['t'], sourceUrl: string | null): string {
  if (!sourceUrl) return t('adapter.noSource')
  try {
    return new URL(sourceUrl).hostname
  } catch {
    return t('adapter.noSource')
  }
}

function updatePermissionLine(t: ReturnType<typeof useI18n>['t'], update: AdapterUpdateInfo): string | null {
  const parts: string[] = []
  if (update.addedPermissions.length > 0) {
    parts.push(t('adapter.addedPermissions', { permissions: permissionText(t, update.addedPermissions) }))
  }
  if (update.removedPermissions.length > 0) {
    parts.push(t('adapter.removedPermissions', { permissions: permissionText(t, update.removedPermissions) }))
  }
  return parts.length > 0 ? parts.join(t('adapter.permissionJoin')) : null
}

/**
 * 设置页「适配器」卡片：已授权列表、导入预览→确认、撤销、更新确认。
 * 仅声明式 manifest；不执行第三方代码；授权≠写入许可；不自动授权、不自动应用权限变化。
 */
export function AdapterPanel(): React.JSX.Element {
  const { t } = useI18n()
  const [list, setList] = useState<AdapterListView | null>(null)
  const [preview, setPreview] = useState<AdapterPreviewView | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await window.deviceAPI.resourceHub.listAdapters()
      setList(next)
    } catch {
      // 读取失败保持上次列表
    }
  }, [])

  useEffect(() => {
    void refresh()
    return window.deviceAPI.resourceHub.onChanged(() => {
      void refresh()
    })
  }, [refresh])

  const adapters = list?.adapters ?? []
  const updates = list?.updates ?? []

  const importManifest = async (): Promise<void> => {
    if (busy !== null) return
    setBusy('import')
    setNotice(null)
    try {
      const result = await window.deviceAPI.resourceHub.previewImport()
      if (result.canceled) return
      if (!result.ok || !result.preview) {
        setNotice({
          key: 'adapter.importFailedWithReason',
          vars: { reason: translateMessage(t, result.error?.message ?? '', t('adapter.none')) },
        })
        return
      }
      setPreview(result.preview)
      setDialogOpen(true)
    } catch {
      setNotice({ key: 'message.adapter.importFailed' })
    } finally {
      setBusy(null)
    }
  }

  const confirmImport = async (): Promise<void> => {
    if (!preview || busy !== null) return
    setBusy('confirm')
    setNotice(null)
    try {
      const result = await window.deviceAPI.resourceHub.confirmImport({
        adapterId: preview.adapterId,
        manifestSha256: preview.manifestSha256,
      })
      if (result.ok) {
        setList(result.snapshot.adapters)
        setDialogOpen(false)
        setPreview(null)
      }
      setNotice({ text: result.message })
    } catch {
      setNotice({ key: 'message.adapter.enableFailed' })
    } finally {
      setBusy(null)
    }
  }

  const revoke = async (adapterId: string): Promise<void> => {
    if (busy !== null) return
    setBusy('revoke')
    setNotice(null)
    try {
      const result = await window.deviceAPI.resourceHub.revokeAdapter(adapterId)
      setList(result.snapshot.adapters)
      // 列表项已显示「已撤销」徽标；成功时不再重复一条同样的 notice（失败/其它消息仍提示）
      const duplicateBadge = result.ok && messageKeyFromText(result.message)?.key === 'message.adapter.revoked'
      setNotice(duplicateBadge ? null : { text: result.message })
    } catch {
      setNotice({ key: 'message.adapter.revokeFailed' })
    } finally {
      setBusy(null)
    }
  }

  const checkUpdates = async (): Promise<void> => {
    if (busy !== null) return
    setBusy('check')
    setNotice(null)
    try {
      const result = await window.deviceAPI.resourceHub.checkAdapterUpdates()
      setList(result.snapshot.adapters)
      const hasUpdates = (result.snapshot.adapters.updates ?? []).length > 0
      // 无更新时「已是最新」是唯一反馈；有更新时由下方更新条目表达，避免重复
      setNotice(result.ok && hasUpdates ? null : { text: result.message })
    } catch {
      setNotice({ key: 'resource.status.error' })
    } finally {
      setBusy(null)
    }
  }

  const applyUpdate = async (update: AdapterUpdateInfo): Promise<void> => {
    if (busy !== null) return
    setBusy('apply')
    setNotice(null)
    try {
      const result: AdapterApplyResult = await window.deviceAPI.resourceHub.applyAdapterUpdate({
        adapterId: update.adapterId,
        version: update.toVersion,
        sha256: update.manifestSha256,
        ...(update.permissionChanged ? { confirmPermissions: true } : {}),
      })
      setList(result.snapshot.adapters)
      setNotice({ text: result.message })
    } catch {
      setNotice({ key: 'message.adapter.updateFailed' })
    } finally {
      setBusy(null)
    }
  }

  const existing = preview ? adapters.find((item) => item.adapterId === preview.adapterId) : undefined
  const previewStateKey: MessageKey | null = preview
    ? existing
      ? existing.status === 'revoked'
        ? 'adapter.preview.state.revoked'
        : existing.manifestSha256 === preview.manifestSha256
          ? 'adapter.preview.state.unchanged'
          : 'adapter.preview.state.changed'
      : 'adapter.preview.state.first'
    : null
  const previewState = previewStateKey ? t(previewStateKey) : ''
  const noticeText = notice
    ? notice.key
      ? t(notice.key, notice.vars)
      : translateMessage(t, notice.text ?? '')
    : null

  return (
    <>
      <SectionCard
        title={t('adapter.title')}
        description={t('adapter.description')}
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => void checkUpdates()} disabled={busy !== null}>
              {t('adapter.checkUpdates')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void importManifest()} disabled={busy !== null}>
              {t('adapter.import')}
            </Button>
          </div>
        }
      >
        <div className="space-y-2.5 text-caption">
          {adapters.length === 0 ? (
            <p className="text-ink-3">{t('adapter.empty')}</p>
          ) : (
            adapters.map((adapter) => (
              <div
                key={adapter.adapterId}
                className="flex items-start justify-between gap-3 border-b border-line/60 pb-2.5 last:border-0 last:pb-0"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body text-ink">{adapter.name}</span>
                    <Badge tone="outline">{adapter.version}</Badge>
                    <Badge tone={adapter.status === 'authorized' ? 'success' : 'neutral'}>
                      {adapter.status === 'authorized' ? t('adapter.authorized') : t('adapter.revoked')}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {adapter.permissions.map((permission) => (
                      <Badge
                        key={permission}
                        tone="neutral"
                        title={permission === 'write' ? t('adapter.writeHint') : undefined}
                      >
                        {t(PERMISSION_KEYS[permission])}
                      </Badge>
                    ))}
                    <span className="text-ink-3">{t('adapter.source', { source: sourceLabel(t, adapter.sourceUrl) })}</span>
                  </div>
                </div>
                {adapter.status === 'authorized' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void revoke(adapter.adapterId)}
                    disabled={busy !== null}
                  >
                    {t('adapter.revoke')}
                  </Button>
                )}
              </div>
            ))
          )}

          {updates.length > 0 && (
            <div className="space-y-2 rounded-[10px] border border-line bg-surface-2 px-3 py-2">
              {updates.map((update) => {
                const name = adapters.find((item) => item.adapterId === update.adapterId)?.name ?? update.adapterId
                const permissionLine = updatePermissionLine(t, update)
                return (
                  <div key={update.adapterId + update.toVersion} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 text-ink">
                        {t(update.permissionChanged ? 'adapter.updateNeedsConfirm' : 'adapter.updateAvailable')}
                        <span className="break-all">{name}</span> <span className="tabular">{update.toVersion}</span>
                      </span>
                      <Button
                        size="sm"
                        variant={update.permissionChanged ? 'primary' : 'secondary'}
                        onClick={() => void applyUpdate(update)}
                        disabled={busy !== null}
                      >
                        {t(update.permissionChanged ? 'adapter.updateConfirm' : 'adapter.update')}
                      </Button>
                    </div>
                    {permissionLine !== null && <p className="text-warning">{permissionLine}</p>}
                    {update.permissionChanged && (
                      <p className="text-ink-3">{t('adapter.permissionsChangedNote')}</p>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {noticeText !== null && (
            <p role="status" className="text-ink-2">
              {noticeText}
            </p>
          )}
        </div>
      </SectionCard>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setPreview(null)
        }}
      >
        {preview && (
          <DialogContent className="w-[500px]">
            <DialogTitle>{t('adapter.preview.title')}</DialogTitle>
            <DialogDescription>{previewState}</DialogDescription>
            <div className="mt-4 space-y-2 text-caption">
              <div className="flex justify-between gap-4">
                <span className="shrink-0 text-ink-3">{t('adapter.field.name')}</span>
                <span className="text-right text-ink">
                  {preview.name} · {preview.brand} · {preview.version}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="shrink-0 text-ink-3">{t('adapter.field.source')}</span>
                <span className="max-w-[300px] truncate text-right text-ink-2" title={preview.sourceUrl ?? undefined}>
                  {preview.sourceUrl ?? t('adapter.noSource')}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="shrink-0 text-ink-3">{t('adapter.field.models')}</span>
                <span className="max-w-[300px] text-right text-ink-2">
                  {preview.models.map((model) => model.displayName).join(t('adapter.listSeparator'))}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="shrink-0 text-ink-3">{t('adapter.field.capabilities')}</span>
                <span className="max-w-[300px] text-right text-ink-2">
                  {preview.capabilities.length > 0
                    ? preview.capabilities
                        .map(
                          (item) =>
                            capabilityLabel(t, item.id, item.label) +
                            t(item.access === 'read-write' ? 'adapter.cap.writable' : 'adapter.cap.readOnly'),
                        )
                        .join(t('adapter.listSeparator'))
                    : t('adapter.none')}
                </span>
              </div>
              <div className="flex items-start justify-between gap-4">
                <span className="shrink-0 text-ink-3">{t('adapter.field.permissions')}</span>
                <span className="flex max-w-[300px] flex-wrap justify-end gap-1.5">
                  {preview.permissions.map((permission) => (
                    <Badge
                      key={permission}
                      tone="neutral"
                      title={permission === 'write' ? t('adapter.writeHint') : undefined}
                    >
                      {t(PERMISSION_KEYS[permission])}
                    </Badge>
                  ))}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="shrink-0 text-ink-3">{t('adapter.field.fingerprint')}</span>
                <span className="max-w-[300px] break-all text-right font-mono text-[11px] text-ink-3">
                  {preview.manifestSha256}
                </span>
              </div>
              {preview.warnings.length > 0 && (
                <div className="space-y-1 rounded-[10px] border border-warning/25 bg-warning-soft px-3 py-2 text-warning">
                  {preview.warnings.map((warning) => (
                    <p key={warning}>{translateMessage(t, warning)}</p>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <DialogClose asChild>
                <Button size="sm" variant="ghost">
                  {t('common.cancel')}
                </Button>
              </DialogClose>
              <Button size="sm" variant="primary" onClick={() => void confirmImport()} disabled={busy !== null}>
                {busy === 'confirm' ? t('adapter.enabling') : t('adapter.confirmEnable')}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
