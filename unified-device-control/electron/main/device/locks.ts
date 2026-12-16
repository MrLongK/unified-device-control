import type { HidLockState } from '../hid/watch'

/**
 * 设备级接口互斥锁：S4 仅提供机制与状态登记；S6 真实读写时在事务内 withLock 使用。
 */
export class InterfaceLockManager {
  private readonly locks = new Map<string, HidLockState>()

  tryAcquire(deviceKey: string, owner: string): boolean {
    if (this.locks.has(deviceKey)) return false
    this.locks.set(deviceKey, { deviceKey, owner, acquiredAt: new Date().toISOString() })
    return true
  }

  release(deviceKey: string, owner: string): boolean {
    const state = this.locks.get(deviceKey)
    if (!state || state.owner !== owner) return false
    this.locks.delete(deviceKey)
    return true
  }

  isLocked(deviceKey: string): boolean {
    return this.locks.has(deviceKey)
  }

  states(): HidLockState[] {
    return [...this.locks.values()]
  }

  async withLock<T>(deviceKey: string, owner: string, task: () => Promise<T>): Promise<T> {
    const started = Date.now()
    while (!this.tryAcquire(deviceKey, owner)) {
      if (Date.now() - started > 10000) throw new Error(`获取设备锁超时: ${deviceKey}`)
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    try {
      return await task()
    } finally {
      this.release(deviceKey, owner)
    }
  }
}
