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

describe('deriveShowcaseEntries（首页键鼠与连接状态）', () => {
  const rs7 = identified('hid:373b:1044:atk-rs7-rgb', 'atk.aero-rs7-rgb', 'keyboard')
  const z1 = identified('hid:373b:101b:atk-mouse-8k-dongle', 'atk.mouse-liekong-z1', 'mouse')
  const horizon = identified('hid:373b:120c:atk-horizon', 'atk.horizon', 'other')

  it('只派生鼠标与键盘，排除耳机与其他类型', () => {
    const { entries } = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [rs7, z1, horizon],
      discovery: {},
      presence: {},
      now: NOW,
    })
    expect(entries.map((entry) => entry.modelId)).toEqual(['atk.aero-rs7-rgb', 'atk.mouse-liekong-z1'])
    expect(entries.map((entry) => entry.kind)).toEqual(['keyboard', 'mouse'])
    expect(entries.every((entry) => entry.connection === 'connected')).toBe(true)
  })

  it('已连接时记录发现时间并写入 seen；缺席的无线型号为休眠，缺席的有线型号为未连接', () => {
    const presence: Record<string, DevicePresenceRecord> = {
      'atk.mouse-liekong-z1': {
        modelId: 'atk.mouse-liekong-z1',
        deviceKey: z1.deviceKey,
        kind: 'mouse',
        lastSeenAt: '2026-12-18T09:00:00.000Z',
      },
      'atk.aero-rs7-rgb': {
        modelId: 'atk.aero-rs7-rgb',
        deviceKey: rs7.deviceKey,
        kind: 'keyboard',
        lastSeenAt: '2026-12-18T09:00:00.000Z',
      },
    }
    const connected = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [rs7, z1],
      discovery: {},
      presence,
      now: NOW,
    })
    expect(connected.seen.map((entry) => entry.modelId)).toEqual(['atk.aero-rs7-rgb', 'atk.mouse-liekong-z1'])
    expect(connected.entries.every((entry) => entry.lastSeenAt === NOW)).toBe(true)

    const absent = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [],
      discovery: {},
      presence,
      now: NOW,
    })
    const byModel = new Map(absent.entries.map((entry) => [entry.modelId, entry]))
    expect(byModel.get('atk.mouse-liekong-z1')?.connection).toBe('sleeping')
    expect(byModel.get('atk.aero-rs7-rgb')?.connection).toBe('disconnected')
    expect(absent.seen).toEqual([])
  })

  it('无发现历史的型号为未连接；无线判断与歧义型号处理正确', () => {
    const { entries } = deriveShowcaseEntries({
      hubs: HUB_ENTRIES,
      rules: MODEL_RULES,
      identities: [],
      discovery: {},
      presence: {},
      now: NOW,
    })
    expect(entries.every((entry) => entry.connection === 'disconnected')).toBe(true)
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
    expect(items.map((item) => item.kind)).toEqual(['keyboard', 'mouse'])
    const rs7Item = items.find((item) => item.modelId === 'atk.aero-rs7-rgb')
    const z1Item = items.find((item) => item.modelId === 'atk.mouse-liekong-z1')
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
    expect(z1Item).toMatchObject({
      displayName: 'ATK Mouse 8K Dongle',
      kind: 'mouse',
      connection: 'disconnected',
      deviceKey: null,
    })
    expect(z1Item?.productImage.status).toBe('failed')
    expect(recorded).toHaveLength(1)
  })
})
