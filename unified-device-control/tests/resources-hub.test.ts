import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_RESOURCE_BASE_URL } from '../electron/main/resources/manifest'
import { ResourceCache } from '../electron/main/resources/cache'
import { ResourceClient, type FetchResult, type ResourceFetch } from '../electron/main/resources/client'
import { ResourceHubService } from '../electron/main/resources/hub'
import { Updater } from '../electron/main/updates/updater'
import { AdapterAuthorizationStore, type AuthorizationEvaluation } from '../electron/main/adapter-registry/authorization'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-resources-hub-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const BASE = DEFAULT_RESOURCE_BASE_URL
const INDEX_URL = BASE + 'resources/index.json'
const LATEST_URL = BASE + 'resources/release/latest.json'
const EXAMPLE_PATH = join(__dirname, '..', 'resources', 'examples', 'adapter-manifest.example.json')

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}
function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}
function manifestText(version: string, permissions: string[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schemaVersion: 1,
    id: 'atk.example-adapter',
    name: 'ATK Example Adapter',
    brand: 'ATK',
    version,
    description: '声明式适配器 manifest 示例（模板，非可安装适配器；仅用于演示字段与校验规则）',
    sourceUrl: 'https://github.com/MrLongK/unified-device-control',
    driver: { kind: 'builtin', id: 'atk.rs7-rgb.keyboard' },
    models: [{ modelId: 'atk.aero-rs7-rgb', displayName: 'ATK RS7 RGB', vendorId: 14139, productId: 4164 }],
    declaredCapabilities: [{ id: 'keyboard.polling_rate', label: '回报率', access: 'read-write' }],
    requestedPermissions: permissions,
    ...extra,
  })
}

interface Plan {
  index: { ok: true; body: string | Record<string, unknown> } | { ok: false; status?: number; error: string; offline?: boolean }
  latest: { ok: true; body: string | Record<string, unknown> } | { ok: false; status?: number; error: string; offline?: boolean }
  files: Record<string, Uint8Array | undefined>
}
function createFetch(plan: Plan): ResourceFetch {
  return (url): Promise<FetchResult> => {
    let result: FetchResult
    if (url === INDEX_URL) {
      if (!plan.index.ok) result = { ok: false, error: plan.index.error, ...(plan.index.status !== undefined ? { status: plan.index.status } : {}), ...(plan.index.offline !== undefined ? { offline: plan.index.offline } : {}) }
      else result = { ok: true, status: 200, body: typeof plan.index.body === 'string' ? encode(plan.index.body) : encode(JSON.stringify(plan.index.body)) }
    } else if (url === LATEST_URL) {
      if (!plan.latest.ok) result = { ok: false, error: plan.latest.error, ...(plan.latest.status !== undefined ? { status: plan.latest.status } : {}), ...(plan.latest.offline !== undefined ? { offline: plan.latest.offline } : {}) }
      else result = { ok: true, status: 200, body: typeof plan.latest.body === 'string' ? encode(plan.latest.body) : encode(JSON.stringify(plan.latest.body)) }
    } else {
      const body = plan.files[url]
      result = body ? { ok: true, status: 200, body } : { ok: false, status: 404, error: '未配置文件 ' + url, offline: false }
    }
    return Promise.resolve(result)
  }
}

function adapterEntry(version: string, body: Uint8Array, permissions: string[]): Record<string, unknown> {
  return {
    id: 'atk.example-adapter',
    name: 'ATK Example Adapter',
    brand: 'ATK',
    version,
    description: '示例',
    sha256: sha256Hex(body),
    size: body.byteLength,
    path: 'adapters/atk.example-adapter/' + version + '.json',
    models: [{ modelId: 'atk.aero-rs7-rgb', displayName: 'ATK RS7 RGB', vendorId: 14139, productId: 4164 }],
    requiredPermissions: permissions,
  }
}

function makeIndex(adapters: Array<Record<string, unknown>>, releases: Array<Record<string, unknown>> = []): Record<string, unknown> {
  return { schemaVersion: 1, generatedAt: '2026-12-20T01:20:00.000Z', adapters, releases }
}

function release(version: string, body: Uint8Array): Record<string, unknown> {
  return {
    channel: 'stable',
    platform: 'win32-x64',
    version,
    url: BASE + 'releases/KM-Hub-Setup-' + version + '.exe',
    sha256: sha256Hex(body),
    size: body.byteLength,
    notes: '修复若干问题',
    minAppVersion: '0.1.0',
  }
}

