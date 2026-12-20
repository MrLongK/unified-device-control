import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  canonicalizeCatalogReleaseManifest,
  CatalogReleaseService,
  createReleaseBundle,
  signCatalogReleaseManifest,
  verifyCatalogReleaseSignature,
  type CatalogReleaseAuditEntry,
  type ReleaseFetch,
  type ReleaseFetchResult,
  type TrustedKey,
} from '../electron/main/adapter-platform/catalog-release'
import {
  catalogBundleSchema,
  catalogReleaseManifestSchema,
  type CatalogBundle,
  type CatalogReleaseManifest,
} from '../electron/shared/adapter-platform'

/* ---------------- 夹具：真实目录数据、Ed25519 密钥、假 fetch、临时 stateDir ---------------- */

const CATALOG_PATH = join(__dirname, '..', 'resources', 'adapter-catalog', 'catalog.json')
const baseCatalog = JSON.parse(readFileSync(CATALOG_PATH, 'utf8')) as CatalogBundle

const keyPair = generateKeyPairSync('ed25519')
const privateKeyPem = keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const publicKeyPem = keyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
const otherKeyPair = generateKeyPairSync('ed25519')
const otherPublicKeyPem = otherKeyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
const KEY_ID = 'release-key-2026'
const trustedKeys: TrustedKey[] = [{ keyId: KEY_ID, publicKeyPem }]

const RELEASE_URL = 'https://updates.example.test/catalog/latest.json'
const BUNDLE_URL = 'https://updates.example.test/catalog/catalog.bundle.json'
const APP_VERSION = '1.0.0'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-release-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function sha256Text(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')
}

function nextCatalog(version: string): CatalogBundle {
  const clone = structuredClone(baseCatalog)
  clone.catalogVersion = version
  clone.generatedAt = '2026-12-21T00:00:00Z'
  const firstBrand = clone.brands[0]
  if (firstBrand) firstBrand.note = '下一版目录数据 ' + version
  return clone
}

interface ManifestOverrides {
  manifestVersion?: string
  minAppVersion?: string
  notes?: string
  publishedAt?: string
}

function fieldsFor(catalog: CatalogBundle, overrides: ManifestOverrides = {}): Omit<CatalogReleaseManifest, 'signature'> {
  const bundle = createReleaseBundle(catalog)
  return {
    schemaVersion: 1,
    catalogVersion: overrides.manifestVersion ?? catalog.catalogVersion,
    publishedAt: overrides.publishedAt ?? '2026-12-21T00:00:00Z',
    notes: overrides.notes ?? '目录版本 ' + catalog.catalogVersion + ' 更新说明',
    minAppVersion: overrides.minAppVersion ?? '1.0.0',
    bundle: { sha256: bundle.sha256, size: bundle.size },
  }
}

function signedRelease(
  catalog: CatalogBundle,
  options: ManifestOverrides & { keyId?: string; privateKeyPem?: string } = {},
): { manifest: CatalogReleaseManifest; bundleText: string } {
  const bundle = createReleaseBundle(catalog)
  const manifest = signCatalogReleaseManifest(
    fieldsFor(catalog, options),
    options.privateKeyPem ?? privateKeyPem,
    options.keyId ?? KEY_ID,
  )
  return { manifest, bundleText: bundle.text }
}

type RouteValue = ReleaseFetchResult | Error

function routesFor(manifest: CatalogReleaseManifest, bundleText: string): Record<string, RouteValue> {
  return {
    [RELEASE_URL]: { ok: true, status: 200, body: JSON.stringify(manifest) },
    [BUNDLE_URL]: { ok: true, status: 200, body: bundleText },
  }
}

function makeFetch(routes: Record<string, RouteValue>): { fetchImpl: ReleaseFetch; calls: string[] } {
  const calls: string[] = []
  const fetchImpl: ReleaseFetch = (url) => {
    calls.push(url)
    const route = routes[url]
    if (route instanceof Error) return Promise.reject(route)
    if (!route) return Promise.resolve({ ok: false, status: 404, error: 'not found' })
    return Promise.resolve(route)
  }
  return { fetchImpl, calls }
}

interface ServiceOptions {
  stateDir?: string
  routes?: Record<string, RouteValue>
  releaseUrl?: string
  appVersion?: string
  trustedKeys?: readonly TrustedKey[]
  auditLogPath?: string
}

function createService(options: ServiceOptions = {}): {
  service: CatalogReleaseService
  dir: string
  calls: string[]
  auditPath: string
} {
  const dir = options.stateDir ?? tempDir()
  let tick = Date.parse('2026-12-21T08:00:00.000Z')
  const clock = (): string => new Date((tick += 1000)).toISOString()
  const { fetchImpl, calls } = makeFetch(options.routes ?? {})
  const service = new CatalogReleaseService({
    stateDir: dir,
    bundledCatalog: structuredClone(baseCatalog),
    fetchImpl,
    releaseUrl: options.releaseUrl ?? RELEASE_URL,
    appVersion: options.appVersion ?? APP_VERSION,
    trustedKeys: options.trustedKeys ?? trustedKeys,
    now: clock,
    ...(options.auditLogPath !== undefined ? { auditLogPath: options.auditLogPath } : {}),
  })
  return { service, dir, calls, auditPath: service.auditLogPath() }
}

function readAudit(auditPath: string): CatalogReleaseAuditEntry[] {
  if (!existsSync(auditPath)) return []
  return readFileSync(auditPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as CatalogReleaseAuditEntry)
}

/* ---------------- 测试 ---------------- */

