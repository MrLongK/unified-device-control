/**
 * S6 冻结演示页的静态数据（非设备真相）。
 * S7 首页/设备库/官方 Hub 已改用真实 HID 发现与原厂 Hub 注册表；
 * 本文件仅保留 S6 冻结演示页的 Mock 档案与键盘布局；虚构品牌不对应任何真实厂商产品。
 */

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
