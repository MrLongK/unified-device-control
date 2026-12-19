import { describe, expect, it } from 'vitest'
import {
  assertAllowedAssetUrl,
  isAllowedAssetUrl,
  isSafeRelativePath,
  parseResourceIndex,
  parseResourceIndexText,
  validateResourceIndex,
  validateResourceIndexText,
  ResourceManifestError,
} from '../electron/main/resources/manifest'

const SHA = 'a'.repeat(64)
const BASE = 'https://raw.githubusercontent.com/MrLongK/unified-device-control/main/'

function adapterEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'atk.example',
    name: 'Example Adapter',
    brand: 'ATK',
    version: '1.0.0',
    description: '示例适配器',
    sha256: SHA,
    size: 256,
    path: 'adapters/atk.example/1.0.0.json',
    models: [{ modelId: 'atk.example', displayName: 'Example', vendorId: 0x373b, productId: 0x5000 }],
    requiredPermissions: ['identity', 'display'],
    ...overrides,
  }
}

function releaseEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    channel: 'stable',
    platform: 'win32-x64',
    version: '0.2.0',
    url: BASE + 'releases/KM-Hub-Setup-0.2.0.exe',
    sha256: SHA,
    size: 1234,
    notes: '修复若干问题',
    minAppVersion: '0.1.0',
    ...overrides,
  }
}

function resourceEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'docs-plan-remaining',
    version: '2026-12-19',
    path: 'docs/PLAN-REMAINING.md',
    sha256: SHA,
    size: 100,
    description: '计划文档',
    ...overrides,
  }
}

function validIndex(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    generatedAt: '2026-12-20T00:00:00.000Z',
    adapters: [adapterEntry()],
    releases: [releaseEntry()],
    resources: [resourceEntry()],
    ...overrides,
  }
}

