import { HIDAsync, devicesAsync, type Device } from 'node-hid'
import {
  classifyRs7Response,
  normalizeRs7Report,
  RS7_REPORT_SIZE,
  type Rs7ResponseKind,
} from './rs7-keyboard-protocol'
import type { Rs7ResponseMatcher } from './rs7-keyboard-adapter'

export const ATK_RS7_VID = 0x373b
export const ATK_RS7_PID = 0x1044
/** 只读枚举快照：RS7 的协议集合为 usagePage 0xFF60 / usage 0x61（interface 1）。 */
export const ATK_RS7_USAGE_PAGE = 0xff60
export const ATK_RS7_USAGE = 0x61

export function selectRs7KeyboardInterface(devices: readonly Device[]): Device | undefined {
  return devices.find((device) => {
    if (device.vendorId !== ATK_RS7_VID || device.productId !== ATK_RS7_PID) return false
    if (device.usagePage !== ATK_RS7_USAGE_PAGE || device.usage !== ATK_RS7_USAGE) return false
    // 产品名仅作交叉校验；若产品名缺省则仍以 VID/PID/usage 为准
    const product = (device.product ?? '').toLowerCase()
    return product === '' || product.includes('atk rs7')
  })
}

export type Rs7TransportErrorCode = 'PROTOCOL_TIMEOUT' | 'DEVICE_NOT_FOUND' | 'INTERFACE_BUSY' | 'WRITE_REJECTED'

export class Rs7TransportError extends Error {
  readonly code: Rs7TransportErrorCode

