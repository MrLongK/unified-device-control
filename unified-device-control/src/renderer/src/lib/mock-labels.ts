import type { MessageKey, Translate } from '../i18n/core'

/** 演示页 Mock 设备型号（主进程 mock registry 的 deviceKey → 字典键）；品牌 Nova/Aero 为示例专名，不翻译。 */
const MOCK_MODEL_KEYS: Record<string, MessageKey> = {
  'mock:nova-x1': 'demo.mock.novaModel',
  'mock:aero-75': 'demo.mock.aeroModel',
}

/** Mock 连接方式（主进程 mock registry 原文 → 字典键）。 */
const MOCK_CONNECTION_KEYS: Record<string, MessageKey> = {
  '2.4 GHz · 接收器': 'demo.mock.connectionWireless',
  'USB-C 有线': 'demo.mock.connectionUsbC',
}

/** Mock 设备型号展示名：已知 Mock 设备本地化，其它设备原样保留。 */
export function mockDeviceModel(t: Translate, deviceKey: string | undefined, fallback: string): string {
  const key = deviceKey ? MOCK_MODEL_KEYS[deviceKey] : undefined
  return key ? t(key) : fallback
}

/** Mock 连接方式展示名：已知连接方式本地化，其它连接方式原样保留。 */
export function mockConnectionLabel(t: Translate, connection: string): string {
  const key = MOCK_CONNECTION_KEYS[connection]
  return key ? t(key) : connection
}
