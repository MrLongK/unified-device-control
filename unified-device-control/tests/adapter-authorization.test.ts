import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AdapterAuthorizationStore,
  evaluateManifest,
  ADAPTER_AUTHORIZATION_SCHEMA_VERSION,
} from '../electron/main/adapter-registry/authorization'
import type { AdapterManifest } from '../electron/main/adapter-registry/import'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-adapter-auth-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tickClock(): () => Date {
  let tick = Date.parse('2026-12-20T00:00:00.000Z')
  return () => new Date((tick += 1000))
}

function manifest(overrides: Partial<AdapterManifest> = {}): AdapterManifest {
  return {
    schemaVersion: 1,
    id: 'atk.example',
    name: 'Example Adapter',
    brand: 'ATK',
    version: '1.0.0',
    description: '示例适配器',
    sourceUrl: 'https://github.com/example/atk-example',
    driver: { kind: 'builtin', id: 'atk.rs7-rgb.keyboard' },
    models: [{ modelId: 'atk.example', displayName: 'Example', vendorId: 0x373b, productId: 0x5000 }],
    declaredCapabilities: [{ id: 'keyboard.polling_rate', label: '回报率', access: 'read-write' }],
    requestedPermissions: ['identity', 'display', 'write'],
    ...overrides,
  }
}

