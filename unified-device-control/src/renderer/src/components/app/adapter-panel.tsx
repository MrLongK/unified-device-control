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

const PERMISSION_LABELS: Record<ResourcePermission, string> = {
  identity: '识别',
  display: '展示',
  read: '读取',
  write: '写入',
}
const WRITE_HINT = '写入仍受设备验证约束：授权适配器不等于获得写入许可'

function permissionText(permissions: ResourcePermission[]): string {
  return permissions.map((item) => PERMISSION_LABELS[item]).join('、')
}

function sourceLabel(sourceUrl: string | null): string {
  if (!sourceUrl) return '未提供来源'
  try {
    return new URL(sourceUrl).hostname
  } catch {
    return '未提供来源'
  }
}

function updatePermissionLine(update: AdapterUpdateInfo): string | null {
  const parts: string[] = []
  if (update.addedPermissions.length > 0) parts.push('新增权限：' + permissionText(update.addedPermissions))
  if (update.removedPermissions.length > 0) parts.push('移除权限：' + permissionText(update.removedPermissions))
  return parts.length > 0 ? parts.join('；') : null
}

/**
 * 设置页「适配器」卡片：已授权列表、导入预览→确认、撤销、更新确认。
 * 仅声明式 manifest；不执行第三方代码；授权≠写入许可；不自动授权、不自动应用权限变化。
 */
