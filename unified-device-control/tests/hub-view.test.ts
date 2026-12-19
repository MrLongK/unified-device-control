import { describe, expect, it } from 'vitest'
import type { HidDeviceSummary, IdentityResult } from '../electron/shared/contracts'
import { ATK_HUB_ENTRY, HUB_ENTRIES } from '../electron/main/hub/registry'
import { hubDisplayName, toRealDeviceViews } from '../src/renderer/src/lib/hub-view'

const rs7Identity: IdentityResult = {
  deviceKey: 'hid:373b:1044:atk-rs7-rgb',
  status: 'identified',
  modelId: 'atk.aero-rs7-rgb',
  candidateCount: 1,
  candidates: [
    {
      modelId: 'atk.aero-rs7-rgb',
      brand: 'ATK',
      displayName: 'ATK RS7 RGB',
      kind: 'keyboard',
      confidence: 'medium',
      evidence: ['本地只读枚举'],
    },
  ],
  readOnly: true,
  writeAllowed: false,
  note: '单一候选',
}

const z1Identity: IdentityResult = {
  deviceKey: 'hid:373b:101b:atk-mouse-8k-dongle',
  status: 'confirmed',
  modelId: 'atk.mouse-liekong-z1',
  candidateCount: 1,
  candidates: [
    {
      modelId: 'atk.mouse-liekong-z1',
      brand: 'ATK',
      displayName: 'ATK 烈空 Z1（经 8K 无线接收器）',
      kind: 'mouse',
      confidence: 'low',
      evidence: ['用户确认'],
    },
  ],
  readOnly: true,
  writeAllowed: false,
  note: '用户已确认',
}

const unknownIdentity: IdentityResult = {
  deviceKey: 'hid:2717:5086:redmi-speaker',
  status: 'unknown',
  candidateCount: 0,
  candidates: [],
  readOnly: true,
  writeAllowed: false,
  note: '无匹配规则',
}

const ambiguousIdentity: IdentityResult = {
  deviceKey: 'hid:373b:9999:atk-unknown',
  status: 'ambiguous',
  candidateCount: 2,
  candidates: [
    {
      modelId: 'atk.aero-rs7-rgb',
      brand: 'ATK',
      displayName: 'ATK RS7 RGB',
      kind: 'keyboard',
      confidence: 'low',
      evidence: ['候选一'],
    },
    {
      modelId: 'atk.horizon',
      brand: 'ATK',
      displayName: 'ATK Horizon',
      kind: 'other',
      confidence: 'low',
      evidence: ['候选二'],
    },
  ],
  readOnly: true,
  writeAllowed: false,
  note: '多候选必须选择',
}

const discovery: Record<string, HidDeviceSummary> = {
  'hid:2717:5086:redmi-speaker': {
    deviceKey: 'hid:2717:5086:redmi-speaker',
    vendorId: 0x2717,
    productId: 0x5086,
    product: 'Redmi 音箱',
    manufacturer: 'Xiaomi',
    interfaceCount: 2,
    interfaces: [],
  },
}

describe('真实设备 → Hub 兼容性视图', () => {
  it('已识别 RS7 匹配 ATK Hub 且显示官方过滤器已登记', () => {
    const [view] = toRealDeviceViews(HUB_ENTRIES, [rs7Identity])
    expect(view?.displayName).toBe('ATK RS7 RGB')
    expect(view?.vendorHex).toBe('0x373b')
    expect(view?.productHex).toBe('0x1044')
    expect(view?.match?.hub.id).toBe('atk-hub')
    expect(view?.match?.support.level).toBe('webhid-filter-present')
    expect(view?.supportLabel).toBe('官方过滤器已登记')
    expect(view?.supportTone).toBe('accent')
    expect(view?.compatibility).toContain('可内嵌')
    expect(view?.compatibility).toContain('官方 WebHID 过滤器已登记')
    expect(view?.evidence.length).toBeGreaterThan(0)
    expect(hubDisplayName(ATK_HUB_ENTRY)).toBe('ATK HUB')
  })

  it('烈空 Z1 已匹配 Hub 但保持支持未确认', () => {
    const [view] = toRealDeviceViews(HUB_ENTRIES, [z1Identity])
    expect(view?.match?.support.level).toBe('unconfirmed')
    expect(view?.supportLabel).toBe('支持未确认')
    expect(view?.supportTone).toBe('warning')
    expect(view?.compatibility).toContain('不得宣称支持')
    expect(view?.readOnlyNote).toContain('writeAllowed=false')
  })

  it('未识别设备不匹配 Hub，并可用 HID 发现结果补全展示信息', () => {
    const [view] = toRealDeviceViews(HUB_ENTRIES, [unknownIdentity], discovery)
    expect(view?.match).toBeNull()
    expect(view?.supportLabel).toBe('未匹配 Hub')
    expect(view?.supportTone).toBe('outline')
    expect(view?.displayName).toBe('Redmi 音箱')
    expect(view?.brand).toBe('Xiaomi')
    expect(view?.compatibility).toContain('无法匹配原厂 Hub')
  })

  it('歧义候选不自动匹配 Hub，提示先选择型号', () => {
    const [view] = toRealDeviceViews(HUB_ENTRIES, [ambiguousIdentity])
    expect(view?.match).toBeNull()
    expect(view?.displayName).toBe('待选择型号（2 个候选）')
    expect(view?.compatibility).toContain('选择型号')
    expect(view?.supportNote).toContain('选择型号')
  })
})
