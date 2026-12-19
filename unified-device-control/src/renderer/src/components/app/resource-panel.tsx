import { useCallback, useEffect, useState } from 'react'
import type { ResourceHubSnapshot, UpdateView } from '@shared/contracts'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { SectionCard } from './section-card'

const STATUS_TEXT: Record<UpdateView['status'], string> = {
  idle: '尚未检查',
  available: '有更新',
  'up-to-date': '已是最新',
  incompatible: '版本不兼容',
  offline: '离线',
  error: '检查失败',
}

const STATUS_TONE: Record<UpdateView['status'], 'neutral' | 'accent' | 'warning' | 'danger' | 'success'> = {
  idle: 'neutral',
  available: 'accent',
  'up-to-date': 'success',
  incompatible: 'warning',
  offline: 'warning',
  error: 'danger',
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB'
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB'
  return bytes + ' B'
}

function formatTime(iso: string | null): string {
  if (!iso) return '尚未检查'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (value: number): string => String(value).padStart(2, '0')
  return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

/**
 * 设置页「资源与更新」卡片：检查更新（只读）、按需下载（显式点击）、打开安装包（显式二次确认）。
 * 不自动下载、不自动打开、不静默安装；检查失败/离线只显示短状态。
 */
export function ResourcePanel(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<ResourceHubSnapshot | null>(null)
  const [busy, setBusy] = useState<'check' | 'download' | 'open' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await window.deviceAPI.resourceHub.getStatus()
      setSnapshot(next)
    } catch {
      // 读取失败时保持上次状态，不弹长说明
    }
  }, [])

  useEffect(() => {
    void refresh()
    return window.deviceAPI.resourceHub.onChanged(() => {
      void refresh()
    })
  }, [refresh])

  const check = async (): Promise<void> => {
    if (busy !== null) return
    setBusy('check')
    setMessage(null)
    try {
      const result = await window.deviceAPI.resourceHub.check()
      setSnapshot(result.snapshot)
      setMessage(result.message)
    } catch {
      setMessage('检查失败')
    } finally {
      setBusy(null)
    }
  }

  const download = async (version: string): Promise<void> => {
    if (busy !== null) return
    setBusy('download')
    setMessage(null)
    try {
      const result = await window.deviceAPI.resourceHub.downloadUpdate({ version })
      setSnapshot(result.snapshot)
      setMessage(result.message)
    } catch {
      setMessage('下载失败')
    } finally {
      setBusy(null)
    }
  }

  const openInstaller = async (version: string): Promise<void> => {
    if (busy !== null) return
    setBusy('open')
    setMessage(null)
    try {
      const result = await window.deviceAPI.resourceHub.openInstaller({ version })
      setSnapshot(result.snapshot)
      setMessage(result.message)
    } catch {
      setMessage('无法打开安装包')
    } finally {
      setBusy(null)
      setConfirmOpen(false)
    }
  }

  const updates = snapshot?.updates
  const release = updates?.release ?? null
  const downloaded = updates?.downloaded ?? null
  const status = updates?.status ?? 'idle'
  const canDownload = status === 'available' && release !== null && downloaded?.version !== release.version
  const downloadedVersion = downloaded?.version ?? null

  return (
    <SectionCard
      title="资源与更新"
      description="检查新版本；下载与打开安装包均需你确认"
      action={
        <Button size="sm" variant="secondary" onClick={() => void check()} disabled={busy !== null}>
          {busy === 'check' ? '检查中…' : '检查更新'}
        </Button>
      }
    >
      <div className="space-y-2.5 text-caption">
        <div className="flex items-center justify-between gap-3">
          <span className="text-ink-3">当前版本</span>
          <span className="tabular text-ink">{updates?.currentVersion ?? '—'}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-ink-3">最近检查</span>
          <span className="tabular text-ink-2">{formatTime(updates?.lastCheckedAt ?? null)}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-ink-3">状态</span>
          <Badge tone={STATUS_TONE[status]} title={updates?.error ?? undefined}>
            {STATUS_TEXT[status]}
          </Badge>
        </div>

        {status === 'incompatible' && release && (
          <div className="rounded-[10px] border border-warning/25 bg-warning-soft px-3 py-2 text-warning">
            新版本 {release.version} 需应用 {release.minAppVersion} 及以上
          </div>
        )}

        {canDownload && release && (
          <div className="flex items-center justify-between gap-3 rounded-[10px] border border-line bg-surface-2 px-3 py-2">
            <span className="min-w-0 text-ink">
              新版本 <span className="tabular">{release.version}</span>
              <span className="ml-2 text-ink-3">{formatBytes(release.size)}</span>
            </span>
            <Button size="sm" variant="primary" onClick={() => void download(release.version)} disabled={busy !== null}>
              {busy === 'download' ? '下载中…' : '下载更新'}
            </Button>
          </div>
        )}

        {downloadedVersion !== null && (
          <div className="space-y-2 rounded-[10px] border border-line bg-surface-2 px-3 py-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink">
                已下载 <span className="tabular">{downloadedVersion}</span>
                {downloaded ? <span className="ml-2 text-ink-3">{formatBytes(downloaded.size)}</span> : null}
              </span>
              {!confirmOpen && (
                <Button size="sm" variant="secondary" onClick={() => setConfirmOpen(true)} disabled={busy !== null}>
                  打开安装包
                </Button>
              )}
            </div>
            {confirmOpen && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                <span className="text-ink-2">将打开安装包，请按向导完成</span>
                <span className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setConfirmOpen(false)} disabled={busy === 'open'}>
                    取消
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void openInstaller(downloadedVersion)}
                    disabled={busy !== null}
                  >
                    {busy === 'open' ? '打开中…' : '确认打开'}
                  </Button>
                </span>
              </div>
            )}
          </div>
        )}

        {message !== null && (
          <p role="status" className="text-ink-2">
            {message}
          </p>
        )}
      </div>
    </SectionCard>
  )
}
