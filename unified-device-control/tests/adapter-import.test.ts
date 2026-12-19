import { describe, expect, it } from 'vitest'
import {
  canonicalJson,
  canonicalManifestSha256,
  hasVerifiedClaim,
  importAdapterManifest,
  validateAdapterManifestObject,
} from '../electron/main/adapter-registry/import'
import {
  ADAPTER_MANIFEST_KEYS,
  BUILTIN_DRIVER_IDS,
  WRITE_PERMISSION_NOTE,
  type AdapterPermission,
} from '../electron/main/adapter-registry/constants'

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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

function text(value: unknown): string {
  return JSON.stringify(value)
}

describe('适配器 manifest 导入校验（adapter-registry/import.ts）', () => {
  it('接受合法声明式 manifest：返回预览、哈希、大小与写入提示', () => {
    const result = importAdapterManifest(text(manifest()))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.preview.manifest.id).toBe('atk.example')
      expect(result.preview.manifest.driver.id).toBe('atk.rs7-rgb.keyboard')
      expect(result.preview.manifest.driver.kind).toBe('builtin')
      expect(result.preview.manifestSha256).toMatch(/^[0-9a-f]{64}$/)
      expect(result.preview.contentSha256).toMatch(/^[0-9a-f]{64}$/)
      expect(result.preview.size).toBeGreaterThan(0)
      expect(result.preview.warnings).toContain(WRITE_PERMISSION_NOTE)
    }
    // 两种内置驱动都接受
    for (const driverId of BUILTIN_DRIVER_IDS) {
      const r = importAdapterManifest(text(manifest({ driver: { kind: 'builtin', id: driverId } })))
      expect(r.ok).toBe(true)
    }
    expect(ADAPTER_MANIFEST_KEYS).toContain('requestedPermissions')
  })

  it('规范化哈希与内容哈希：键顺序/空白不影响规范化哈希；内容哈希随文本变化', () => {
    const base = manifest()
    const reordered: Record<string, unknown> = {}
    for (const key of Object.keys(base).reverse()) reordered[key] = base[key]
    const a = importAdapterManifest(JSON.stringify(base, null, 2))
    const b = importAdapterManifest(JSON.stringify(reordered) + '  ')
    expect(a.ok && b.ok).toBe(true)
    if (a.ok && b.ok) {
      expect(a.preview.manifestSha256).toBe(b.preview.manifestSha256)
      expect(a.preview.contentSha256).not.toBe(b.preview.contentSha256)
      expect(a.preview.manifestSha256).toBe(canonicalManifestSha256(a.preview.manifest))
    }
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}')
  })

  it('拒绝声明 verified（顶层/嵌套/能力内）', () => {
    const top = importAdapterManifest(text(manifest({ verified: true })))
    expect(top.ok).toBe(false)
    if (!top.ok) expect(top.error.code).toBe('VERIFIED_CLAIM')
    const nested = importAdapterManifest(text(manifest({ models: [{ modelId: 'atk.example', displayName: 'E', vendorId: 1, productId: 2, verified: true }] })))
    expect(nested.ok).toBe(false)
    if (!nested.ok) expect(nested.error.code).toBe('VERIFIED_CLAIM')
    const cap = importAdapterManifest(text(manifest({ declaredCapabilities: [{ id: 'keyboard.polling_rate', label: '回报率', access: 'read-write', verified: true }] })))
    expect(cap.ok).toBe(false)
    if (!cap.ok) expect(cap.error.code).toBe('VERIFIED_CLAIM')
    expect(hasVerifiedClaim({ a: [{ verified: false }] })).toBe(true)
    expect(hasVerifiedClaim({ a: [{ verification: 'none' }] })).toBe(false)
  })

  it('拒绝未知字段、非法 driver/权限/能力/型号/版本/来源 URL', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['unknown field', manifest({ extra: 1 })],
      ['driver not builtin', manifest({ driver: { kind: 'external', id: 'atk.rs7-rgb.keyboard' } })],
      ['driver unknown id', manifest({ driver: { kind: 'builtin', id: 'atk.unknown.driver' } })],
      ['driver extra field', manifest({ driver: { kind: 'builtin', id: 'atk.rs7-rgb.keyboard', path: 'x' } })],
      ['invalid permission', manifest({ requestedPermissions: ['identity', 'execute'] })],
      ['duplicate permission', manifest({ requestedPermissions: ['identity', 'identity'] })],
      ['empty permissions', manifest({ requestedPermissions: [] })],
      ['missing permissions', manifest({ requestedPermissions: undefined })],
      ['duplicate capability', manifest({ declaredCapabilities: [
        { id: 'keyboard.polling_rate', label: 'a', access: 'read-only' },
        { id: 'keyboard.polling_rate', label: 'b', access: 'read-only' },
      ] })],
      ['bad capability id', manifest({ declaredCapabilities: [{ id: 'X', label: 'a', access: 'read-only' }] })],
      ['bad capability access', manifest({ declaredCapabilities: [{ id: 'keyboard.polling_rate', label: 'a', access: 'admin' }] })],
      ['duplicate model', manifest({ models: [
        { modelId: 'atk.example', displayName: 'A', vendorId: 1, productId: 2 },
        { modelId: 'atk.example', displayName: 'B', vendorId: 1, productId: 3 },
      ] })],
      ['bad modelId', manifest({ models: [{ modelId: 'Bad Model', displayName: 'A', vendorId: 1, productId: 2 }] })],
      ['no models', manifest({ models: [] })],
      ['bad version', manifest({ version: '1.0' })],
      ['http sourceUrl', manifest({ sourceUrl: 'http://github.com/example/x' })],
      ['credential sourceUrl', manifest({ sourceUrl: 'https://user:pass@github.com/x' })],
      ['bad schemaVersion', manifest({ schemaVersion: 2 })],
      ['bad id', manifest({ id: 'A' })],
      ['missing brand', manifest({ brand: '' })],
      ['description too long', manifest({ description: 'x'.repeat(201) })],
    ]
    for (const [label, payload] of cases) {
      const result = importAdapterManifest(text(payload))
      expect(result.ok, label).toBe(false)
      if (!result.ok) expect(result.error.code, label).toBe('SCHEMA')
    }
  })

  it('拒绝超大 / 空 / 非法 JSON；sourceSha256 一致性校验', () => {
    const tooLarge = importAdapterManifest(JSON.stringify(manifest()) + ' '.repeat(64 * 1024))
    expect(tooLarge.ok).toBe(false)
    if (!tooLarge.ok) expect(tooLarge.error.code).toBe('TOO_LARGE')
    const empty = importAdapterManifest('')
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.error.code).toBe('INVALID_JSON')
    const badJson = importAdapterManifest('{not-json')
    expect(badJson.ok).toBe(false)
    if (!badJson.ok) expect(badJson.error.code).toBe('INVALID_JSON')

    const raw = text(manifest())
    const ok = importAdapterManifest(raw)
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      const matched = importAdapterManifest(raw, { sourceSha256: ok.preview.contentSha256 })
      expect(matched.ok).toBe(true)
      const mismatch = importAdapterManifest(raw, { sourceSha256: 'f'.repeat(64) })
      expect(mismatch.ok).toBe(false)
      if (!mismatch.ok) expect(mismatch.error.code).toBe('SOURCE_SHA_MISMATCH')
    }
  })

  it('警告：未请求 write 权限时不提示写入；声明可写能力但无 write 权限提示；缺来源提示', () => {
    const readOnly = importAdapterManifest(text(manifest({
      requestedPermissions: ['identity', 'display'],
      declaredCapabilities: [{ id: 'keyboard.polling_rate', label: '回报率', access: 'read-only' }],
      sourceUrl: undefined,
    })))
    expect(readOnly.ok).toBe(true)
    if (readOnly.ok) {
      expect(readOnly.preview.warnings).not.toContain(WRITE_PERMISSION_NOTE)
      expect(readOnly.preview.warnings.some((w) => w.includes('未提供来源链接'))).toBe(true)
    }
    const mismatch = importAdapterManifest(text(manifest({
      requestedPermissions: ['identity', 'display'],
      declaredCapabilities: [{ id: 'keyboard.polling_rate', label: '回报率', access: 'read-write' }],
    })))
    expect(mismatch.ok).toBe(true)
    if (mismatch.ok) {
      expect(mismatch.preview.warnings.some((w) => w.includes('未请求 write 权限'))).toBe(true)
    }
  })

  it('validateAdapterManifestObject 接受合法对象并拒绝 verified/非法对象', () => {
    const ok = validateAdapterManifestObject(manifest())
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.preview.manifest.id).toBe('atk.example')
    const verified = validateAdapterManifestObject(manifest({ verified: true }))
    expect(verified.ok).toBe(false)
    if (!verified.ok) expect(verified.error.code).toBe('VERIFIED_CLAIM')
    const bad = validateAdapterManifestObject({ nope: true })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error.code).toBe('SCHEMA')
    // 权限类型联合：编译期/运行期均仅允许 4 种
    const perms: AdapterPermission[] = ['identity', 'display', 'read', 'write']
    expect(perms).toHaveLength(4)
  })
})