export function AdapterPanel(): React.JSX.Element {
  const [list, setList] = useState<AdapterListView | null>(null)
  const [preview, setPreview] = useState<AdapterPreviewView | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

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
    setMessage(null)
    try {
      const result = await window.deviceAPI.resourceHub.previewImport()
      if (result.canceled) return
      if (!result.ok || !result.preview) {
        setMessage('导入失败：' + (result.error?.message ?? '未知原因'))
        return
      }
      setPreview(result.preview)
      setDialogOpen(true)
    } catch {
      setMessage('导入失败')
    } finally {
      setBusy(null)
    }
  }

  const confirmImport = async (): Promise<void> => {
    if (!preview || busy !== null) return
    setBusy('confirm')
    setMessage(null)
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
      setMessage(result.message)
    } catch {
      setMessage('启用失败')
    } finally {
      setBusy(null)
    }
  }

  const revoke = async (adapterId: string): Promise<void> => {
    if (busy !== null) return
    setBusy('revoke')
    setMessage(null)
    try {
      const result = await window.deviceAPI.resourceHub.revokeAdapter(adapterId)
      setList(result.snapshot.adapters)
      setMessage(result.message)
    } catch {
      setMessage('撤销失败')
    } finally {
      setBusy(null)
    }
  }

  const checkUpdates = async (): Promise<void> => {
    if (busy !== null) return
    setBusy('check')
    setMessage(null)
    try {
      const result = await window.deviceAPI.resourceHub.checkAdapterUpdates()
      setList(result.snapshot.adapters)
      setMessage(result.message)
    } catch {
      setMessage('检查失败')
    } finally {
      setBusy(null)
    }
  }

  const applyUpdate = async (update: AdapterUpdateInfo): Promise<void> => {
    if (busy !== null) return
    setBusy('apply')
    setMessage(null)
    try {
      const result: AdapterApplyResult = await window.deviceAPI.resourceHub.applyAdapterUpdate({
        adapterId: update.adapterId,
        version: update.toVersion,
        sha256: update.manifestSha256,
        ...(update.permissionChanged ? { confirmPermissions: true } : {}),
      })
      setList(result.snapshot.adapters)
      setMessage(result.message)
    } catch {
      setMessage('更新失败')
    } finally {
      setBusy(null)
    }
  }

  const existing = preview ? adapters.find((item) => item.adapterId === preview.adapterId) : undefined
  const previewState = preview
    ? existing
      ? existing.status === 'revoked'
        ? '已撤销，确认后重新启用'
        : existing.manifestSha256 === preview.manifestSha256
          ? '已授权，内容未变化'
          : '内容有变化，需重新确认'
      : '首次导入'
    : ''

  return (
    <>
      <SectionCard
        title="适配器"
        description="声明式适配器；授权不等于写入许可"
        action={
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => void checkUpdates()} disabled={busy !== null}>
              检查更新
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void importManifest()} disabled={busy !== null}>
              导入适配器
            </Button>
          </div>
        }
      >
        <div className="space-y-2.5 text-caption">
          {adapters.length === 0 ? (
            <p className="text-ink-3">暂无适配器</p>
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
                      {adapter.status === 'authorized' ? '已授权' : '已撤销'}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {adapter.permissions.map((permission) => (
                      <Badge
                        key={permission}
                        tone="neutral"
                        title={permission === 'write' ? WRITE_HINT : undefined}
                      >
                        {PERMISSION_LABELS[permission]}
                      </Badge>
                    ))}
                    <span className="text-ink-3">来源：{sourceLabel(adapter.sourceUrl)}</span>
                  </div>
                </div>
                {adapter.status === 'authorized' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void revoke(adapter.adapterId)}
                    disabled={busy !== null}
                  >
                    撤销
                  </Button>
                )}
              </div>
            ))
          )}

          {updates.length > 0 && (
            <div className="space-y-2 rounded-[10px] border border-line bg-surface-2 px-3 py-2">
              {updates.map((update) => {
                const name = adapters.find((item) => item.adapterId === update.adapterId)?.name ?? update.adapterId
                const permissionLine = updatePermissionLine(update)
                return (
                  <div key={update.adapterId + update.toVersion} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-ink">
                        {update.permissionChanged ? '需确认更新：' : '可更新：'}
                        {name} <span className="tabular">{update.toVersion}</span>
                      </span>
                      <Button
                        size="sm"
                        variant={update.permissionChanged ? 'primary' : 'secondary'}
                        onClick={() => void applyUpdate(update)}
                        disabled={busy !== null}
                      >
                        {update.permissionChanged ? '确认更新' : '更新'}
                      </Button>
                    </div>
                    {permissionLine !== null && <p className="text-warning">{permissionLine}</p>}
                    {update.permissionChanged && (
                      <p className="text-ink-3">权限有变化：确认后生效；不确认则保持当前版本</p>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {message !== null && (
            <p role="status" className="text-ink-2">
              {message}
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
            <DialogTitle>导入适配器</DialogTitle>
            <DialogDescription>{previewState}</DialogDescription>
            <div className="mt-4 space-y-2 text-caption">
              <div className="flex justify-between gap-4">
                <span className="text-ink-3">名称</span>
                <span className="text-right text-ink">
                  {preview.name} · {preview.brand} · {preview.version}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-ink-3">来源</span>
                <span className="max-w-[300px] truncate text-right text-ink-2" title={preview.sourceUrl ?? undefined}>
                  {preview.sourceUrl ?? '未提供来源'}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-ink-3">适用型号</span>
                <span className="max-w-[300px] text-right text-ink-2">
                  {preview.models.map((model) => model.displayName).join('、')}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-ink-3">声明能力</span>
                <span className="max-w-[300px] text-right text-ink-2">
                  {preview.capabilities.length > 0
                    ? preview.capabilities
                        .map((item) => item.label + (item.access === 'read-write' ? '（可写）' : '（只读）'))
                        .join('、')
                    : '无'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-4">
                <span className="shrink-0 text-ink-3">请求权限</span>
                <span className="flex max-w-[300px] flex-wrap justify-end gap-1.5">
                  {preview.permissions.map((permission) => (
                    <Badge
                      key={permission}
                      tone="neutral"
                      title={permission === 'write' ? WRITE_HINT : undefined}
                    >
                      {PERMISSION_LABELS[permission]}
                    </Badge>
                  ))}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-ink-3">内容指纹</span>
                <span className="max-w-[300px] break-all text-right font-mono text-[11px] text-ink-3">
                  {preview.manifestSha256}
                </span>
              </div>
              {preview.warnings.length > 0 && (
                <div className="space-y-1 rounded-[10px] border border-warning/25 bg-warning-soft px-3 py-2 text-warning">
                  {preview.warnings.map((warning) => (
                    <p key={warning}>{warning}</p>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <DialogClose asChild>
                <Button size="sm" variant="ghost">
                  取消
                </Button>
              </DialogClose>
              <Button size="sm" variant="primary" onClick={() => void confirmImport()} disabled={busy !== null}>
                {busy === 'confirm' ? '启用中…' : '确认并启用'}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