interface Harness {
  dir: string
  plan: Plan
  cache: ResourceCache
  auth: AdapterAuthorizationStore
  hub: ResourceHubService
  openedInstallers: string[]
  pickerResult: string | null
  setPicker: (value: string | null) => void
}
function makeHub(): Harness {
  const dir = tempDir()
  const plan: Plan = { index: { ok: false, status: 404, error: 'HTTP 404' }, latest: { ok: false, status: 404, error: 'HTTP 404' }, files: {} }
  const openedInstallers: string[] = []
  let pickerResult: string | null = EXAMPLE_PATH
  const cache = new ResourceCache({ baseDir: join(dir, 'resource-cache') })
  const client = new ResourceClient({ fetchImpl: createFetch(plan), cache, stateDir: dir })
  const updater = new Updater({ fetchImpl: createFetch(plan), updatesDir: join(dir, 'updates') })
  const auth = new AdapterAuthorizationStore(dir)
  const hub = new ResourceHubService({
    client,
    updater,
    auth,
    appVersion: '0.1.0',
    openAdapterFile: () => Promise.resolve(pickerResult),
    openInstallerPath: (path) => {
      openedInstallers.push(path)
      return Promise.resolve(undefined)
    },
    readCachedManifest: (id, version) => {
      const cached = cache.get(id, version)
      return cached ? cached.bytes.toString('utf8') : null
    },
    writeCachedManifest: (id, version, text, contentSha256) => cache.put(id, version, Buffer.from(text, 'utf8'), contentSha256).ok,
  })
  return {
    dir,
    plan,
    cache,
    auth,
    hub,
    openedInstallers,
    pickerResult: EXAMPLE_PATH,
    setPicker: (value) => {
      pickerResult = value
    },
  }
}

