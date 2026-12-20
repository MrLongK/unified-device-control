import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  KEYMAP_SET_MAX_COUNT,
  KeymapBaselineStore,
  KeymapSetError,
  KeymapSetStore,
} from '../electron/main/keymap/store'
import { defaultKeymapKeys, type Rs7KeyAction } from '../electron/main/adapters/atk/rs7-keymap-protocol'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-keymap-store-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function keysWithChange(index: number, keyId: number): Rs7KeyAction[] {
  const keys = defaultKeymapKeys()
  keys[index] = { keyClass: 0, keyId }
  return keys
}

const MODEL = 'atk.aero-rs7-rgb'

describe('多套按键配置存储（keymaps.json）', () => {
  it('保存/列出/读取/重命名/删除；名称 trim；activeSetId 仅在设置时变化', () => {
    const dir = tempDir()
    const store = KeymapSetStore.forUserData(dir)
    expect(store.list(MODEL)).toEqual([])
    expect(store.activeSetId(MODEL)).toBeNull()
    const saved = store.save(MODEL, { name: '  我的配置  ', layer: 0, keys: keysWithChange(14, 0x44) })
    expect(saved.set).toMatchObject({ name: '我的配置', layer: 0, keyCount: 96 })
    expect(saved.sets).toHaveLength(1)
    expect(saved.activeSetId).toBeNull()
    expect(store.get(MODEL, saved.set.id)?.keys[14]).toEqual({ keyClass: 0, keyId: 0x44 })
    // 重新加载（模拟重启）后持久存在
    const reloaded = KeymapSetStore.forUserData(dir)
    expect(reloaded.list(MODEL).map((s) => s.name)).toEqual(['我的配置'])
    expect(reloaded.get(MODEL, saved.set.id)?.keys[14]).toEqual({ keyClass: 0, keyId: 0x44 })
    const renamed = reloaded.rename(MODEL, saved.set.id, '游戏配置')
    expect(renamed.set.name).toBe('游戏配置')
    expect(reloaded.get(MODEL, saved.set.id)?.name).toBe('游戏配置')
    expect(reloaded.setActive(MODEL, saved.set.id)).toBe(saved.set.id)
    const removed = reloaded.remove(MODEL, saved.set.id)
    expect(removed.sets).toEqual([])
    expect(removed.activeSetId).toBeNull()
  })

  it('校验：空名/过长/重名/不存在/上限；失败不落盘', () => {
    const dir = tempDir()
    const store = KeymapSetStore.forUserData(dir)
    expect(() => store.save(MODEL, { name: '   ', layer: 0, keys: defaultKeymapKeys() })).toThrow(KeymapSetError)
    try { store.save(MODEL, { name: '', layer: 0, keys: defaultKeymapKeys() }) } catch (error) { expect((error as KeymapSetError).code).toBe('SET_NAME_INVALID') }
    try { store.save(MODEL, { name: 'x'.repeat(25), layer: 0, keys: defaultKeymapKeys() }) } catch (error) { expect((error as KeymapSetError).code).toBe('SET_NAME_INVALID') }
    const first = store.save(MODEL, { name: 'A', layer: 0, keys: defaultKeymapKeys() })
    try { store.save(MODEL, { name: ' A ', layer: 0, keys: defaultKeymapKeys() }) } catch (error) { expect((error as KeymapSetError).code).toBe('SET_NAME_DUPLICATE') }
    store.save(MODEL, { name: 'B', layer: 0, keys: defaultKeymapKeys() })
    try { store.rename(MODEL, first.set.id, 'B') } catch (error) { expect((error as KeymapSetError).code).toBe('SET_NAME_DUPLICATE') }
    try { store.rename(MODEL, 'missing', 'C') } catch (error) { expect((error as KeymapSetError).code).toBe('SET_NOT_FOUND') }
    try { store.remove(MODEL, 'missing') } catch (error) { expect((error as KeymapSetError).code).toBe('SET_NOT_FOUND') }
    try { store.setActive(MODEL, 'missing') } catch (error) { expect((error as KeymapSetError).code).toBe('SET_NOT_FOUND') }
    expect(store.list(MODEL).map((s) => s.name)).toEqual(['A', 'B'])
    // 上限 20 套
    for (let i = store.list(MODEL).length; i < KEYMAP_SET_MAX_COUNT; i += 1) {
      store.save(MODEL, { name: `配置 ${i}`, layer: 0, keys: defaultKeymapKeys() })
    }
    expect(store.list(MODEL)).toHaveLength(KEYMAP_SET_MAX_COUNT)
    try { store.save(MODEL, { name: '第 21 套', layer: 0, keys: defaultKeymapKeys() }) } catch (error) { expect((error as KeymapSetError).code).toBe('SET_LIMIT') }
    // 其它型号独立分组
    expect(store.list('atk.other')).toEqual([])
  })

  it('按 modelId 隔离 activeSetId；删除 active 清空；不同型号互不影响', () => {
    const dir = tempDir()
    const store = KeymapSetStore.forUserData(dir)
    const a = store.save(MODEL, { name: 'A', layer: 0, keys: defaultKeymapKeys() })
    const other = store.save('atk.other-model', { name: 'A', layer: 0, keys: defaultKeymapKeys() })
    store.setActive(MODEL, a.set.id)
    expect(store.activeSetId(MODEL)).toBe(a.set.id)
    expect(store.activeSetId('atk.other-model')).toBeNull()
    store.setActive('atk.other-model', other.set.id)
    expect(store.activeSetId('atk.other-model')).toBe(other.set.id)
    store.remove(MODEL, a.set.id)
    expect(store.activeSetId(MODEL)).toBeNull()
    expect(store.activeSetId('atk.other-model')).toBe(other.set.id)
  })

  it('损坏文件：改名为 .corrupt-* 并回退空列表，不抛错', () => {
    const dir = tempDir()
    const file = join(dir, 'keymaps.json')
    writeFileSync(file, '{broken', 'utf8')
    const store = KeymapSetStore.forUserData(dir)
    expect(store.list(MODEL)).toEqual([])
    expect(existsSync(file)).toBe(false)
    expect(readdirSync(dir).some((name) => name.startsWith('keymaps.json.corrupt-'))).toBe(true)
  })

  it('非法内容被清洗：坏 set 丢弃、activeSetId 指向不存在时置空', () => {
    const dir = tempDir()
    const file = join(dir, 'keymaps.json')
    writeFileSync(file, JSON.stringify({ schemaVersion: 1, models: { [MODEL]: { activeSetId: 'ghost', sets: [
      { id: 'ok', name: '有效', layer: 0, keys: defaultKeymapKeys(), createdAt: 't', updatedAt: 't' },
      { id: 'bad', name: '坏', layer: 9, keys: defaultKeymapKeys() },
      { id: 'bad2', name: '坏2', layer: 0, keys: [] },
    ] } } }), 'utf8')
    const store = KeymapSetStore.forUserData(dir)
    expect(store.list(MODEL).map((s) => s.id)).toEqual(['ok'])
    expect(store.activeSetId(MODEL)).toBeNull()
  })
})

