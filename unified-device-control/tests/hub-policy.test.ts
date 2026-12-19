import { describe, expect, it } from 'vitest'
import { HUB_ENTRIES } from '../electron/main/hub/registry'
import {
  hubPolicyFor,
  isAllowedExternalUrl,
  isAllowedHubUrl,
  isAllowedOrigin,
  pickAllowedHidDevice,
} from '../electron/main/hub/policy'

const hub = HUB_ENTRIES[0]
if (!hub) throw new Error('缺少 ATK Hub 登记')
const policy = hubPolicyFor(hub)

describe('Hub 来源/权限策略（纯函数）', () => {
  it('hubPolicyFor 只放行登记来源与 VID 白名单拷贝', () => {
    expect(policy).toEqual({ origin: 'https://hub.atk.pro', vendorIds: [0x373b] })
    expect(policy.vendorIds).not.toBe(hub.webhid.vendorIds)
  })

  it('isAllowedHubUrl 仅 HTTPS 且 origin 精确匹配', () => {
    expect(isAllowedHubUrl('https://hub.atk.pro/', 'https://hub.atk.pro')).toBe(true)
    expect(isAllowedHubUrl('https://hub.atk.pro/some/path?x=1', 'https://hub.atk.pro')).toBe(true)
    expect(isAllowedHubUrl('http://hub.atk.pro/', 'https://hub.atk.pro')).toBe(false)
    expect(isAllowedHubUrl('https://hub.atk.pro.evil.example/', 'https://hub.atk.pro')).toBe(false)
    expect(isAllowedHubUrl('https://sub.hub.atk.pro/', 'https://hub.atk.pro')).toBe(false)
    expect(isAllowedHubUrl('https://hub.atk.pro:444/', 'https://hub.atk.pro')).toBe(false)
    expect(isAllowedHubUrl('javascript:alert(1)', 'https://hub.atk.pro')).toBe(false)
    expect(isAllowedHubUrl('not a url', 'https://hub.atk.pro')).toBe(false)
  })

  it('isAllowedOrigin 精确匹配 origin，拒绝畸形值', () => {
    expect(isAllowedOrigin('https://hub.atk.pro', 'https://hub.atk.pro/')).toBe(true)
    expect(isAllowedOrigin('https://hub.atk.pro.evil.example', 'https://hub.atk.pro')).toBe(false)
    expect(isAllowedOrigin('http://hub.atk.pro', 'https://hub.atk.pro')).toBe(false)
    expect(isAllowedOrigin('', 'https://hub.atk.pro')).toBe(false)
  })

  it('isAllowedExternalUrl 仅放行 http/https，阻断脚本/本地/WS 协议', () => {
    expect(isAllowedExternalUrl('https://example.com/a')).toBe(true)
    expect(isAllowedExternalUrl('http://example.com/')).toBe(true)
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isAllowedExternalUrl('file:///C:/Windows/win.ini')).toBe(false)
    expect(isAllowedExternalUrl('data:text/html,test')).toBe(false)
    expect(isAllowedExternalUrl('ws://127.0.0.1:15073')).toBe(false)
    expect(isAllowedExternalUrl('not a url')).toBe(false)
  })

  it('pickAllowedHidDevice 只选择白名单 VID 设备', () => {
    const devices = [
      { deviceId: 'other', vendorId: 0x1234, productId: 0x0001 },
      { deviceId: 'atk-dongle', vendorId: 0x373b, productId: 0x101b },
    ]
    expect(pickAllowedHidDevice(devices, policy)?.deviceId).toBe('atk-dongle')
    expect(pickAllowedHidDevice([devices[0]!], policy)).toBeUndefined()
  })
})