describe('目录发布清单：规范化、签名与目录包', () => {
  it('canonicalize：对象键递归排序、数组保序、无多余空白；字段插入顺序不影响规范 JSON 与签名', () => {
    const fields: Omit<CatalogReleaseManifest, 'signature'> = {
      schemaVersion: 1,
      catalogVersion: '1.1.0',
      publishedAt: '2026-12-21T00:00:00Z',
      notes: '说明',
      minAppVersion: '1.0.0',
      bundle: { sha256: 'a'.repeat(64), size: 1234 },
    }
    const expected =
      '{"bundle":{"sha256":"' +
      'a'.repeat(64) +
      '","size":1234},"catalogVersion":"1.1.0","minAppVersion":"1.0.0","notes":"说明","publishedAt":"2026-12-21T00:00:00Z","schemaVersion":1}'
    const canonical = canonicalizeCatalogReleaseManifest(fields)
    expect(canonical).toBe(expected)
    expect(canonical).not.toContain(': ')
    expect(canonical).not.toContain(', ')

    // 插入顺序不同 → 规范 JSON 相同；Ed25519 确定性签名也相同
    const reordered: Omit<CatalogReleaseManifest, 'signature'> = {
      bundle: { size: 1234, sha256: 'a'.repeat(64) },
      minAppVersion: '1.0.0',
      notes: '说明',
      publishedAt: '2026-12-21T00:00:00Z',
      catalogVersion: '1.1.0',
      schemaVersion: 1,
    }
    expect(canonicalizeCatalogReleaseManifest(reordered)).toBe(expected)
    const signedA = signCatalogReleaseManifest(fields, privateKeyPem, KEY_ID)
    const signedB = signCatalogReleaseManifest(reordered, privateKeyPem, KEY_ID)
    expect(signedB.signature.value).toBe(signedA.signature.value)

    // 数组保序、数组内对象键仍递归排序（用运行时额外字段验证递归行为）
    const withArray = canonicalizeCatalogReleaseManifest({ ...fields, extra: [{ z: 1, a: 2 }, { b: 3 }] } as unknown as Omit<
      CatalogReleaseManifest,
      'signature'
    >)
    expect(withArray).toContain('"extra":[{"a":2,"z":1},{"b":3}]')
    expect(withArray.indexOf('"catalogVersion"')).toBeLessThan(withArray.indexOf('"extra"'))
  })

  it('sign/verify 往返；篡改字段、未知 keyId、错误公钥、坏签名与坏公钥均返回 false', () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const manifest = release.manifest
    expect(manifest.signature.algorithm).toBe('ed25519')
    expect(manifest.signature.keyId).toBe(KEY_ID)
    // 共享契约（electron/shared/adapter-platform.ts）可直接接受签名后的清单
    expect(catalogReleaseManifestSchema.safeParse(manifest).success).toBe(true)
    expect(verifyCatalogReleaseSignature(manifest, trustedKeys)).toBe(true)

    // 多把公钥中恰有一把 keyId 匹配即可
    expect(
      verifyCatalogReleaseSignature(manifest, [
        { keyId: 'other-key', publicKeyPem: otherPublicKeyPem },
        ...trustedKeys,
      ]),
    ).toBe(true)
    // 未知 keyId / 同 keyId 但错误公钥 / 坏 PEM
    expect(verifyCatalogReleaseSignature(manifest, [{ keyId: 'other-key', publicKeyPem: otherPublicKeyPem }])).toBe(false)
    expect(verifyCatalogReleaseSignature(manifest, [{ keyId: KEY_ID, publicKeyPem: otherPublicKeyPem }])).toBe(false)
    expect(verifyCatalogReleaseSignature(manifest, [{ keyId: KEY_ID, publicKeyPem: 'not-a-pem' }])).toBe(false)
    // 篡改已签名字段
    expect(verifyCatalogReleaseSignature({ ...manifest, notes: manifest.notes + '（篡改）' }, trustedKeys)).toBe(false)
    expect(
      verifyCatalogReleaseSignature({ ...manifest, bundle: { ...manifest.bundle, size: manifest.bundle.size + 1 } }, trustedKeys),
    ).toBe(false)
    expect(
      verifyCatalogReleaseSignature({ ...manifest, signature: { ...manifest.signature, keyId: 'other-key' } }, trustedKeys),
    ).toBe(false)
    // 坏 base64 / 长度不对的签名
    expect(
      verifyCatalogReleaseSignature(
        { ...manifest, signature: { ...manifest.signature, value: '!!!not-base64!!!' } },
        trustedKeys,
      ),
    ).toBe(false)
    expect(
      verifyCatalogReleaseSignature({ ...manifest, signature: { ...manifest.signature, value: 'AAAA' } }, trustedKeys),
    ).toBe(false)
  })

  it('createReleaseBundle：text 为紧凑 JSON，sha256/size 按原始 UTF-8 字节计算', () => {
    const catalog = nextCatalog('1.1.0')
    const bundle = createReleaseBundle(catalog)
    expect(bundle.text).toBe(JSON.stringify(catalog))
    expect(bundle.sha256).toBe(sha256Text(bundle.text))
    expect(bundle.size).toBe(Buffer.byteLength(bundle.text, 'utf8'))
    expect((JSON.parse(bundle.text) as { catalogVersion?: unknown }).catalogVersion).toBe('1.1.0')
  })

  it('signCatalogReleaseManifest：清单含未知字段（executable）时被 strict schema 拒绝', () => {
    const fields = fieldsFor(nextCatalog('1.1.0'))
    const withExecutable = { ...fields, executable: { command: 'node', args: ['remote.js'] } } as unknown as Omit<
      CatalogReleaseManifest,
      'signature'
    >
    expect(catalogReleaseManifestSchema.safeParse(withExecutable).success).toBe(false)
    expect(() => signCatalogReleaseManifest(withExecutable, privateKeyPem, KEY_ID)).toThrow(/清单校验失败/)
  })
})