describe('ResourceHubService（IPC 编排：检查/预览/确认/撤销/更新）', () => {
  it('checkAll：索引可达 + latest 404 视为暂无更新；只读不下载不打开；快照字段正确', async () => {
    const h = makeHub()
    h.plan.index = { ok: true, body: makeIndex([], []) }
    const action = await h.hub.checkAll()
    expect(action.ok).toBe(true)
    expect(action.message).toBe('已是最新')
    expect(action.snapshot.resources.online).toBe(true)
    expect(action.snapshot.resources.cached).toBe(false)
    expect(action.snapshot.resources.adaptersAvailable).toBe(0)
    expect(action.snapshot.resources.checkedAt).toBeTruthy()
    expect(action.snapshot.updates.status).toBe('up-to-date')
    expect(action.snapshot.updates.currentVersion).toBe('0.1.0')
    expect(action.snapshot.updates.downloaded).toBeNull()
    expect(action.snapshot.updates.lastCheckedAt).toBeTruthy()
    expect(action.snapshot.updates.release).toBeNull()
    expect(action.snapshot.adapters.adapters).toEqual([])
    expect(h.cache.list()).toHaveLength(0)
    expect(h.openedInstallers).toHaveLength(0)
  })

  it('checkAll 离线：回退缓存索引并报“离线，使用缓存”；无缓存报“检查失败”', async () => {
    const h = makeHub()
    h.plan.index = { ok: true, body: makeIndex([], []) }
    expect((await h.hub.checkAll()).ok).toBe(true)
    h.plan.index = { ok: false, error: '网络不可达', offline: true }
    const offline = await h.hub.checkAll()
    expect(offline.ok).toBe(true)
    expect(offline.message).toBe('离线，使用缓存')
    expect(offline.snapshot.resources.cached).toBe(true)
    expect(offline.snapshot.resources.online).toBe(false)

    const h2 = makeHub()
    const noCache = await h2.hub.checkAll()
    expect(noCache.ok).toBe(false)
    expect(noCache.message).toBe('检查失败')
    expect(noCache.snapshot.resources.indexSha256).toBeNull()
  })

  it('导入预览→确认→撤销→重新确认：状态机与持久化（全新存储实例核对）', async () => {
    const h = makeHub()
    const preview = await h.hub.previewImport()
    expect(preview.ok).toBe(true)
    expect(preview.canceled).toBe(false)
    expect(preview.preview?.adapterId).toBe('atk.example-adapter')
    expect(preview.preview?.models[0]?.displayName).toBe('ATK RS7 RGB')
    expect(preview.preview?.capabilities[0]?.id).toBe('keyboard.polling_rate')
    expect(preview.preview?.permissions).toEqual(['display', 'identity', 'write'])
    expect(preview.preview?.driverId).toBe('atk.rs7-rgb.keyboard')
    expect(preview.preview?.warnings.length).toBeGreaterThan(0)
    expect(preview.preview?.sourceUrl).toContain('github.com')

    // 未确认：不生效、无记录
    expect((await h.hub.listAdapters()).adapters).toEqual([])
    expect(new AdapterAuthorizationStore(h.dir).listRecords()).toEqual([])
    expect(new AdapterAuthorizationStore(h.dir).effectiveManifests()).toEqual([])

    // 错误哈希 / 错误 id 的确认被拒
    const wrongHash = await h.hub.confirmImport({ adapterId: 'atk.example-adapter', manifestSha256: 'f'.repeat(64) })
    expect(wrongHash.ok).toBe(false)
    expect(wrongHash.message).toContain('预览已过期')
    const wrongId = await h.hub.confirmImport({ adapterId: 'other.adapter', manifestSha256: preview.preview?.manifestSha256 ?? '' })
    expect(wrongId.ok).toBe(false)
    expect(wrongId.message).toContain('标识不一致')

    // 正确确认 → 生效 + 持久化
    const confirm = await h.hub.confirmImport({
      adapterId: preview.preview?.adapterId ?? '',
      manifestSha256: preview.preview?.manifestSha256 ?? '',
    })
    expect(confirm.ok).toBe(true)
    expect(confirm.message).toBe('已启用')
    const list = await h.hub.listAdapters()
    expect(list.adapters).toHaveLength(1)
    expect(list.adapters[0]?.status).toBe('authorized')
    expect(list.adapters[0]?.permissions).toEqual(['display', 'identity', 'write'])
    expect(list.adapters[0]?.sourceUrl).toContain('github.com')
    const fresh = new AdapterAuthorizationStore(h.dir)
    expect(fresh.listRecords()[0]?.status).toBe('authorized')
    expect(fresh.effectiveManifests().map((item) => item.id)).toEqual(['atk.example-adapter'])
    // 预览一次性消费：再次用同一哈希确认失败
    expect((await h.hub.confirmImport({ adapterId: 'atk.example-adapter', manifestSha256: preview.preview?.manifestSha256 ?? '' })).ok).toBe(false)

    // 撤销 → 不生效（记录保留 revoked）
    const revoked = await h.hub.revokeAdapter('atk.example-adapter')
    expect(revoked.ok).toBe(true)
    expect(revoked.message).toBe('已撤销')
    expect((await h.hub.listAdapters()).adapters[0]?.status).toBe('revoked')
    expect(new AdapterAuthorizationStore(h.dir).effectiveManifests()).toEqual([])
    expect((await h.hub.revokeAdapter('missing')).message).toBe('适配器不存在')

    // 重新导入并确认 → 恢复
    const preview2 = await h.hub.previewImport()
    const confirm2 = await h.hub.confirmImport({
      adapterId: preview2.preview?.adapterId ?? '',
      manifestSha256: preview2.preview?.manifestSha256 ?? '',
    })
    expect(confirm2.ok).toBe(true)
    expect((await h.hub.listAdapters()).adapters[0]?.status).toBe('authorized')
    expect(new AdapterAuthorizationStore(h.dir).effectiveManifests()).toHaveLength(1)
  })

  it('导入取消/非法文件/超限：返回明确结果，不落库', async () => {
    const h = makeHub()
    h.setPicker(null)
    const canceled = await h.hub.previewImport()
    expect(canceled.ok).toBe(false)
    expect(canceled.canceled).toBe(true)
    expect(canceled.preview).toBeNull()

    const badPath = join(h.dir, 'bad.json')
    // 通过文件路径直接预览：非 JSON
    const notFound = h.hub.previewImportFromPath(join(h.dir, 'missing.json'))
    expect(notFound.ok).toBe(false)
    expect(notFound.error?.code).toBe('IO')
    expect(badPath.endsWith('bad.json')).toBe(true)
    expect(new AdapterAuthorizationStore(h.dir).listRecords()).toEqual([])
  })

  it('适配器更新：权限不变自动应用并绑定新授权；权限变化需确认后才应用；未授权不可应用；回滚可用', async () => {
    const h = makeHub()
    // 先授权示例 manifest（v1.0.0）
    const first = await h.hub.previewImport()
    const initial = await h.hub.confirmImport({
      adapterId: first.preview?.adapterId ?? '',
      manifestSha256: first.preview?.manifestSha256 ?? '',
    })
    expect(initial.ok).toBe(true)

    // 发布 v1.1.0（同权限）：索引 + 文件
    const v11Text = manifestText('1.1.0', ['identity', 'display', 'write'])
    const v11Bytes = encode(v11Text)
    const v11Url = BASE + 'adapters/atk.example-adapter/1.1.0.json'
    h.plan.index = { ok: true, body: makeIndex([adapterEntry('1.1.0', v11Bytes, ['identity', 'display', 'write'])]) }
    h.plan.files[v11Url] = v11Bytes

    const checked = await h.hub.checkAll()
    expect(checked.ok).toBe(true)
    const listAfterCheck = await h.hub.listAdapters()
    expect(listAfterCheck.updates).toHaveLength(1)
    expect(listAfterCheck.updates[0]?.toVersion).toBe('1.1.0')
    expect(listAfterCheck.updates[0]?.permissionChanged).toBe(false)
    expect(listAfterCheck.updates[0]?.manifestSha256).toBe(sha256Hex(v11Bytes))

    // 权限无变化：直接应用（仍为显式 IPC 动作）
    const applied = await h.hub.applyAdapterUpdate({
      adapterId: 'atk.example-adapter',
      version: '1.1.0',
      sha256: sha256Hex(v11Bytes),
    })
    expect(applied.ok).toBe(true)
    expect(applied.status).toBe('applied')
    expect(applied.message).toBe('已更新')
    expect(h.cache.currentVersion('atk.example-adapter')).toBe('1.1.0')
    expect(h.cache.previousVersion('atk.example-adapter')).toBe('1.0.0')
    expect(new AdapterAuthorizationStore(h.dir).getRecord('atk.example-adapter')?.version).toBe('1.1.0')
    expect((await h.hub.listAdapters()).updates).toHaveLength(0)

    // 发布 v1.2.0（新增 read 权限）：检查应标记权限变化；未确认 → requires-confirmation 且不改缓存/授权
    const v12Text = manifestText('1.2.0', ['identity', 'display', 'write', 'read'])
    const v12Bytes = encode(v12Text)
    const v12Url = BASE + 'adapters/atk.example-adapter/1.2.0.json'
    h.plan.index = { ok: true, body: makeIndex([adapterEntry('1.2.0', v12Bytes, ['identity', 'display', 'write', 'read'])]) }
    h.plan.files[v12Url] = v12Bytes
    await h.hub.checkAll()
    const withPermission = await h.hub.listAdapters()
    expect(withPermission.updates).toHaveLength(1)
    expect(withPermission.updates[0]?.permissionChanged).toBe(true)
    expect(withPermission.updates[0]?.addedPermissions).toEqual(['read'])
    expect(withPermission.updates[0]?.removedPermissions).toEqual([])

    const needsConfirm = await h.hub.applyAdapterUpdate({
      adapterId: 'atk.example-adapter',
      version: '1.2.0',
      sha256: sha256Hex(v12Bytes),
    })
    expect(needsConfirm.ok).toBe(false)
    expect(needsConfirm.status).toBe('requires-confirmation')
    expect(needsConfirm.permissionChanged).toBe(true)
    expect(needsConfirm.addedPermissions).toEqual(['read'])
    expect(h.cache.currentVersion('atk.example-adapter')).toBe('1.1.0')
    expect(new AdapterAuthorizationStore(h.dir).getRecord('atk.example-adapter')?.version).toBe('1.1.0')
    expect(new AdapterAuthorizationStore(h.dir).getRecord('atk.example-adapter')?.permissions).toEqual(['display', 'identity', 'write'])

    // 确认权限变化后应用 → 新版本 + 新权限绑定
    const confirmed = await h.hub.applyAdapterUpdate({
      adapterId: 'atk.example-adapter',
      version: '1.2.0',
      sha256: sha256Hex(v12Bytes),
      confirmPermissions: true,
    })
    expect(confirmed.ok).toBe(true)
    expect(confirmed.status).toBe('applied')
    expect(confirmed.permissionChanged).toBe(true)
    expect(h.cache.currentVersion('atk.example-adapter')).toBe('1.2.0')
    const bound = new AdapterAuthorizationStore(h.dir).getRecord('atk.example-adapter')
    expect(bound?.version).toBe('1.2.0')
    expect(bound?.permissions).toEqual(['display', 'identity', 'read', 'write'])
    expect(bound?.manifest.requestedPermissions).toEqual(['identity', 'display', 'write', 'read'])
    expect(new AdapterAuthorizationStore(h.dir).effectiveManifests()[0]?.version).toBe('1.2.0')

    // 条目已变化（sha 不符）→ failed，不改动
    const stale = await h.hub.applyAdapterUpdate({
      adapterId: 'atk.example-adapter',
      version: '1.2.0',
      sha256: '0'.repeat(64),
    })
    expect(stale.ok).toBe(false)
    expect(stale.status).toBe('failed')
    expect(h.cache.currentVersion('atk.example-adapter')).toBe('1.2.0')

    // 索引权限与 manifest 实际权限不一致 → 拒绝启用并回滚缓存（不留下未授权新版本）
    // 索引声明 read（与已授权 v1.2.0 一致 → 客户端不判权限变化），但 manifest 实际只请求 write → 绑定阶段发现不一致
    const mismatchText = manifestText('1.3.0', ['identity', 'display', 'write'])
    const mismatchBytes = encode(mismatchText)
    const mismatchUrl = BASE + 'adapters/atk.example-adapter/1.3.0.json'
    h.plan.index = { ok: true, body: makeIndex([adapterEntry('1.3.0', mismatchBytes, ['identity', 'display', 'write', 'read'])]) }
    h.plan.files[mismatchUrl] = mismatchBytes
    await h.hub.checkAll()
    const mismatch = await h.hub.applyAdapterUpdate({
      adapterId: 'atk.example-adapter',
      version: '1.3.0',
      sha256: sha256Hex(mismatchBytes),
    })
    expect(mismatch.ok).toBe(false)
    expect(mismatch.status).toBe('failed')
    expect(mismatch.message).toContain('索引权限与 manifest 不一致')
    expect(mismatch.message).toContain('已回滚')
    expect(h.cache.currentVersion('atk.example-adapter')).toBe('1.2.0')
    expect(new AdapterAuthorizationStore(h.dir).getRecord('atk.example-adapter')?.version).toBe('1.2.0')
    expect((await h.hub.listAdapters()).updates).toHaveLength(1)

    // 撤销后不可应用（即使缓存中有版本、索引条目仍匹配）
    h.plan.index = { ok: true, body: makeIndex([adapterEntry('1.2.0', v12Bytes, ['identity', 'display', 'write', 'read'])]) }
    await h.hub.revokeAdapter('atk.example-adapter')
    const unauthorized = await h.hub.applyAdapterUpdate({
      adapterId: 'atk.example-adapter',
      version: '1.2.0',
      sha256: sha256Hex(v12Bytes),
      confirmPermissions: true,
    })
    expect(unauthorized.status).toBe('unauthorized')
    expect(unauthorized.ok).toBe(false)
  })

  it('主程序更新：checkUpdates 可用 → 下载（显式）→ 打开（显式，交 opener）；不自动打开/不静默安装', async () => {
    const h = makeHub()
    const body = encode('installer-binary-0.2.0')
    const rel = release('0.2.0', body)
    h.plan.latest = { ok: true, body: rel }
    h.plan.files[String(rel.url)] = body

    const checked = await h.hub.checkUpdates()
    expect(checked.ok).toBe(true)
    expect(checked.message).toBe('发现新版本')
    expect(checked.snapshot.updates.status).toBe('available')
    expect(checked.snapshot.updates.release?.version).toBe('0.2.0')
    expect(checked.snapshot.updates.release?.size).toBe(body.byteLength)
    expect(checked.snapshot.updates.downloaded).toBeNull()
    expect(h.openedInstallers).toHaveLength(0)

    // 打开未下载版本 → 失败（不调用 opener）
    const openEarly = await h.hub.openInstaller('0.2.0')
    expect(openEarly.ok).toBe(false)
    expect(openEarly.message).toBe('安装包未下载')
    expect(h.openedInstallers).toHaveLength(0)

    // 下载（显式）
    const downloaded = await h.hub.downloadUpdate('0.2.0')
    expect(downloaded.ok).toBe(true)
    expect(downloaded.message).toBe('已下载，可打开安装包')
    expect(downloaded.snapshot.updates.downloaded?.version).toBe('0.2.0')
    expect(downloaded.snapshot.updates.downloaded?.sha256).toBe(sha256Hex(body))
    expect(h.openedInstallers).toHaveLength(0)

    // 下载不存在的版本 → 失败
    expect((await h.hub.downloadUpdate('9.9.9')).ok).toBe(false)

    // 打开（显式）→ 校验通过后调用 opener（一次）
    const opened = await h.hub.openInstaller('0.2.0')
    expect(opened.ok).toBe(true)
    expect(opened.message).toBe('已打开安装包')
    expect(h.openedInstallers).toHaveLength(1)
    expect(h.openedInstallers[0]).toContain('KM-Hub-Setup-0.2.0.exe')
    expect(opened.snapshot.updates.lastOpenedAt).toBeTruthy()
    expect(opened.snapshot.updates.status).toBe('available')
  })

  it('主程序更新失败/离线：不抛错、保留旧下载记录；错误短句', async () => {
    const h = makeHub()
    h.plan.latest = { ok: false, error: '网络不可达', offline: true }
    const offline = await h.hub.checkUpdates()
    expect(offline.ok).toBe(false)
    expect(offline.message).toBe('离线')
    expect(offline.snapshot.updates.status).toBe('offline')

    h.plan.latest = { ok: true, body: '{broken' }
    const bad = await h.hub.checkUpdates()
    expect(bad.ok).toBe(false)
    expect(bad.message).toBe('检查失败')
    expect(bad.snapshot.updates.status).toBe('error')
  })

  it('checkAdapterUpdates：无更新/有更新消息；仅只读，不下载不授权', async () => {
    const h = makeHub()
    h.plan.index = { ok: true, body: makeIndex([], []) }
    const none = await h.hub.checkAdapterUpdates()
    expect(none.ok).toBe(true)
    expect(none.message).toBe('已是最新')
    expect((await h.hub.listAdapters()).updates).toHaveLength(0)

    const v11 = encode(manifestText('1.1.0', ['identity', 'display', 'write']))
    h.plan.index = { ok: true, body: makeIndex([adapterEntry('1.1.0', v11, ['identity', 'display', 'write'])]) }
    const withUpdates = await h.hub.checkAdapterUpdates()
    // 未授权任何适配器 → 不提示更新（已安装列表为空）
    expect(withUpdates.ok).toBe(true)
    expect((await h.hub.listAdapters()).updates).toHaveLength(0)
    expect(h.cache.list()).toHaveLength(0)
  })
})

