import { session, shell, type Session, type WebContents } from 'electron'
import type { OfficialHubEntry } from './registry'
import {
  hubPolicyFor,
  isAllowedExternalUrl,
  isAllowedHubUrl,
  isAllowedOrigin,
  pickAllowedHidDevice,
  type HubHidDeviceLike,
  type HubSessionPolicy,
} from './policy'

export { hubPolicyFor, isAllowedExternalUrl, isAllowedHubUrl, isAllowedOrigin, pickAllowedHidDevice }
export type { HubHidDeviceLike, HubSessionPolicy }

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
