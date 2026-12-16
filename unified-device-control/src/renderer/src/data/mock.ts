/**
 * S2 Mock 数据（仅用于高保真界面与交互演示）。
 * 重要：本文件中的设备、能力、域名均为**虚构示例**，不对应任何真实品牌/型号，
 * 不构成任何协议能力或兼容性声明。真实身份与能力在 S5/S6 依据实机证据写入。
 */

export type SupportStatusKey =
  | 'discovered'
  | 'identified'
  | 'connected'
  | 'readable'
  | 'writable'
  | 'readback_verified'
  | 'onboard_saved'

export interface MockDevice {
  id: string
  name: string
  model: string
  kind: 'mouse' | 'keyboard' | 'receiver'
  connection: string
  firmware: string
  battery?: number
  status: SupportStatusKey
  capabilities: string[]
  accent: 'accent' | 'success' | 'warning'
}

export const SUPPORT_STATUS_LABEL: Record<SupportStatusKey, string> = {
  discovered: '已发现',
  identified: '已识别',
  connected: '已连接',
  readable: '可读取',
  writable: '已写入',
  readback_verified: '回读已验证',
  onboard_saved: '板载已保存',
}

export const MOCK_DEVICES: MockDevice[] = [
  {
    id: 'nova-x1',
    name: 'Nova X1',
    model: 'X1-W 无线鼠标',
    kind: 'mouse',
    connection: '2.4 GHz · 接收器',
    firmware: '1.4.2',
    battery: 78,
    status: 'readback_verified',
    capabilities: ['DPI', '回报率', '按键映射'],
    accent: 'accent',
  },
  {
    id: 'aero-75',
    name: 'Aero 75',
    model: 'A75 磁轴键盘',
    kind: 'keyboard',
    connection: 'USB-C 有线',
    firmware: '0.9.7',
    status: 'readable',
    capabilities: ['触发点', '快速触发'],
    accent: 'success',
  },
  {
    id: 'nova-rx',
    name: 'Nova RX',
    model: '8K 无线接收器',
    kind: 'receiver',
    connection: 'USB-A · 2.4 GHz',
    firmware: '2.1.0',
    status: 'connected',
    capabilities: ['链路状态'],
    accent: 'warning',
  },
]

export interface MockProfile {
  id: string
  name: string
  deviceId: string
  deviceLabel: string
  summary: string[]
  updatedAt: string
  active: boolean
}

export const MOCK_PROFILES: MockProfile[] = [
  {
    id: 'p-fps',
    name: '竞技 FPS',
    deviceId: 'nova-x1',
    deviceLabel: 'Nova X1',
    summary: ['DPI 1600', '回报率 8000 Hz', '侧键 1 → 前进'],
    updatedAt: '今天 14:22',
    active: true,
  },
  {
    id: 'p-design',
    name: '精细设计',
    deviceId: 'nova-x1',
    deviceLabel: 'Nova X1',
    summary: ['DPI 800', '回报率 1000 Hz', '侧键 1 → 复制'],
    updatedAt: '昨天 09:05',
    active: false,
  },
  {
    id: 'p-typing',
    name: '长文输入',
    deviceId: 'aero-75',
    deviceLabel: 'Aero 75',
    summary: ['触发点 1.2 mm', '快速触发 关闭', '灵敏度 0.5 mm'],
    updatedAt: '12-14 20:10',
    active: false,
  },
]

export interface CatalogEntry {
  id: string
  brand: string
  model: string
  vidPid: string
  status: 'readback_verified' | 'readable' | 'readonly' | 'unsupported'
  capabilities: string[]
  note: string
}

export const MOCK_CATALOG: CatalogEntry[] = [
  {
    id: 'nova-x1',
    brand: 'Nova',
    model: 'X1-W 无线鼠标',
    vidPid: '0x1D0A:0x0021',
    status: 'readback_verified',
    capabilities: ['DPI', '回报率', '按键映射'],
    note: '已通过回读验证；2.4 GHz 与有线模式能力不同',
  },
  {
    id: 'aero-75',
    brand: 'Aero',
    model: 'A75 磁轴键盘',
    vidPid: '0x1D0A:0x0103',
    status: 'readable',
    capabilities: ['触发点', '快速触发'],
    note: '读取已验证，写入未验证（S6 待补证据）',
  },
  {
    id: 'novapro',
    brand: 'Nova',
    model: 'Pro 有线鼠标',
    vidPid: '0x1D0A:0x0031',
    status: 'readonly',
    capabilities: ['DPI 读取'],
    note: '仅只读；写入需实机抓包与回读证据',
  },
  {
    id: 'pulse-k87',
    brand: 'Pulse',
    model: 'K87 机械键盘',
    vidPid: '0x2B11:0x0106',
    status: 'unsupported',
    capabilities: [],
    note: '未适配：无协议证据，仅展示只读枚举信息',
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

export interface MouseState {
  stages: number[]
  activeStage: number
  polling: number
  buttons: Record<string, string>
}

export const MOUSE_DEFAULTS: MouseState = {
  stages: [800, 1600, 3200, 6400],
  activeStage: 1,
  polling: 1000,
  buttons: { primary: '左键', middle: '中键', side1: '后退', side2: '前进' },
}

export interface KeyboardState {
  actuation: number
  rapidTrigger: boolean
  rtSensitivity: number
  selectedKey: string
}

export const KEYBOARD_DEFAULTS: KeyboardState = {
  actuation: 0.8,
  rapidTrigger: true,
  rtSensitivity: 0.3,
  selectedKey: 'W',
}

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
