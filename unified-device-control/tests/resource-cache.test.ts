import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ResourceCache, sha256Hex } from '../electron/main/resources/cache'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-resource-cache-'))
  dirs.push(dir)
  return dir
}
function tickClock(): () => Date {
  let tick = Date.parse('2026-12-20T00:00:00.000Z')
  return () => new Date((tick += 1000))
}
function payload(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}
function entryBytes(version: string): { bytes: Uint8Array; sha: string } {
  const bytes = payload('payload-' + version)
  return { bytes, sha: sha256Hex(bytes) }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('ResourceCache（本地缓存、完整性、回滚、容量）', () => {
  it('put 校验通过后落盘；get/list/currentVersion/previousVersion 正确', () => {
    const cache = new ResourceCache({ baseDir: tempDir(), clock: tickClock() })
    const v1 = entryBytes('1.0.0')
    const put = cache.put('atk.example', '1.0.0', v1.bytes, v1.sha, v1.bytes.byteLength)
    expect(put.ok).toBe(true)
    if (put.ok) {
      expect(put.meta.currentVersion).toBe('1.0.0')
      expect(put.meta.size).toBe(v1.bytes.byteLength)
      expect(put.meta.previousVersion).toBeUndefined()
    }
    expect(cache.currentVersion('atk.example')).toBe('1.0.0')
    expect(cache.previousVersion('atk.example')).toBeNull()
    const got = cache.get('atk.example')
    expect(got?.sha256).toBe(v1.sha)
    expect(new TextDecoder().decode(got?.bytes)).toBe('payload-1.0.0')
    expect(cache.get('atk.example', '1.0.0')?.version).toBe('1.0.0')
    expect(cache.get('atk.example', '9.9.9')).toBeNull()
    expect(cache.get('missing')).toBeNull()
    expect(cache.list()).toHaveLength(1)
  })

  it('put 拒绝：sha256 不符 / 大小不符 / 超大 / 非法 id 或 version；失败不落盘', () => {
    const dir = tempDir()
    const cache = new ResourceCache({ baseDir: dir, maxEntryBytes: 32, clock: tickClock() })
    const bytes = payload('hello')
    const sha = sha256Hex(bytes)
    const badSha = cache.put('atk.example', '1.0.0', bytes, 'f'.repeat(64), bytes.byteLength)
    expect(badSha.ok).toBe(false)
    if (!badSha.ok) expect(badSha.error.code).toBe('SHA256_MISMATCH')
    const badSize = cache.put('atk.example', '1.0.0', bytes, sha, bytes.byteLength + 1)
    expect(badSize.ok).toBe(false)
    if (!badSize.ok) expect(badSize.error.code).toBe('SIZE_MISMATCH')
    const tooLarge = cache.put('atk.example', '1.0.0', payload('x'.repeat(40)), sha256Hex(payload('x'.repeat(40))))
    expect(tooLarge.ok).toBe(false)
    if (!tooLarge.ok) expect(tooLarge.error.code).toBe('TOO_LARGE')
    const badId = cache.put('../evil', '1.0.0', bytes, sha)
    expect(badId.ok).toBe(false)
    if (!badId.ok) expect(badId.error.code).toBe('INVALID_ID')
    const badVersion = cache.put('atk.example', 'bad version', bytes, sha)
    expect(badVersion.ok).toBe(false)
    if (!badVersion.ok) expect(badVersion.error.code).toBe('INVALID_VERSION')
    expect(cache.list()).toHaveLength(0)
    expect(existsSync(join(dir, 'state.json'))).toBe(false)
  })

  it('更新保留 previous 供回滚；无 previous 时回滚失败', () => {
    const cache = new ResourceCache({ baseDir: tempDir(), clock: tickClock() })
    const v1 = entryBytes('1.0.0')
    const v2 = entryBytes('1.1.0')
    expect(cache.put('atk.example', '1.0.0', v1.bytes, v1.sha, v1.bytes.byteLength).ok).toBe(true)
    expect(cache.rollback('atk.example').ok).toBe(false)
    expect(cache.put('atk.example', '1.1.0', v2.bytes, v2.sha, v2.bytes.byteLength).ok).toBe(true)
    expect(cache.currentVersion('atk.example')).toBe('1.1.0')
    expect(cache.previousVersion('atk.example')).toBe('1.0.0')
    expect(cache.get('atk.example', '1.0.0')?.version).toBe('1.0.0')
    const rolled = cache.rollback('atk.example')
    expect(rolled.ok).toBe(true)
    expect(rolled.version).toBe('1.0.0')
    expect(rolled.previousVersion).toBe('1.1.0')
    expect(cache.currentVersion('atk.example')).toBe('1.0.0')
    expect(cache.get('atk.example')?.version).toBe('1.0.0')
    expect(cache.get('atk.example', '1.1.0')?.version).toBe('1.1.0')
    expect(cache.rollback('missing').ok).toBe(false)
  })

  it('内容损坏/缺文件时 get 返回 null；previous 损坏时 rollback 失败且不改 current', () => {
    const dir = tempDir()
    const cache = new ResourceCache({ baseDir: dir, clock: tickClock() })
    const v1 = entryBytes('1.0.0')
    const v2 = entryBytes('1.1.0')
    cache.put('atk.example', '1.0.0', v1.bytes, v1.sha, v1.bytes.byteLength)
    cache.put('atk.example', '1.1.0', v2.bytes, v2.sha, v2.bytes.byteLength)
    const filesDir = join(dir, 'files', 'atk.example')
    const files = readdirSync(filesDir)
    const currentFile = files.find((name) => name.includes('1.1.0'))
    const previousFile = files.find((name) => name.includes('1.0.0'))
    expect(currentFile).toBeDefined()
    expect(previousFile).toBeDefined()
    writeFileSync(join(filesDir, currentFile ?? ''), 'tampered')
    expect(cache.get('atk.example')).toBeNull()
    // 回滚 previous 被篡改 → 失败，current 保持 1.1.0
    writeFileSync(join(filesDir, previousFile ?? ''), 'tampered-old')
    const rolled = cache.rollback('atk.example')
    expect(rolled.ok).toBe(false)
    expect(rolled.error?.code).toBe('CORRUPT')
    expect(cache.currentVersion('atk.example')).toBe('1.1.0')
    // 目录被删 → get null
    rmSync(filesDir, { recursive: true, force: true })
    expect(cache.get('atk.example')).toBeNull()
  })

  it('state.json 损坏时改名 .corrupt-* 并回退空状态，随后可继续使用', () => {
    const dir = tempDir()
    const cache = new ResourceCache({ baseDir: dir, clock: tickClock() })
    const v1 = entryBytes('1.0.0')
    cache.put('atk.example', '1.0.0', v1.bytes, v1.sha, v1.bytes.byteLength)
    writeFileSync(join(dir, 'state.json'), '{broken', 'utf8')
    const reopened = new ResourceCache({ baseDir: dir, clock: tickClock() })
    expect(reopened.list()).toHaveLength(0)
    expect(readdirSync(dir).some((name) => name.startsWith('state.json.corrupt-'))).toBe(true)
    const put = reopened.put('atk.example', '1.0.0', v1.bytes, v1.sha, v1.bytes.byteLength)
    expect(put.ok).toBe(true)
    expect(new ResourceCache({ baseDir: dir, clock: tickClock() }).currentVersion('atk.example')).toBe('1.0.0')
  })

  it('容量策略：超出上限按 LRU 丢弃 previous；始终保留 current', () => {
    const dir = tempDir()
    // 缓存上限下限 1024B（构造器 Math.max(1024, maxBytes)）；用 400B 内容使 3 份超过 1024B
    const cache = new ResourceCache({ baseDir: dir, maxBytes: 1024, maxEntryBytes: 512, clock: tickClock() })
    const a1 = payload('a'.repeat(400))
    const a2 = payload('b'.repeat(400))
    const b1 = payload('c'.repeat(400))
    const c1 = payload('d'.repeat(400))
    cache.put('aaa', '1.0.0', a1, sha256Hex(a1))
    cache.put('aaa', '2.0.0', a2, sha256Hex(a2))
    expect(cache.previousVersion('aaa')).toBe('1.0.0')
    cache.put('bbb', '1.0.0', b1, sha256Hex(b1))
    // 1200 > 1024：最旧的 previous（aaa@1.0.0）被清理，aaa 仍保留 current 2.0.0
    expect(cache.previousVersion('aaa')).toBeNull()
    expect(cache.currentVersion('aaa')).toBe('2.0.0')
    expect(cache.get('aaa', '2.0.0')).not.toBeNull()
    expect(cache.get('aaa', '1.0.0')).toBeNull()
    expect(cache.get('bbb', '1.0.0')).not.toBeNull()
    // 只剩 current 时仍超出（80 + 40 = 120）：不删 current
    cache.put('ccc', '1.0.0', c1, sha256Hex(c1))
    expect(cache.get('aaa', '2.0.0')).not.toBeNull()
    expect(cache.get('bbb', '1.0.0')).not.toBeNull()
    expect(cache.get('ccc', '1.0.0')).not.toBeNull()
    expect(cache.snapshot().totalBytes).toBe(1200)
    // 旧 previous 文件已从磁盘删除
    const aaaDir = join(dir, 'files', 'aaa')
    expect(readdirSync(aaaDir).some((name) => name.includes('1.0.0'))).toBe(false)
    expect(statSync(join(aaaDir, readdirSync(aaaDir)[0] ?? '')).isFile()).toBe(true)
  })

  it('remove 删除条目与其文件；重新打开保持持久化', () => {
    const dir = tempDir()
    const cache = new ResourceCache({ baseDir: dir, clock: tickClock() })
    const v1 = entryBytes('1.0.0')
    const v2 = entryBytes('2.0.0')
    cache.put('atk.example', '1.0.0', v1.bytes, v1.sha, v1.bytes.byteLength)
    cache.put('atk.example', '2.0.0', v2.bytes, v2.sha, v2.bytes.byteLength)
    const reopened = new ResourceCache({ baseDir: dir, clock: tickClock() })
    expect(reopened.get('atk.example', '2.0.0')?.version).toBe('2.0.0')
    expect(reopened.get('atk.example', '1.0.0')?.version).toBe('1.0.0')
    expect(reopened.remove('atk.example')).toBe(true)
    expect(reopened.list()).toHaveLength(0)
    expect(reopened.remove('atk.example')).toBe(false)
    expect(existsSync(join(dir, 'files', 'atk.example'))).toBe(true) // 空目录可留，条目与文件已删
    expect(readdirSync(join(dir, 'files', 'atk.example'))).toHaveLength(0)
    expect(new ResourceCache({ baseDir: dir, clock: tickClock() }).currentVersion('atk.example')).toBeNull()
  })

  it('相同 id+version+sha 重复 put 视为命中（不产生 previous）且不破坏文件', () => {
    const cache = new ResourceCache({ baseDir: tempDir(), clock: tickClock() })
    const v1 = entryBytes('1.0.0')
    cache.put('atk.example', '1.0.0', v1.bytes, v1.sha)
    const again = cache.put('atk.example', '1.0.0', v1.bytes, v1.sha)
    expect(again.ok).toBe(true)
    expect(cache.previousVersion('atk.example')).toBeNull()
    expect(cache.get('atk.example')?.sha256).toBe(v1.sha)
    expect(readFileSync(join(cache.filesDir, 'atk.example', readdirSync(join(cache.filesDir, 'atk.example'))[0] ?? '')).byteLength).toBe(v1.bytes.byteLength)
  })
})
