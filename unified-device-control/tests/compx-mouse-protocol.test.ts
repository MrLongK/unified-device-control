import { describe, expect, it } from 'vitest'
import {
  buildCompxGetConfigWire,
  buildCompxSetConfigWire,
  buildCompxSimpleQueryWire,
  bytesToHex,
  COMPX_REPORT_RATE_CODE,
  CompxMouseCommand,
  CompxMouseStatus,
  CompxProtocolError,
  crc85,
  encodeCompxConfigBlock,
  parseCompxCidMid,
  parseCompxConfigBlock,
  parseCompxDongleVersion,
  parseCompxMouseVersion,
  parseCompxMouseWireFrame,
  parseCompxWirelessOnline,
  reportRateFromCode,
  reportRateToCode,
  type CompxConfigBlock,
} from '../electron/main/adapters/atk/compx-mouse-protocol'
import { CompxMouseAdapter, type CompxMouseTransport } from '../electron/main/adapters/atk/compx-mouse-adapter'
import { selectCompxMouseInterface } from '../electron/main/adapters/atk/compx-mouse-transport'
import type { Device } from 'node-hid'

const HEX = (bytes: Uint8Array): string => bytesToHex(bytes)

function expectProtocolCode(fn: () => unknown, code: string): void {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(CompxProtocolError)
    expect((error as CompxProtocolError).code).toBe(code)
    return
  }
  throw new Error(`expected CompxProtocolError(${code}) but no error thrown`)
}

