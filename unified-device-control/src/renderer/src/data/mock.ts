/**
 * S2/S3 页面用静态演示数据（非设备真相）。
 * 设备与能力事实来自 Main 进程 Mock 服务（IPC），本文件只保留布局、档案、Hub 与文案。
 * 虚构品牌（Nova / Aero / Pulse）不对应任何真实厂商产品。
 */

export type SupportStatusKey =
  | 'discovered'
  | 'identified'
  | 'connected'
  | 'readable'
  | 'writable'
  | 'readback_verified'
  | 'onboard_saved'

export const SUPPORT_STATUS_LABEL: Record<SupportStatusKey, string> = {
  discovered: '已发现',
  identified: '已识别',
  connected: '已连接',
  readable: '可读取',
  writable: '已写入',
  readback_verified: '回读已验证',
  onboard_saved: '板载已保存',
}

export interface MockProfile {
  id: string
  name: string
  deviceKey: string
  summary: string[]
  updatedAt: string
  active: boolean
}

export const MOCK_PROFILES: MockProfile[] = [
  {
    id: 'p-fps',
    name: '竞技 FPS',
    deviceKey: 'mock:nova-x1',
    summary: ['DPI 1600', '回报率 8000 Hz', '按键映射待验证'],
    updatedAt: '今天 14:22',
    active: true,
  },
  {
    id: 'p-design',
    name: '精细设计',
    deviceKey: 'mock:nova-x1',
    summary: ['DPI 800', '回报率 1000 Hz', '按键映射待验证'],
    updatedAt: '昨天 09:05',
    active: false,
  },
  {
    id: 'p-typing',
    name: '长文输入',
    deviceKey: 'mock:aero-75',
    summary: ['触发点 1.2 mm', '快速触发 关闭'],
    updatedAt: '12-14 20:10',
    active: false,
  },
]

export interface HubEntry {
  id: string
  brand: string
  modelScope: string
  origin: string
  permission: string
  verified: boolean
}

export const MOCK_HUBS: HubEntry[] = [
  { id: 'nova', brand: 'Nova', modelScope: 'X1 / Pro 系列', origin: 'hub-nova.example', permission: 'WebHID 设备选择', verified: false },
  { id: 'aero', brand: 'Aero', modelScope: 'A75 / A60 磁轴', origin: 'hub-aero.example', permission: 'WebHID + WebUSB', verified: false },
  { id: 'pulse', brand: 'Pulse', modelScope: 'K87 机械键盘', origin: 'hub-pulse.example', permission: 'WebHID', verified: false },
]

export interface ActivityEntry {
  id: string
  title: string
  detail: string
  time: string
  tone: 'success' | 'warning' | 'neutral'
}

export const MOCK_ACTIVITY: ActivityEntry[] = [
  { id: 'a1', title: 'DPI 写入并回读通过', detail: 'Nova X1 · 1600 DPI → 回读 1600 DPI', time: '14:22', tone: 'success' },
  { id: 'a2', title: '触发点读取完成', detail: 'Aero 75 · 0.8 mm（只读）', time: '13:58', tone: 'neutral' },
  { id: 'a3', title: '回报率写入待验证', detail: 'Nova X1 · 目标 8000 Hz，回读未执行', time: '11:40', tone: 'warning' },
]

export interface KeySpec {
  label: string
  width?: number
  tone?: 'modifier' | 'accent'
  id?: string
}

export interface KeyRow {
  keys: KeySpec[]
}

/** 示例 65% 布局（非实机验证布局，S6 依据真实矩阵替换）。 */
export const KEYBOARD_LAYOUT: KeyRow[] = [
  {
    keys: [
      { label: 'Esc', width: 1.25, tone: 'modifier', id: 'Escape' },
      { label: '1' }, { label: '2' }, { label: '3' }, { label: '4' }, { label: '5' },
      { label: '6' }, { label: '7' }, { label: '8' }, { label: '9' }, { label: '0' },
      { label: '-' }, { label: '=' }, { label: '⌫', width: 2, tone: 'modifier', id: 'Backspace' },
    ],
  },
  {
    keys: [
      { label: 'Tab', width: 1.5, tone: 'modifier', id: 'Tab' },
      { label: 'Q', id: 'Q' }, { label: 'W', id: 'W' }, { label: 'E', id: 'E' }, { label: 'R', id: 'R' },
      { label: 'T', id: 'T' }, { label: 'Y', id: 'Y' }, { label: 'U', id: 'U' }, { label: 'I', id: 'I' },
      { label: 'O', id: 'O' }, { label: 'P', id: 'P' }, { label: '[' }, { label: ']' },
      { label: '\\', width: 1.5, id: 'Backslash' },
    ],
  },
  {
    keys: [
      { label: 'Caps', width: 1.75, tone: 'modifier', id: 'CapsLock' },
      { label: 'A', id: 'A' }, { label: 'S', id: 'S' }, { label: 'D', id: 'D' }, { label: 'F', id: 'F' },
      { label: 'G', id: 'G' }, { label: 'H', id: 'H' }, { label: 'J', id: 'J' }, { label: 'K', id: 'K' },
      { label: 'L', id: 'L' }, { label: ';' }, { label: "'" },
      { label: 'Enter', width: 2.25, tone: 'modifier', id: 'Enter' },
    ],
  },
  {
    keys: [
      { label: 'Shift', width: 2.25, tone: 'modifier', id: 'ShiftLeft' },
      { label: 'Z', id: 'Z' }, { label: 'X', id: 'X' }, { label: 'C', id: 'C' }, { label: 'V', id: 'V' },
      { label: 'B', id: 'B' }, { label: 'N', id: 'N' }, { label: 'M', id: 'M' },
      { label: ',' }, { label: '.' }, { label: '/' },
      { label: 'Shift', width: 1.75, tone: 'modifier', id: 'ShiftRight' },
      { label: '↑', width: 1, tone: 'modifier', id: 'ArrowUp' },
    ],
  },
  {
    keys: [
      { label: 'Ctrl', width: 1.25, tone: 'modifier', id: 'ControlLeft' },
      { label: 'Win', width: 1.25, tone: 'modifier', id: 'MetaLeft' },
      { label: 'Alt', width: 1.25, tone: 'modifier', id: 'AltLeft' },
      { label: 'Space', width: 5.5, id: 'Space' },
      { label: 'Fn', width: 1.25, tone: 'modifier', id: 'Fn' },
      { label: '←', width: 1, tone: 'modifier', id: 'ArrowLeft' },
      { label: '↓', width: 1, tone: 'modifier', id: 'ArrowDown' },
      { label: '→', width: 1, tone: 'modifier', id: 'ArrowRight' },
    ],
  },
]