describe('status 与 check', () => {
  it('未配置更新源：status/check/apply 均为 not-configured，不发网络请求', async () => {
    const { service, calls, auditPath } = createService({ releaseUrl: '' })
    const initial = await service.status()
    expect(initial).toMatchObject({
      state: 'not-configured',
      currentVersion: '1.0.0',
      availableVersion: null,
      message: '未配置目录更新源',
      signature: 'not-checked',
    })
    expect(service.auditLogPath()).toBe(auditPath)
    expect(calls).toEqual([])
    expect(existsSync(auditPath)).toBe(false)

    const checked = await service.check()
    expect(checked).toMatchObject({
      state: 'not-configured',
      currentVersion: '1.0.0',
      message: '未配置目录更新源',
      signature: 'not-checked',
    })
    expect(calls).toEqual([])
    expect(readAudit(auditPath)).toEqual([
      expect.objectContaining({ action: 'check', ok: false, state: 'not-configured', message: '未配置目录更新源' }),
    ])

    const applied = await service.apply()
    expect(applied.state).toBe('not-configured')
    expect(calls).toEqual([])
    expect(service.currentState()).toEqual({})
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')
    const entries = readAudit(auditPath)
    expect(entries.map((entry) => entry.action)).toEqual(['check', 'apply'])
    expect(entries.at(-1)).toMatchObject({ action: 'apply', ok: false, state: 'not-configured' })
  })

  it('status：已配置更新源但未检查 → up-to-date（不发网络、不写 state/审计）', async () => {
    const { service, dir, calls, auditPath } = createService()
    const status = await service.status()
    expect(status).toMatchObject({
      state: 'up-to-date',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'not-checked',
      auditLogPath: auditPath,
    })
    expect(status.message).toContain('1.0.0')
    expect(calls).toEqual([])
    expect(existsSync(join(dir, 'state.json'))).toBe(false)
    expect(existsSync(auditPath)).toBe(false)
  })

  it('check：正常清单 → available（签名/哈希/大小/版本通过），不写 current/bundles，审计 check ok=true', async () => {
    const release = signedRelease(nextCatalog('1.1.0'), { notes: '新增品牌资料' })
    const { service, dir, calls, auditPath } = createService({ routes: routesFor(release.manifest, release.bundleText) })
    const status = await service.check()
    expect(status).toMatchObject({
      state: 'available',
      currentVersion: '1.0.0',
      availableVersion: '1.1.0',
      notes: '新增品牌资料',
      signature: 'valid',
      auditLogPath: auditPath,
    })
    expect(status.message).toContain('发现新目录版本 1.1.0')
    expect(calls).toEqual([RELEASE_URL, BUNDLE_URL])
    expect(service.currentState()).toEqual({})
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')
    expect(existsSync(join(dir, 'bundles'))).toBe(false)
    expect(readAudit(auditPath)).toEqual([
      expect.objectContaining({
        action: 'check',
        ok: true,
        state: 'available',
        version: '1.1.0',
        sha256: release.manifest.bundle.sha256,
        signature: 'valid',
      }),
    ])

    // status 不联网，返回 lastCheck 记录
    const after = await service.status()
    expect(after).toMatchObject({
      state: 'available',
      currentVersion: '1.0.0',
      availableVersion: '1.1.0',
      notes: '新增品牌资料',
      signature: 'valid',
    })
    expect(after.checkedAt).toBe(status.checkedAt)
    expect(calls).toEqual([RELEASE_URL, BUNDLE_URL])
  })

  it('check：远端与当前同版本 → up-to-date（审计 check ok=true）', async () => {
    const release = signedRelease(nextCatalog('1.0.0'))
    const { service, dir, auditPath } = createService({ routes: routesFor(release.manifest, release.bundleText) })
    const status = await service.check()
    expect(status).toMatchObject({
      state: 'up-to-date',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'valid',
    })
    expect(status.message).toContain('已是最新')
    expect(service.currentState()).toEqual({})
    expect(existsSync(join(dir, 'bundles'))).toBe(false)
    expect(readAudit(auditPath)).toEqual([
      expect.objectContaining({ action: 'check', ok: true, state: 'up-to-date', version: '1.0.0', signature: 'valid' }),
    ])
  })

  it('check/apply：远端版本更旧 → up-to-date，apply 不降级、不写 bundles', async () => {
    const release = signedRelease(nextCatalog('0.9.0'))
    const { service, dir, auditPath } = createService({ routes: routesFor(release.manifest, release.bundleText) })
    const status = await service.check()
    expect(status).toMatchObject({
      state: 'up-to-date',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'valid',
    })
    expect(status.message).toContain('不高于当前版本')
    const applied = await service.apply()
    expect(applied).toMatchObject({
      state: 'up-to-date',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'valid',
    })
    expect(service.currentState()).toEqual({})
    expect(existsSync(join(dir, 'bundles'))).toBe(false)
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')
    const entries = readAudit(auditPath)
    expect(entries.map((entry) => entry.action)).toEqual(['check', 'apply'])
    expect(entries[0]).toMatchObject({ action: 'check', ok: true, state: 'up-to-date', version: '0.9.0' })
    expect(entries[1]).toMatchObject({ action: 'apply', ok: false, state: 'up-to-date', version: '0.9.0' })
    expect(await service.status()).toMatchObject({ state: 'up-to-date', currentVersion: '1.0.0' })
  })

  it('check/apply：minAppVersion 高于当前应用版本 → incompatible（签名有效，不抓目录包）', async () => {
    const release = signedRelease(nextCatalog('1.1.0'), { minAppVersion: '1.2.0' })
    const { service, dir, calls, auditPath } = createService({
      routes: routesFor(release.manifest, release.bundleText),
      appVersion: '1.0.0',
    })
    const status = await service.check()
    expect(status).toMatchObject({
      state: 'incompatible',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'valid',
    })
    expect(status.message).toContain('1.2.0')
    expect(calls).toEqual([RELEASE_URL])
    const applied = await service.apply()
    expect(applied).toMatchObject({ state: 'incompatible', signature: 'valid' })
    expect(calls).toEqual([RELEASE_URL, RELEASE_URL])
    expect(service.currentState()).toEqual({})
    expect(existsSync(join(dir, 'bundles'))).toBe(false)
    const entries = readAudit(auditPath)
    expect(entries).toEqual([
      expect.objectContaining({
        action: 'check',
        ok: false,
        state: 'incompatible',
        version: '1.1.0',
        signature: 'valid',
      }),
      expect.objectContaining({
        action: 'apply',
        ok: false,
        state: 'incompatible',
        version: '1.1.0',
        signature: 'valid',
      }),
    ])
  })

  it('fetch 失败（抛错/非 2xx/空响应）→ offline 不抛错；apply 不改 state', async () => {
    // 抛错
    const throwing = createService({ routes: { [RELEASE_URL]: new Error('ECONNRESET') } })
    const s1 = await throwing.service.check()
    expect(s1).toMatchObject({ state: 'offline', currentVersion: '1.0.0', signature: 'not-checked' })
    expect(s1.message).toContain('ECONNRESET')
    expect(readAudit(throwing.auditPath)).toEqual([expect.objectContaining({ action: 'check', ok: false, state: 'offline' })])
    const a1 = await throwing.service.apply()
    expect(a1.state).toBe('offline')
    expect(throwing.service.currentState()).toEqual({})
    expect(readAudit(throwing.auditPath).at(-1)).toMatchObject({ action: 'apply', ok: false, state: 'offline' })

    // 503
    const unavailable = createService({
      routes: { [RELEASE_URL]: { ok: false, status: 503, error: 'service unavailable' } },
    })
    const s2 = await unavailable.service.check()
    expect(s2.state).toBe('offline')
    expect(s2.message).toContain('503')

    // 404（route 未命中）
    const notFound = createService({ routes: {} })
    const s3 = await notFound.service.check()
    expect(s3.state).toBe('offline')
    expect(s3.message).toContain('404')

    // 200 但无 body
    const emptyBody = createService({ routes: { [RELEASE_URL]: { ok: true, status: 200 } } })
    const s4 = await emptyBody.service.check()
    expect(s4.state).toBe('offline')
    expect(s4.message).toContain('响应为空')
    expect(existsSync(join(emptyBody.dir, 'bundles'))).toBe(false)
  })

  it('清单 JSON 非法 / 含未知字段 executable / 缺少签名 → error（schema 拒绝），不抓目录包', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))

    const invalidJson = createService({ routes: { [RELEASE_URL]: { ok: true, status: 200, body: '{bad json' } } })
    const s1 = await invalidJson.service.check()
    expect(s1).toMatchObject({ state: 'error', currentVersion: '1.0.0', signature: 'not-checked' })
    expect(s1.message).toContain('JSON')
    expect(readAudit(invalidJson.auditPath)[0]).toMatchObject({ action: 'check', ok: false, state: 'error' })

    const withExecutable = { ...release.manifest, executable: { command: 'node', args: ['remote.js'] } }
    const executable = createService({
      routes: {
        [RELEASE_URL]: { ok: true, status: 200, body: JSON.stringify(withExecutable) },
        [BUNDLE_URL]: { ok: true, status: 200, body: release.bundleText },
      },
    })
    const s2 = await executable.service.check()
    expect(s2.state).toBe('error')
    expect(s2.signature).toBe('not-checked')
    expect(s2.message).toContain('executable')
    expect(executable.calls).toEqual([RELEASE_URL])
    expect(existsSync(join(executable.dir, 'bundles'))).toBe(false)
    expect(readAudit(executable.auditPath)[0]).toMatchObject({ action: 'check', ok: false, state: 'error' })

    const unsigned = {
      schemaVersion: release.manifest.schemaVersion,
      catalogVersion: release.manifest.catalogVersion,
      publishedAt: release.manifest.publishedAt,
      notes: release.manifest.notes,
      minAppVersion: release.manifest.minAppVersion,
      bundle: release.manifest.bundle,
    }
    const missing = createService({ routes: { [RELEASE_URL]: { ok: true, status: 200, body: JSON.stringify(unsigned) } } })
    const s3 = await missing.service.check()
    expect(s3.state).toBe('error')
    expect(s3.signature).toBe('missing')
    expect(s3.message).toContain('signature')
    expect(missing.calls).toEqual([RELEASE_URL])
    expect(missing.service.currentState()).toEqual({})
  })

  it('篡改清单（签名不再匹配）→ invalid-signature；apply 不写 state/bundle；loadActiveCatalog 保持内置版', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const tampered = { ...release.manifest, notes: release.manifest.notes + '（被篡改）' }
    const { service, dir, calls, auditPath } = createService({ routes: routesFor(tampered, release.bundleText) })
    const status = await service.check()
    expect(status).toMatchObject({
      state: 'invalid-signature',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'invalid',
    })
    expect(calls).toEqual([RELEASE_URL])
    expect(readAudit(auditPath)).toEqual([
      expect.objectContaining({
        action: 'verify-failed',
        ok: false,
        state: 'invalid-signature',
        signature: 'invalid',
      }),
    ])

    const stateBefore = readFileSync(join(dir, 'state.json'), 'utf8')
    const applied = await service.apply()
    expect(applied).toMatchObject({ state: 'invalid-signature', signature: 'invalid' })
    expect(calls).toEqual([RELEASE_URL, RELEASE_URL])
    // apply 不改 state（含 lastCheck 在内的 state.json 与 apply 前逐字节一致）
    expect(readFileSync(join(dir, 'state.json'), 'utf8')).toBe(stateBefore)
    expect(service.currentState()).toEqual({})
    expect(existsSync(join(dir, 'bundles'))).toBe(false)
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')
    expect(readAudit(auditPath).map((entry) => entry.action)).toEqual(['verify-failed', 'verify-failed'])
  })

  it('未知签名 keyId 或公钥不匹配 → invalid-signature（verify-failed 审计）', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))

    const unknown = createService({
      routes: routesFor(release.manifest, release.bundleText),
      trustedKeys: [{ keyId: 'another-key', publicKeyPem: otherPublicKeyPem }],
    })
    const s1 = await unknown.service.check()
    expect(s1).toMatchObject({ state: 'invalid-signature', signature: 'invalid' })
    expect(s1.message).toContain('release-key-2026')
    expect(readAudit(unknown.auditPath)[0]).toMatchObject({
      action: 'verify-failed',
      ok: false,
      state: 'invalid-signature',
      signature: 'invalid',
    })

    const wrongKey = createService({
      routes: routesFor(release.manifest, release.bundleText),
      trustedKeys: [{ keyId: KEY_ID, publicKeyPem: otherPublicKeyPem }],
    })
    const s2 = await wrongKey.service.check()
    expect(s2).toMatchObject({ state: 'invalid-signature', signature: 'invalid' })
    expect(s2.message).toContain('签名校验失败')
    expect(readAudit(wrongKey.auditPath)[0]).toMatchObject({ action: 'verify-failed', ok: false })

    const noKeys = createService({ routes: routesFor(release.manifest, release.bundleText), trustedKeys: [] })
    const s3 = await noKeys.service.check()
    expect(s3.state).toBe('invalid-signature')
    expect(s3.message).toContain('未找到受信任的签名公钥')
  })

  it('目录包内容被篡改（sha256 不匹配）→ invalid-bundle；apply 不改 state；审计 bundle-rejected', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const tamperedBundle = release.bundleText.slice(0, -1) + ' '
    expect(tamperedBundle).not.toBe(release.bundleText)
    expect(Buffer.byteLength(tamperedBundle, 'utf8')).toBe(release.manifest.bundle.size)
    const { service, dir, auditPath } = createService({ routes: routesFor(release.manifest, tamperedBundle) })
    const status = await service.check()
    expect(status).toMatchObject({
      state: 'invalid-bundle',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'valid',
    })
    expect(status.message).toContain('sha256 不匹配')
    expect(readAudit(auditPath)).toEqual([
      expect.objectContaining({
        action: 'bundle-rejected',
        ok: false,
        state: 'invalid-bundle',
        version: '1.1.0',
        sha256: release.manifest.bundle.sha256,
        signature: 'valid',
      }),
    ])

    const stateBefore = readFileSync(join(dir, 'state.json'), 'utf8')
    const applied = await service.apply()
    expect(applied).toMatchObject({ state: 'invalid-bundle', signature: 'valid' })
    expect(readFileSync(join(dir, 'state.json'), 'utf8')).toBe(stateBefore)
    expect(service.currentState()).toEqual({})
    expect(existsSync(join(dir, 'bundles'))).toBe(false)
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')
    expect(readAudit(auditPath).map((entry) => entry.action)).toEqual(['bundle-rejected', 'bundle-rejected'])
  })

  it('目录包大小不匹配 / 非 JSON / catalogVersion 与清单不一致（哈希自洽）→ invalid-bundle', async () => {
    // 大小不匹配（追加空格）
    const release = signedRelease(nextCatalog('1.1.0'))
    const sizeMismatch = createService({ routes: routesFor(release.manifest, release.bundleText + ' ') })
    const s1 = await sizeMismatch.service.check()
    expect(s1).toMatchObject({ state: 'invalid-bundle', signature: 'valid' })
    expect(s1.message).toContain('大小不匹配')
    expect(readAudit(sizeMismatch.auditPath)[0]).toMatchObject({
      action: 'bundle-rejected',
      ok: false,
      state: 'invalid-bundle',
    })

    // 哈希/大小自洽但不是合法 JSON
    const notJsonText = 'not-json'
    const notJsonManifest = signCatalogReleaseManifest(
      {
        ...fieldsFor(nextCatalog('1.1.0')),
        bundle: { sha256: sha256Text(notJsonText), size: Buffer.byteLength(notJsonText, 'utf8') },
      },
      privateKeyPem,
      KEY_ID,
    )
    const notJson = createService({ routes: routesFor(notJsonManifest, notJsonText) })
    const s2 = await notJson.service.check()
    expect(s2.state).toBe('invalid-bundle')
    expect(s2.message).toContain('不是有效的 JSON')
    expect(readAudit(notJson.auditPath)[0]).toMatchObject({ action: 'bundle-rejected', ok: false })

    // 哈希/大小/签名自洽，但目录包版本与清单版本不一致
    const bundleV12 = createReleaseBundle(nextCatalog('1.2.0'))
    const manifestV11 = signCatalogReleaseManifest(
      {
        ...fieldsFor(nextCatalog('1.1.0')),
        catalogVersion: '1.1.0',
        bundle: { sha256: bundleV12.sha256, size: bundleV12.size },
      },
      privateKeyPem,
      KEY_ID,
    )
    const versionMismatch = createService({ routes: routesFor(manifestV11, bundleV12.text) })
    const s3 = await versionMismatch.service.check()
    expect(s3).toMatchObject({ state: 'invalid-bundle', signature: 'valid' })
    expect(s3.message).toContain('不一致')
    expect(s3.message).toContain('1.2.0')
    expect(readAudit(versionMismatch.auditPath)[0]).toMatchObject({
      action: 'bundle-rejected',
      ok: false,
      state: 'invalid-bundle',
    })
    expect(versionMismatch.service.currentState()).toEqual({})
    expect(existsSync(join(versionMismatch.dir, 'bundles'))).toBe(false)
  })

  it('目录包抓取失败 → offline（清单签名已有效），apply 不改 state', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const { service, dir, calls, auditPath } = createService({
      routes: { [RELEASE_URL]: { ok: true, status: 200, body: JSON.stringify(release.manifest) } },
    })
    const status = await service.check()
    expect(status).toMatchObject({
      state: 'offline',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'valid',
    })
    expect(status.message).toContain('目录包')
    expect(calls).toEqual([RELEASE_URL, BUNDLE_URL])
    expect(readAudit(auditPath)[0]).toMatchObject({
      action: 'check',
      ok: false,
      state: 'offline',
      version: '1.1.0',
      sha256: release.manifest.bundle.sha256,
      signature: 'valid',
    })
    const stateBefore = readFileSync(join(dir, 'state.json'), 'utf8')
    const applied = await service.apply()
    expect(applied).toMatchObject({ state: 'offline', signature: 'valid' })
    expect(readFileSync(join(dir, 'state.json'), 'utf8')).toBe(stateBefore)
    expect(service.currentState()).toEqual({})
    expect(existsSync(join(dir, 'bundles'))).toBe(false)
    expect(readAudit(auditPath).at(-1)).toMatchObject({
      action: 'apply',
      ok: false,
      state: 'offline',
      signature: 'valid',
    })
  })
})

