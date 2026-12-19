import { useEffect, useState } from 'react'
import { Download, Info, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Switch } from '../components/ui/switch'
import { Segmented, SegmentedItem, Tabs } from '../components/ui/tabs'
import { PageShell } from '../components/app/page-shell'
import { SectionCard } from '../components/app/section-card'
import { ParameterRow } from '../components/app/parameter-row'
import { useTheme, type ThemeMode } from '../design-system/theme'
import { useDeviceStore } from '../state/device-store'
import type { HidDiagnosticsSnapshot, HidDiscoverySnapshot, MockScenario } from '@shared/contracts'

const SCENARIOS: { id: MockScenario; label: string; hint: string }[] = [
  { id: 'ok', label: '正常', hint: '写入成功并回读一致' },
  { id: 'mismatch', label: '回读不一致', hint: '演示失败态与保留确认值' },
  { id: 'timeout', label: '响应超时', hint: '演示错误码与重试策略' },
]

export function SettingsPage(): React.JSX.Element {
  const { mode, setMode } = useTheme()
  const { devices, scenario, setScenario, setDeviceConnected } = useDeviceStore()
  const [diagnostics, setDiagnostics] = useState<HidDiagnosticsSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [discovery, setDiscovery] = useState<HidDiscoverySnapshot | null>(null)
  const [discoveryLoading, setDiscoveryLoading] = useState(false)
  const [lastHidEvent, setLastHidEvent] = useState<string | null>(null)
  const [autoStart, setAutoStart] = useState(false)
  const [tray, setTray] = useState(true)
  const [motion, setMotion] = useState(true)

  const refresh = (): void => {
    setLoading(true)
    void window.deviceAPI
      .getHidDiagnostics()
      .then((snapshot) => setDiagnostics(snapshot))
      .finally(() => setLoading(false))
  }

  const refreshDiscovery = (): void => {
    setDiscoveryLoading(true)
    void window.deviceAPI
      .getHidDiscovery()
      .then((snapshot) => setDiscovery(snapshot))
      .finally(() => setDiscoveryLoading(false))
  }

  useEffect(() => {
    refresh()
    refreshDiscovery()
    const unsubscribe = window.deviceAPI.onHidChanged((event) => {
      setLastHidEvent(`${event.reason === 'added' ? '新增' : '移除'} ${event.deviceKeys.length} 个设备（${event.at.slice(11, 19)}）`)
      refreshDiscovery()
    })
    return unsubscribe
  }, [])

  return (
    <PageShell
      title="设置与诊断"
      description="外观、Mock 场景与只读 HID 诊断；诊断只枚举，不打开接口。"
      actions={
        <>
          <Badge tone="success"><ShieldCheck className="size-3" />只读模式</Badge>
          <Button size="sm" variant="secondary" onClick={refresh} disabled={loading}>
            <RotateCcw className="size-3.5" />
            {loading ? '刷新中…' : '刷新诊断'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 space-y-5 xl:col-span-8">
          <SectionCard title="外观" description="主题、动效与信息密度">
            <ParameterRow
              label="主题"
              description="浅色与深色保持同一布局结构"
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
            <ParameterRow label="动效" description="关闭后减少过渡与位移动画" control={<Switch checked={motion} onCheckedChange={setMotion} />} />
            <ParameterRow label="语言" description="首版仅简体中文" control={<Badge tone="neutral">简体中文</Badge>} />
          </SectionCard>

          <SectionCard title="启动与行为" description="桌面常驻相关选项（Mock 开关，不落盘）">
            <ParameterRow label="开机启动" description="Windows 登录后自动运行" control={<Switch checked={autoStart} onCheckedChange={setAutoStart} />} />
            <ParameterRow label="关闭窗口时最小化到托盘" description="保持设备连接与状态监听" control={<Switch checked={tray} onCheckedChange={setTray} />} />
          </SectionCard>

          <SectionCard
            title="真实 HID 只读发现"
            description="node-hid 异步枚举，按物理设备聚合多 interface；定时轮询兜底，不打开接口、不发送报文"
            action={
              <div className="flex items-center gap-2">
                <Badge tone="success">只读</Badge>
                <Button size="sm" variant="secondary" onClick={refreshDiscovery} disabled={discoveryLoading}>
                  <RotateCcw className="size-3.5" />
                  {discoveryLoading ? '扫描中…' : '扫描'}
                </Button>
              </div>
            }
          >
            {discovery ? (
              <>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    ['物理设备', String(discovery.deviceCount)],
                    ['HID 接口', String(discovery.interfaceCount)],
                    ['已锁定', String(discovery.locks.length)],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-[12px] border border-line/80 bg-surface-2/60 px-3 py-2">
                      <p className="text-[11px] text-ink-3">{label}</p>
                      <p className="tabular mt-0.5 text-[15px] font-semibold text-ink">{value}</p>
                    </div>
                  ))}
                </div>
                <ul className="mt-3 max-h-[260px] divide-y divide-line/70 overflow-y-auto rounded-[12px] border border-line/70">
                  {discovery.devices.map((device) => (
                    <li key={device.deviceKey} className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="tabular shrink-0 font-mono text-[11px] text-ink-3">
                          0x{device.vendorId.toString(16).padStart(4, '0')}:0x{device.productId.toString(16).padStart(4, '0')}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-caption text-ink">{device.product ?? device.manufacturer ?? '未命名设备'}</span>
                        <Badge tone="neutral">{device.interfaceCount} 接口</Badge>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] text-ink-3">{device.deviceKey}</span>
                        {device.interfaces.map((item, index) => (
                          <span key={index} className="rounded-[5px] border border-line/70 px-1 font-mono text-[10px] text-ink-3">
                            {item.usagePage ?? '?'}:{item.usage ?? '?'}
                          </span>
                        ))}
                      </div>
                    </li>
                  ))}
                  {discovery.devices.length === 0 && <li className="px-3 py-6 text-center text-caption text-ink-3">未枚举到 HID 设备</li>}
                </ul>
                {discovery.warnings.length > 0 && (
                  <p className="mt-2 text-[11px] text-warning">{discovery.warnings.join('；')}</p>
                )}
                <p className="mt-2 text-[11px] text-ink-3">
                  快照 {new Date(discovery.capturedAt).toLocaleString('zh-CN')} · 每 4s 轮询差集（设备到达/移除）。
                  Windows 设备通知未接入（无原生模块），当前为兜底轮询；接口 path 等运行时字段不展示。
                  {lastHidEvent ? ` 最近事件：${lastHidEvent}` : ''}
                </p>
              </>
            ) : (
              <p className="text-caption text-ink-3">正在扫描 HID 设备…</p>
            )}
          </SectionCard>

          <SectionCard
            title="Mock 服务控制"
            description="驱动写入结果与设备连接状态；事件经 IPC 推送回渲染层"
            action={<Badge tone="neutral">S3</Badge>}
          >
            <Tabs value={scenario} onValueChange={(value) => void setScenario(value as MockScenario)}>
              <Segmented className="mb-3">
                {SCENARIOS.map((item) => <SegmentedItem key={item.id} value={item.id}>{item.label}</SegmentedItem>)}
              </Segmented>
            </Tabs>
            <p className="mb-3 text-caption text-ink-3">{SCENARIOS.find((item) => item.id === scenario)?.hint}（在鼠标/键盘页点击「应用」查看）</p>
            {devices.map((device) => (
              <ParameterRow
                key={device.deviceKey}
                label={`${device.brand} · ${device.model}`}
                description="断开后设备状态事件会更新侧栏与页面"
                control={<Switch checked={device.connected} onCheckedChange={(checked) => void setDeviceConnected(device.deviceKey, checked)} />}
              />
            ))}
          </SectionCard>

          <SectionCard
            title="HID 只读诊断"
            description="node-hid 枚举结果；不打开接口、不发送任何报文"
            action={<Badge tone="neutral">{diagnostics ? `${diagnostics.interfaceCount} 个接口` : '读取中'}</Badge>}
          >
            {diagnostics ? (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ['Electron', diagnostics.runtime.electron],
                    ['Node', diagnostics.runtime.node],
                    ['node-hid', diagnostics.transport.version],
                    ['平台', `${diagnostics.runtime.platform}/${diagnostics.runtime.arch}`],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-[12px] border border-line/80 bg-surface-2/60 px-3 py-2">
                      <p className="text-[11px] text-ink-3">{label}</p>
                      <p className="tabular mt-0.5 font-mono text-[12px] text-ink">{value}</p>
                    </div>
                  ))}
                </div>
                <ul className="mt-3 max-h-[220px] divide-y divide-line/70 overflow-y-auto rounded-[12px] border border-line/70">
                  {diagnostics.interfaces.slice(0, 40).map((item, index) => (
                    <li key={index} className="flex items-center gap-3 px-3 py-2 text-caption">
                      <span className="tabular shrink-0 font-mono text-[11px] text-ink-3">
                        0x{item.vendorId.toString(16).padStart(4, '0')}:0x{item.productId.toString(16).padStart(4, '0')}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink">{item.product ?? item.manufacturer ?? '未命名接口'}</span>
                      <span className="tabular shrink-0 text-[11px] text-ink-3">usage {item.usagePage ?? '?'}:{item.usage ?? '?'}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-ink-3">快照时间 {new Date(diagnostics.capturedAt).toLocaleString('zh-CN')} · 路径等运行时字段不在界面展示</p>
              </>
            ) : (
              <p className="text-caption text-ink-3">正在读取诊断…</p>
            )}
          </SectionCard>
        </div>

        <div className="col-span-12 space-y-5 xl:col-span-4">
          <SectionCard title="关于" description="版本信息">
            <div className="space-y-2 text-caption">
              <div className="flex justify-between"><span className="text-ink-3">应用版本</span><span className="tabular">0.1.0</span></div>
              <div className="flex justify-between"><span className="text-ink-3">Electron</span><span className="tabular">{diagnostics?.runtime.electron ?? '—'}</span></div>
              <div className="flex justify-between"><span className="text-ink-3">当前阶段</span><span>S7 路线 A · 真实 HID 只读 + 原厂 Hub</span></div>
            </div>
          </SectionCard>
          <SectionCard title="数据与隐私" description="本地优先，默认不上传">
            <div className="space-y-2">
              <Button size="sm" variant="secondary" className="w-full justify-start"><Download className="size-3.5" />导出诊断摘要（确认后生成）</Button>
              <p className="flex items-start gap-2 text-[11px] text-ink-3">
                <Info className="mt-0.5 size-3.5 shrink-0" />
                默认不记录原始 HID 报文；导出前展示内容摘要。
              </p>
            </div>
          </SectionCard>
          <SectionCard title="危险区域" description="不可逆操作需二次确认">
            <Button size="sm" variant="danger" className="w-full justify-start" disabled><Trash2 className="size-3.5" />重置本地数据（未启用）</Button>
          </SectionCard>
        </div>
      </div>
    </PageShell>
  )
}
