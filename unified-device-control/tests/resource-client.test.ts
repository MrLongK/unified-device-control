import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ResourceClient,
  type FetchResult,
  type InstalledAdapter,
  type ResourceFetch,
} from '../electron/main/resources/client'
import { ResourceCache, sha256Hex } from '../electron/main/resources/cache'
import { DEFAULT_RESOURCE_BASE_URL, type ResourceAdapterEntry, type ResourceIndex } from '../electron/main/resources/manifest'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-resource-client-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const BASE = DEFAULT_RESOURCE_BASE_URL
const INDEX_URL = BASE + 'resources/index.json'

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function makeManifestText(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schemaVersion: 1,
    id: 'atk.example',
    name: 'Example Adapter',
    brand: 'ATK',
    version: '1.0.0',
    description: '示例',
    driver: { kind: 'builtin', id: 'atk.rs7-rgb.keyboard' },
    models: [{ modelId: 'atk.example', displayName: 'Example', vendorId: 0x373b, productId: 0x5000 }],
    declaredCapabilities: [{ id: 'keyboard.polling_rate', label: '回报率', access: 'read-write' }],
    requestedPermissions: ['identity', 'display', 'write'],
    ...overrides,
  })
}

function makeRelease(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    channel: 'stable',
    platform: 'win32-x64',
    version: '0.2.0',
    url: BASE + 'releases/KM-Hub-Setup-0.2.0.exe',
    sha256: 'a'.repeat(64),
    size: 2048,
    notes: '修复若干问题',
    minAppVersion: '0.1.0',
    ...overrides,
  }
}

function makeAdapterEntry(version: string, manifestText: string, overrides: Record<string, unknown> = {}): ResourceAdapterEntry {
  const body = encode(manifestText)
  return {
    id: 'atk.example',
    name: 'Example Adapter',
    brand: 'ATK',
    version,
    description: '示例',
    sha256: sha256Hex(body),
    size: body.byteLength,
    path: 'adapters/atk.example/' + version + '.json',
    models: [{ modelId: 'atk.example', displayName: 'Example', vendorId: 0x373b, productId: 0x5000 }],
    requiredPermissions: ['identity', 'display', 'write'],
    ...overrides,
  }
}

function makeIndex(adapters: ResourceAdapterEntry[], releases: unknown[] = [makeRelease()]): ResourceIndex {
  return {
    schemaVersion: 1,
    generatedAt: '2026-12-20T00:00:00.000Z',
    adapters,
    releases: releases as ResourceIndex['releases'],
  }
}

interface FetchPlan {
  index?: { ok: true; body: unknown } | { ok: false; error?: string; offline?: boolean }
  files?: Record<string, { ok: true; body: Uint8Array } | { ok: false; error?: string; offline?: boolean }>
}

function makeFetch(plan: FetchPlan): { fetchImpl: ResourceFetch; calls: string[] } {
  const calls: string[] = []
  const fetchImpl: ResourceFetch = (url): Promise<FetchResult> => {
    calls.push(url)
    let result: FetchResult
    if (url === INDEX_URL) {
      const entry = plan.index ?? { ok: false as const, error: '未配置', offline: true }
      if (!entry.ok) {
        result = { ok: false, error: entry.error ?? 'fail', ...(entry.offline !== undefined ? { offline: entry.offline } : {}) }
      } else {
        const body = typeof entry.body === 'string' ? encode(entry.body) : encode(JSON.stringify(entry.body))
        result = { ok: true, status: 200, body }
      }
    } else {
      const file = plan.files?.[url]
      if (!file) result = { ok: false, error: '未配置文件 ' + url, offline: false }
      else if (!file.ok) result = { ok: false, error: file.error ?? 'fail', ...(file.offline !== undefined ? { offline: file.offline } : {}) }
      else result = { ok: true, status: 200, body: file.body }
    }
    return Promise.resolve(result)
  }
  return { fetchImpl, calls }
}

