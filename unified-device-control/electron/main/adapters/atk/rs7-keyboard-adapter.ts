import type { Capability } from '../../../shared/contracts'
import {
  buildGetLightingReport,
  buildGetReportRateReport,
  buildSetReportRateReport,
  parseLightingReport,
  parseReportRateReport,
  RS7_REPORT_RATES,
  type Rs7Lighting,
  type Rs7ReportRate,
  type Rs7ResponseKind,
} from './rs7-keyboard-protocol'

/** 响应匹配函数：按响应首字节/偏移自定义匹配（忽略噪声报告）。 */
export type Rs7ResponseMatcher = (report: Uint8Array) => boolean

/** 最小传输接口：由 node-hid 传输或单测 Fake 实现。 */
export interface Rs7KeyboardTransport {
  send(report: Uint8Array, timeoutMs?: number): Promise<void>
  exchange(report: Uint8Array, expect: Rs7ResponseKind, timeoutMs?: number): Promise<Uint8Array>
  /** 发送并按匹配函数等待响应（改键/磁轴等新命令使用；回报率/灯光仍用 exchange）。 */
  exchangeMatch(report: Uint8Array, match: Rs7ResponseMatcher, timeoutMs?: number): Promise<Uint8Array>
}

/**
 * RS7 能力声明：keyboard.polling_rate 已于 2026-12-19 通过真实设备 E3+E4
 * （写入→回读→关闭重开接口重读→恢复原值），verified=true。
 * 灯光协议虽已解出，但 effect 名称/speed/brightness 量纲未确认，不声明为能力。
 */
export const ATK_RS7_CAPABILITIES: Capability[] = [
  {
    id: 'keyboard.polling_rate',
    label: '回报率',
    kind: 'numeric',
    access: 'read-write',
    unit: 'hz',
    // 四档 1000/2000/4000/8000 均经真机 E4 验证（见证据 §7.2.1）
    options: [...RS7_REPORT_RATES],
    verified: true,
  },
]

export class Rs7KeyboardAdapter {
  readonly id = 'atk.rs7-rgb.keyboard'
  readonly capabilities = ATK_RS7_CAPABILITIES

  constructor(
    private readonly transport: Rs7KeyboardTransport,
    private readonly timeoutMs = 1500,
  ) {}

  async readReportRate(): Promise<Rs7ReportRate> {
    const raw = await this.transport.exchange(buildGetReportRateReport(), 'report-rate', this.timeoutMs)
    return parseReportRateReport(raw)
  }

  async readLighting(): Promise<Rs7Lighting> {
    const raw = await this.transport.exchange(buildGetLightingReport(), 'lighting', this.timeoutMs)
    return parseLightingReport(raw)
  }

  /** 发送回报率 SET 报告；是否被设备接受以随后 GET 回读为准。 */
  async writeReportRate(hz: number): Promise<void> {
    await this.transport.send(buildSetReportRateReport(hz), this.timeoutMs)
  }
}