describe('适配器授权状态机（adapter-registry/authorization.ts）', () => {
  it('首次导入无记录 → needs-confirmation；authorize 后 → authorized；effectiveManifests 仅含已授权', () => {
    const store = new AdapterAuthorizationStore(tempDir(), tickClock())
    const m = manifest()
    expect(store.evaluate(m)).toBe('needs-confirmation')
    expect(store.isAuthorized(m)).toBe(false)
    expect(store.effectiveManifests()).toEqual([])

    const result = store.authorize(m.id, m)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.record.status).toBe('authorized')
      expect(result.record.adapterId).toBe('atk.example')
      expect(result.record.version).toBe('1.0.0')
      expect(result.record.permissions).toEqual(['display', 'identity', 'write'])
      expect(result.record.manifestSha256).toMatch(/^[0-9a-f]{64}$/)
      expect(result.record.revokedAt).toBeUndefined()
    }
    expect(store.evaluate(m)).toBe('authorized')
    expect(store.isAuthorized(m)).toBe(true)
    expect(store.effectiveManifests().map((item) => item.id)).toEqual(['atk.example'])
    expect(store.listRecords()).toHaveLength(1)
  })

  it('哈希/权限/版本变化 → needs-confirmation（不自动生效）；规范化等价对象仍为 authorized', () => {
    const store = new AdapterAuthorizationStore(tempDir(), tickClock())
    const base = manifest()
    store.authorize(base.id, base)

    // 权限减少 → 需重新确认
    const lessPerm = manifest({ requestedPermissions: ['identity', 'display'] })
    expect(store.evaluate(lessPerm)).toBe('needs-confirmation')
    // 权限增加
    const morePerm = manifest({ requestedPermissions: ['identity', 'display', 'write', 'read'] })
    expect(store.evaluate(morePerm)).toBe('needs-confirmation')
    // 版本变化
    const nextVersion = manifest({ version: '1.1.0' })
    expect(store.evaluate(nextVersion)).toBe('needs-confirmation')
    // 描述/名称变化（规范化哈希变化）
    const renamed = manifest({ name: 'Renamed Adapter' })
    expect(store.evaluate(renamed)).toBe('needs-confirmation')
    // 声明能力变化
    const changedCaps = manifest({ declaredCapabilities: [{ id: 'keyboard.polling_rate', label: '速度', access: 'read-only' }] })
    expect(store.evaluate(changedCaps)).toBe('needs-confirmation')

    // 语义等价（键顺序不同创建的新对象）→ 仍 authorized
    const sameSemantics = JSON.parse(JSON.stringify(base)) as AdapterManifest
    expect(store.evaluate(sameSemantics)).toBe('authorized')
    // 未授权的变化版本不生效
    expect(store.effectiveManifests().map((item) => item.version)).toEqual(['1.0.0'])
  })

  it('撤销：→ revoked，不生效；重新 authorize 后恢复 authorized', () => {
    const store = new AdapterAuthorizationStore(tempDir(), tickClock())
    const m = manifest()
    store.authorize(m.id, m)
    const revoked = store.revoke(m.id)
    expect(revoked.ok).toBe(true)
    if (revoked.ok) {
      expect(revoked.record.status).toBe('revoked')
      expect(revoked.record.revokedAt).toBeTruthy()
    }
    expect(store.evaluate(m)).toBe('revoked')
    expect(store.isAuthorized(m)).toBe(false)
    expect(store.effectiveManifests()).toEqual([])
    expect(store.getRecord(m.id)?.status).toBe('revoked')

    const again = store.authorize(m.id, m)
    expect(again.ok).toBe(true)
    expect(store.evaluate(m)).toBe('authorized')
    expect(store.effectiveManifests()).toHaveLength(1)
  })

  it('authorize 入参校验：id 不匹配 / 非法 manifest 拒绝；revoke 未知 id 拒绝', () => {
    const store = new AdapterAuthorizationStore(tempDir(), tickClock())
    const mismatch = store.authorize('other.id', manifest())
    expect(mismatch.ok).toBe(false)
    if (!mismatch.ok) expect(mismatch.error.code).toBe('ID_MISMATCH')
    expect(store.listRecords()).toHaveLength(0)

    const invalid = store.authorize('atk.example', manifest({ driver: { kind: 'builtin', id: 'atk.unknown' } as unknown as AdapterManifest['driver'] }))
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) expect(invalid.error.code).toBe('INVALID_MANIFEST')

    const verified = store.authorize('atk.example', { ...manifest(), verified: true } as unknown as AdapterManifest)
    expect(verified.ok).toBe(false)

    const unknown = store.revoke('nope')
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.error.code).toBe('NOT_FOUND')
  })

  it('evaluateManifest 纯函数：无记录/非法 manifest/记录不匹配', () => {
    const valid = manifest()
    expect(evaluateManifest(valid, null)).toBe('needs-confirmation')
    expect(evaluateManifest(valid, undefined)).toBe('needs-confirmation')
    expect(evaluateManifest({ nope: true } as unknown as AdapterManifest, null)).toBe('invalid')
    const store = new AdapterAuthorizationStore(tempDir(), tickClock())
    const record = store.authorize(valid.id, valid)
    expect(record.ok).toBe(true)
    if (record.ok) {
      expect(evaluateManifest(valid, record.record)).toBe('authorized')
      expect(evaluateManifest(manifest({ version: '2.0.0' }), record.record)).toBe('needs-confirmation')
      expect(evaluateManifest(valid, { ...record.record, adapterId: 'other.id' })).toBe('needs-confirmation')
      expect(evaluateManifest(valid, { ...record.record, status: 'revoked' })).toBe('revoked')
      expect(evaluateManifest(valid, { ...record.record, manifestSha256: '0'.repeat(64) })).toBe('needs-confirmation')
    }
  })

  it('持久化：重新加载后授权仍在；记录原子写；损坏文件改名 .corrupt-* 并回退空状态', () => {
    const dir = tempDir()
    const store = new AdapterAuthorizationStore(dir, tickClock())
    const m = manifest()
    expect(store.authorize(m.id, m).ok).toBe(true)
    const file = join(dir, 'adapter-authorizations.json')
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { schemaVersion: number; records: Record<string, unknown> }
    expect(parsed.schemaVersion).toBe(ADAPTER_AUTHORIZATION_SCHEMA_VERSION)
    expect(Object.keys(parsed.records)).toEqual(['atk.example'])

    const reopened = new AdapterAuthorizationStore(dir, tickClock())
    expect(reopened.evaluate(m)).toBe('authorized')
    expect(reopened.effectiveManifests()).toHaveLength(1)

    writeFileSync(file, '{broken', 'utf8')
    const afterCorrupt = new AdapterAuthorizationStore(dir, tickClock())
    expect(afterCorrupt.effectiveManifests()).toEqual([])
    expect(readdirSync(dir).some((name) => name.startsWith('adapter-authorizations.json.corrupt-'))).toBe(true)
    expect(afterCorrupt.authorize(m.id, m).ok).toBe(true)
    expect(new AdapterAuthorizationStore(dir, tickClock()).evaluate(m)).toBe('authorized')
  })

  it('载入时丢弃被篡改/哈希不一致的授权记录（防止手改文件绕过确认）', () => {
    const dir = tempDir()
    const store = new AdapterAuthorizationStore(dir, tickClock())
    const m = manifest()
    store.authorize(m.id, m)
    const file = join(dir, 'adapter-authorizations.json')
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { records: Record<string, { manifest: AdapterManifest; manifestSha256: string; permissions: string[] }> }
    // 篡改：给已授权 manifest 增加 read 权限但不改 manifestSha256/permissions → 记录哈希校验失败，应被丢弃
    const target = raw.records['atk.example']
    if (target) {
      target.manifest = { ...target.manifest, requestedPermissions: ['identity', 'display', 'write', 'read'] }
    }
    writeFileSync(file, JSON.stringify(raw), 'utf8')
    const reopened = new AdapterAuthorizationStore(dir, tickClock())
    expect(reopened.listRecords()).toHaveLength(0)
    expect(reopened.evaluate(manifest({ requestedPermissions: ['identity', 'display', 'write', 'read'] }))).toBe('needs-confirmation')
    expect(reopened.effectiveManifests()).toEqual([])

    // 篡改权限字段（与 manifest 不一致）同样被丢弃
    const raw2 = JSON.parse(readFileSync(file, 'utf8')) as { records: Record<string, unknown> }
    raw2.records = {}
    writeFileSync(file, JSON.stringify(raw2), 'utf8')
    const clean = new AdapterAuthorizationStore(dir, tickClock())
    clean.authorize(m.id, m)
    const raw3 = JSON.parse(readFileSync(file, 'utf8')) as { records: Record<string, { permissions: string[] }> }
    const rec = raw3.records['atk.example']
    if (rec) rec.permissions = ['identity']
    writeFileSync(file, JSON.stringify(raw3), 'utf8')
    expect(new AdapterAuthorizationStore(dir, tickClock()).listRecords()).toHaveLength(0)
  })

  it('snapshot 返回克隆（外部修改不影响内部状态）', () => {
    const store = new AdapterAuthorizationStore(tempDir(), tickClock())
    const m = manifest()
    store.authorize(m.id, m)
    const snap = store.snapshot()
    expect(snap.records).toHaveLength(1)
    snap.records[0]!.permissions.push('read')
    snap.records[0]!.manifest.name = 'tampered'
    expect(store.getRecord(m.id)?.manifest.name).toBe('Example Adapter')
    expect(store.getRecord(m.id)?.permissions).toEqual(['display', 'identity', 'write'])
    expect(store.evaluate(m)).toBe('authorized')
  })
})
