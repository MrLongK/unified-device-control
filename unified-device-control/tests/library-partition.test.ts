import { describe, expect, it } from 'vitest'
import type { HidDeviceSummary, IdentityResult } from '../electron/shared/contracts'
import { HUB_ENTRIES } from '../electron/main/hub/registry'
import { toRealDeviceViews } from '../src/renderer/src/lib/hub-view'
import { isKeyboardOrMouseView, partitionLibraryViews } from '../src/renderer/src/pages/library'

const rs7: IdentityResult = {
  deviceKey: 'hid:373b:1044:atk-rs7-rgb',
  status: 'identified',
  modelId: 'atk.aero-rs7-rgb',
  candidateCount: 1,
  candidates: [{ modelId: 'atk.aero-rs7-rgb', brand: 'ATK', displayName: 'ATK RS7 RGB', kind: 'keyboard', confidence: 'medium', evidence: ['本地只读枚举'] }],
  readOnly: true,
  writeAllowed: true,
  note: '单一候选',
}

const z1: IdentityResult = {
  deviceKey: 'hid:373b:101b:atk-mouse-8k-dongle',
  status: 'identified',
  modelId: 'atk.mouse-liekong-z1',
  candidateCount: 1,
  candidates: [{ modelId: 'atk.mouse-liekong-z1', brand: 'ATK', displayName: 'ATK 烈空 Z1（经 8K 无线接收器）', kind: 'mouse', confidence: 'low', evidence: ['用户确认'] }],
  readOnly: true,
  writeAllowed: false,
  note: '用户已确认',
}

const horizon: IdentityResult = {
  deviceKey: 'hid:373b:120c:atk-horizon',
  status: 'identified',
  modelId: 'atk.horizon',
  candidateCount: 1,
  candidates: [{ modelId: 'atk.horizon', brand: 'ATK', displayName: 'ATK Horizon', kind: 'other', confidence: 'low', evidence: ['本地只读枚举'] }],
  readOnly: true,
  writeAllowed: false,
  note: '类别未验证',
}

const aura: IdentityResult = { deviceKey: 'hid:0b05:19af:aura-led-controller', status: 'unknown', candidateCount: 0, candidates: [], readOnly: true, writeAllowed: false, note: '无匹配规则' }
const speaker: IdentityResult = { deviceKey: 'hid:2717:5086:redmi', status: 'unknown', candidateCount: 0, candidates: [], readOnly: true, writeAllowed: false, note: '无匹配规则' }
const vhf: IdentityResult = { deviceKey: 'hid:5e2a:71b4:hid-vhf-driver', status: 'unknown', candidateCount: 0, candidates: [], readOnly: true, writeAllowed: false, note: '无匹配规则' }

const discovery: Record<string, HidDeviceSummary> = {
  'hid:0b05:19af:aura-led-controller': { deviceKey: 'hid:0b05:19af:aura-led-controller', vendorId: 0x0b05, productId: 0x19af, product: 'AURA LED Controller', manufacturer: 'AsusTek Computer Inc.', interfaceCount: 1, interfaces: [] },
  'hid:2717:5086:redmi': { deviceKey: 'hid:2717:5086:redmi', vendorId: 0x2717, productId: 0x5086, product: 'Redmi 电脑音箱', manufacturer: 'MV-SILICON', interfaceCount: 2, interfaces: [] },
  'hid:5e2a:71b4:hid-vhf-driver': { deviceKey: 'hid:5e2a:71b4:hid-vhf-driver', vendorId: 0x5e2a, productId: 0x71b4, product: 'HID VHF Driver', manufacturer: 'Microsoft', interfaceCount: 3, interfaces: [] },
}

const allIdentities = [aura, speaker, vhf, z1, rs7, horizon]
const views = toRealDeviceViews(HUB_ENTRIES, allIdentities, discovery)

describe('D1 复核：设备库分区（键鼠优先，其他 HID 折叠）', () => {
  it('已识别键鼠归入主列表；未识别/其他类别 HID 归入其他 HID', () => {
    const { primary, others } = partitionLibraryViews(views)
    expect(primary.map((view) => view.modelId).sort()).toEqual(['atk.aero-rs7-rgb', 'atk.mouse-liekong-z1'])
    expect(others.map((view) => view.identity.deviceKey).sort()).toEqual([
      'hid:0b05:19af:aura-led-controller',
      'hid:2717:5086:redmi',
      'hid:373b:120c:atk-horizon',
      'hid:5e2a:71b4:hid-vhf-driver',
    ])
    expect(primary.length + others.length).toBe(views.length)
  })

  it('主列表已匹配键鼠排在未匹配键鼠之前', () => {
    const { primary } = partitionLibraryViews(views)
    expect(primary.every((view) => view.match !== null)).toBe(true)
    const unknownKeyboard: IdentityResult = {
      deviceKey: 'hid:1234:5678:usb-keyboard',
      status: 'unknown',
      candidateCount: 0,
      candidates: [],
      readOnly: true,
      writeAllowed: false,
      note: '未知',
    }
    const keyboardDiscovery = {
      'hid:1234:5678:usb-keyboard': { deviceKey: 'hid:1234:5678:usb-keyboard', vendorId: 0x1234, productId: 0x5678, product: 'USB Keyboard', interfaceCount: 1, interfaces: [] },
    }
    const mixed = toRealDeviceViews(HUB_ENTRIES, [unknownKeyboard, ...allIdentities], { ...discovery, ...keyboardDiscovery })
    const partitioned = partitionLibraryViews(mixed)
    expect(partitioned.primary.map((view) => view.displayName)).toEqual(['ATK 烈空 Z1（经 8K 无线接收器）', 'ATK RS7 RGB', 'USB Keyboard'])
    expect(partitioned.others.some((view) => view.displayName.includes('Keyboard'))).toBe(false)
  })

  it('名称明显为键鼠的未登记设备归入主列表，其余归入其他 HID', () => {
    const keyboardLike = views.find((view) => view.displayName === 'AURA LED Controller')
    expect(keyboardLike).toBeDefined()
    expect(keyboardLike && isKeyboardOrMouseView(keyboardLike)).toBe(false)
    const z1View = views.find((view) => view.modelId === 'atk.mouse-liekong-z1')
    expect(z1View && isKeyboardOrMouseView(z1View)).toBe(true)
    const byName = toRealDeviceViews(
      HUB_ENTRIES,
      [{ ...speaker, deviceKey: 'hid:9999:0001:keyboard', status: 'unknown' }],
      { 'hid:9999:0001:keyboard': { deviceKey: 'hid:9999:0001:keyboard', vendorId: 0x9999, productId: 0x0001, product: 'Wireless Keyboard', interfaceCount: 1, interfaces: [] } },
    )
    const partitioned = partitionLibraryViews(byName)
    expect(partitioned.primary).toHaveLength(1)
    expect(partitioned.others).toHaveLength(0)
    expect(isKeyboardOrMouseView(byName[0] as NonNullable<(typeof byName)[number]>)).toBe(true)
  })
})
