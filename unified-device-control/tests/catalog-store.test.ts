import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CatalogError, CatalogStore, UNGROUPED_ID } from '../electron/main/catalog/store'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-catalog-'))
  dirs.push(dir)
  return dir
}
function tickClock(): () => Date {
  let tick = Date.parse('2026-12-19T12:00:00.000Z')
  return () => new Date((tick += 1000))
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('D1 CatalogStore（名称/分组/排序/折叠/搜索偏好）', () => {
  it('初始为空快照；创建分组使用默认图标颜色并持久化', () => {
    const dir = tempDir()
    const store = new CatalogStore(dir, tickClock())
    const empty = store.snapshot()
    expect(empty).toMatchObject({ schemaVersion: 1, groups: [], devices: [], ungroupedCollapsed: null })
    expect(empty.search).toEqual({ autoExpand: true, autoOpen: false })
    const group = store.createGroup({ name: '  竞技  ' })
    expect(group.name).toBe('竞技')
    expect(group.icon).toBe('folder')
    expect(group.color).toBe('#64748b')
    expect(group.collapsed).toBeNull()
    const reopened = new CatalogStore(dir, tickClock())
    expect(reopened.snapshot().groups.map((item) => item.id)).toEqual([group.id])
  })

  it('分组名称与图标/颜色校验：空名、重名、超长、非法颜色均拒绝', () => {
    const store = new CatalogStore(tempDir(), tickClock())
    store.createGroup({ name: '竞技', icon: 'gamepad', color: '#ff5a1f' })
    expect(() => store.createGroup({ name: '   ' })).toThrow(CatalogError)
    expect(() => store.createGroup({ name: '竞技' })).toThrow('分组名称已存在')
    expect(() => store.createGroup({ name: 'a'.repeat(17) })).toThrow('不能超过 16 个字符')
    expect(() => store.createGroup({ name: '办公', color: 'red' })).toThrow('颜色格式不合法')
    expect(() => store.createGroup({ name: '办公', icon: 'nope' as never })).toThrow('图标不合法')
    expect(store.snapshot().groups).toHaveLength(1)
  })

  it('更新分组（重命名/图标/颜色），重名排除自身；删除分组使设备回到未分组', () => {
    const store = new CatalogStore(tempDir(), tickClock())
    const a = store.createGroup({ name: '竞技' })
    const b = store.createGroup({ name: '办公' })
    expect(store.updateGroup({ id: a.id, name: '游戏', icon: 'star', color: '#3b82f6' })).toMatchObject({ name: '游戏', icon: 'star', color: '#3b82f6' })
    expect(() => store.updateGroup({ id: a.id, name: '办公' })).toThrow('分组名称已存在')
    expect(store.updateGroup({ id: a.id, name: '游戏' }).name).toBe('游戏')
    store.setDeviceName({ modelId: 'm1', name: '自定义一' })
    store.moveDevice({ modelId: 'm1', groupId: a.id })
    store.deleteGroup(a.id)
    const snapshot = store.snapshot()
    expect(snapshot.groups.map((group) => group.id)).toEqual([b.id])
    const device = snapshot.devices.find((item) => item.modelId === 'm1')
    expect(device?.groupId).toBeNull()
    expect(device?.customName).toBe('自定义一')
  })

  it('分组排序持久化；无效/缺失 id 不破坏顺序', () => {
    const dir = tempDir()
    const store = new CatalogStore(dir, tickClock())
    const a = store.createGroup({ name: 'A' })
    const b = store.createGroup({ name: 'B' })
    const c = store.createGroup({ name: 'C' })
    store.reorderGroups([c.id, 'missing', a.id])
    expect(store.snapshot().groups.map((group) => group.name)).toEqual(['C', 'A', 'B'])
    const reopened = new CatalogStore(dir, tickClock())
    expect(reopened.snapshot().groups.map((group) => group.id)).toEqual([c.id, a.id, b.id])
    reopened.reorderGroups([b.id, c.id, a.id])
    expect(new CatalogStore(dir, tickClock()).snapshot().groups.map((group) => group.name)).toEqual(['B', 'C', 'A'])
  })

  it('折叠状态：默认自动（null）；可手动覆盖组与未分组；删除/更新保留', () => {
    const store = new CatalogStore(tempDir(), tickClock())
    const group = store.createGroup({ name: '空组' })
    store.setGroupCollapsed(group.id, true)
    expect(store.snapshot().groups[0]?.collapsed).toBe(true)
    store.setGroupCollapsed(group.id, false)
    expect(store.snapshot().groups[0]?.collapsed).toBe(false)
    store.setGroupCollapsed(group.id, null)
    expect(store.snapshot().groups[0]?.collapsed).toBeNull()
    store.setGroupCollapsed(UNGROUPED_ID, true)
    expect(store.snapshot().ungroupedCollapsed).toBe(true)
    expect(() => store.setGroupCollapsed('missing', true)).toThrow('分组不存在')
  })

  it('自定义设备名：保存/清空/超长拒绝；保留官方身份（deviceKey 记录）', () => {
    const store = new CatalogStore(tempDir(), tickClock())
    store.setDeviceName({ modelId: 'atk.aero-rs7-rgb', deviceKey: 'hid:373b:1044:atk-rs7-rgb', name: '我的 RS7' })
    let record = store.snapshot().devices.find((item) => item.modelId === 'atk.aero-rs7-rgb')
    expect(record).toMatchObject({ customName: '我的 RS7', deviceKey: 'hid:373b:1044:atk-rs7-rgb', groupId: null })
    expect(() => store.setDeviceName({ modelId: 'atk.aero-rs7-rgb', name: 'x'.repeat(25) })).toThrow('不能超过 24 个字符')
    store.setDeviceName({ modelId: 'atk.aero-rs7-rgb', name: '   ' })
    record = store.snapshot().devices.find((item) => item.modelId === 'atk.aero-rs7-rgb')
    expect(record?.customName).toBeNull()
    expect(record?.deviceKey).toBe('hid:373b:1044:atk-rs7-rgb')
  })

  it('设备移动：进入分组、按 before 插入、移出到未分组；顺序连续', () => {
    const store = new CatalogStore(tempDir(), tickClock())
    const group = store.createGroup({ name: '竞技' })
    store.moveDevice({ modelId: 'm1', groupId: group.id })
    store.moveDevice({ modelId: 'm2', groupId: group.id })
    store.moveDevice({ modelId: 'm3', groupId: group.id, beforeModelId: 'm2' })
    const inGroup = store.snapshot().devices.filter((item) => item.groupId === group.id).sort((a, b) => a.order - b.order)
    expect(inGroup.map((item) => item.modelId)).toEqual(['m1', 'm3', 'm2'])
    expect(inGroup.map((item) => item.order)).toEqual([0, 1, 2])
    store.moveDevice({ modelId: 'm3', groupId: null })
    const snapshot = store.snapshot()
    expect(snapshot.devices.find((item) => item.modelId === 'm3')?.groupId).toBeNull()
    expect(snapshot.devices.filter((item) => item.groupId === group.id).sort((a, b) => a.order - b.order).map((item) => item.modelId)).toEqual(['m1', 'm2'])
    expect(() => store.moveDevice({ modelId: 'm4', groupId: 'missing' })).toThrow('分组不存在')
  })

  it('设备排序：按传入顺序重排，未列出的保留在后；未分组可重排', () => {
    const store = new CatalogStore(tempDir(), tickClock())
    const group = store.createGroup({ name: '竞技' })
    store.moveDevice({ modelId: 'm1', groupId: group.id })
    store.moveDevice({ modelId: 'm2', groupId: group.id })
    store.moveDevice({ modelId: 'm3', groupId: group.id })
    store.reorderDevices({ groupId: group.id, orderedModelIds: ['m3', 'm1'] })
    const list = store.snapshot().devices.filter((item) => item.groupId === group.id).sort((a, b) => a.order - b.order)
    expect(list.map((item) => item.modelId)).toEqual(['m3', 'm1', 'm2'])
    // 未分组设备（此前没有目录记录）可通过排序被登记
    store.reorderDevices({ groupId: null, orderedModelIds: ['z2', 'z1'] })
    const ungrouped = store.snapshot().devices.filter((item) => item.groupId === null).sort((a, b) => a.order - b.order)
    expect(ungrouped.map((item) => item.modelId)).toEqual(['z2', 'z1'])
    expect(() => store.reorderDevices({ groupId: 'missing', orderedModelIds: [] })).toThrow('分组不存在')
  })

  it('搜索偏好持久化；损坏文件回退为空并保留损坏副本', () => {
    const dir = tempDir()
    const store = new CatalogStore(dir, tickClock())
    expect(store.updateSearch({ autoOpen: true })).toEqual({ autoExpand: true, autoOpen: true })
    expect(store.updateSearch({ autoExpand: false })).toEqual({ autoExpand: false, autoOpen: true })
    const saved = JSON.parse(readFileSync(join(dir, 'catalog.json'), 'utf8')) as { search: { autoExpand: boolean; autoOpen: boolean } }
    expect(saved.search).toEqual({ autoExpand: false, autoOpen: true })

    const corruptDir = tempDir()
    writeFileSync(join(corruptDir, 'catalog.json'), '{broken', 'utf8')
    const recovered = new CatalogStore(corruptDir, tickClock())
    expect(recovered.snapshot().groups).toHaveLength(0)
    expect(readdirSync(corruptDir).some((name) => name.includes('.corrupt-'))).toBe(true)
  })
})
