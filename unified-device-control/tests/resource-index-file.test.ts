import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseResourceIndexText } from '../electron/main/resources/manifest'
import { importAdapterManifest } from '../electron/main/adapter-registry/import'
import { sha256Hex } from '../electron/main/resources/cache'

const ROOT = join(__dirname, '..')

describe('仓库侧 resources/index.json 与示例 manifest 一致性', () => {
  it('resources/index.json 是合法索引；resources[] 条目与实际文件 sha256/size 一致', () => {
    const text = readFileSync(join(ROOT, 'resources', 'index.json'), 'utf8')
    const index = parseResourceIndexText(text)
    expect(index.schemaVersion).toBe(1)
    expect(index.adapters).toEqual([])
    expect(index.releases).toEqual([])
    expect(index.resources?.length).toBe(1)
    for (const entry of index.resources ?? []) {
      const bytes = readFileSync(join(ROOT, entry.path))
      expect(sha256Hex(bytes)).toBe(entry.sha256)
      expect(bytes.byteLength).toBe(entry.size)
    }
  })

  it('示例 manifest 可通过导入校验（含写入提示）；它不是可安装适配器（索引 adapters 为空）', () => {
    const manifestText = readFileSync(join(ROOT, 'resources', 'examples', 'adapter-manifest.example.json'), 'utf8')
    const imported = importAdapterManifest(manifestText)
    expect(imported.ok).toBe(true)
    if (imported.ok) {
      expect(imported.preview.manifest.driver.id).toBe('atk.rs7-rgb.keyboard')
      expect(imported.preview.warnings.some((w) => w.includes('授权适配器不等于获得写入许可'))).toBe(true)
    }
    const index = parseResourceIndexText(readFileSync(join(ROOT, 'resources', 'index.json'), 'utf8'))
    expect(index.adapters).toHaveLength(0)
    expect(index.resources?.[0]?.path).toBe('resources/examples/adapter-manifest.example.json')
  })
})
