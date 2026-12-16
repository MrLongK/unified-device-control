import { describe, expect, it } from 'vitest'
import { InterfaceLockManager } from '../electron/main/device/locks'

describe('S4 设备级接口锁', () => {
  it('同一设备不可重复获取，释放后可再次获取', () => {
    const locks = new InterfaceLockManager()
    expect(locks.tryAcquire('dev:a', 'owner-1')).toBe(true)
    expect(locks.tryAcquire('dev:a', 'owner-2')).toBe(false)
    expect(locks.isLocked('dev:a')).toBe(true)
    expect(locks.release('dev:a', 'owner-2')).toBe(false)
    expect(locks.release('dev:a', 'owner-1')).toBe(true)
    expect(locks.tryAcquire('dev:a', 'owner-2')).toBe(true)
  })

  it('不同设备互不影响', () => {
    const locks = new InterfaceLockManager()
    expect(locks.tryAcquire('dev:a', 'o')).toBe(true)
    expect(locks.tryAcquire('dev:b', 'o')).toBe(true)
    expect(locks.states()).toHaveLength(2)
  })

  it('withLock 串行执行并在完成后释放', async () => {
    const locks = new InterfaceLockManager()
    const order: string[] = []
    const first = locks.withLock('dev:a', 'o1', async () => {
      order.push('start-1')
      await new Promise((resolve) => setTimeout(resolve, 50))
      order.push('end-1')
    })
    const second = locks.withLock('dev:a', 'o2', async () => {
      order.push('start-2')
      await new Promise((resolve) => setTimeout(resolve, 10))
      order.push('end-2')
    })
    await Promise.all([first, second])
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2'])
    expect(locks.isLocked('dev:a')).toBe(false)
  })

  it('任务抛错也释放锁', async () => {
    const locks = new InterfaceLockManager()
    await expect(locks.withLock('dev:a', 'o', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    expect(locks.isLocked('dev:a')).toBe(false)
  })
})