describe('S6 COMPX 8K 鼠标协议 · 固定测试向量（静态定义 + 抓包）', () => {
  it('抓包中 HUB 周期查询帧逐字节一致（GetMouseCIDMID / GetMouseVersion / GetWirelessMouseOnline）', () => {
    expect(HEX(buildCompxSimpleQueryWire(CompxMouseCommand.GetMouseCIDMID))).toBe(
      '081000000000000000000000000000003d',
    )
    expect(HEX(buildCompxSimpleQueryWire(CompxMouseCommand.GetMouseVersion))).toBe(
      '081200000000000000000000000000003b',
    )
    expect(HEX(buildCompxSimpleQueryWire(CompxMouseCommand.GetWirelessMouseOnline))).toBe(
      '080300000000000000000000000000004a',
    )
  })

  it('解析 v6 抓包中的 GetWirelessMouseOnline 响应（含校验/状态/RF ID）', () => {
    const raw = Uint8Array.from(Buffer.from('080300000001003c922200000000000059', 'hex'))
    const frame = parseCompxMouseWireFrame(raw)
    expect(frame.command).toBe(CompxMouseCommand.GetWirelessMouseOnline)
    expect(frame.status).toBe(CompxMouseStatus.Success)
    expect(frame.dataValidLen).toBe(1)
    const parsed = parseCompxWirelessOnline(raw)
    expect(parsed).toEqual({ online: false, rfId3: 0x3c, rfId2: 0x92, rfId1: 0x22 })
  })

  it('校验和 = 85 - sum([8, frame[0..14]])；篡改任一字节必须拒绝', () => {
    const raw = Uint8Array.from(Buffer.from('080300000001003c922200000000000059', 'hex'))
    raw[7] = 0x00
    expectProtocolCode(() => parseCompxMouseWireFrame(raw), 'CHECKSUM')
  })

  it('非 Success 状态（实测 GetDongleVersion 返回 0x01）被拒绝', () => {
    const raw = Uint8Array.from(Buffer.from('081d01000000000000000000000000002f', 'hex'))
    const frame = parseCompxMouseWireFrame(raw)
    expect(frame.command).toBe(CompxMouseCommand.GetDongleVersion)
    expect(frame.status).toBe(CompxMouseStatus.Fail)
    expectProtocolCode(() => parseCompxDongleVersion(raw), 'DEVICE_REJECTED')
  })

  it('GetEEPROM(0,10) 与 SetEEPROM 配置块固定向量', () => {
    expect(HEX(buildCompxGetConfigWire())).toBe('08080000000a000000000000000000003b')

    const block: CompxConfigBlock = { reportRate: 1000, maxDpi: 4, currentDpi: 2, bhop: 0, buttonOperationMode: 0 }
    expect(HEX(encodeCompxConfigBlock(block))).toBe('01540451025300550055')
    expect(HEX(buildCompxSetConfigWire(block))).toBe('08070000000a0154045102530055005593')

    const set2 = buildCompxSetConfigWire({ ...block, reportRate: 2000 })
    expect(HEX(set2)).toBe('08070000000a1045045102530055005593')
  })

  it('配置块响应解析 + 每字段 85-value 校验', () => {
    const response = Uint8Array.from(Buffer.from('08080000000a0154045102530055005592', 'hex'))
    expect(parseCompxConfigBlock(response)).toEqual({
      reportRate: 1000,
      maxDpi: 4,
      currentDpi: 2,
      bhop: 0,
      buttonOperationMode: 0,
    })

    const broken = response.slice()
    broken[9] = (broken[9] ?? 0) + 1
    // 外层帧校验已不一致
    expectProtocolCode(() => parseCompxConfigBlock(broken), 'CHECKSUM')

    // 外层校验重算但字段 CRC 错误（wire[7] = payload[1] = reportRate CRC）
    const badCrc = response.slice()
    badCrc[7] = 0x00
    const sum = Array.from(badCrc.subarray(1, 16)).reduce((total, value) => total + value, 0)
    badCrc[16] = (85 - ((8 + sum) & 0xff)) & 0xff
    expectProtocolCode(() => parseCompxConfigBlock(badCrc), 'INVALID_CONFIG')
  })

  it('回报率映射完整对应静态 Re.ReportRate', () => {
    expect(COMPX_REPORT_RATE_CODE).toEqual({
      1000: 1,
      500: 2,
      250: 4,
      125: 8,
      2000: 16,
      4000: 32,
      8000: 64,
    })
    for (const [hz, code] of Object.entries(COMPX_REPORT_RATE_CODE)) {
      expect(reportRateToCode(Number(hz))).toBe(code)
      expect(reportRateFromCode(code)).toBe(Number(hz))
      expect(crc85(code)).toBe((85 - code) & 0xff)
    }
    expectProtocolCode(() => reportRateToCode(1500), 'UNSUPPORTED')
  })

  it('CID/MID、鼠标版本解析布局与静态 ze/je 类一致', () => {
    const cidPayload = Uint8Array.from([0x12, 0x34, 0, 0, 0, 0, 0xaa, 0xbb, 0xcc, 0xdd])
    const cidWire = buildRawResponse(CompxMouseCommand.GetMouseCIDMID, cidPayload)
    expect(parseCompxCidMid(cidWire)).toEqual({ cid: 0x12, mid: 0x34, uniqueId: 'aa.bb.cc.dd' })

    const versionPayload = Uint8Array.from([0x01, 0x0a, 0x03, 0, 0, 0, 0, 0, 0, 0])
    const versionWire = buildRawResponse(CompxMouseCommand.GetMouseVersion, versionPayload)
    expect(parseCompxMouseVersion(versionWire)).toEqual({ version: '1.0a', features: 3 })
  })
})

function buildRawResponse(command: number, payload: Uint8Array, status = 0): Uint8Array {
  const frame = new Uint8Array(16)
  frame[0] = command
  frame[1] = status
  frame[4] = payload.length
  frame.set(payload, 5)
  let sum = 8
  for (let index = 0; index < 15; index += 1) sum += frame[index] ?? 0
  frame[15] = (85 - (sum & 0xff)) & 0xff
  const wire = new Uint8Array(17)
  wire[0] = 8
  wire.set(frame, 1)
  return wire
}

