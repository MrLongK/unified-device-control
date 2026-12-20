import { describe, expect, it } from 'vitest'
import type { DevicePresenceRecord } from '../electron/main/hub/presence-store'
import { HUB_ENTRIES } from '../electron/main/hub/registry'
import {
  deriveShowcaseEntries,
  HubShowcaseService,
  isWirelessConnection,
  resolvedShowcaseModelId,
} from '../electron/main/hub/showcase'
import { MODEL_RULES } from '../electron/main/identity/rules'
import {
  deviceShowcaseSchema,
  type HidDiscoverySnapshot,
  type HubAsset,
  type IdentityCandidate,
  type IdentityResult,
} from '../electron/shared/contracts'

const NOW = '2026-12-19T08:30:00.000Z'

function candidate(modelId: string, kind: IdentityCandidate['kind']): IdentityCandidate {
  return { modelId, brand: 'ATK', displayName: modelId, kind, confidence: 'medium', evidence: [] }
}

function identified(deviceKey: string, modelId: string, kind: IdentityCandidate['kind']): IdentityResult {
  return {
    deviceKey,
    status: 'identified',
    modelId,
    candidateCount: 1,
    candidates: [candidate(modelId, kind)],
    readOnly: true,
    writeAllowed: false,
    note: '',
  }
}

function asset(status: HubAsset['status'], sourceUrl: string | null): HubAsset {
  return {
    url: sourceUrl,
    status,
    dataUrl: status === 'loaded' ? 'data:image/webp;base64,AQIDBA==' : null,
    error: status === 'loaded' ? null : status === 'missing' ? 'missing' : 'failed',
  }
}

describe('deriveShowcaseEntries（首页只展示本机当前在连设备）', () => {
  const rs7 = identified('hid:373b:1044:atk-rs7-rgb', 'atk.aero-rs7-rgb', 'keyboard')
  const z1 = identified('hid:373b:101b:atk-mouse-8k-dongle', 'atk.mouse-liekong-z1', 'mouse')
  const horizon = identified('hid:373b:120c:atk-horizon', 'atk.horizon', 'other')

  it('只派生鼠标与键盘，排除耳机与其他类型', () => {
    const { entries } = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [rs7, z1, horizon],
      discovery: {},
      now: NOW,
    })
    // 保持注册表型号顺序（键盘在前）；同型号多台按 deviceKey 稳定排序
    expect(entries.map((entry) => entry.modelId)).toEqual(['atk.aero-rs7-rgb', 'atk.mouse-liekong-z1'])
    expect(entries.map((entry) => entry.kind)).toEqual(['keyboard', 'mouse'])
    expect(entries.every((entry) => entry.connection === 'connected')).toBe(true)
  })

  it('已连接时记录发现时间并写入 seen；没有本机身份结果的型号不出现在列表里（断开即移除）', () => {
    const connected = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [rs7, z1],
      discovery: {},
      now: NOW,
    })
    expect(connected.entries.map((entry) => entry.deviceKey)).toEqual([rs7.deviceKey, z1.deviceKey])
    expect(connected.entries.every((entry) => entry.connection === 'connected' && entry.lastSeenAt === NOW)).toBe(true)
    expect(connected.seen.map((entry) => entry.modelId)).toEqual(['atk.aero-rs7-rgb', 'atk.mouse-liekong-z1'])

    // 新电脑/设备全部断开：任何历史发现记录都不能让型号重新出现在首页
    const absent = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [],
      discovery: {},
      now: NOW,
    })
    expect(absent.entries).toEqual([])
    expect(absent.seen).toEqual([])
  })

  it('不在本机身份结果里的型号（含历史存在过）不显示；无线判断与歧义型号处理正确', () => {
    const { entries } = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [],
      discovery: {},
      now: NOW,
    })
    expect(entries).toEqual([])
    expect(isWirelessConnection('USB 有线')).toBe(false)
    expect(isWirelessConnection('2.4G 无线（经 8K 接收器 0x101B）')).toBe(true)
    const ambiguous: IdentityResult = {
      deviceKey: 'hid:x',
      status: 'ambiguous',
      candidateCount: 2,
      candidates: [candidate('a', 'mouse'), candidate('b', 'mouse')],
      readOnly: true,
      writeAllowed: false,
      note: '',
    }
    expect(resolvedShowcaseModelId(ambiguous)).toBeNull()
  })

  it('同一型号连接多台时按 deviceKey 逐台输出并写入 seen', () => {
    const second = identified('hid:373b:1044:atk-rs7-rgb-2', 'atk.aero-rs7-rgb', 'keyboard')
    const { entries } = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [rs7, second],
      discovery: {},
      now: NOW,
    })
    expect(entries.map((entry) => entry.deviceKey)).toEqual([second.deviceKey, rs7.deviceKey].sort((a, b) => a.localeCompare(b)))
  })
})

