import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import {
  Updater,
  compareSemver,
  isNewerVersion,
  parseLatestRelease,
  parseLatestReleaseText,
  INSTALLER_FILE_PREFIX,
  type UpdateOpener,
} from '../electron/main/updates/updater'
import type { ResourceFetch, FetchResult } from '../electron/main/resources/client'
import { DEFAULT_RESOURCE_BASE_URL } from '../electron/main/resources/manifest'
import type { LatestRelease } from '../electron/main/updates/updater'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-updater-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const BASE = DEFAULT_RESOURCE_BASE_URL
const LATEST_URL = BASE + 'resources/release/latest.json'
function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}
function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}
interface ReleasePlan {
  latest?: { ok: true; body: string | Record<string, unknown> } | { ok: false; error?: string; offline?: boolean }
  files?: Record<string, { ok: true; body: Uint8Array } | { ok: false; error?: string; offline?: boolean }>
}
function makeFetch(plan: ReleasePlan): { fetchImpl: ResourceFetch; calls: string[] } {
  const calls: string[] = []
  const fetchImpl: ResourceFetch = (url): Promise<FetchResult> => {
    calls.push(url)
    let result: FetchResult
    if (url === LATEST_URL) {
      const latest = plan.latest ?? { ok: false, error: '未配置', offline: true }
      if (!latest.ok) {
        result = { ok: false, error: latest.error ?? 'fail', ...(latest.offline !== undefined ? { offline: latest.offline } : {}) }
      } else {
        const body = typeof latest.body === 'string' ? encode(latest.body) : encode(JSON.stringify(latest.body))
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

function release(overrides: Partial<LatestRelease> = {}): LatestRelease {
  return {
    version: '0.2.0',
    notes: '修复若干问题',
    url: BASE + 'releases/KM-Hub-Setup-0.2.0.exe',
    sha256: 'a'.repeat(64),
    size: 2048,
    minAppVersion: '0.1.0',
    ...overrides,
  }
}

function createUpdater(plan: ReleasePlan, dir = tempDir()): { updater: Updater; dir: string; calls: string[] } {
  const { fetchImpl, calls } = makeFetch(plan)
  return { updater: new Updater({ fetchImpl, updatesDir: dir }), dir, calls }
}

describe('主程序更新信息解析（updates/updater.ts）', () => {
  it('解析合法 latest release；未知字段/非法 URL/sha256/版本/大小被拒', () => {
    const valid = parseLatestRelease(release())
    expect(valid.ok).toBe(true)
    if (valid.ok) expect(valid.release.version).toBe('0.2.0')
    expect(parseLatestReleaseText(JSON.stringify(release({ channel: 'stable', platform: 'win32-x64' }))).ok).toBe(true)

    expect(parseLatestRelease({ ...release(), extra: true }).ok).toBe(false)
    expect(parseLatestRelease(release({ url: 'http://raw.githubusercontent.com/a.exe' })).ok).toBe(false)
    expect(parseLatestRelease(release({ url: 'https://evil.example/a.exe' })).ok).toBe(false)
    expect(parseLatestRelease(release({ sha256: 'A'.repeat(64) })).ok).toBe(false)
    expect(parseLatestRelease(release({ version: '0.2' })).ok).toBe(false)
    expect(parseLatestRelease(release({ size: 0 })).ok).toBe(false)
    expect(parseLatestRelease(release({ size: 512 * 1024 * 1024 + 1 })).ok).toBe(false)
    expect(parseLatestRelease(release({ notes: 'x'.repeat(4001) })).ok).toBe(false)
  })

  it('文本解析：非法 JSON / 超 2MB 拒绝', () => {
    const bad = parseLatestReleaseText('{oops')
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error.code).toBe('INVALID_JSON')
    const large = parseLatestReleaseText(JSON.stringify(release()) + ' '.repeat(2 * 1024 * 1024))
    expect(large.ok).toBe(false)
    if (!large.ok) expect(large.error.code).toBe('TOO_LARGE')
  })

  it('semver 比较与 isNewerVersion', () => {
    expect(compareSemver('0.2.0', '0.1.0')).toBe(1)
    expect(compareSemver('0.1.0', '0.2.0')).toBe(-1)
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0)
    expect(compareSemver('1.10.0', '1.9.0')).toBe(1)
    expect(isNewerVersion('0.2.0', '0.1.9')).toBe(true)
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false)
    expect(isNewerVersion('bad', '0.1.0')).toBe(false)
    expect(() => compareSemver('bad', '0.1.0')).toThrow()
  })
})

describe('Updater.checkForUpdate（自动检查：只看不下载）', () => {
  it('新版本且兼容 → available；记录状态；不下载任何安装包', async () => {
    const { updater, calls, dir } = createUpdater({ latest: { ok: true, body: release() } })
    const result = await updater.checkForUpdate('0.1.0')
    expect(result.status).toBe('available')
    if (result.status === 'available') {
      expect(result.release.version).toBe('0.2.0')
      expect(result.offline).toBe(false)
    }
    expect(calls).toEqual([LATEST_URL])
    const state = updater.getState()
    expect(state.lastCheckStatus).toBe('available')
    expect(state.lastAvailable?.version).toBe('0.2.0')
    expect(state.versions).toContain('0.2.0')
    expect(state.downloaded).toBeUndefined()
    expect(existsSync(join(dir, INSTALLER_FILE_PREFIX + '0.2.0.exe'))).toBe(false)
    expect(readdirSync(dir).filter((name) => name.endsWith('.exe'))).toHaveLength(0)
  })

  it('同版本 → up-to-date；当前版本高于最新 → up-to-date；minAppVersion 不满足 → incompatible 且不提示可用', async () => {
    const same = await createUpdater({ latest: { ok: true, body: release() } }).updater.checkForUpdate('0.2.0')
    expect(same.status).toBe('up-to-date')
    const ahead = await createUpdater({ latest: { ok: true, body: release() } }).updater.checkForUpdate('0.3.0')
    expect(ahead.status).toBe('up-to-date')

    const incompatibleUpdater = createUpdater({ latest: { ok: true, body: release({ minAppVersion: '0.5.0' }) } }).updater
    const incompatible = await incompatibleUpdater.checkForUpdate('0.1.0')
    expect(incompatible.status).toBe('incompatible')
    if (incompatible.status === 'incompatible') expect(incompatible.release.minAppVersion).toBe('0.5.0')
    expect(incompatibleUpdater.getState().lastAvailable).toBeUndefined()
    expect(incompatibleUpdater.getState().lastCheckStatus).toBe('incompatible')
  })

  it('离线：返回 offline 且不抛；之前发现过的可用版本作为 cachedAvailable 保留', async () => {
    const dir = tempDir()
    const first = createUpdater({ latest: { ok: true, body: release() } }, dir)
    expect((await first.updater.checkForUpdate('0.1.0')).status).toBe('available')

    const offline = createUpdater({ latest: { ok: false, error: '网络不可达', offline: true } }, dir)
    const result = await offline.updater.checkForUpdate('0.1.0')
    expect(result.status).toBe('offline')
    if (result.status === 'offline') {
      expect(result.error).toContain('网络不可达')
      expect(result.cachedAvailable?.version).toBe('0.2.0')
    }
    expect(offline.updater.getState().lastCheckStatus).toBe('offline')
    expect(offline.updater.getState().lastAvailable?.version).toBe('0.2.0')

    // 当前版本已是最新时，离线不再给 cachedAvailable
    const offline2 = createUpdater({ latest: { ok: false, error: '网络不可达', offline: true } }, dir)
    const result2 = await offline2.updater.checkForUpdate('0.2.0')
    expect(result2.status).toBe('offline')
    if (result2.status === 'offline') expect(result2.cachedAvailable).toBeUndefined()
  })

  it('HTTP 失败 → error；非法 latest → error；当前版本非法 → error；均不抛', async () => {
    const http = await createUpdater({ latest: { ok: false, error: 'HTTP 404', offline: false } }).updater.checkForUpdate('0.1.0')
    expect(http.status).toBe('error')
    const bad = await createUpdater({ latest: { ok: true, body: '{bad' } }).updater.checkForUpdate('0.1.0')
    expect(bad.status).toBe('error')
    if (bad.status === 'error') expect(bad.error).toContain('latest release 校验失败')
    const version = await createUpdater({ latest: { ok: true, body: release() } }).updater.checkForUpdate('v1')
    expect(version.status).toBe('error')
    expect(version.status === 'error' && version.error).toContain('版本号非法')
  })

  it('update-state.json 损坏时回退空状态并继续工作', async () => {
    const dir = tempDir()
    const first = createUpdater({ latest: { ok: true, body: release() } }, dir)
    await first.updater.checkForUpdate('0.1.0')
    writeFileSync(join(dir, 'update-state.json'), '{broken', 'utf8')
    const second = new Updater({ fetchImpl: makeFetch({ latest: { ok: true, body: release() } }).fetchImpl, updatesDir: dir })
    expect(second.getState().lastAvailable).toBeUndefined()
    expect((await second.checkForUpdate('0.1.0')).status).toBe('available')
    expect(readdirSync(dir).some((name) => name.startsWith('update-state.json.corrupt-'))).toBe(true)
  })
})

describe('Updater.downloadUpdate（需显式调用；校验 size+sha256；失败清理）', () => {
  function downloadFixture(version = '0.2.0'): { rel: LatestRelease; body: Uint8Array } {
    const body = encode('installer-binary-content-' + version)
    return {
      rel: release({ version, url: BASE + 'releases/KM-Hub-Setup-' + version + '.exe', sha256: sha256Hex(body), size: body.byteLength }),
      body,
    }
  }

  it('校验通过：写入 updatesDir/KM-Hub-Setup-<version>.exe；内容一致；记录 downloaded；不调用 opener', async () => {
    const { rel, body } = downloadFixture()
    const plan: ReleasePlan = { files: { [rel.url]: { ok: true, body } } }
    const { updater, dir } = createUpdater(plan)
    const result = await updater.downloadUpdate(rel)
    expect(result.ok).toBe(true)
    expect(result.path).toBe(join(dir, INSTALLER_FILE_PREFIX + '0.2.0.exe'))
    expect(result.sha256).toBe(rel.sha256)
    expect(result.size).toBe(body.byteLength)
    expect(existsSync(result.path ?? '')).toBe(true)
    expect(readFileSync(result.path ?? '')).toEqual(Buffer.from(body))
    const state = updater.getState()
    expect(state.downloaded?.version).toBe('0.2.0')
    expect(state.downloaded?.path).toBe(result.path)
    expect(state.downloaded?.sha256).toBe(rel.sha256)
    expect(readdirSync(dir).filter((name) => name.includes('.tmp-'))).toHaveLength(0)
  })

  it('sha256 不符：拒绝、不写入安装包、不清理旧下载记录；无残留临时文件', async () => {
    const good = downloadFixture('0.2.0')
    const dir = tempDir()
    // 先成功下载 0.2.0
    const first = createUpdater({ files: { [good.rel.url]: { ok: true, body: good.body } } }, dir)
    expect((await first.updater.downloadUpdate(good.rel)).ok).toBe(true)
    expect(first.updater.getState().downloaded?.version).toBe('0.2.0')

    // 再下载被篡改的 0.3.0：大小一致但 sha 不符
    const badBody = encode('installer-binary-content-0.3.0')
    const tampered = encode('installer-binary-content-0.3.0')
    const rel3 = release({ version: '0.3.0', url: BASE + 'releases/KM-Hub-Setup-0.3.0.exe', sha256: sha256Hex(tampered), size: badBody.byteLength })
    const second = createUpdater({ files: { [rel3.url]: { ok: true, body: encode('X'.repeat(tampered.byteLength)) } } }, dir)
    const failed = await second.updater.downloadUpdate(rel3)
    expect(failed.ok).toBe(false)
    expect(failed.error).toContain('sha256')
    expect(existsSync(join(dir, INSTALLER_FILE_PREFIX + '0.3.0.exe'))).toBe(false)
    expect(readdirSync(dir).filter((name) => name.includes('.tmp-'))).toHaveLength(0)
    // 旧下载记录仍在
    const state = second.updater.getState()
    expect(state.downloaded?.version).toBe('0.2.0')
    expect(existsSync(join(dir, INSTALLER_FILE_PREFIX + '0.2.0.exe'))).toBe(true)
  })

  it('大小不符 / 离线 / 非白名单 URL：拒绝且不抛', async () => {
    const { rel, body } = downloadFixture()
    const sizeFail = await createUpdater({ files: { [rel.url]: { ok: true, body } } }).updater.downloadUpdate({ ...rel, size: body.byteLength + 5 })
    expect(sizeFail.ok).toBe(false)
    expect(sizeFail.error).toContain('大小')

    const offline = await createUpdater({ files: { [rel.url]: { ok: false, error: '网络不可达', offline: true } } }).updater.downloadUpdate(rel)
    expect(offline.ok).toBe(false)
    expect(offline.offline).toBe(true)

    const evil = await createUpdater({ files: {} }).updater.downloadUpdate({ ...rel, url: 'https://evil.example/x.exe' })
    expect(evil.ok).toBe(false)
    expect(evil.error).toContain('白名单')
  })
})

describe('Updater.openInstaller（需显式调用；校验后交 opener，不静默安装）', () => {
  async function prepared(): Promise<{ updater: Updater; dir: string; downloaded: NonNullable<ReturnType<Updater['getState']>['downloaded']>; downloadedPath: string }> {
    const body = encode('installer-binary-content-0.2.0')
    const rel = release({ version: '0.2.0', url: BASE + 'releases/KM-Hub-Setup-0.2.0.exe', sha256: sha256Hex(body), size: body.byteLength })
    const dir = tempDir()
    const { updater } = createUpdater({ files: { [rel.url]: { ok: true, body } } }, dir)
    const result = await updater.downloadUpdate(rel)
    expect(result.ok).toBe(true)
    return { updater, dir, downloaded: updater.getState().downloaded as NonNullable<ReturnType<Updater['getState']>['downloaded']>, downloadedPath: result.path ?? '' }
  }

  it('校验通过 → 调用 opener(路径) 并记录 lastOpenedAt', async () => {
    const { updater, downloaded, downloadedPath } = await prepared()
    const opened: string[] = []
    const opener: UpdateOpener = (path) => {
      opened.push(path)
      return undefined
    }
    const result = await updater.openInstaller(downloaded, opener)
    expect(result.ok).toBe(true)
    expect(opened).toEqual([downloadedPath])
    expect(result.path).toBe(downloadedPath)
    expect(updater.getState().lastOpenedAt).toBeTruthy()
  })

  it('文件被篡改/缺失/路径越界：拒绝且不调用 opener', async () => {
    const { updater, downloaded, downloadedPath } = await prepared()
    let calls = 0
    const opener: UpdateOpener = () => { calls += 1; return undefined }

    writeFileSync(downloadedPath, 'tampered', 'utf8')
    const tampered = await updater.openInstaller(downloaded, opener)
    expect(tampered.ok).toBe(false)
    expect(tampered.error).toContain('校验失败')

    rmSync(downloadedPath, { force: true })
    const missing = await updater.openInstaller(downloaded, opener)
    expect(missing.ok).toBe(false)
    expect(missing.error).toContain('不存在')

    const outside = await updater.openInstaller({ ...downloaded, path: join(tempDir(), 'evil.exe') }, opener)
    expect(outside.ok).toBe(false)
    expect(outside.error).toContain('更新目录')
    expect(calls).toBe(0)
  })

  it('opener 返回错误字符串或抛错 → ok=false，不记录 openedAt', async () => {
    const { updater, downloaded } = await prepared()
    const stringFail = await updater.openInstaller(downloaded, () => '无法启动安装程序')
    expect(stringFail.ok).toBe(false)
    expect(stringFail.error).toContain('无法启动安装程序')
    expect(updater.getState().lastOpenedAt).toBeUndefined()

    const throwFail = await updater.openInstaller(downloaded, () => { throw new Error('boom') })
    expect(throwFail.ok).toBe(false)
    expect(throwFail.error).toContain('boom')
    expect(updater.getState().lastOpenedAt).toBeUndefined()
  })

  it('非函数 opener / 非法下载记录被拒', async () => {
    const { updater, downloaded } = await prepared()
    const noOpener = await updater.openInstaller(downloaded, undefined as unknown as UpdateOpener)
    expect(noOpener.ok).toBe(false)
    const bad = await updater.openInstaller({ ...downloaded, sha256: 'bad' }, () => undefined)
    expect(bad.ok).toBe(false)
  })
})
