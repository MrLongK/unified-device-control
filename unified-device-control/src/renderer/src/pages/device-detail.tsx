import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ExternalLink, ShieldCheck } from 'lucide-react'
import type { DeviceShowcaseItem, KeyboardLightingState, WriteAndVerifyResult } from '@shared/contracts'
import type { RouteId } from '../app/routes'
import { DeviceBrandLogo, DeviceProductVisual } from '../components/app/device-card'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import {
  DEVICE_CONNECTION_META,
  DEVICE_KIND_LABEL,
  EMBED_STATE_LABEL,
  SUPPORT_LEVEL_LABEL,
  formatLastSeen,
} from '../lib/hub-view'
import { useHubStore } from '../state/hub-store'

function InfoRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-caption text-ink-3">{label}</dt>
      <dd className="min-w-0 text-right text-caption text-ink">{children}</dd>
    </div>
  )
}

function assetStatusLabel(asset: DeviceShowcaseItem['brandLogo']): string {
  if (asset.status === 'loaded') return '已加载官方资源'
  if (asset.status === 'missing') return '未登记官方资源（占位）'
  return '加载失败（占位）'
}


const RS7_MODEL_ID = 'atk.aero-rs7-rgb'
const KEYBOARD_RATE_OPTIONS = [1000, 2000, 4000, 8000] as const

type RatePhase = 'idle' | 'reading' | 'ready' | 'writing' | 'verified' | 'failed'