describe('S6 COMPX 鼠标适配器（FakeTransport，不触达真实设备）', () => {
  const configBlock: CompxConfigBlock = { reportRate: 1000, maxDpi: 4, currentDpi: 2, bhop: 0, buttonOperationMode: 0 }

  function makeFake(): { transport: CompxMouseTransport; sent: Uint8Array[] } {
    const sent: Uint8Array[] = []
    let state = { ...configBlock }
    const transport: CompxMouseTransport = {
      exchange(wire: Uint8Array): Promise<Uint8Array> {
        sent.push(wire.slice())
        if (wire[1] === CompxMouseCommand.GetEEPROM) {
          return Promise.resolve(buildRawResponse(CompxMouseCommand.GetEEPROM, encodeCompxConfigBlock(state)))
        }
        if (wire[1] === CompxMouseCommand.SetEEPROM) {
          const decoded = parseCompxMouseWireFrame(wire)
          const payload = decoded.payload
          const reportRateCode = payload[0] ?? 0
          const reportRate = reportRateFromCode(reportRateCode)
          if (reportRate === undefined) {
            return Promise.resolve(
              buildRawResponse(CompxMouseCommand.SetEEPROM, new Uint8Array(10), CompxMouseStatus.EEPROMError),
            )
          }
          state = {
            reportRate,
            maxDpi: payload[2] ?? 0,
            currentDpi: payload[4] ?? 0,
            bhop: payload[6] ?? 0,
            buttonOperationMode: payload[8] ?? 0,
          }
          return Promise.resolve(buildRawResponse(CompxMouseCommand.SetEEPROM, new Uint8Array(10), CompxMouseStatus.Success))
        }
        if (wire[1] === CompxMouseCommand.GetWirelessMouseOnline) {
          return Promise.resolve(Uint8Array.from(Buffer.from('080300000001003c922200000000000059', 'hex')))
        }
        return Promise.reject(new Error(`unexpected command ${String(wire[1])}`))
      },
    }
    return { transport, sent }
  }

  it('读取回报率并从响应解析', async () => {
    const { transport, sent } = makeFake()
    const adapter = new CompxMouseAdapter(transport)
    expect(await adapter.readPollingRate()).toBe(1000)
    expect(sent).toHaveLength(1)
    expect(HEX(sent[0]!)).toBe('08080000000a000000000000000000003b')
  })

  it('写回报率：读取完整配置块→仅改 reportRate→SetEEPROM→回读一致', async () => {
    const { transport, sent } = makeFake()
    const adapter = new CompxMouseAdapter(transport)
    await adapter.writePollingRate(2000)
    expect(sent.map((wire) => wire[1])).toEqual([CompxMouseCommand.GetEEPROM, CompxMouseCommand.SetEEPROM])
    expect(HEX(sent[1]!)).toBe('08070000000a1045045102530055005593')
    expect(await adapter.readPollingRate()).toBe(2000)
  })

  it('不支持的档位在发送任何报文前拒绝', async () => {
    const { transport, sent } = makeFake()
    const adapter = new CompxMouseAdapter(transport)
    await expect(adapter.writePollingRate(1500)).rejects.toBeInstanceOf(CompxProtocolError)
    await expect(adapter.writePollingRate(1500)).rejects.toMatchObject({ code: 'UNSUPPORTED' })
    expect(sent).toHaveLength(0)
  })

  it('设备拒绝写入状态时抛 DEVICE_REJECTED', async () => {
    const transport: CompxMouseTransport = {
      exchange(wire) {
        if (wire[1] === CompxMouseCommand.GetEEPROM) {
          return Promise.resolve(buildRawResponse(CompxMouseCommand.GetEEPROM, encodeCompxConfigBlock(configBlock)))
        }
        return Promise.resolve(buildRawResponse(CompxMouseCommand.SetEEPROM, new Uint8Array(10), CompxMouseStatus.Fail))
      },
    }
    await expect(new CompxMouseAdapter(transport).writePollingRate(2000)).rejects.toMatchObject({
      code: 'DEVICE_REJECTED',
    })
  })
})

describe('S6 COMPX 接口选择（多集合区分）', () => {
  it('选中 usagePage 0xFF02 / usage 2 的 17 字节收发集合，不选仅 Feature 的 0xFF04 集合', () => {
    const devices: Device[] = [
      { vendorId: 0x373b, productId: 0x101b, usagePage: 0xff04, usage: 2, interface: 1, product: 'ATK Mouse 8K Dongle', release: 534, path: 'col06' },
      { vendorId: 0x373b, productId: 0x101b, usagePage: 0xff02, usage: 2, interface: 1, product: 'ATK Mouse 8K Dongle', release: 534, path: 'col05' },
      { vendorId: 0x373b, productId: 0x1044, usagePage: 0xff02, usage: 2, interface: 1, product: 'ATK RS7 RGB', release: 1, path: 'kbd' },
    ]
    expect(selectCompxMouseInterface(devices)?.path).toBe('col05')
  })
})