function createClient(plan: FetchPlan, options: { baseUrl?: string; stateDir?: string; cache?: ResourceCache; dir?: string } = {}): { client: ResourceClient; cache: ResourceCache; calls: string[]; dir: string } {
  const dir = options.dir ?? tempDir()
  const cache = options.cache ?? new ResourceCache({ baseDir: join(dir, 'cache') })
  const { fetchImpl, calls } = makeFetch(plan)
  const client = new ResourceClient({
    fetchImpl,
    cache,
    ...(options.baseUrl !== undefined ? { baseUrl: options.baseUrl } : {}),
    ...(options.stateDir !== undefined ? { stateDir: options.stateDir } : {}),
  })
  return { client, cache, calls, dir }
}

describe('ResourceClient.fetchIndex（在线/离线/校验）', () => {
  it('在线成功：返回索引、缓存索引、记录状态', async () => {
    const entry = makeAdapterEntry('1.0.0', makeManifestText())
    const { client, calls } = createClient({ index: { ok: true, body: makeIndex([entry]) } })
    const result = await client.fetchIndex()
    expect(result.ok).toBe(true)
    expect(result.offline).toBe(false)
    expect(result.cached).toBe(false)
    expect(result.index?.adapters[0]?.id).toBe('atk.example')
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(calls).toEqual([INDEX_URL])
    const state = client.getState()
    expect(state.lastIndexOk).toBe(true)
    expect(state.lastIndexOffline).toBe(false)
    expect(state.lastIndexSha256).toBe(result.sha256)
  })

  it('离线/失败时回退到上次成功索引（cached），返回 error 但不抛', async () => {
    const entry = makeAdapterEntry('1.0.0', makeManifestText())
    const dir = tempDir()
    const stateDir = join(dir, 'state')
    const cache = new ResourceCache({ baseDir: join(dir, 'cache') })
    const online = makeFetch({ index: { ok: true, body: makeIndex([entry]) } })
    const first = new ResourceClient({ fetchImpl: online.fetchImpl, cache, stateDir })
    expect((await first.fetchIndex()).ok).toBe(true)

    const offline = makeFetch({ index: { ok: false, error: '网络不可达', offline: true } })
    const second = new ResourceClient({ fetchImpl: offline.fetchImpl, cache, stateDir })
    const result = await second.fetchIndex()
    expect(result.ok).toBe(true)
    expect(result.offline).toBe(true)
    expect(result.cached).toBe(true)
    expect(result.index?.adapters[0]?.id).toBe('atk.example')
    expect(result.error).toContain('网络不可达')
    expect(result.cachedAt).toBeTruthy()
    expect(second.getState().lastIndexOffline).toBe(true)
  })

  it('非法 JSON / schema 不符 / 超限 / 越界 baseUrl：无缓存则 ok=false，不抛', async () => {
    const bad = createClient({ index: { ok: true, body: '{not-json' } })
    const r1 = await bad.client.fetchIndex()
    expect(r1.ok).toBe(false)
    expect(r1.offline).toBe(true)
    expect(r1.error).toContain('索引校验失败')

    const schema = createClient({ index: { ok: true, body: { schemaVersion: 1 } } })
    const r2 = await schema.client.fetchIndex()
    expect(r2.ok).toBe(false)
    expect(r2.error).toContain('索引校验失败')

    const oversized = createClient({ index: { ok: true, body: JSON.stringify(makeIndex([makeAdapterEntry('1.0.0', makeManifestText())])) + ' '.repeat(2 * 1024 * 1024) } })
    const r3 = await oversized.client.fetchIndex()
    expect(r3.ok).toBe(false)
    expect(r3.error).toContain('2MB')

    const evil = createClient({ index: { ok: true, body: makeIndex([]) } }, { baseUrl: 'https://evil.example/' })
    const r4 = await evil.client.fetchIndex()
    expect(r4.ok).toBe(false)
    expect(r4.error).toContain('白名单')
  })

  it('索引缓存文件损坏时自动忽略（视为无缓存）', async () => {
    const dir = tempDir()
    const stateDir = join(dir, 'state')
    const cache = new ResourceCache({ baseDir: join(dir, 'cache') })
    const { fetchImpl } = makeFetch({ index: { ok: true, body: makeIndex([]) } })
    const first = new ResourceClient({ fetchImpl, cache, stateDir })
    expect((await first.fetchIndex()).ok).toBe(true)

    writeFileSync(join(stateDir, 'index-cache.json'), '{broken', 'utf8')
    const offline = makeFetch({ index: { ok: false, error: 'offline', offline: true } })
    const second = new ResourceClient({ fetchImpl: offline.fetchImpl, cache, stateDir })
    const r = await second.fetchIndex()
    expect(r.ok).toBe(false)
    expect(r.cached).toBe(false)
  })

  it('client-state.json 损坏时回退空状态并继续工作', async () => {
    const dir = tempDir()
    const stateDir = join(dir, 'state')
    const cache = new ResourceCache({ baseDir: join(dir, 'cache') })
    const { fetchImpl } = makeFetch({ index: { ok: true, body: makeIndex([]) } })
    const first = new ResourceClient({ fetchImpl, cache, stateDir })
    await first.fetchIndex()
    writeFileSync(join(stateDir, 'client-state.json'), '{broken', 'utf8')
    const second = new ResourceClient({ fetchImpl, cache, stateDir })
    expect(second.getState().lastIndexSha256).toBeUndefined()
    expect((await second.fetchIndex()).ok).toBe(true)
  })
})

