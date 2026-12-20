import { useCallback, useEffect, useState } from 'react'
import type { ResourceHubSnapshot, UpdateView } from '@shared/contracts'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { SectionCard } from './section-card'
import { useI18n, translateMessage, type MessageKey } from '../../i18n'

type Notice = { key?: MessageKey; text?: string }

const STATUS_META: Record<UpdateView['status'], { labelKey: MessageKey; tone: 'neutral' | 'accent' | 'warning' | 'danger' | 'success' }> = {
  idle: { labelKey: 'resource.status.idle', tone: 'neutral' },
  available: { labelKey: 'resource.status.available', tone: 'accent' },
  'up-to-date': { labelKey: 'resource.status.upToDate', tone: 'success' },
  incompatible: { labelKey: 'resource.status.incompatible', tone: 'warning' },
  offline: { labelKey: 'resource.status.offline', tone: 'warning' },
  error: { labelKey: 'resource.status.error', tone: 'danger' },
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB'
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB'
  return bytes + ' B'
}

/**
 * 设置页「资源与更新」卡片：检查更新（只读）、按需下载（显式点击）、打开安装包（显式二次确认）。
 * 不自动下载、不自动打开、不静默安装；检查失败/离线只显示短状态；
 * 「已是最新 / 有更新 / 版本不兼容 / 离线」由状态行表达，不再追加重复 notice（仅失败时给一行提示）。
 */
export function ResourcePanel(): React.JSX.Element {
  const { t, formatDate } = useI18n()
  const [snapshot, setSnapshot] = useState<ResourceHubSnapshot | null>(null)
  const [busy, setBusy] = useState<'check' | 'download' | 'open' | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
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
    setNotice(null)
    try {
      const result = await window.deviceAPI.resourceHub.check()
      setSnapshot(result.snapshot)
      // 状态行已表达结果；仅失败时追加一行提示，避免「已是最新」重复出现
      const nextStatus = result.snapshot.updates?.status ?? 'idle'
      setNotice(nextStatus === 'error' ? { text: result.message } : null)
    } catch {
      setNotice({ key: 'resource.status.error' })
    } finally {
      setBusy(null)
    }
  }

  const download = async (version: string): Promise<void> => {
    if (busy !== null) return
    setBusy('download')
    setNotice(null)
    try {
      const result = await window.deviceAPI.resourceHub.downloadUpdate({ version })
      setSnapshot(result.snapshot)
      setNotice({ text: result.message })
    } catch {
      setNotice({ key: 'resource.downloadFailed' })
    } finally {
      setBusy(null)
    }
  }

  const openInstaller = async (version: string): Promise<void> => {
    if (busy !== null) return
    setBusy('open')
    setNotice(null)
    try {
      const result = await window.deviceAPI.resourceHub.openInstaller({ version })
      setSnapshot(result.snapshot)
      setNotice({ text: result.message })
    } catch {
      setNotice({ key: 'resource.openFailed' })
    } finally {
      setBusy(null)
      setConfirmOpen(false)
    }
  }

  const updates = snapshot?.updates
  const release = updates?.release ?? null
  const downloaded = updates?.downloaded ?? null
  const status = updates?.status ?? 'idle'
  const statusMeta = STATUS_META[status]
  const canDownload = status === 'available' && release !== null && downloaded?.version !== release.version
  const downloadedVersion = downloaded?.version ?? null
  const lastCheckedAt = updates?.lastCheckedAt ?? null
  const noticeText = notice ? (notice.key ? t(notice.key) : translateMessage(t, notice.text ?? '')) : null

  return (
    <SectionCard
      title={t('resource.title')}
      description={t('resource.description')}
      action={
        <Button size="sm" variant="secondary" onClick={() => void check()} disabled={busy !== null}>
          {busy === 'check' ? t('resource.checking') : t('resource.check')}
        </Button>
      }
    >
      <div className="space-y-2.5 text-caption">
        <div className="flex items-center justify-between gap-3">
          <span className="text-ink-3">{t('resource.lastChecked')}</span>
          <span className="tabular text-ink-2">{lastCheckedAt ? formatDate(lastCheckedAt, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : t('resource.status.idle')}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-ink-3">{t('resource.status')}</span>
          <Badge tone={statusMeta.tone} title={updates?.error ?? undefined}>
            {t(statusMeta.labelKey)}
          </Badge>
        </div>

        {status === 'incompatible' && release && (
          <div className="rounded-[10px] border border-warning/25 bg-warning-soft px-3 py-2 text-warning">
            {t('resource.incompatibleLine', { version: release.version, minVersion: release.minAppVersion })}
          </div>
        )}

        {canDownload && release && (
          <div className="flex items-center justify-between gap-3 rounded-[10px] border border-line bg-surface-2 px-3 py-2">
            <span className="min-w-0 text-ink">
              <span className="tabular">{t('resource.newVersion', { version: release.version })}</span>
              <span className="ml-2 text-ink-3">{formatBytes(release.size)}</span>
            </span>
            <Button size="sm" variant="primary" onClick={() => void download(release.version)} disabled={busy !== null}>
              {busy === 'download' ? t('resource.downloading') : t('resource.download')}
            </Button>
          </div>
        )}

        {downloadedVersion !== null && (
          <div className="space-y-2 rounded-[10px] border border-line bg-surface-2 px-3 py-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink">
                <span className="tabular">{t('resource.downloaded', { version: downloadedVersion })}</span>
                {downloaded ? <span className="ml-2 text-ink-3">{formatBytes(downloaded.size)}</span> : null}
              </span>
              {!confirmOpen && (
                <Button size="sm" variant="secondary" onClick={() => setConfirmOpen(true)} disabled={busy !== null}>
                  {t('resource.openInstaller')}
                </Button>
              )}
            </div>
            {confirmOpen && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                <span className="text-ink-2">{t('resource.confirmOpenNote')}</span>
                <span className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setConfirmOpen(false)} disabled={busy === 'open'}>
                    {t('common.cancel')}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void openInstaller(downloadedVersion)}
                    disabled={busy !== null}
                  >
                    {busy === 'open' ? t('resource.opening') : t('resource.confirmOpen')}
                  </Button>
                </span>
              </div>
            )}
          </div>
        )}

        {noticeText !== null && (
          <p role="status" className="text-ink-2">
            {noticeText}
          </p>
        )}
      </div>
    </SectionCard>
  )
}