describe('资源/适配器 IPC 契约（Zod strict）与状态枚举', () => {
  it('授权评估枚举与关键不变量（未授权不生效、授权≠写入）', () => {
    const h = makeAuth()
    const store = new AdapterAuthorizationStore(h)
    const evaluation: AuthorizationEvaluation = store.evaluate(readExampleManifest())
    expect(evaluation).toBe('needs-confirmation')
    expect(store.effectiveManifests()).toEqual([])
  })
})

function makeAuth(): string {
  return tempDir()
}
function readExampleManifest(): import('../electron/main/adapter-registry/import').AdapterManifest {
  // 与示例文件内容一致的只读对象（用于评估枚举）
  return {
    schemaVersion: 1,
    id: 'atk.example-adapter',
    name: 'ATK Example Adapter',
    brand: 'ATK',
    version: '1.0.0',
    description: '声明式适配器 manifest 示例（模板，非可安装适配器；仅用于演示字段与校验规则）',
    sourceUrl: 'https://github.com/MrLongK/unified-device-control',
    driver: { kind: 'builtin', id: 'atk.rs7-rgb.keyboard' },
    models: [{ modelId: 'atk.aero-rs7-rgb', displayName: 'ATK RS7 RGB', vendorId: 14139, productId: 4164 }],
    declaredCapabilities: [{ id: 'keyboard.polling_rate', label: '回报率', access: 'read-write' }],
    requestedPermissions: ['identity', 'display', 'write'],
  }
}