describe('HubShowcaseService（组装官方名称/资源与状态）', () => {
  it('输出统一结构并通过契约校验；资源失败不阻断展示', async () => {
    const rs7 = identified('hid:373b:1044:atk-rs7-rgb', 'atk.aero-rs7-rgb', 'keyboard')
    const snapshot: HidDiscoverySnapshot = {
      capturedAt: NOW,
      readOnly: true,
      deviceCount: 1,
      interfaceCount: 6,
      devices: [],
      locks: [],
      warnings: [],
    }
    const recorded: DevicePresenceRecord[] = []
    const service = new HubShowcaseService({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identity: { map: () => Promise.resolve([rs7]) },
      hid: { getSnapshot: () => snapshot },
      assets: {
        getDisplayName: (modelId) => (modelId === 'atk.aero-rs7-rgb' ? 'ATK RS7' : 'ATK Mouse 8K Dongle'),
        getBrandLogo: () => Promise.resolve(asset('loaded', 'https://bpcdn.atkgear.com/logo.svg')),
        getProductImage: (modelId) =>
          Promise.resolve(
            modelId === 'atk.aero-rs7-rgb'
              ? asset('loaded', 'https://bpcdn.atkgear.com/rs7.webp')
              : asset('failed', 'https://bpcdn.atkgear.com/z1.webp'),
          ),
      },
      presence: {
        snapshot: () => ({}),
        record: (entries) => {
          recorded.push(...entries)
        },
      },
      now: () => NOW,
    })
    const items = await service.list()
    expect(() => deviceShowcaseSchema.parse(items)).not.toThrow()
    // 只输出本机当前身份结果中的在连设备；本机未连接的型号不出现在首页
    expect(items.map((item) => item.kind)).toEqual(['keyboard'])
    const rs7Item = items.find((item) => item.modelId === 'atk.aero-rs7-rgb')
    expect(rs7Item).toMatchObject({
      key: 'atk-hub:atk.aero-rs7-rgb',
      hubId: 'atk-hub',
      hubEmbedState: 'verified',
      brand: 'ATK',
      displayName: 'ATK RS7',
      kind: 'keyboard',
      connection: 'connected',
      deviceKey: rs7.deviceKey,
    })
    expect(rs7Item?.brandLogo.status).toBe('loaded')
    expect(rs7Item?.productImage.status).toBe('loaded')
    expect(items.some((item) => item.modelId === 'atk.mouse-liekong-z1')).toBe(false)
    expect(recorded).toHaveLength(1)
  })

  it('不同电脑（空 HID / 空身份结果）不会看到开发机设备：列表为空', async () => {
    const service = new HubShowcaseService({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identity: { map: () => Promise.resolve([]) },
      hid: {
        getSnapshot: () => ({
          capturedAt: NOW,
          readOnly: true,
          deviceCount: 0,
          interfaceCount: 0,
          devices: [],
          locks: [],
          warnings: [],
        }),
      },
      assets: {
        getDisplayName: () => null,
        getBrandLogo: () => Promise.reject(new Error('should not be called')),
        getProductImage: () => Promise.reject(new Error('should not be called')),
      },
      presence: { snapshot: () => ({}), record: () => undefined },
      now: () => NOW,
    })
    await expect(service.list()).resolves.toEqual([])
  })
})
