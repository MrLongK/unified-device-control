import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ProfileError, ProfileStore } from '../electron/main/profile/store'
import { VERIFIED_CAPABILITIES } from '../electron/main/profile/capabilities'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-profiles-'))
  dirs.push(dir)
  return dir
}
function tickClock(): () => Date {
  let tick = Date.parse('2026-12-19T10:00:00.000Z')
  return () => new Date((tick += 1000))
}
const RS7_KEY = 'hid:373b:1044:atk-rs7-rgb'
const RS7_MODEL = 'atk.aero-rs7-rgb'
const CAPS = VERIFIED_CAPABILITIES[RS7_MODEL] ?? []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('C1 ProfileStore（本地档案、备份、导入导出）', () => {
  it('首次启用生成默认配置并持久化；重新加载后仍存在', () => {
    const dir = tempDir()
    const store = new ProfileStore(dir, tickClock())
    const record = store.ensureDefault(RS7_KEY, RS7_MODEL)
    expect(record.name).toBe('默认配置')
    expect(record.isDefault).toBe(true)
    expect(store.activeProfileFor(RS7_KEY)?.id).toBe(record.id)
    const reopened = new ProfileStore(dir, tickClock())
    const profiles = reopened.profilesFor(RS7_KEY)
    expect(profiles).toHaveLength(1)
    expect(profiles[0]?.id).toBe(record.id)
    expect(reopened.backupSettings().retain).toBe(7)
  })

  it('新建/重命名/复制/删除与名称规则', () => {
    const store = new ProfileStore(tempDir(), tickClock())
    store.ensureDefault(RS7_KEY, RS7_MODEL)
    const first = store.create(RS7_KEY, RS7_MODEL, '竞技', { 'keyboard.polling_rate': 2000 })
    expect(first.name).toBe('竞技')
    expect(first.values['keyboard.polling_rate']?.sync).toBe('pending')
    const dup = store.create(RS7_KEY, RS7_MODEL, '竞技', {})
    expect(dup.name).toBe('竞技 2')
    expect(store.rename(RS7_KEY, first.id, 'FPS').name).toBe('FPS')
    const copy = store.duplicate(RS7_KEY, first.id)
    expect(copy.name).toBe('FPS 副本')
    expect(copy.values['keyboard.polling_rate']?.value).toBe(2000)
    expect(() => store.rename(RS7_KEY, first.id, '')).toThrow(ProfileError)
    expect(() => store.remove(RS7_KEY, first.id)).not.toThrow()
    const remaining = store.profilesFor(RS7_KEY)
    expect(remaining.some((profile) => profile.id === copy.id)).toBe(true)
  })

  it('至少保留一个配置；删除默认/当前配置时自动转移', () => {
    const store = new ProfileStore(tempDir(), tickClock())
    const only = store.ensureDefault(RS7_KEY, RS7_MODEL)
    expect(() => store.remove(RS7_KEY, only.id)).toThrow('至少保留一个配置')
    const second = store.create(RS7_KEY, RS7_MODEL, '竞技', {})
    store.setActive(RS7_KEY, second.id)
    store.remove(RS7_KEY, only.id)
    const profiles = store.profilesFor(RS7_KEY)
    expect(profiles).toHaveLength(1)
    expect(profiles[0]?.isDefault).toBe(true)
    expect(store.activeProfileFor(RS7_KEY)?.id).toBe(second.id)
  })

  it('setDefault 唯一；setActive 将值标为 pending；settleValue 记录回读结果', () => {
    const store = new ProfileStore(tempDir(), tickClock())
    store.ensureDefault(RS7_KEY, RS7_MODEL)
    const second = store.create(RS7_KEY, RS7_MODEL, '竞技', {})
    store.setDefault(RS7_KEY, second.id)
    expect(store.profilesFor(RS7_KEY).filter((profile) => profile.isDefault)).toHaveLength(1)
    expect(store.find(RS7_KEY, second.id)?.isDefault).toBe(true)
    store.setActive(RS7_KEY, second.id)
    store.setValue(RS7_KEY, 'keyboard.polling_rate', 2000)
    expect(store.activeProfileFor(RS7_KEY)?.values['keyboard.polling_rate']?.sync).toBe('pending')
    store.settleValue(RS7_KEY, second.id, 'keyboard.polling_rate', 'applied')
    const applied = store.find(RS7_KEY, second.id)?.values['keyboard.polling_rate']
    expect(applied?.sync).toBe('applied')
    expect(applied?.appliedAt).toBeTruthy()
    store.setActive(RS7_KEY, second.id)
    expect(store.find(RS7_KEY, second.id)?.values['keyboard.polling_rate']?.sync).toBe('pending')
  })

  it('备份：记录、按保留份数裁剪、恢复（含版本校验）', () => {
    const dir = tempDir()
    const store = new ProfileStore(dir, tickClock())
    store.ensureDefault(RS7_KEY, RS7_MODEL)
    store.setValue(RS7_KEY, 'keyboard.polling_rate', 2000)
    const first = store.createBackup('change')
    expect(first?.profileCount).toBe(1)
    store.updateBackupSettings({ retain: 2 })
    store.setValue(RS7_KEY, 'keyboard.polling_rate', 4000)
    store.createBackup('change')
    store.setValue(RS7_KEY, 'keyboard.polling_rate', 8000)
    store.createBackup('change')
    const backups = store.listBackups()
    expect(backups).toHaveLength(2)
    const backupFiles = readdirSync(join(dir, 'profile-backups'))
    expect(backupFiles).toHaveLength(2)
    // 保留最近 2 份：最早的备份（2000）已被裁剪；恢复较早的保留备份（值为 4000）并标为 pending
    const older = backups[1]
    expect(older).toBeDefined()
    store.restoreBackup(older?.id ?? '')
    const restored = store.activeProfileFor(RS7_KEY)?.values['keyboard.polling_rate']
    expect(restored?.value).toBe(4000)
    expect(restored?.sync).toBe('pending')
    expect(() => store.restoreBackup('missing.json')).toThrow(ProfileError)
    writeFileSync(join(dir, 'profile-backups', 'backup-bad.json'), '{"schemaVersion": 9}', 'utf8')
    expect(() => store.restoreBackup('backup-bad.json')).toThrow('备份版本不兼容')
  })

  it('导出/导入校验：格式、版本、型号、能力与取值', () => {
    const store = new ProfileStore(tempDir(), tickClock())
    store.ensureDefault(RS7_KEY, RS7_MODEL)
    store.setValue(RS7_KEY, 'keyboard.polling_rate', 4000)
    const text = store.exportText(RS7_KEY, undefined, { modelId: RS7_MODEL, brand: 'ATK' })
    const parsed = JSON.parse(text) as { format: string; schemaVersion: number; device: { modelId: string }; profile: { values: Record<string, number> } }
    expect(parsed.format).toBe('kmhub-profile')
    expect(parsed.schemaVersion).toBe(1)
    expect(parsed.device.modelId).toBe(RS7_MODEL)
    expect(parsed.profile.values['keyboard.polling_rate']).toBe(4000)

    const imported = store.importText(RS7_MODEL, text, CAPS)
    expect(imported.values['keyboard.polling_rate']).toBe(4000)

    expect(() => store.importText(RS7_MODEL, 'not-json', CAPS)).toThrow('文件不是有效的配置 JSON')
    expect(() => store.importText('other.model', text, CAPS)).toThrow('设备型号不匹配')
    expect(() => store.importText(RS7_MODEL, JSON.stringify({ ...parsed, format: 'other' }), CAPS)).toThrow('不是 KM Hub 配置档案')
    expect(() => store.importText(RS7_MODEL, JSON.stringify({ ...parsed, schemaVersion: 2 }), CAPS)).toThrow('配置版本不兼容')
    expect(() => store.importText(RS7_MODEL, JSON.stringify({ ...parsed, profile: { name: 'x', values: { 'mouse.dpi': 800 } } }), CAPS)).toThrow('未验证的能力')
    expect(() => store.importText(RS7_MODEL, JSON.stringify({ ...parsed, profile: { name: 'x', values: { 'keyboard.polling_rate': 500 } } }), CAPS)).toThrow('不在允许范围')
    expect(() => store.importText(RS7_MODEL, JSON.stringify({ ...parsed, profile: { name: 'x', values: { 'keyboard.polling_rate': '2000' } } }), CAPS)).toThrow('配置内容不合法')
  })

  it('P1 回归：readBackup 校验读取不改文件；applyBackup 应用内存快照；缺失/损坏不删除既有备份', () => {
    const dir = tempDir()
    const store = new ProfileStore(dir, tickClock())
    store.ensureDefault(RS7_KEY, RS7_MODEL)
    store.setValue(RS7_KEY, 'keyboard.polling_rate', 2000)
    const backup = store.createBackup('change')
    expect(backup).not.toBeNull()
    const before = readdirSync(join(dir, 'profile-backups'))
    // 读取不修改状态与备份文件
    const payload = store.readBackup(backup?.id ?? '')
    expect(payload.profiles).toHaveLength(1)
    expect(readdirSync(join(dir, 'profile-backups'))).toEqual(before)
    expect(() => store.readBackup('missing.json')).toThrow('备份不存在')
    expect(readdirSync(join(dir, 'profile-backups'))).toEqual(before)
    writeFileSync(join(dir, 'profile-backups', 'backup-broken.json'), '{oops', 'utf8')
    expect(() => store.readBackup('backup-broken.json')).toThrow('备份文件损坏')
    expect(readdirSync(join(dir, 'profile-backups'))).toContain(backup?.id ?? '')
    // 应用内存快照后可再次 backup（恢复前）而不会丢目标
    store.setValue(RS7_KEY, 'keyboard.polling_rate', 1000)
    store.createBackup('manual')
    store.applyBackup(payload)
    expect(store.activeProfileFor(RS7_KEY)?.values['keyboard.polling_rate']?.value).toBe(2000)
  })

  it('导入限制：超过 256KB 或字段超过 50 项时拒绝并给出短错误', () => {
    const store = new ProfileStore(tempDir(), tickClock())
    store.ensureDefault(RS7_KEY, RS7_MODEL)
    expect(() => store.importText(RS7_MODEL, 'x'.repeat(256 * 1024 + 16), CAPS)).toThrow('配置文件过大（上限 256 KB）')
    const values = Object.fromEntries(Array.from({ length: 51 }, (_, index) => [`k${index}`, 1000]))
    const payload = JSON.stringify({
      format: 'kmhub-profile',
      schemaVersion: 1,
      device: { modelId: RS7_MODEL, brand: 'ATK' },
      profile: { name: '大配置', values },
    })
    expect(() => store.importText(RS7_MODEL, payload, CAPS)).toThrow('配置字段过多（上限 50 项）')
  })

  it('损坏的档案文件被移走并回退为空状态，不阻断启动', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'profiles.json'), '{broken', 'utf8')
    const store = new ProfileStore(dir, tickClock())
    expect(store.profilesFor(RS7_KEY)).toHaveLength(0)
    expect(readdirSync(dir).some((name) => name.includes('.corrupt-'))).toBe(true)
    const record = store.ensureDefault(RS7_KEY, RS7_MODEL)
    expect(store.profilesFor(RS7_KEY)).toHaveLength(1)
    const saved = JSON.parse(readFileSync(join(dir, 'profiles.json'), 'utf8')) as { profiles: unknown[] }
    expect(saved.profiles).toHaveLength(1)
    expect(record.id).toBeTruthy()
  })
})