describe('ResourceClient.checkAdapterUpdates（版本比较/权限变化/离线）', () => {
  const installed: InstalledAdapter[] = [{ id: 'atk.example', version: '1.0.0', requiredPermissions: ['identity', 'display', 'write'] }]

  it('发现更新（新版本 + 权限一致）；相同/更新版本不提示；未安装的适配器不提示', async () => {
    const v12 = makeAdapterEntry('1.2.0', makeManifestText({ version: '1.2.0' }))
    const other = makeAdapterEntry('1.0.0', makeManifestText({ id: 'other.adapter' }), { id: 'other.adapter' })
    const { client } = createClient({ index: { ok: true, body: makeIndex([v12, other]) } })

    const older = await client.checkAdapterUpdates([{ id: 'atk.example', version: '1.0.0', requiredPermissions: ['identity', 'display', 'write'] }])
    expect(older.ok).toBe(true)
    expect(older.updates).toHaveLength(1)
    expect(older.updates[0]?.fromVersion).toBe('1.0.0')
    expect(older.updates[0]?.toVersion).toBe('1.2.0')
    expect(older.updates[0]?.permissionChanged).toBe(false)

    const same = await client.checkAdapterUpdates([{ id: 'atk.example', version: '1.2.0', requiredPermissions: ['identity', 'display', 'write'] }])
    expect(same.ok).toBe(true)
    expect(same.updates).toHaveLength(0)

    const newer = await client.checkAdapterUpdates([{ id: 'atk.example', version: '2.0.0', requiredPermissions: ['identity', 'display', 'write'] }])
    expect(newer.updates).toHaveLength(0)

    const none = await client.checkAdapterUpdates([])
    expect(none.updates).toHaveLength(0)
    expect(client.getState().lastAdapterUpdates.length).toBeGreaterThan(0)
  })

  it('权限变化：新增/移除权限被识别（permissionChanged + added/removed）', async () => {
    const v2 = makeAdapterEntry('1.1.0', makeManifestText({ version: '1.1.0', requestedPermissions: ['identity', 'display'] }), {
      requiredPermissions: ['identity', 'display'],
    })
    const { client } = createClient({ index: { ok: true, body: makeIndex([v2]) } })
    const result = await client.checkAdapterUpdates([{ id: 'atk.example', version: '1.0.0', requiredPermissions: ['identity', 'display', 'write'] }])
    const update = result.updates[0]
    expect(update?.permissionChanged).toBe(true)
    expect(update?.removedPermissions).toEqual(['write'])
    expect(update?.addedPermissions).toEqual([])

    const added = makeAdapterEntry('1.2.0', makeManifestText({ version: '1.2.0' }), {
      requiredPermissions: ['identity', 'display', 'write', 'read'],
    })
    const addedClient = createClient({ index: { ok: true, body: makeIndex([added]) } })
    const addedResult = await addedClient.client.checkAdapterUpdates([{ id: 'atk.example', version: '1.1.0', requiredPermissions: ['identity', 'display', 'write'] }])
    expect(addedResult.updates[0]?.permissionChanged).toBe(true)
    expect(addedResult.updates[0]?.addedPermissions).toEqual(['read'])
  })

  it('离线：使用缓存索引比较（cached/offline=true）；无缓存时 ok=false 不抛', async () => {
    const v2 = makeAdapterEntry('1.1.0', makeManifestText({ version: '1.1.0' }))
    const dir = tempDir()
    const stateDir = join(dir, 'state')
    const cache = new ResourceCache({ baseDir: join(dir, 'cache') })
    const online = makeFetch({ index: { ok: true, body: makeIndex([v2]) } })
    await new ResourceClient({ fetchImpl: online.fetchImpl, cache, stateDir }).fetchIndex()
    const offline = makeFetch({ index: { ok: false, error: 'offline', offline: true } })
    const client = new ResourceClient({ fetchImpl: offline.fetchImpl, cache, stateDir })
    const result = await client.checkAdapterUpdates(installed)
    expect(result.ok).toBe(true)
    expect(result.offline).toBe(true)
    expect(result.cached).toBe(true)
    expect(result.updates[0]?.toVersion).toBe('1.1.0')
    expect(client.getState().lastIndexOffline).toBe(true)
    expect(client.getState().lastAdapterCheckAt).toBeTruthy()

    const noCache = createClient({ index: { ok: false, error: 'offline', offline: true } })
    const failed = await noCache.client.checkAdapterUpdates(installed)
    expect(failed.ok).toBe(false)
    expect(failed.offline).toBe(true)
    expect(failed.updates).toEqual([])
  })
})

