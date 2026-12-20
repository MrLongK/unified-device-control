/**
 * 虚拟设备控制动作分发（dev console / IPC / CLI smoke 共用）。
 * 只操作 VirtualDeviceProvider 内存态；不写真实 userData/证据/配置/目录。
 */
import type { VirtualAction } from '../../shared/adapter-platform'
import type { VirtualDeviceProvider } from './virtual/provider'
import { AdapterRuntimeError } from './types'

export function applyVirtualAction(virtual: VirtualDeviceProvider, action: VirtualAction): void {
  switch (action.action) {
    case 'add': {
      virtual.add(action.profileId, action.displayName)
      return
    }
    case 'remove': {
      virtual.remove(action.deviceKey)
      return
    }
    case 'set-connected': {
      virtual.setConnected(action.deviceKey, action.connected)
      return
    }
    case 'switch-profile': {
      virtual.switchProfile(action.deviceKey, action.profileId)
      return
    }
    case 'set-capability-enabled': {
      virtual.setCapabilityEnabled(action.deviceKey, action.capabilityId, action.enabled)
      return
    }
    case 'set-capability-range': {
      const range: { min?: number; max?: number; step?: number } = {}
      if (action.min !== undefined) range.min = action.min
      if (action.max !== undefined) range.max = action.max
      if (action.step !== undefined) range.step = action.step
      virtual.setCapabilityRange(action.deviceKey, action.capabilityId, range)
      return
    }
    case 'set-fault': {
      virtual.setFault(action.deviceKey, action.kind, action.capabilityId, action.remaining)
      return
    }
    case 'clear-fault': {
      virtual.clearFaults(action.deviceKey)
      return
    }
    case 'clear-logs': {
      virtual.clearLogs()
      return
    }
    case 'reset': {
      virtual.reset()
      return
    }
  }
}

/** 供 IPC/CLI 统一转换错误码。 */
export function toPlatformError(error: unknown): { code: string; message: string } {
  if (error instanceof AdapterRuntimeError) return { code: error.code, message: error.message }
  return { code: 'UNKNOWN', message: error instanceof Error ? error.message : String(error) }
}
