import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'kmhub.demo-mode'
const listeners = new Set<() => void>()

function devDefault(): boolean {
  try {
    return Boolean(import.meta.env.DEV)
  } catch {
    return false
  }
}

/**
 * 演示模式（Mock/演示数据）开关：
 * - 开发构建默认开启，方便联调；
 * - 正式构建默认关闭，只有用户在「设置 → 演示模式」主动开启后才出现演示页与演示控制；
 * - 真实设备发现与写入链路不读取该开关。
 */
export function isDemoModeEnabled(): boolean {
  try {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null
    if (stored === '1') return true
    if (stored === '0') return false
  } catch {
    // localStorage 不可用：按构建默认
  }
  return devDefault()
}

export function setDemoModeEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // ignore
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useDemoMode(): boolean {
  return useSyncExternalStore(subscribe, isDemoModeEnabled, () => false)
}