describe('资源索引 schema 校验（resources/manifest.ts）', () => {
  it('接受合法索引（含可选 resources）并解析', () => {
    const result = validateResourceIndex(validIndex())
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.adapters[0]?.id).toBe('atk.example')
      expect(result.value.releases[0]?.version).toBe('0.2.0')
      expect(result.value.resources?.[0]?.path).toBe('docs/PLAN-REMAINING.md')
    }
    const minimal = validIndex({ resources: undefined })
    expect(validateResourceIndex(minimal).ok).toBe(true)
    expect(parseResourceIndex(validIndex()).schemaVersion).toBe(1)
    expect(parseResourceIndexText(JSON.stringify(validIndex())).adapters).toHaveLength(1)
  })

  it('拒绝未知字段与错误 schemaVersion / 缺失数组', () => {
    const extra = validIndex({ extra: true })
    const r1 = validateResourceIndex(extra)
    expect(r1.ok).toBe(false)
    if (!r1.ok) expect(r1.error.code).toBe('SCHEMA')

    expect(validateResourceIndex(validIndex({ schemaVersion: 2 })).ok).toBe(false)
    const missing = validIndex({ adapters: undefined })
    expect(validateResourceIndex(missing).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ generatedAt: '2026-12-20 00:00:00' })).ok).toBe(false)
  })

  it('拒绝非法 sha256 / 超限 size / 非法 version', () => {
    expect(validateResourceIndex(validIndex({ adapters: [adapterEntry({ sha256: 'A'.repeat(64) })] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ adapters: [adapterEntry({ sha256: 'a'.repeat(63) })] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ adapters: [adapterEntry({ size: 64 * 1024 + 1 })] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ adapters: [adapterEntry({ version: '1.0' })] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ releases: [releaseEntry({ size: 512 * 1024 * 1024 + 1 })] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ resources: [resourceEntry({ size: 2 * 1024 * 1024 + 1 })] })).ok).toBe(false)
  })

  it('拒绝路径穿越 / 绝对路径 / 协议 / 反斜杠与不在 adapters/ 的适配器路径', () => {
    for (const badPath of ['../secret.json', 'adapters/../secret.json', '/etc/passwd', 'https://evil.example/a.json', 'adapters\\atk\\x.json', 'a//b.json', 'adapters/./x.json', '']) {
      expect(validateResourceIndex(validIndex({ adapters: [adapterEntry({ path: badPath })] })).ok).toBe(false)
    }
    expect(validateResourceIndex(validIndex({ adapters: [adapterEntry({ path: 'docs/x.json' })] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ resources: [resourceEntry({ path: '../x' })] })).ok).toBe(false)
    expect(isSafeRelativePath('docs/PLAN-REMAINING.md')).toBe(true)
    expect(isSafeRelativePath('docs/../x')).toBe(false)
    expect(isSafeRelativePath('/docs/x')).toBe(false)
    expect(isSafeRelativePath('c:/x')).toBe(false)
    expect(isSafeRelativePath('a\\b')).toBe(false)
  })

  it('URL 白名单：仅 https + raw.githubusercontent.com / cdn.jsdelivr.net', () => {
    expect(isAllowedAssetUrl(BASE + 'resources/index.json')).toBe(true)
    expect(isAllowedAssetUrl('https://cdn.jsdelivr.net/gh/MrLongK/unified-device-control@main/resources/index.json')).toBe(true)
    expect(isAllowedAssetUrl('http://raw.githubusercontent.com/a/b')).toBe(false)
    expect(isAllowedAssetUrl('https://evil.example/a.json')).toBe(false)
    expect(isAllowedAssetUrl('https://raw.githubusercontent.com.evil.example/a')).toBe(false)
    expect(isAllowedAssetUrl('https://user:pass@raw.githubusercontent.com/a')).toBe(false)
    expect(isAllowedAssetUrl('https://raw.githubusercontent.com:8443/a')).toBe(false)
    expect(isAllowedAssetUrl('file:///C:/a.json')).toBe(false)
    expect(isAllowedAssetUrl('https://raw.githubusercontent.com/')).toBe(false)
    expect(isAllowedAssetUrl('https://raw.githubusercontent.com/a#frag')).toBe(false)

    expect(validateResourceIndex(validIndex({ releases: [releaseEntry({ url: 'http://raw.githubusercontent.com/a.exe' })] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ releases: [releaseEntry({ url: 'https://evil.example/a.exe' })] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ releases: [releaseEntry({ url: 'https://cdn.jsdelivr.net/gh/a/b.exe' })] })).ok).toBe(true)
    expect(() => assertAllowedAssetUrl('http://raw.githubusercontent.com/a')).toThrow(ResourceManifestError)
  })

  it('拒绝重复的适配器 id / release channel+platform / 资源 id', () => {
    expect(validateResourceIndex(validIndex({ adapters: [adapterEntry(), adapterEntry()] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ releases: [releaseEntry(), releaseEntry()] })).ok).toBe(false)
    expect(validateResourceIndex(validIndex({ releases: [releaseEntry(), releaseEntry({ channel: 'beta' })] })).ok).toBe(true)
    expect(validateResourceIndex(validIndex({ resources: [resourceEntry(), resourceEntry()] })).ok).toBe(false)
  })

  it('文本校验：非法 JSON / 超 2MB / 非法结构给出明确错误码；parse 版本抛错', () => {
    const bad = validateResourceIndexText('{not json')
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error.code).toBe('INVALID_JSON')

    const tooLarge = validateResourceIndexText(JSON.stringify(validIndex()) + ' '.repeat(2 * 1024 * 1024))
    expect(tooLarge.ok).toBe(false)
    if (!tooLarge.ok) expect(tooLarge.error.code).toBe('TOO_LARGE')

    const schemaErr = validateResourceIndexText(JSON.stringify({ schemaVersion: 1 }))
    expect(schemaErr.ok).toBe(false)
    if (!schemaErr.ok) expect(schemaErr.error.code).toBe('SCHEMA')

    expect(() => parseResourceIndexText('{}')).toThrow(ResourceManifestError)
  })
})
