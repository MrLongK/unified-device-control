import { HIDAsync, devicesAsync, type Device } from 'node-hid'
import { COMPX_MOUSE_FRAME_SIZE, parseCompxMouseWireFrame } from './compx-mouse-protocol'
import { CompxTransportError, type CompxMouseTransport } from './compx-mouse-adapter'

export const ATK_MOUSE_VID = 0x373b
export const ATK_MOUSE_8K_PID = 0x101b

/**
 * 实测该 PID 的 USB 接口 1 下有多个 HID 顶层集合：
 * - Col05 usagePage 0xFF02 usage 2：Input=17 / Output=17（Report ID 8 的真实收发集合）
 * - Col06 usagePage 0xFF04 usage 2：仅 Feature=8（厂商过滤规则里的 receiver 识别集合）
 * 因此协议收发必须选 usagePage 0xFF02 / usage 2 的集合；用错集合 WriteFile 返回 ERROR_INVALID_FUNCTION。
 */
export const ATK_MOUSE_PROTOCOL_USAGE_PAGE = 0xff02
export const ATK_MOUSE_PROTOCOL_USAGE = 2

export function selectCompxMouseInterface(devices: readonly Device[]): Device | undefined {
  return devices.find((device) => {
    if (device.vendorId !== ATK_MOUSE_VID || device.productId !== ATK_MOUSE_8K_PID) return false
    if (device.usagePage !== ATK_MOUSE_PROTOCOL_USAGE_PAGE || device.usage !== ATK_MOUSE_PROTOCOL_USAGE) return false
    const product = (device.product ?? '').toLowerCase()
    return product.includes('atk mouse 8k dongle')
  })
}

export class CompxMouseHidTransport implements CompxMouseTransport {
  private device: HIDAsync | null = null

  private constructor(private readonly path: string) {}

  static async openDefault(): Promise<CompxMouseHidTransport> {
    const devices = await devicesAsync()
    const target = selectCompxMouseInterface(devices)
    if (!target?.path) {
      throw new CompxTransportError('DEVICE_NOT_FOUND', '未找到 ATK Mouse 8K Dongle 的 COMPX 协议 HID 接口')
    }
    const transport = new CompxMouseHidTransport(target.path)
    await transport.open()
    return transport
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
        throw new CompxTransportError('INTERFACE_BUSY', `无法打开 COMPX HID 接口: ${message}`)
      }
      throw new CompxTransportError('DEVICE_NOT_FOUND', `无法打开 COMPX HID 接口: ${message}`)
    }
  }

  async close(): Promise<void> {
    const device = this.device
    this.device = null
    if (!device) return
    try {
      await device.close()
    } catch {
      // 关闭失败不影响后续重新打开鉴权
    }
  }

  async exchange(wire: Uint8Array, timeoutMs = 1500): Promise<Uint8Array> {
    await this.open()
    const device = this.device
    if (!device) throw new CompxTransportError('DEVICE_NOT_FOUND', 'COMPX HID 接口未打开')
    try {
      await device.write(Buffer.from(wire))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new CompxTransportError('WRITE_REJECTED', `发送 COMPX 输出报告失败: ${message}`)
    }

    const expectedCommand = wire[1] ?? 0xff
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      let data: Buffer | undefined
      try {
        data = await device.read(remaining)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new CompxTransportError('WRITE_REJECTED', `读取 COMPX 输入报告失败: ${message}`)
      }
      if (!data || data.length < COMPX_MOUSE_FRAME_SIZE) continue
      const raw = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      try {
        const frame = parseCompxMouseWireFrame(raw)
        if (frame.command === expectedCommand) return raw.slice()
      } catch {
        // 可能是鼠标移动报告或与 HUB 并发产生的其它响应，继续等待匹配命令
      }
    }
    throw new CompxTransportError('PROTOCOL_TIMEOUT', `等待 COMPX 响应超时（命令 0x${expectedCommand.toString(16)}）`)
  }
}