  constructor(code: Rs7TransportErrorCode, message: string) {
    super(message)
    this.name = 'Rs7TransportError'
    this.code = code
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * RS7 键盘 32 字节 HID 报告传输。
 * node-hid 约定：write 数组首字节是 Report ID；RS7 的该集合为无编号报告（Report ID 0），
 * 因此发送 33 字节 [0x00, ...32B 载荷]；读回若带前导 0x00 则归一化剥离。
 */
export class Rs7KeyboardHidTransport {
  private device: HIDAsync | null = null
  /** 最近一次读到输入报告的时刻；用于发送前按“静默窗口”排空陈旧响应（多读者共享接口）。 */
  private lastInputAt = 0

  private constructor(private path: string) {}

  static async openDefault(): Promise<Rs7KeyboardHidTransport> {
    const devices = await devicesAsync()
    const target = selectRs7KeyboardInterface(devices)
    if (!target?.path) {
      throw new Rs7TransportError('DEVICE_NOT_FOUND', '未找到 ATK RS7 RGB 的 0xFF60/0x61 协议 HID 集合')
    }
    const transport = new Rs7KeyboardHidTransport(target.path)
    await transport.open()
    return transport
  }

  /** 设备设置后可能重枚举：轮询直到重新出现并可打开。 */
  static async waitAndOpen(timeoutMs = 8000): Promise<Rs7KeyboardHidTransport> {
    const deadline = Date.now() + timeoutMs
    let lastError: unknown
    while (Date.now() < deadline) {
      try {
        const devices = await devicesAsync()
        const target = selectRs7KeyboardInterface(devices)
        if (target?.path) {
          const transport = new Rs7KeyboardHidTransport(target.path)
          await transport.open()
          return transport
        }
      } catch (error) {
        lastError = error
      }
      await sleep(200)
    }
    const detail = lastError instanceof Error ? `: ${lastError.message}` : ''
    throw new Rs7TransportError('DEVICE_NOT_FOUND', `等待 RS7 协议接口重新出现超时${detail}`)
  }

  get opened(): boolean {
    return this.device !== null
  }

  async open(): Promise<void> {
    if (this.device) return
    try {
      this.device = await HIDAsync.open(this.path, { nonExclusive: true })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (/access|busy|denied|占用|拒绝访问/i.test(message)) {
        throw new Rs7TransportError('INTERFACE_BUSY', `无法打开 RS7 协议 HID 接口: ${message}`)
      }
      throw new Rs7TransportError('DEVICE_NOT_FOUND', `无法打开 RS7 协议 HID 接口: ${message}`)
    }
  }

  async close(): Promise<void> {
    const device = this.device
    this.device = null
    if (!device) return
    try {
      await device.close()
    } catch {
      // 关闭失败不影响后续重新打开
    }
  }

  /** 发送 32 字节报告（不加前导 Report ID 字节到协议层数据）。 */
  async send(report: Uint8Array, timeoutMs = 1500): Promise<void> {
    if (report.length !== RS7_REPORT_SIZE) {
      throw new Rs7TransportError('WRITE_REJECTED', `RS7 发送报告长度必须为 ${RS7_REPORT_SIZE}，实际 ${report.length}`)
    }
    await this.open()
    const device = this.device
    if (!device) throw new Rs7TransportError('DEVICE_NOT_FOUND', 'RS7 协议 HID 接口未打开')
    const outbound = Buffer.alloc(report.length + 1)
    outbound[0] = 0x00
    outbound.set(report, 1)
    try {
      await device.write(outbound)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Rs7TransportError('WRITE_REJECTED', `发送 RS7 输出报告失败: ${message}`)
    }
    // timeoutMs 参数用于接口一致性；写入本身为异步完成，读响应由 exchange 负责
    void timeoutMs
  }

  /** 发送报告并等待匹配类型的 GET 响应（其它命令/噪声报告被忽略）。 */
  async exchange(report: Uint8Array, expect: Rs7ResponseKind, timeoutMs = 1500): Promise<Uint8Array> {
    return this.exchangeMatch(report, (raw) => classifyRs7Response(raw) === expect, timeoutMs, `（${expect}，${timeoutMs}ms）`)
  }

  /**
   * 发送报告并等待任意匹配响应（按响应首字节/偏移匹配，忽略噪声）。
   * 用于改键（0x04/0x05/0x06/0x11/0x12/0x13）与磁轴等新命令；回报率/灯光行为不变。
   */
  async exchangeMatch(report: Uint8Array, match: Rs7ResponseMatcher, timeoutMs = 1500, label?: string): Promise<Uint8Array> {
    if (!this.device) await this.open()
    // 多读者共享同一 HID 集合：若距上次读已有一段时间，先丢弃队列里的陈旧/并发响应（读到 ~70ms 静默即止）。
    if (Date.now() - this.lastInputAt > 150) await this.drainInput()
    await this.send(report, timeoutMs)
    const device = this.device
    if (!device) throw new Rs7TransportError('DEVICE_NOT_FOUND', 'RS7 协议 HID 接口未打开')
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      let data: Buffer | undefined
      try {
        data = await device.read(remaining)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Rs7TransportError('WRITE_REJECTED', `读取 RS7 输入报告失败: ${message}`)
      }
      if (!data || data.length < RS7_REPORT_SIZE) continue
      let normalized: Uint8Array
      try {
        normalized = normalizeRs7Report(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
      } catch {
        continue
      }
      this.lastInputAt = Date.now()
      if (match(normalized)) return normalized
    }
    throw new Rs7TransportError('PROTOCOL_TIMEOUT', `等待 RS7 响应超时${label ?? `（${timeoutMs}ms）`}`)
  }

  /** 排空输入队列中的陈旧/并发帧：短读直到无数据或累计静默（最多 ~140ms）。 */
  private async drainInput(quietMs = 70, maxMs = 140): Promise<void> {
    const device = this.device
    if (!device) return
    const deadline = Date.now() + maxMs
    while (Date.now() < deadline) {
      let data: Buffer | undefined
      try {
        data = await device.read(quietMs)
      } catch {
        break
      }
      if (!data || data.length === 0) break
      this.lastInputAt = Date.now()
    }
  }
}
