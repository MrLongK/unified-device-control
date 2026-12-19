import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, Globe, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import type { HubViewportBounds } from '@shared/contracts'
import { Button } from '../components/ui/button'
import { useHubStore } from '../state/hub-store'
import { hubDisplayName } from '../lib/hub-view'
import { cn } from '../lib/utils'

export function HubPage({ autoOpen }: { autoOpen: boolean }): React.JSX.Element {
  const {
    hubs,
    hubState,
    showcase,
    activeDeviceKey,
    loading,
    error,
    actionError,
    busyHubId,
    openHub,
    openHubExternal,
    closeHub,
  } = useHubStore()
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const autoAttemptedRef = useRef(false)
  const [bounds, setBounds] = useState<HubViewportBounds | null>(null)

  const activeDevice = showcase.find((item) => item.key === activeDeviceKey) ?? showcase[0] ?? null
  const hub =
    hubs.find((item) => item.id === activeDevice?.hubId) ??
    hubs.find((item) => item.embed.state === 'verified') ??
    hubs[0] ??
    null
  const hubId = hub?.id ?? null
  const isActiveHub = Boolean(hub && hubState?.hubId === hub.id)
  const phase = isActiveHub && hubState ? hubState.phase : 'idle'
  const storeError = error ?? actionError
  const busy = Boolean(hubId && busyHubId === hubId)
  const showRequested = Boolean(
    autoOpen && hub && hub.embed.state === 'verified' && !storeError && !(isActiveHub && phase === 'fallback'),
  )
  const viewVisible = Boolean(showRequested && isActiveHub && (phase === 'loading' || phase === 'ready'))
  const showOverlay = !viewVisible
  const autoPending = Boolean(
    autoOpen &&
      !storeError &&
      hub &&
      hub.embed.state === 'verified' &&
      !autoAttemptedRef.current &&
      phase !== 'ready' &&
      phase !== 'fallback',
  )
  const showLoading = !storeError && (loading || phase === 'loading' || autoPending)

  useEffect(() => {
    const element = anchorRef.current
    if (!element) return
    const update = (): void => {
      const rect = element.getBoundingClientRect()
      setBounds({
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  useEffect(() => {
    if (!autoOpen || autoAttemptedRef.current || loading || !hub) return
    if (hub.embed.state !== 'verified' || !hubState) return
    if (hubState.hubId === hub.id) {
      if (hubState.phase !== 'idle') {
        autoAttemptedRef.current = true
        return
      }
      autoAttemptedRef.current = true
      void openHub(hub.id)
      return
    }
    if (hubState.phase === 'idle' || hubState.phase === 'ready' || hubState.phase === 'loading') {
      autoAttemptedRef.current = true
      void openHub(hub.id)
    }
  }, [autoOpen, loading, hub, hubState, openHub])

  useEffect(() => {
    if (!hubId || !window.deviceAPI) return
    void window.deviceAPI.setHubViewport(hubId, showRequested && bounds !== null ? bounds : null)
  }, [hubId, showRequested, bounds])

  useEffect(() => {
    return () => {
      if (hubId && window.deviceAPI) void window.deviceAPI.setHubViewport(hubId, null)
    }
  }, [hubId])

  const openHubNow = (): void => {
    if (!hub) return
    autoAttemptedRef.current = true
    if (hub.embed.state !== 'verified') void openHubExternal(hub.id)
    else void openHub(hub.id)
  }
  const reloadHub = (): void => {
    if (!hub) return
    autoAttemptedRef.current = true
    if (hub.embed.state !== 'verified') {
      void openHubExternal(hub.id)
      return
    }
    void (async () => {
      if (hubState?.hubId === hub.id && hubState.phase !== 'idle') await closeHub(hub.id)
      await openHub(hub.id)
    })()
  }

  const displayHub = hub ? hubDisplayName(hub) : '原厂 Hub'
  const overlayDescription = hub
    ? hub.embed.state !== 'verified'
      ? hub.externalFallback.notice
      : phase === 'fallback'
        ? hubState?.message ?? '原厂 Hub 未能内嵌，已按策略回退。'
        : phase === 'idle'
          ? '原厂 Hub 使用独立内存会话隔离加载；点击加载后将在当前工作区中显示官方页面。'
          : hubState?.message ?? '原厂 Hub 尚未打开'
    : '当前没有已登记的原厂 Hub 条目；请先在注册表中登记并核验官方入口。'
  const idleVerified = Boolean(hub && hub.embed.state === 'verified' && phase === 'idle')

  return (
    <div className="relative h-full w-full overflow-hidden bg-bg">
      <div ref={anchorRef} className="pointer-events-none absolute inset-0" aria-hidden />

      {showOverlay && (
        <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_50%_35%,rgba(255,90,31,0.08),transparent_48%)] p-6">
          {showLoading ? (
            <div className="flex max-w-[420px] flex-col items-center text-center">
              <div className="flex size-[68px] items-center justify-center rounded-[20px] border border-line/80 bg-surface shadow-[0_24px_70px_-34px_rgba(255,90,31,0.85)]">
                <Loader2 className="size-6 animate-spin text-accent" strokeWidth={2} />
              </div>
              <p className="mt-6 text-[20px] font-semibold tracking-[-0.02em] text-ink">
                正在加载 {hub ? displayHub : '原厂 Hub'}
              </p>
              <p className="mt-2 max-w-[360px] text-caption leading-5 text-ink-3">
                {hubState?.message ?? '在独立内存会话中打开官方页面；由 KM Hub 主进程托管。'}
              </p>
            </div>
          ) : (
            <div className="w-full max-w-[480px] rounded-panel border border-line bg-surface/95 p-7 shadow-float">
              <div className="flex items-start gap-4">
                <span
                  className={cn(
                    'flex size-11 shrink-0 items-center justify-center rounded-[14px] border',
                    idleVerified
                      ? 'border-accent/25 bg-accent-soft text-accent'
                      : 'border-warning/25 bg-warning-soft text-warning',
                  )}
                >
                  {idleVerified ? <Globe className="size-[21px]" /> : <AlertTriangle className="size-[21px]" />}
                </span>
                <div className="min-w-0">
                  <p className="text-title font-semibold tracking-[-0.01em] text-ink">{displayHub}</p>
                  <p className="mt-1.5 text-caption leading-5 text-ink-2">{overlayDescription}</p>
                </div>
              </div>

              {storeError && (
                <p className="mt-4 rounded-[10px] border border-danger/20 bg-danger-soft px-3 py-2 text-caption text-danger">
                  {storeError}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2">
                {hub && hub.embed.state === 'verified' && (
                  <>
                    {phase === 'fallback' ? (
                      <Button type="button" size="md" variant="primary" disabled={busy} onClick={reloadHub}>
                        <RefreshCw className="size-3.5" />
                        重新加载原厂 Hub
                      </Button>
                    ) : (
                      <Button type="button" size="md" variant="primary" disabled={busy} onClick={openHubNow}>
                        <Globe className="size-3.5" />
                        加载原厂 Hub
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="md"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void openHubExternal(hub.id)}
                    >
                      <ExternalLink className="size-3.5" />
                      系统浏览器打开
                    </Button>
                  </>
                )}
                {hub && hub.embed.state !== 'verified' && (
                  <Button
                    type="button"
                    size="md"
                    variant="primary"
                    disabled={busy}
                    onClick={() => void openHubExternal(hub.id)}
                  >
                    <ExternalLink className="size-3.5" />
                    系统浏览器打开原厂 Hub
                  </Button>
                )}
              </div>

              <div className="mt-5 flex items-start gap-2 border-t border-line/70 pt-4 text-[11px] leading-[17px] text-ink-3">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
                <span>
                  原厂 Hub 使用独立内存会话与隔离视图，不暴露 Node、任意 IPC 或预加载；设备发现保持 HID 只读，参数调整在官方页面内进行。
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
