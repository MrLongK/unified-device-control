import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DevicePresenceStore } from '../electron/main/hub/presence-store'

const createdDirs: string[] = []

function tempStoreFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-presence-'))
  createdDirs.push(dir)
  return join(dir, 'device-presence.json')
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('DevicePresenceStore（KM Hub 自己的 HID 发现历史）', () => {
  it('记录键鼠最后一次发现时间并在重启后恢复，快照为拷贝', () => {
    const file = tempStoreFile()
    const store = new DevicePresenceStore(file)
    expect(store.snapshot()).toEqual({})
    store.record([
      {
        modelId: 'atk.aero-rs7-rgb',
        deviceKey: 'hid:373b:1044:atk-rs7-rgb',
        kind: 'keyboard',
        lastSeenAt: '2026-12-19T08:00:00.000Z',
      },
      {
        modelId: 'atk.mouse-liekong-z1',
        deviceKey: 'hid:373b:101b:atk-mouse-8k-dongle',
        kind: 'mouse',
        lastSeenAt: '2026-12-19T08:01:00.000Z',
      },
    ])
    expect(readFileSync(file, 'utf8')).toContain('atk.aero-rs7-rgb')
    const reloaded = new DevicePresenceStore(file)
    const snapshot = reloaded.snapshot()
    expect(snapshot['atk.aero-rs7-rgb']).toMatchObject({
      kind: 'keyboard',
      lastSeenAt: '2026-12-19T08:00:00.000Z',
    })
    const entry = snapshot['atk.mouse-liekong-z1']
    expect(entry).toBeDefined()
    if (!entry) return
    entry.lastSeenAt = 'mutated'
    expect(reloaded.snapshot()['atk.mouse-liekong-z1']?.lastSeenAt).toBe('2026-12-19T08:01:00.000Z')
  })

  it('忽略损坏 JSON、未知类型记录与无效结构', () => {
    const file = tempStoreFile()
    writeFileSync(file, '{not-json', 'utf8')
    expect(new DevicePresenceStore(file).snapshot()).toEqual({})
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        devices: {
          bad: { modelId: 'x', deviceKey: 'd', kind: 'headset', lastSeenAt: 't' },
          invalid: 'nope',
          good: {
            modelId: 'atk.mouse-liekong-z1',
            deviceKey: 'hid:373b:101b:atk-mouse-8k-dongle',
            kind: 'mouse',
            lastSeenAt: '2026-12-19T08:01:00.000Z',
          },
        },
      }),
      'utf8',
    )
    expect(Object.keys(new DevicePresenceStore(file).snapshot())).toEqual(['atk.mouse-liekong-z1'])
  })
})
