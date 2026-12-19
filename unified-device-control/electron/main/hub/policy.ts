import type { OfficialHubEntry } from './registry'

/** 独立官方 Hub Session 的最小权限策略：精确来源 origin + WebHID 厂商白名单。 */
export interface HubSessionPolicy {
  origin: string
  /** 允许的 HID vendorId 白名单（逐项放行，默认拒绝） */
  vendorIds: number[]
}

export interface HubHidDeviceLike {
  deviceId: string
  vendorId: number
  productId: number
  name?: string
  serialNumber?: string
}

export function hubPolicyFor(hub: OfficialHubEntry): HubSessionPolicy {
  return { origin: hub.origin, vendorIds: [...hub.webhid.vendorIds] }
}

function normalizedOrigin(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).origin
  } catch {
    return null
  }
}

/** 仅允许 HTTPS 且 origin 与登记来源完全一致的 URL。 */
export function isAllowedHubUrl(rawUrl: string, allowedOrigin: string): boolean {
  try {
    const url = new URL(rawUrl)
    const allowed = new URL(allowedOrigin)
    return url.protocol === 'https:' && url.origin === allowed.origin
  } catch {
    return false
  }
}

export function isAllowedOrigin(rawOrigin: string, allowedOrigin: string): boolean {
  const actual = normalizedOrigin(rawOrigin)
  const expected = normalizedOrigin(allowedOrigin)
  return actual !== null && expected !== null && actual === expected
}

/** 外部浏览器仅接受 http/https；javascript:/file:/data: 等一律拒绝。 */
export function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export function pickAllowedHidDevice(
  devices: readonly HubHidDeviceLike[],
  policy: HubSessionPolicy,
): HubHidDeviceLike | undefined {
  return devices.find((device) => policy.vendorIds.includes(device.vendorId))
}
