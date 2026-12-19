import { describe, expect, it } from 'vitest'
import type { CatalogSnapshot, DeviceShowcaseItem } from '../electron/shared/contracts'
import {
  UNGROUPED_ID,
  customNameFor,
  displayNameFor,
  effectiveCollapsed,
  groupCount,
  groupIdFor,
  groupNameFor,
  searchCatalog,
  sortGroupDevices,
} from '../src/renderer/src/lib/device-catalog'

const asset = { url: null, status: 'missing' as const, dataUrl: null, error: null }

function device(modelId: string, displayName: string, brand: string, connection: DeviceShowcaseItem['connection'] = 'connected'): DeviceShowcaseItem {
  return {
    key: `atk-hub:${modelId}`,
    hubId: 'atk-hub',
    hubName: 'ATK HUB',
    hubEmbedState: 'verified',
    brand,
    brandLogo: asset,
    modelId,
    displayName,
    kind: 'mouse',
    productImage: asset,
    connection,
    deviceKey: connection === 'connected' ? `hid:373b:1044:${modelId}` : null,
    lastSeenAt: null,
  }
}

const rs7 = device('atk.aero-rs7-rgb', 'ATK RS7 RGB', 'ATK')
const z1 = device('atk.mouse-liekong-z1', 'ATK 烈空 Z1（经 8K 无线接收器）', 'ATK', 'sleeping')
const devices = [rs7, z1]

function catalog(overrides: Partial<CatalogSnapshot> = {}): CatalogSnapshot {
  return {
    schemaVersion: 1,
    groups: [
      { id: 'g1', name: '竞技', icon: 'gamepad', color: '#ff5a1f', collapsed: null, createdAt: '', updatedAt: '' },
      { id: 'g2', name: '办公', icon: 'briefcase', color: '#3b82f6', collapsed: null, createdAt: '', updatedAt: '' },
    ],
    devices: [
      { modelId: 'atk.aero-rs7-rgb', deviceKey: 'hid:373b:1044:atk-rs7-rgb', customName: '我的 RS7', groupId: 'g1', order: 5, updatedAt: '' },
    ],
    ungroupedCollapsed: null,
    search: { autoExpand: true, autoOpen: false },
    updatedAt: '',
    ...overrides,
  }
}

describe('D1 设备目录展示辅助（名称/分组/排序/检索）', () => {
  it('自定义名称优先，否则回退官方名称；离线/空型号安全', () => {
    const c = catalog()
    expect(displayNameFor(c, 'atk.aero-rs7-rgb', 'ATK RS7 RGB')).toBe('我的 RS7')
    expect(displayNameFor(c, 'atk.mouse-liekong-z1', 'ATK 烈空 Z1')).toBe('ATK 烈空 Z1')
    expect(customNameFor(c, null)).toBeNull()
    expect(displayNameFor(null, 'atk.aero-rs7-rgb', 'ATK RS7 RGB')).toBe('ATK RS7 RGB')
    expect(displayNameFor(c, 'unknown', 'X')).toBe('X')
  })

  it('分组解析：有组归属返回组；分组失效回退未分组', () => {
    const c = catalog()
    expect(groupIdFor(c, 'atk.aero-rs7-rgb')).toBe('g1')
    expect(groupNameFor(c, 'atk.aero-rs7-rgb')).toBe('竞技')
    expect(groupIdFor(c, 'atk.mouse-liekong-z1')).toBeNull()
    expect(groupNameFor(c, 'atk.mouse-liekong-z1')).toBe('未分组')
    const broken = catalog({ groups: [] })
    expect(groupIdFor(broken, 'atk.aero-rs7-rgb')).toBeNull()
    expect(groupNameFor(broken, 'atk.aero-rs7-rgb')).toBe('未分组')
  })

  it('分组内排序按目录 order，未登记设备按展示顺序；未分组只含未分组设备', () => {
    const c = catalog()
    expect(sortGroupDevices(devices, c, 'g1').map((item) => item.modelId)).toEqual(['atk.aero-rs7-rgb'])
    expect(sortGroupDevices(devices, c, 'g2')).toEqual([])
    expect(sortGroupDevices(devices, c, null).map((item) => item.modelId)).toEqual(['atk.mouse-liekong-z1'])
    expect(groupCount(devices, c, 'g1')).toBe(1)
    const ordered = catalog({
      devices: [
        { modelId: 'atk.mouse-liekong-z1', deviceKey: null, customName: null, groupId: 'g1', order: 1, updatedAt: '' },
        { modelId: 'atk.aero-rs7-rgb', deviceKey: null, customName: null, groupId: 'g1', order: 2, updatedAt: '' },
      ],
    })
    expect(sortGroupDevices(devices, ordered, 'g1').map((item) => item.modelId)).toEqual(['atk.mouse-liekong-z1', 'atk.aero-rs7-rgb'])
  })

  it('折叠：空分组默认折叠、非空默认展开、用户覆盖优先；未分组可覆盖', () => {
    const c = catalog()
    expect(effectiveCollapsed(c, 'g2', 0)).toBe(true)
    expect(effectiveCollapsed(c, 'g1', 1)).toBe(false)
    const overridden = catalog({
      groups: [{ id: 'g1', name: '竞技', icon: 'gamepad', color: '#ff5a1f', collapsed: true, createdAt: '', updatedAt: '' }],
    })
    expect(effectiveCollapsed(overridden, 'g1', 1)).toBe(true)
    expect(effectiveCollapsed(c, UNGROUPED_ID, 1)).toBe(false)
    expect(effectiveCollapsed(c, UNGROUPED_ID, 0)).toBe(true)
    const closedUngrouped = catalog({ ungroupedCollapsed: true })
    expect(effectiveCollapsed(closedUngrouped, UNGROUPED_ID, 2)).toBe(true)
  })

  it('搜索：匹配自定义名/官方名/品牌/型号/分组名；分组命中带出组内设备', () => {
    const c = catalog()
    expect(searchCatalog(devices, c, '  ')).toEqual([])
    const byCustom = searchCatalog(devices, c, '我的')
    expect(byCustom.map((result) => result.kind)).toEqual(['device'])
    expect(byCustom[0]?.kind === 'device' && byCustom[0].groupName).toBe('竞技')
    const byOfficial = searchCatalog(devices, c, 'RS7')
    expect(byOfficial.some((result) => result.kind === 'device' && result.item.modelId === 'atk.aero-rs7-rgb')).toBe(true)
    const byBrand = searchCatalog(devices, c, 'atk')
    expect(byBrand.filter((result) => result.kind === 'device')).toHaveLength(2)
    const byModel = searchCatalog(devices, c, 'liekong')
    expect(byModel.some((result) => result.kind === 'device' && result.item.modelId === 'atk.mouse-liekong-z1')).toBe(true)
    const byGroup = searchCatalog(devices, c, '竞技')
    expect(byGroup[0]).toMatchObject({ kind: 'group', groupId: 'g1', name: '竞技', count: 1 })
    expect(byGroup.some((result) => result.kind === 'device' && result.item.modelId === 'atk.aero-rs7-rgb')).toBe(true)
    const ungrouped = searchCatalog(devices, c, '未分组')
    expect(ungrouped.some((result) => result.kind === 'group' && result.groupId === UNGROUPED_ID)).toBe(true)
    expect(searchCatalog(devices, c, '没有这个').length).toBe(0)
  })
})