/** S6-R1：真实键盘回报率读取/写入（仅主进程验证过的 RS7 型号与回报率能力）。 */
function KeyboardRateSection({ item }: { item: DeviceShowcaseItem }): React.JSX.Element {
  const api = window.deviceAPI
  const deviceKey = item.deviceKey
  const connected = item.connection === 'connected'
  const [rate, setRate] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [phase, setPhase] = useState<RatePhase>('idle')
  const [message, setMessage] = useState('连接后读取真实键盘回报率')
  const [readAt, setReadAt] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    if (!connected || !deviceKey) {
      setRate(null)
      setSelected(null)
      setPhase('idle')
      setMessage('设备未连接：连接后由主进程重新读取；未连接时不可写入')
      return
    }
    setPhase('reading')
    setMessage('正在从键盘读取当前回报率…')
    try {
      const value = await api.readKeyboardReportRate(deviceKey)
      if (typeof value.value === 'number') {
        setRate(value.value)
        setSelected(value.value)
      }
      setReadAt(value.readAt)
      setPhase('ready')
      setMessage('读取成功：当前回报率来自设备回读')
    } catch (error) {
      setRate(null)
      setPhase('failed')
      setMessage(error instanceof Error ? error.message : String(error))
    }
  }, [api, connected, deviceKey])

  useEffect(() => {
    void load()
  }, [load])

  const apply = async (): Promise<void> => {
    if (!deviceKey || selected === null || phase === 'writing' || phase === 'reading') return
    setPhase('writing')
    setMessage(`正在写入 ${selected} Hz 并回读确认…`)
    try {
      const result: WriteAndVerifyResult = await api.writeKeyboardReportRate({
        deviceKey,
        capabilityId: 'keyboard.polling_rate',
        value: selected,
      })
      if (typeof result.readbackValue === 'number') setRate(result.readbackValue)
      if (result.status === 'verified') {
        setPhase('verified')
        setMessage(`${result.message}（回读 ${String(result.readbackValue ?? selected)} Hz）`)
        setReadAt(result.verifiedAt ?? new Date().toISOString())
      } else {
        setPhase('failed')
        setMessage(result.message || `写入未通过验证（${result.status}）`)
        if (typeof result.beforeValue === 'number' && typeof result.readbackValue !== 'number') {
          setRate(result.beforeValue)
        }
      }
    } catch (error) {
      setPhase('failed')
      setMessage(error instanceof Error ? error.message : String(error))
    }
  }

  const busy = phase === 'reading' || phase === 'writing'

  return (
    <SectionCard
      title="回报率（真实设备）"
      description="S6-R1：ATK RS7 RGB 的回报率已通过真实读取、写入、回读与重连恢复验证；其它能力仍未验证。"
      action={<Badge tone={phase === 'verified' ? 'success' : phase === 'failed' ? 'danger' : 'outline'}>已验证能力</Badge>}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-caption text-ink-3">当前回报率（设备回读）</p>
          <p className="mt-1 text-title font-semibold text-ink">{rate !== null ? `${rate} Hz` : '—'}</p>
        </div>
        <Badge tone={connected ? 'success' : 'neutral'}>
          {connected ? '已连接' : item.connection === 'sleeping' ? '休眠' : '未连接'}
        </Badge>
      </div>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="回报率档位">
        {KEYBOARD_RATE_OPTIONS.map((hz) => (
          <Button
            key={hz}
            type="button"
            size="sm"
            variant={selected === hz ? 'primary' : 'secondary'}
            aria-pressed={selected === hz}
            disabled={!connected || busy || rate === null}
            onClick={() => setSelected(hz)}
          >
            {hz} Hz
          </Button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={!connected || busy || selected === null || rate === null || selected === rate}
          onClick={() => {
            void apply()
          }}
        >
          {phase === 'writing' ? '写入中…' : '写入并回读'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            void load()
          }}
        >
          {phase === 'reading' ? '读取中…' : '重新读取'}
        </Button>
      </div>
      <p
        role="status"
        className={`mt-4 rounded-[10px] px-3 py-2.5 text-caption ${
          phase === 'failed'
            ? 'bg-danger-soft text-danger'
            : phase === 'verified'
              ? 'bg-success-soft text-success'
              : 'bg-surface-2/70 text-ink-2'
        }`}
      >
        {message}
      </p>
      {readAt && (
        <p className="mt-2 text-[11px] text-ink-3">
          最近读取/确认：{new Date(readAt).toLocaleString()}（本地时间）
        </p>
      )}
      <p className="mt-2 text-[11px] text-ink-3">
        写入由主进程协议适配器发送 SET 报告并自动回读确认；回读不一致或失败时会尝试恢复原值。未验证的设备与能力保持只读。
      </p>
    </SectionCard>
  )
}

type LightingPhase = 'idle' | 'reading' | 'ready' | 'failed'

/** S6-R1：RS7 主灯光只读状态（effect 名称与量纲未确认，不开放写入）。 */
function KeyboardLightingSection({ item }: { item: DeviceShowcaseItem }): React.JSX.Element {
  const api = window.deviceAPI
  const deviceKey = item.deviceKey
  const connected = item.connection === 'connected'
  const [state, setState] = useState<KeyboardLightingState | null>(null)
  const [phase, setPhase] = useState<LightingPhase>('idle')
  const [message, setMessage] = useState('连接后可读取当前灯光状态（只读）')

  const load = useCallback(async (): Promise<void> => {
    if (!connected || !deviceKey) {
      setState(null)
      setPhase('idle')
      setMessage('设备未连接：连接后可读取；灯光写入未开放')
      return
    }
    setPhase('reading')
    setMessage('正在从键盘读取灯光状态…')
    try {
      const next = await api.readKeyboardLighting(deviceKey)
      setState(next)
      setPhase('ready')
      setMessage('读取成功：以下为设备回读的原始值')
    } catch (error) {
      setState(null)
      setPhase('failed')
      setMessage(error instanceof Error ? error.message : String(error))
    }
  }, [api, connected, deviceKey])

  useEffect(() => {
    void load()
  }, [load])

  const busy = phase === 'reading'
  const colorHex = state
    ? '#' + [state.color.r, state.color.g, state.color.b].map((value) => value.toString(16).padStart(2, '0')).join('')
    : null

  return (
    <SectionCard
      title="灯光状态（只读）"
      description="主灯光 GET 报告已由本产品读取验证；effect 名称与 speed/brightness 量纲未确认，因此只展示原始值、不开放写入。"
      action={<Badge tone="outline">仅只读</Badge>}
    >
      {state ? (
        <dl className="divide-y divide-line/70">
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-caption text-ink-3">effect（模式编号）</dt>
            <dd className="font-mono text-caption text-ink">0x{state.effect.toString(16).padStart(2, '0')}（{state.effect}）</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-caption text-ink-3">speed（原始值）</dt>
            <dd className="font-mono text-caption text-ink">0x{state.speed.toString(16).padStart(2, '0')}（{state.speed}）</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-caption text-ink-3">颜色（RGB）</dt>
            <dd className="flex items-center gap-2 text-caption text-ink">
              <span className="inline-block size-3.5 rounded-[4px] border border-line" style={{ backgroundColor: colorHex ?? 'transparent' }} aria-hidden />
              <span className="font-mono">{state.color.r}, {state.color.g}, {state.color.b}</span>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-caption text-ink-3">brightness（原始值）</dt>
            <dd className="font-mono text-caption text-ink">0x{state.brightness.toString(16).padStart(2, '0')}（{state.brightness}）</dd>
          </div>
        </dl>
      ) : (
        <p className="text-caption text-ink-3">尚未读取到灯光状态。</p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={!connected || busy} onClick={() => { void load() }}>
          {phase === 'reading' ? '读取中…' : '读取灯光状态'}
        </Button>
      </div>
      <p
        role="status"
        className={`mt-3 rounded-[10px] px-3 py-2.5 text-caption ${
          phase === 'failed' ? 'bg-danger-soft text-danger' : 'bg-surface-2/70 text-ink-2'
        }`}
      >
        {message}
      </p>
    </SectionCard>
  )
}

export function DeviceDetailPage({
  itemKey,
  onNavigate,
}: {
  itemKey: string | null
  onNavigate: (route: RouteId) => void
}): React.JSX.Element {
  const { hubs, showcase, loading, error, busyHubId, openHub, openHubExternal } = useHubStore()
  const devices = showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard')
  const item = (itemKey ? devices.find((candidate) => candidate.key === itemKey) : undefined) ?? devices[0] ?? null
  const conflict = DEVICE_CONNECTION_META[item?.connection ?? 'disconnected']
  const hub = item?.hubId ? hubs.find((candidate) => candidate.id === item.hubId) ?? null : null
  const support = item?.modelId ? hub?.models.find((model) => model.modelId === item.modelId) ?? null : null
  const busy = !!item?.hubId && busyHubId === item.hubId

  const openHubForItem = (): void => {
    if (!item?.hubId) return
    void (item.hubEmbedState === 'verified' ? openHub(item.hubId) : openHubExternal(item.hubId))
  }

  return (
    <PageShell
      title="设备详情"
      description="名称、产品图与品牌 Logo 来自官方资源；连接状态来自 KM Hub 自己的 HID 发现；键盘回报率可对已验证型号读取/写入并回读确认。"
      actions={
        <>
          <Button type="button" size="sm" variant="secondary" onClick={() => onNavigate('devices')}>
            <ArrowLeft className="size-3.5" aria-hidden />
            返回首页
          </Button>
          {item?.hubId && (
            <Button type="button" size="sm" variant="primary" disabled={busy} onClick={openHubForItem}>
              <ExternalLink className="size-3.5" aria-hidden />
              {busy ? '打开中…' : '打开原厂 Hub'}
            </Button>
          )}
        </>
      }
    >
      {error && (
        <div className="mb-5 rounded-[12px] border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-caption text-danger">
          {error}
        </div>
      )}

      {loading && !item ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="h-[420px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
          <div className="h-[420px] animate-pulse rounded-card border border-line bg-surface-2/60 motion-reduce:animate-none" />
        </div>
      ) : !item ? (
        <SectionCard title="未找到设备" description="当前没有可展示的鼠标或键盘型号。">
          <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate('devices')}>
            返回设备首页
          </Button>
        </SectionCard>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
          <div className="space-y-5">
            <SectionCard
              title={item.displayName}
              description="官方展示名称与产品图来自原厂 Web Hub 资源（失败时使用占位，不影响发现）。"
              action={<Badge tone="outline">{DEVICE_KIND_LABEL[item.kind]}</Badge>}
            >
              <div className="flex items-start justify-between gap-3">
                <DeviceBrandLogo asset={item.brandLogo} brand={item.brand} />
                <span className="text-[11px] text-ink-3">{item.hubName ?? '未登记原厂 Hub'}</span>
              </div>
              <DeviceProductVisual item={item} className="mt-4 h-[340px] p-6" imageClassName="max-h-[300px]" />
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1" title={conflict.hint}>
                <span className="flex items-center gap-2">
                  <StatusDot tone={conflict.tone} />
                  <span className="text-caption font-medium text-ink">{conflict.label}</span>
                </span>
                <span className="text-caption text-ink-3">{conflict.hint}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/70 pt-4">
                <Button
                  type="button"
                  size="sm"
                  variant="soft"
                  disabled={!item.hubId || busy}
                  onClick={openHubForItem}
                >
                  <ExternalLink className="size-3.5" aria-hidden />
                  {busy ? '打开中…' : '打开原厂 Hub'}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('library')}>
                  在设备库查看
                </Button>
              </div>
            </SectionCard>
          </div>

          <div className="space-y-5">
            {item.modelId === RS7_MODEL_ID && <KeyboardRateSection item={item} />}
            {item.modelId === RS7_MODEL_ID && <KeyboardLightingSection item={item} />}
            <SectionCard title="设备信息" description="统一展示结构与 HID 状态字段">
              <dl className="divide-y divide-line/70">
                <InfoRow label="展示名称">{item.displayName}</InfoRow>
                <InfoRow label="型号 ID">
                  <span className="font-mono text-[11px]">{item.modelId ?? '—'}</span>
                </InfoRow>
                <InfoRow label="类型">{DEVICE_KIND_LABEL[item.kind]}</InfoRow>
                <InfoRow label="品牌">{item.brand}</InfoRow>
                <InfoRow label="连接状态">
                  <span className="inline-flex items-center gap-2">
                    <StatusDot tone={conflict.tone} />
                    {conflict.label}
                  </span>
                </InfoRow>
                <InfoRow label="设备键">
                  <span className="font-mono text-[11px]">{item.deviceKey ?? '当前未在 HID 枚举中出现'}</span>
                </InfoRow>
                <InfoRow label="上次 HID 发现">{formatLastSeen(item.lastSeenAt)}</InfoRow>
                <InfoRow label="原厂 Hub">{item.hubName ?? '未登记'}</InfoRow>
                <InfoRow label="内嵌状态">
                  {item.hubEmbedState ? EMBED_STATE_LABEL[item.hubEmbedState].label : '—'}
                </InfoRow>
                <InfoRow label="连接方式">{support?.connection ?? '—'}</InfoRow>
                <InfoRow label="支持等级">
                  {support ? (
                    <Badge tone={SUPPORT_LEVEL_LABEL[support.level].tone}>
                      {SUPPORT_LEVEL_LABEL[support.level].label}
                    </Badge>
                  ) : (
                    '—'
                  )}
                </InfoRow>
              </dl>
            </SectionCard>

            <SectionCard title="官方资源与判定" description="HubAssetService（主进程）解析，Renderer 不直接访问网络">
              <dl className="divide-y divide-line/70">
                <InfoRow label="品牌 Logo">{assetStatusLabel(item.brandLogo)}</InfoRow>
                <InfoRow label="产品图">{assetStatusLabel(item.productImage)}</InfoRow>
              </dl>
              {(item.brandLogo.error ?? item.productImage.error) && (
                <p className="mt-2 line-clamp-2 text-[11px] text-ink-3">{item.brandLogo.error ?? item.productImage.error}</p>
              )}
              <p className="mt-3 flex items-start gap-2 rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <span>
                  连接状态只依据 KM Hub 自己的 HID 只读发现与发现历史：当前枚举到为已连接；无线型号曾发现但当前缺席为休眠；
                  其余为未连接。原厂 Hub 页面或图片不会改变这里的判定。
                </span>
              </p>
            </SectionCard>
          </div>
        </div>
      )}
    </PageShell>
  )
}
