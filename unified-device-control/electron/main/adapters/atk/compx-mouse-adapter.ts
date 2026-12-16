import type { Capability } from '../../../shared/contracts'
import {
  buildCompxGetConfigWire,
  buildCompxSetConfigWire,
  buildCompxSimpleQueryWire,
  CompxMouseCommand,
  CompxMouseStatus,
  CompxProtocolError,
  COMPX_REPORT_RATE_OPTIONS,
  encodeCompxConfigBlock,
  parseCompxCidMid,
  parseCompxConfigBlock,
  parseCompxDongleVersion,
  parseCompxMouseVersion,
  parseCompxMouseWireFrame,
  parseCompxWirelessOnline,
  reportRateToCode,
  type CompxCidMid,
  type CompxConfigBlock,
  type CompxMouseVersion,
  type CompxReportRate,
  type CompxWirelessOnline,
} from './compx-mouse-protocol'

export type CompxTransportErrorCode = 'PROTOCOL_TIMEOUT' | 'DEVICE_NOT_FOUND' | 'INTERFACE_BUSY' | 'WRITE_REJECTED'

export class CompxTransportError extends Error {
  readonly code: CompxTransportErrorCode

  constructor(code: CompxTransportErrorCode, message: string) {
    super(message)
    this.name = 'CompxTransportError'
    this.code = code
  }
}

/** 最小传输接口：由 node-hid 传输或单测 Fake 实现。 */
export interface CompxMouseTransport {
  exchange(wire: Uint8Array, timeoutMs?: number): Promise<Uint8Array>
}

/**
 * 静态代码 tt.reportRateMap 的完整档位；是否被当前固件全部接受以设备响应为准。
 * verified=false：尚未完成本产品发起的 E3 读取对照 / E4 写入回读重连验证。
 */
export const ATK_MOUSE_8K_CAPABILITIES: Capability[] = [
  {
    id: 'mouse.polling_rate',
    label: '回报率',
    kind: 'numeric',
    access: 'read-write',
    unit: 'hz',
    options: [...COMPX_REPORT_RATE_OPTIONS],
    verified: false,
  },
]

/**
 * S6 协议适配器（ATK 烈空 Z1 / ATK Mouse 8K Dongle，COMPX 协议）。
 * 写入事务由上层完成；本类只负责：读取完整配置块、仅修改目标字段并写回。
 */
export class CompxMouseAdapter {
  readonly id = 'atk.compx.mouse-8k-dongle'
  readonly capabilities = ATK_MOUSE_8K_CAPABILITIES

  constructor(
    private readonly transport: CompxMouseTransport,
    private readonly timeoutMs = 1500,
  ) {}

  async readWirelessOnline(): Promise<CompxWirelessOnline> {
    const raw = await this.exchange(CompxMouseCommand.GetWirelessMouseOnline, 800)
    return parseCompxWirelessOnline(raw)
  }

  async readDongleVersion(): Promise<string> {
    const raw = await this.exchange(CompxMouseCommand.GetDongleVersion, 800)
    return parseCompxDongleVersion(raw)
  }

  async readMouseVersion(): Promise<CompxMouseVersion> {
    const raw = await this.exchange(CompxMouseCommand.GetMouseVersion, this.timeoutMs)
    return parseCompxMouseVersion(raw)
  }

  async readMouseCidMid(): Promise<CompxCidMid> {
    const raw = await this.exchange(CompxMouseCommand.GetMouseCIDMID, this.timeoutMs)
    return parseCompxCidMid(raw)
  }

  async readConfigBlock(): Promise<CompxConfigBlock> {
    const raw = await this.transport.exchange(buildCompxGetConfigWire(), this.timeoutMs)
    return parseCompxConfigBlock(raw)
  }

  async readPollingRate(): Promise<number> {
    return (await this.readConfigBlock()).reportRate
  }

  async writePollingRate(hz: number): Promise<void> {
    reportRateToCode(hz)
    const current = await this.readConfigBlock()
    const next: CompxConfigBlock = { ...current, reportRate: hz as CompxReportRate }
    const raw = await this.transport.exchange(buildCompxSetConfigWire(next), this.timeoutMs)
    const frame = parseCompxMouseWireFrame(raw)
    if (frame.command !== CompxMouseCommand.SetEEPROM) {
      throw new CompxProtocolError(
        'UNEXPECTED_COMMAND',
        `写回报率响应命令异常: 0x${frame.command.toString(16)}`,
      )
    }
    if (frame.status !== CompxMouseStatus.Success) {
      throw new CompxProtocolError('DEVICE_REJECTED', `设备拒绝写入回报率，commandStatus=${frame.status}`)
    }
  }

  /** 只用于诊断/测试：按静态 create 规则从配置对象生成写帧（不改变设备）。 */
  static buildSetBlockPayload(block: CompxConfigBlock): Uint8Array {
    return encodeCompxConfigBlock(block)
  }

  private async exchange(command: CompxMouseCommand, timeoutMs: number): Promise<Uint8Array> {
    return this.transport.exchange(buildCompxSimpleQueryWire(command), timeoutMs)
  }
}