describe('ResourceClient 下载/应用/回滚', () => {
  it('下载成功写入缓存；sha256 不符或大小不符时失败且保留旧版本；非法路径拒绝', async () => {
    const text = makeManifestText()
    const entry = makeAdapterEntry('1.0.0', text)
    const url = BASE + entry.path
    const { client, cache } = createClient({
      index: { ok: true, body: makeIndex([entry]) },
      files: { [url]: { ok: true, body: encode(text) } },
    })
    const downloaded = await client.downloadAdapter(entry)
    expect(downloaded.ok).toBe(true)
    expect(cache.currentVersion('atk.example')).toBe('1.0.0')
    expect(new TextDecoder().decode(cache.get('atk.example')?.bytes)).toBe(text)

    const badText = makeManifestText({ version: '1.1.0' })
    const badShaEntry = makeAdapterEntry('1.1.0', badText, { sha256: 'b'.repeat(64), path: 'adapters/atk.example/1.1.0.json' })
    const badSha = createClient({
      index: { ok: true, body: makeIndex([badShaEntry]) },
      files: { [BASE + badShaEntry.path]: { ok: true, body: encode(badText) } },
    })
    const r1 = await badSha.client.downloadAdapter(badShaEntry)
    expect(r1.ok).toBe(false)
    expect(r1.error).toContain('sha256')
    expect(badSha.cache.currentVersion('atk.example')).toBeNull()

    const sizeText = makeManifestText({ version: '1.2.0' })
    const sizeEntry = makeAdapterEntry('1.2.0', sizeText, { path: 'adapters/atk.example/1.2.0.json', size: 999 })
    const sizeFail = createClient({
      index: { ok: true, body: makeIndex([sizeEntry]) },
      files: { [BASE + sizeEntry.path]: { ok: true, body: encode(sizeText) } },
    })
    const r2 = await sizeFail.client.downloadAdapter(sizeEntry)
    expect(r2.ok).toBe(false)
    expect(r2.error).toContain('大小')

    const offline = await createClient({ index: { ok: false, offline: true } }).client.downloadAdapter({ ...entry, path: '../evil.json' })
    expect(offline.ok).toBe(false)
    expect(offline.error).toContain('白名单')
  })

  it('未授权 → unauthorized 且不下载不落缓存', async () => {
    const text = makeManifestText()
    const entry = makeAdapterEntry('1.0.0', text)
    const plan: FetchPlan = { files: { [BASE + entry.path]: { ok: true, body: encode(text) } } }
    const { client, cache, calls } = createClient(plan)
    const result = await client.applyAdapterUpdate(entry, false)
    expect(result.status).toBe('unauthorized')
    expect(calls).toEqual([])
    expect(cache.list()).toHaveLength(0)
  })

  it('首次应用（无基线）→ applied；再次同版本 → up-to-date；权限变化未确认 → requires-confirmation 且不下载', async () => {
    const text1 = makeManifestText()
    const entry1 = makeAdapterEntry('1.0.0', text1)
    const text2 = makeManifestText({ version: '1.1.0', requestedPermissions: ['identity', 'display', 'write', 'read'] })
    const entry2 = makeAdapterEntry('1.1.0', text2, { requiredPermissions: ['identity', 'display', 'write', 'read'] })
    const plan: FetchPlan = {
      files: {
        [BASE + entry1.path]: { ok: true, body: encode(text1) },
        [BASE + entry2.path]: { ok: true, body: encode(text2) },
      },
    }
    const { client, cache, calls } = createClient(plan)

    const first = await client.applyAdapterUpdate(entry1, true)
    expect(first.status).toBe('applied')
    expect(first.previousVersion).toBeUndefined()
    expect(cache.currentVersion('atk.example')).toBe('1.0.0')

    const again = await client.applyAdapterUpdate(entry1, true)
    expect(again.status).toBe('up-to-date')

    const beforeCalls = calls.length
    const changed = await client.applyAdapterUpdate(entry2, true, {
      installedPermissions: ['identity', 'display', 'write'],
    })
    expect(changed.status).toBe('requires-confirmation')
    expect(changed.permissionChanged).toBe(true)
    expect(changed.addedPermissions).toEqual(['read'])
    expect(calls.length).toBe(beforeCalls)
    expect(cache.currentVersion('atk.example')).toBe('1.0.0')

    const confirmed = await client.applyAdapterUpdate(entry2, true, {
      installedPermissions: ['identity', 'display', 'write'],
      confirmedPermissions: true,
    })
    expect(confirmed.status).toBe('applied')
    expect(confirmed.permissionChanged).toBe(true)
    expect(confirmed.rollbackAvailable).toBe(true)
    expect(confirmed.previousVersion).toBe('1.0.0')
    expect(cache.currentVersion('atk.example')).toBe('1.1.0')
    expect(cache.previousVersion('atk.example')).toBe('1.0.0')
  })

  it('权限无变化时自动更新（未显式传基线，由缓存旧 manifest 推导）；回滚恢复旧版本', async () => {
    const text1 = makeManifestText()
    const entry1 = makeAdapterEntry('1.0.0', text1)
    const text2 = makeManifestText({ version: '1.1.0' })
    const entry2 = makeAdapterEntry('1.1.0', text2)
    const plan: FetchPlan = {
      files: {
        [BASE + entry1.path]: { ok: true, body: encode(text1) },
        [BASE + entry2.path]: { ok: true, body: encode(text2) },
      },
    }
    const { client, cache } = createClient(plan)
    expect((await client.applyAdapterUpdate(entry1, true)).status).toBe('applied')
    const updated = await client.applyAdapterUpdate(entry2, true)
    expect(updated.status).toBe('applied')
    expect(updated.permissionChanged).toBeUndefined()
    expect(cache.currentVersion('atk.example')).toBe('1.1.0')

    const rolled = client.rollbackAdapter('atk.example')
    expect(rolled.ok).toBe(true)
    expect(rolled.version).toBe('1.0.0')
    expect(cache.currentVersion('atk.example')).toBe('1.0.0')
    expect(client.getState().lastRollbacks.length).toBe(1)
    expect(client.rollbackAdapter('missing').ok).toBe(false)
  })

  it('下载失败 → failed，旧版本仍在；离线失败带 offline', async () => {
    const text1 = makeManifestText()
    const entry1 = makeAdapterEntry('1.0.0', text1)
    const text2 = makeManifestText({ version: '1.1.0' })
    const entry2 = makeAdapterEntry('1.1.0', text2)
    const plan: FetchPlan = {
      files: {
        [BASE + entry1.path]: { ok: true, body: encode(text1) },
        [BASE + entry2.path]: { ok: false, error: '网络不可达', offline: true },
      },
    }
    const { client, cache } = createClient(plan)
    await client.applyAdapterUpdate(entry1, true)
    const failed = await client.applyAdapterUpdate(entry2, true)
    expect(failed.status).toBe('failed')
    expect(failed.offline).toBe(true)
    expect(cache.currentVersion('atk.example')).toBe('1.0.0')
  })
})