describe('apply / rollback / loadActiveCatalog 与审计', () => {
  it('check → apply：写入 bundle/state、current/previous 正确、loadActiveCatalog 返回新目录、审计与 status 更新', async () => {
    const catalog = nextCatalog('1.1.0')
    const release = signedRelease(catalog, { notes: '新增品牌资料' })
    const { service, dir, calls, auditPath } = createService({ routes: routesFor(release.manifest, release.bundleText) })
    const checked = await service.check()
    expect(checked.state).toBe('available')

    const applied = await service.apply()
    expect(applied).toMatchObject({
      state: 'up-to-date',
      currentVersion: '1.1.0',
      availableVersion: null,
      signature: 'valid',
      auditLogPath: auditPath,
    })
    expect(applied.message).toBe('已应用目录版本 1.1.0（签名与哈希校验通过）')

    const state = service.currentState()
    expect(state.current).toMatchObject({
      version: '1.1.0',
      sha256: release.manifest.bundle.sha256,
      file: 'bundles/1.1.0.json',
    })
    expect(state.current?.appliedAt).toBe(applied.checkedAt)
    expect(state.previous).toMatchObject({
      version: '1.0.0',
      file: 'bundles/bundled-1.0.0.json',
      sha256: sha256Text(JSON.stringify(baseCatalog)),
    })
    expect(state.previous?.appliedAt).toBe(applied.checkedAt)

    const currentFile = join(dir, 'bundles', '1.1.0.json')
    expect(existsSync(currentFile)).toBe(true)
    expect(readFileSync(currentFile, 'utf8')).toBe(release.bundleText)
    expect(readFileSync(currentFile).byteLength).toBe(release.manifest.bundle.size)
    const previousFile = join(dir, state.previous?.file ?? '')
    expect(existsSync(previousFile)).toBe(true)
    expect(sha256Text(readFileSync(previousFile, 'utf8'))).toBe(state.previous?.sha256)

    expect(service.loadActiveCatalog()).toEqual(catalogBundleSchema.parse(catalog))
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.1.0')

    const entries = readAudit(auditPath)
    expect(entries.map((entry) => entry.action)).toEqual(['check', 'apply'])
    expect(entries[1]).toMatchObject({
      action: 'apply',
      ok: true,
      state: 'up-to-date',
      version: '1.1.0',
      sha256: release.manifest.bundle.sha256,
      signature: 'valid',
      message: '已应用目录版本 1.1.0（签名与哈希校验通过）',
    })

    const status = await service.status()
    expect(status).toMatchObject({
      state: 'up-to-date',
      currentVersion: '1.1.0',
      availableVersion: null,
      signature: 'valid',
    })
    expect(status.checkedAt).toBe(applied.checkedAt)
    expect(status.message).toBe(applied.message)
    // check 与 apply 各完整校验一次（manifest + bundle）
    expect(calls).toEqual([RELEASE_URL, BUNDLE_URL, RELEASE_URL, BUNDLE_URL])

    const bundleFiles = readdirSync(join(dir, 'bundles')).sort()
    expect(bundleFiles).toEqual(['1.1.0.json', 'bundled-1.0.0.json'])
    expect(bundleFiles.some((name) => name.includes('.tmp-'))).toBe(false)
  })

  it('apply 可直接执行（重新完整校验）；再次 apply 新版本时 previous=旧 current', async () => {
    const release1 = signedRelease(nextCatalog('1.1.0'))
    const first = createService({ routes: routesFor(release1.manifest, release1.bundleText) })
    const applied1 = await first.service.apply()
    expect(applied1).toMatchObject({ state: 'up-to-date', currentVersion: '1.1.0', signature: 'valid' })
    expect(first.service.currentState().current?.version).toBe('1.1.0')
    expect(first.service.currentState().previous?.version).toBe('1.0.0')
    expect(readAudit(first.auditPath).map((entry) => entry.action)).toEqual(['apply'])

    const release2 = signedRelease(nextCatalog('1.2.0'))
    const second = createService({ stateDir: first.dir, routes: routesFor(release2.manifest, release2.bundleText) })
    const applied2 = await second.service.apply()
    expect(applied2).toMatchObject({ state: 'up-to-date', currentVersion: '1.2.0' })
    const state = second.service.currentState()
    expect(state.current).toMatchObject({
      version: '1.2.0',
      file: 'bundles/1.2.0.json',
      sha256: release2.manifest.bundle.sha256,
    })
    expect(state.previous).toMatchObject({
      version: '1.1.0',
      file: 'bundles/1.1.0.json',
      sha256: release1.manifest.bundle.sha256,
    })
    expect(second.service.loadActiveCatalog().catalogVersion).toBe('1.2.0')
    expect(readAudit(first.auditPath).map((entry) => entry.action)).toEqual(['apply', 'apply'])
  })

  it('rollback：首次 apply 后回到内置 bundled 版本；审计 rollback；状态与加载一致', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const { service, dir, auditPath } = createService({ routes: routesFor(release.manifest, release.bundleText) })
    await service.apply()
    const rolled = await service.rollback()
    expect(rolled).toMatchObject({
      state: 'up-to-date',
      currentVersion: '1.0.0',
      availableVersion: null,
      signature: 'valid',
    })
    expect(rolled.message).toBe('已回滚到目录版本 1.0.0（签名/哈希校验通过）')
    const state = service.currentState()
    expect(state.current).toMatchObject({
      version: '1.0.0',
      file: 'bundles/bundled-1.0.0.json',
      sha256: sha256Text(JSON.stringify(baseCatalog)),
    })
    expect(state.previous).toMatchObject({ version: '1.1.0', file: 'bundles/1.1.0.json' })
    expect(service.loadActiveCatalog()).toEqual(catalogBundleSchema.parse(baseCatalog))
    expect(readAudit(auditPath).map((entry) => entry.action)).toEqual(['apply', 'rollback'])
    expect(readAudit(auditPath).at(-1)).toMatchObject({
      action: 'rollback',
      ok: true,
      state: 'up-to-date',
      version: '1.0.0',
      sha256: state.current?.sha256,
      signature: 'valid',
      message: '已回滚到目录版本 1.0.0（签名/哈希校验通过）',
    })
    const status = await service.status()
    expect(status).toMatchObject({ state: 'up-to-date', currentVersion: '1.0.0', signature: 'valid' })
    expect(status.message).toBe(rolled.message)
    expect(existsSync(join(dir, 'bundles', '1.1.0.json'))).toBe(true)
  })

  it('rollback：两次 apply 后回到上一应用版本（current/previous 交换）', async () => {
    const release1 = signedRelease(nextCatalog('1.1.0'))
    const first = createService({ routes: routesFor(release1.manifest, release1.bundleText) })
    await first.service.apply()
    const release2 = signedRelease(nextCatalog('1.2.0'))
    const second = createService({ stateDir: first.dir, routes: routesFor(release2.manifest, release2.bundleText) })
    await second.service.apply()

    const rolled = await second.service.rollback()
    expect(rolled).toMatchObject({ state: 'up-to-date', currentVersion: '1.1.0', signature: 'valid' })
    expect(rolled.message).toBe('已回滚到目录版本 1.1.0（签名/哈希校验通过）')
    const state = second.service.currentState()
    expect(state.current).toMatchObject({
      version: '1.1.0',
      file: 'bundles/1.1.0.json',
      sha256: release1.manifest.bundle.sha256,
    })
    expect(state.previous).toMatchObject({
      version: '1.2.0',
      file: 'bundles/1.2.0.json',
      sha256: release2.manifest.bundle.sha256,
    })
    expect(second.service.loadActiveCatalog()).toEqual(catalogBundleSchema.parse(nextCatalog('1.1.0')))
    expect(readAudit(first.auditPath).map((entry) => entry.action)).toEqual(['apply', 'apply', 'rollback'])
  })

  it('rollback：无 previous → error，不改 state，审计 rollback ok=false；之后仍可正常 apply', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const { service, dir, auditPath } = createService({ routes: routesFor(release.manifest, release.bundleText) })
    const rolled = await service.rollback()
    expect(rolled).toMatchObject({
      state: 'error',
      currentVersion: '1.0.0',
      availableVersion: null,
      message: '没有可回滚的上一版本',
      signature: 'not-checked',
    })
    expect(service.currentState()).toEqual({})
    expect(existsSync(join(dir, 'state.json'))).toBe(false)
    expect(existsSync(join(dir, 'bundles'))).toBe(false)
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')
    expect(readAudit(auditPath)).toEqual([
      expect.objectContaining({
        action: 'rollback',
        ok: false,
        state: 'error',
        message: '没有可回滚的上一版本',
      }),
    ])

    const applied = await service.apply()
    expect(applied).toMatchObject({ state: 'up-to-date', currentVersion: '1.1.0' })
    expect(service.currentState().current?.version).toBe('1.1.0')
  })

  it('rollback：previous 文件被删除或篡改 → error 不改 state，当前目录仍生效', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))

    // 删除 previous 文件
    const first = createService({ routes: routesFor(release.manifest, release.bundleText) })
    await first.service.apply()
    const previousFile = join(first.dir, first.service.currentState().previous?.file ?? '')
    rmSync(previousFile)
    const stateBefore = readFileSync(join(first.dir, 'state.json'), 'utf8')
    const rolledMissing = await first.service.rollback()
    expect(rolledMissing).toMatchObject({ state: 'error', currentVersion: '1.1.0', signature: 'not-checked' })
    expect(rolledMissing.message).toContain('不存在')
    expect(readFileSync(join(first.dir, 'state.json'), 'utf8')).toBe(stateBefore)
    expect(first.service.currentState().current?.version).toBe('1.1.0')
    expect(first.service.currentState().previous?.version).toBe('1.0.0')
    expect(first.service.loadActiveCatalog().catalogVersion).toBe('1.1.0')
    expect(readAudit(first.auditPath).at(-1)).toMatchObject({ action: 'rollback', ok: false, state: 'error' })

    // 篡改 previous 文件内容（sha256 不匹配）
    const second = createService({ routes: routesFor(release.manifest, release.bundleText) })
    await second.service.apply()
    const previousFile2 = join(second.dir, second.service.currentState().previous?.file ?? '')
    writeFileSync(previousFile2, '{"tampered":true}', 'utf8')
    const stateBefore2 = readFileSync(join(second.dir, 'state.json'), 'utf8')
    const rolledTampered = await second.service.rollback()
    expect(rolledTampered).toMatchObject({ state: 'error', currentVersion: '1.1.0' })
    expect(rolledTampered.message).toContain('sha256 不匹配')
    expect(readFileSync(join(second.dir, 'state.json'), 'utf8')).toBe(stateBefore2)
    expect(second.service.currentState().current?.version).toBe('1.1.0')
    expect(second.service.loadActiveCatalog().catalogVersion).toBe('1.1.0')
    expect(readAudit(second.auditPath).at(-1)).toMatchObject({
      action: 'rollback',
      ok: false,
      state: 'error',
      version: '1.0.0',
    })
  })

  it('loadActiveCatalog：current 文件被删除/内容破坏/版本不符 → 回退 bundledCatalog', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const { service, dir } = createService({ routes: routesFor(release.manifest, release.bundleText) })
    await service.apply()
    const currentFile = join(dir, service.currentState().current?.file ?? '')
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.1.0')

    // 1) 内容破坏（sha256 不匹配）
    writeFileSync(currentFile, release.bundleText + ' tampered', 'utf8')
    expect(service.loadActiveCatalog()).toEqual(baseCatalog)
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')

    // 2) 删除文件
    rmSync(currentFile)
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')

    // 3) 文件内容合法且 state.current.sha256 被同步改成匹配值，但目录版本与记录版本不符
    const otherCatalog = nextCatalog('1.9.0')
    const otherText = JSON.stringify(otherCatalog)
    writeFileSync(currentFile, otherText, 'utf8')
    const rawState = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')) as {
      schemaVersion: number
      current: { sha256: string }
    }
    rawState.current.sha256 = sha256Text(otherText)
    writeFileSync(join(dir, 'state.json'), JSON.stringify(rawState, null, 2), 'utf8')
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')

    // 4) 恢复合法内容与对应哈希 → 重新加载新目录
    const rawState2 = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')) as {
      current: { sha256: string }
    }
    writeFileSync(currentFile, release.bundleText, 'utf8')
    rawState2.current.sha256 = release.manifest.bundle.sha256
    writeFileSync(join(dir, 'state.json'), JSON.stringify(rawState2, null, 2), 'utf8')
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.1.0')
  })

  it('state.json 损坏 → 回退空状态（currentState 空、按 bundled 版本、加载 bundled、仍可重新更新）', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const { service, dir, auditPath } = createService({ routes: routesFor(release.manifest, release.bundleText) })
    await service.apply()
    expect(service.currentState().current?.version).toBe('1.1.0')
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.1.0')

    // 非法 JSON
    writeFileSync(join(dir, 'state.json'), '{ this is not json', 'utf8')
    expect(service.currentState()).toEqual({})
    expect(await service.status()).toMatchObject({
      state: 'up-to-date',
      currentVersion: '1.0.0',
      signature: 'not-checked',
    })
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')

    // 结构非法（schemaVersion 非 1）
    writeFileSync(
      join(dir, 'state.json'),
      JSON.stringify({ schemaVersion: 2, current: { version: '9.9.9' } }),
      'utf8',
    )
    expect(service.currentState()).toEqual({})
    expect((await service.status()).currentVersion).toBe('1.0.0')
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.0.0')

    // 损坏后仍可重新 check/apply（state 已按空状态恢复）
    const checked = await service.check()
    expect(checked).toMatchObject({ state: 'available', currentVersion: '1.0.0', availableVersion: '1.1.0' })
    const applied = await service.apply()
    expect(applied).toMatchObject({ state: 'up-to-date', currentVersion: '1.1.0' })
    expect(service.currentState().current?.version).toBe('1.1.0')
    expect(service.loadActiveCatalog().catalogVersion).toBe('1.1.0')
    expect(readAudit(auditPath).map((entry) => entry.action)).toEqual(['apply', 'check', 'apply'])
  })

  it('审计：自定义 auditLogPath、JSONL 每行可 JSON.parse、字段齐全、目录自动创建', async () => {
    const release = signedRelease(nextCatalog('1.1.0'))
    const dir = tempDir()
    const customAudit = join(dir, 'logs', 'release-audit.jsonl')
    const { service } = createService({
      stateDir: dir,
      auditLogPath: customAudit,
      routes: routesFor(release.manifest, release.bundleText),
    })
    expect(service.auditLogPath()).toBe(customAudit)
    expect(service.auditLogPath()).not.toBe(join(dir, 'audit.jsonl'))

    await service.check()
    await service.apply()
    await service.rollback()
    expect(existsSync(customAudit)).toBe(true)
    expect(existsSync(join(dir, 'audit.jsonl'))).toBe(false)
    expect(readdirSync(join(dir, 'logs'))).toEqual(['release-audit.jsonl'])

    const raw = readFileSync(customAudit, 'utf8')
    const lines = raw.split('\n').filter((line) => line.length > 0)
    expect(lines).toHaveLength(3)
    for (const line of lines) {
      const entry = JSON.parse(line) as Record<string, unknown>
      expect(typeof entry.at).toBe('string')
      expect(['check', 'apply', 'rollback', 'verify-failed', 'bundle-rejected']).toContain(entry.action)
      expect(typeof entry.ok).toBe('boolean')
      expect(typeof entry.state).toBe('string')
      expect(typeof entry.message).toBe('string')
    }
    expect(readAudit(customAudit).map((entry) => entry.action)).toEqual(['check', 'apply', 'rollback'])
    expect(readAudit(customAudit).at(-1)).toMatchObject({
      action: 'rollback',
      ok: true,
      state: 'up-to-date',
      version: '1.0.0',
      signature: 'valid',
    })
    expect(readdirSync(dir).sort()).toEqual(['bundles', 'logs', 'state.json'])
    expect(readdirSync(join(dir, 'bundles')).sort()).toEqual(['1.1.0.json', 'bundled-1.0.0.json'])
  })
})
