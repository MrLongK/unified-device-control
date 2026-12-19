import { session, shell, type Session, type WebContents } from 'electron'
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

function openExternalSafely(url: string): void {
  if (!isAllowedExternalUrl(url)) return
  void shell.openExternal(url).catch(() => undefined)
}

/**
 * 为独立 Hub Session 安装最小权限：
 * - 权限检查/请求默认拒绝，仅放行来自精确 origin 的 WebHID（'hid'）；
 * - 已授权设备权限只对白名单厂商 VID 放行（USB/serial/bluetooth 一律拒绝）；
 * - select-hid-device 只从帧来源校验通过且 VID 在白名单内的设备中选择。
 */
export function configureHubSession(ses: Session, policy: HubSessionPolicy): void {
  const allowedOrigin = new URL(policy.origin).origin

  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return permission === 'hid' && isAllowedOrigin(requestingOrigin, allowedOrigin)
  })

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const currentUrl = webContents?.getURL() ?? ''
    callback(permission === 'hid' && isAllowedHubUrl(currentUrl, allowedOrigin))
  })

  ses.setDevicePermissionHandler((details) => {
    if (details.deviceType !== 'hid') return false
    if (!isAllowedOrigin(details.origin, allowedOrigin)) return false
    const device = details.device as HubHidDeviceLike
    return policy.vendorIds.includes(device.vendorId)
  })

  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault()
    const frameUrl = details.frame?.url ?? ''
    if (!isAllowedHubUrl(frameUrl, allowedOrigin)) {
      callback(undefined)
      return
    }
    const chosen = pickAllowedHidDevice(details.deviceList, policy)
    callback(chosen ? chosen.deviceId : undefined)
  })
}

/** 创建（或复用）独立内存分区 Session 并安装最小权限；不使用 persist: 分区。 */
export function createHubSession(hub: OfficialHubEntry, partition = hub.embed.partition): Session {
  const ses = session.fromPartition(partition)
  configureHubSession(ses, hubPolicyFor(hub))
  return ses
}

/**
 * 导航与弹窗守卫：离开白名单 origin 的导航一律阻断；外部链接交给系统浏览器；
 * 禁止页面创建 webview。
 */
export function attachHubGuards(webContents: WebContents, policy: HubSessionPolicy): void {
  const allowedOrigin = new URL(policy.origin).origin

  webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url)
    return { action: 'deny' }
  })

  webContents.on('will-navigate', (event, url) => {
    if (isAllowedHubUrl(url, allowedOrigin)) return
    event.preventDefault()
    openExternalSafely(url)
  })

  webContents.on('will-redirect', (event, url) => {
    if (isAllowedHubUrl(url, allowedOrigin)) return
    event.preventDefault()
  })

  webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
}