describe('层基线存储（keymap-baseline.json）', () => {
  it('层 1–3 首次 ensure 写入，重复 ensure 不覆盖；层 0 拒绝；持久化', () => {
    const dir = tempDir()
    const store = KeymapBaselineStore.forUserData(dir)
    expect(store.getLayer(MODEL, 1)).toBeNull()
    const base1 = keysWithChange(14, 0x44)
    const first = store.ensureLayer(MODEL, 1, base1)
    expect(first.created).toBe(true)
    expect(first.keys[14]).toEqual({ keyClass: 0, keyId: 0x44 })
    // 再次 ensure 不覆盖首读基线
    const second = store.ensureLayer(MODEL, 1, defaultKeymapKeys())
    expect(second.created).toBe(false)
    expect(second.keys[14]).toEqual({ keyClass: 0, keyId: 0x44 })
    expect(store.getLayer(MODEL, 3)).toBeNull()
    expect(() => store.ensureLayer(MODEL, 0, defaultKeymapKeys())).toThrow(KeymapSetError)
    expect(() => store.ensureLayer(MODEL, 1, [])).toThrow(KeymapSetError)
    const reloaded = KeymapBaselineStore.forUserData(dir)
    expect(reloaded.getLayer(MODEL, 1)?.[14]).toEqual({ keyClass: 0, keyId: 0x44 })
    expect(reloaded.getLayer('atk.other', 1)).toBeNull()
    // 文件结构符合约定 {schemaVersion, models:{modelId:{layers:{'1': keys}}}}
    const raw = JSON.parse(readFileSync(join(dir, 'keymap-baseline.json'), 'utf8')) as { schemaVersion: number; models: Record<string, { layers: Record<string, unknown[]> }> }
    expect(raw.schemaVersion).toBe(1)
    expect(raw.models[MODEL]?.layers['1']).toHaveLength(96)
  })

  it('损坏基线文件回退为空，不影响层 0/默认读取', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'keymap-baseline.json'), 'not-json', 'utf8')
    const store = KeymapBaselineStore.forUserData(dir)
    expect(store.getLayer(MODEL, 2)).toBeNull()
    expect(store.ensureLayer(MODEL, 2, defaultKeymapKeys()).created).toBe(true)
    expect(readdirSync(dir).some((name) => name.startsWith('keymap-baseline.json.corrupt-'))).toBe(true)
  })
})
