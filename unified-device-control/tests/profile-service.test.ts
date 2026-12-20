import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { CapabilityValue, IdentityResult, WriteAndVerifyResult, WriteCapabilityInput } from '../electron/shared/contracts'
import { ProfileService } from '../electron/main/profile/service'
import { ProfileStore } from '../electron/main/profile/store'

const RS7_KEY = 'hid:373b:1044:atk-rs7-rgb'
const RS7_MODEL = 'atk.aero-rs7-rgb'
const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kmhub-profile-svc-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tickClock(): () => Date {
  let tick = Date.parse('2026-12-19T10:00:00.000Z')
  return () => new Date((tick += 1000))
}

class FakeKeyboard {
  value = 1000
  writes: number[] = []
  mode: 'ok' | 'mismatch' | 'reject' | 'throw' = 'ok'

  readReportRate(): Promise<CapabilityValue> {
    return Promise.resolve({ capabilityId: 'keyboard.polling_rate', kind: 'numeric', value: this.value, readAt: new Date().toISOString(), verified: true })
  }

  writeReportRate(input: WriteCapabilityInput): Promise<WriteAndVerifyResult> {
    const target = input.value as number
    this.writes.push(target)
    const base = { deviceKey: input.deviceKey, capabilityId: 'keyboard.polling_rate' as const, requestedValue: target }
    if (this.mode === 'throw') return Promise.reject(new Error('模拟传输异常'))
    if (this.mode === 'reject') {
      return Promise.resolve({ ...base, status: 'rejected' as const, errorCode: 'DEVICE_NOT_VERIFIED' as const, message: '能力未验证' })
    }
    if (this.mode === 'mismatch') {
      return Promise.resolve({ ...base, status: 'mismatch' as const, beforeValue: this.value, readbackValue: this.value, errorCode: 'READBACK_MISMATCH' as const, message: '回读不一致' })
    }
    const before = this.value
    this.value = target
    return Promise.resolve({ ...base, status: 'verified' as const, beforeValue: before, readbackValue: target, message: '写入成功并回读一致', verifiedAt: new Date().toISOString() })
  }
}

function identityMap(connected: boolean, deviceKey = RS7_KEY): () => Promise<IdentityResult[]> {
  return () =>
    Promise.resolve(
      connected
        ? [{
            deviceKey,
            status: 'identified',
            modelId: RS7_MODEL,
            candidateCount: 1,
            candidates: [],
            readOnly: true,
            writeAllowed: true,
            note: 'fake',
          }]
        : [],
    )
}

function createService(keyboard: FakeKeyboard, connected: boolean, deviceKey = RS7_KEY): { service: ProfileService; emitted: string[] } {
  const emitted: string[] = []
  const service = new ProfileService({
    store: new ProfileStore(tempDir(), tickClock()),
    identity: { map: identityMap(connected, deviceKey) },
    keyboard,
    emit: (deviceKey) => emitted.push(deviceKey),
  })
  return { service, emitted }
}

function activeProfile(snapshot: Awaited<ReturnType<ProfileService['snapshot']>>): {
  status: string
  value: { value: number | boolean; sync: string; error?: string } | undefined
  id: string
  name: string
} {
  const device = snapshot.devices.find((item) => item.deviceKey === RS7_KEY)
  const active = device?.profiles.find((profile) => profile.isActive)
  const value = active?.values.find((item) => item.capabilityId === 'keyboard.polling_rate')
  return {
    status: active?.status ?? 'missing',
    value: value ? { value: value.value, sync: value.sync, ...(value.error ? { error: value.error } : {}) } : undefined,
    id: active?.id ?? '',
    name: active?.name ?? '',
  }
}

describe('C1 ProfileService（伪键盘/伪身份，不触达真实设备）', () => {
  it('首次快照生成默认配置；连接状态来自身份解析', async () => {
    const { service } = createService(new FakeKeyboard(), true)
    const snapshot = await service.snapshot()
    const device = snapshot.devices.find((item) => item.deviceKey === RS7_KEY)
    expect(device?.displayName).toBe('ATK RS7 RGB')
    expect(device?.connected).toBe(true)
    expect(device?.capability).toMatchObject({ id: 'keyboard.polling_rate', label: '回报率', unit: 'hz' })
    expect(device?.profiles).toHaveLength(1)
    expect(device?.profiles[0]?.name).toBe('默认配置')
    expect(device?.profiles[0]?.isActive).toBe(true)
    // 全新电脑/无设备：不应凭空播种开发机型号的档案（跨电脑数据隔离）
    const offline = await createService(new FakeKeyboard(), false).service.snapshot()
    expect(offline.devices.find((item) => item.deviceKey === RS7_KEY)).toBeUndefined()
    expect(offline.devices).toEqual([])
  })

  it('已有档案的设备在断开后仍保留可见（不删除用户配置与历史资料）', async () => {
    const keyboard = new FakeKeyboard()
    let connected = true
    const service = new ProfileService({
      store: new ProfileStore(tempDir(), tickClock()),
      identity: { map: () => identityMap(connected)() },
      keyboard,
      emit: () => undefined,
    })
    const connectedSnap = await service.snapshot()
    expect(connectedSnap.devices.find((item) => item.deviceKey === RS7_KEY)?.connected).toBe(true)

    connected = false
    const offlineSnap = await service.snapshot()
    const device = offlineSnap.devices.find((item) => item.deviceKey === RS7_KEY)
    expect(device?.connected).toBe(false)
    expect(device?.profiles.length).toBeGreaterThan(0)
  })

  it('选择档位 → 自动保存并自动写入 → 回读确认 → 状态已应用', async () => {
    const keyboard = new FakeKeyboard()
    const { service, emitted } = createService(keyboard, true)
    const result = await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    expect(result.ok).toBe(true)
    expect(result.message).toBe('已应用到设备')
    expect(result.result?.status).toBe('verified')
    expect(result.result?.readbackValue).toBe(2000)
    expect(keyboard.value).toBe(2000)
    expect(keyboard.writes).toEqual([2000])
    const state = activeProfile(result.snapshot)
    expect(state.status).toBe('applied')
    expect(state.value).toMatchObject({ value: 2000, sync: 'applied' })
    expect(result.snapshot.backups.length).toBe(1)
    expect(emitted).toContain(RS7_KEY)
  })

  it('断开时保存为待同步；重连后自动写入', async () => {
    const keyboard = new FakeKeyboard()
    let connected = false
    const emitted: string[] = []
    const service = new ProfileService({
      store: new ProfileStore(tempDir(), tickClock()),
      identity: { map: () => identityMap(connected)() },
      keyboard,
      emit: (deviceKey) => emitted.push(deviceKey),
    })
    const saved = await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    expect(saved.ok).toBe(true)
    expect(saved.message).toBe('已保存，等待设备连接')
    expect(saved.result).toBeNull()
    expect(keyboard.writes).toEqual([])
    expect(activeProfile(saved.snapshot).status).toBe('pending')

    connected = true
    await service.syncOnReconnect([RS7_KEY])
    expect(keyboard.writes).toEqual([2000])
    expect(keyboard.value).toBe(2000)
    const after = await service.snapshot()
    expect(activeProfile(after).status).toBe('applied')
    expect(activeProfile(after).value).toMatchObject({ value: 2000, sync: 'applied' })
    expect(emitted.length).toBeGreaterThanOrEqual(2)
  })

  it('回读不一致：标记失败并保留提示；重试成功后恢复已应用', async () => {
    const keyboard = new FakeKeyboard()
    keyboard.mode = 'mismatch'
    const { service } = createService(keyboard, true)
    const failed = await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    expect(failed.ok).toBe(false)
    expect(failed.message).toBe('回读不一致，已恢复原值')
    expect(activeProfile(failed.snapshot).status).toBe('failed')
    expect(activeProfile(failed.snapshot).value?.error).toBe('回读不一致')
    expect(activeProfile(failed.snapshot).value?.value).toBe(2000)

    keyboard.mode = 'ok'
    const retried = await service.syncPending(RS7_KEY)
    expect(retried.ok).toBe(true)
    expect(retried.message).toBe('已应用到设备')
    expect(keyboard.value).toBe(2000)
    expect(activeProfile(retried.snapshot).status).toBe('applied')
  })

  it('非法取值与未验证能力被拒绝，不写设备', async () => {
    const keyboard = new FakeKeyboard()
    const { service } = createService(keyboard, true)
    const badRate = await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 500 })
    expect(badRate.ok).toBe(false)
    expect(badRate.message).toBe('取值不在允许范围')
    const badCap = await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'mouse.dpi', value: 800 })
    expect(badCap.ok).toBe(false)
    expect(badCap.message).toBe('该能力尚未通过验证，不能保存')
    const wrongDevice = await service.setValue({ deviceKey: 'hid:373b:101b:atk-mouse-8k-dongle', capabilityId: 'keyboard.polling_rate', value: 2000 })
    expect(wrongDevice.ok).toBe(false)
    expect(keyboard.writes).toEqual([])
  })

  it('新建配置复制当前参数；应用配置自动写入设备', async () => {
    const keyboard = new FakeKeyboard()
    const { service } = createService(keyboard, true)
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    const created = await service.create(RS7_KEY, '竞技')
    expect(created.ok).toBe(true)
    expect(created.message).toBe('已创建配置')
    const device = created.snapshot.devices.find((item) => item.deviceKey === RS7_KEY)
    const gaming = device?.profiles.find((profile) => profile.name === '竞技')
    expect(gaming?.isDefault).toBe(false)
    expect(gaming?.values[0]?.value).toBe(2000)
    expect(gaming?.status).toBe('local-only')

    const activated = await service.activate(RS7_KEY, gaming?.id ?? '')
    expect(activated.ok).toBe(true)
    expect(activated.message).toBe('已切换并应用到设备')
    expect(activeProfile(activated.snapshot).name).toBe('竞技')
    expect(activeProfile(activated.snapshot).status).toBe('applied')

    const renamed = await service.rename(RS7_KEY, gaming?.id ?? '', 'FPS')
    expect(renamed.ok).toBe(true)
    const dup = await service.duplicate(RS7_KEY, gaming?.id ?? '')
    expect(dup.ok).toBe(true)
    const setDefault = await service.setDefault(RS7_KEY, gaming?.id ?? '')
    expect(setDefault.ok).toBe(true)
    expect(setDefault.snapshot.devices.find((item) => item.deviceKey === RS7_KEY)?.profiles.find((p) => p.id === gaming?.id)?.isDefault).toBe(true)
    const removed = await service.remove(RS7_KEY, gaming?.id ?? '')
    expect(removed.ok).toBe(true)
    expect(activeProfile(removed.snapshot).name).not.toBe('FPS')
  })

  it('导入导出：型号不匹配拒绝；成功导入生成新配置；恢复备份自动回写并保留恢复前备份', async () => {
    const keyboard = new FakeKeyboard()
    const { service } = createService(keyboard, true)
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    const exported = service.exportProfileText({ deviceKey: RS7_KEY })
    expect(exported.fileName).toBe('ATK-默认配置.json')

    const imported = await service.importProfile(RS7_KEY, exported.text)
    expect(imported.ok).toBe(true)
    expect(imported.message).toBe('已导入配置')
    const profiles = imported.snapshot.devices.find((item) => item.deviceKey === RS7_KEY)?.profiles ?? []
    expect(profiles.some((profile) => profile.name === '默认配置 2')).toBe(true)
    const importedProfile = profiles.find((profile) => profile.name === '默认配置 2')
    expect(importedProfile?.values[0]?.value).toBe(2000)
    expect(importedProfile?.status).toBe('local-only')

    const wrong = exported.text.replace(RS7_MODEL, 'atk.other-model')
    const rejected = await service.importProfile(RS7_KEY, wrong)
    expect(rejected.ok).toBe(false)
    expect(rejected.message).toBe('设备型号不匹配，未导入')

    // 继续写入 4000（产生新备份），然后恢复较早备份（值为 2000），应自动回写设备 2000
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 4000 })
    const beforeRestore = await service.snapshot()
    const oldest = beforeRestore.backups[beforeRestore.backups.length - 1]
    expect(oldest).toBeDefined()
    const restored = await service.restore(oldest?.id ?? '')
    expect(restored.ok).toBe(true)
    expect(restored.message).toBe('已恢复备份并应用到设备')
    expect(activeProfile(restored.snapshot).value?.value).toBe(2000)
    expect(activeProfile(restored.snapshot).status).toBe('applied')
    expect(keyboard.value).toBe(2000)
    expect(restored.snapshot.backups.length).toBeGreaterThan(beforeRestore.backups.length)
  })

  it('P1 回归：保留份数已满时恢复最旧备份成功（先读入内存再创建恢复前备份）', async () => {
    const keyboard = new FakeKeyboard()
    const { service } = createService(keyboard, true)
    await service.updateBackupSettings({ retain: 2, periodic: false })
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 1000 })
    const full = await service.snapshot()
    expect(full.backups).toHaveLength(2)
    const oldest = full.backups[1]
    expect(oldest).toBeDefined()
    const restored = await service.restore(oldest?.id ?? '')
    expect(restored.ok).toBe(true)
    expect(restored.message).toBe('已恢复备份并应用到设备')
    // 最旧备份内容是首次写入 2000 后的状态；恢复前备份的裁剪可能删除目标文件，但内存快照可用
    expect(activeProfile(restored.snapshot).value?.value).toBe(2000)
    expect(keyboard.value).toBe(2000)
    expect(restored.snapshot.backups).toHaveLength(2)
  })

  it('P1 回归：retain=1 且列表满时恢复唯一备份成功', async () => {
    const keyboard = new FakeKeyboard()
    const { service } = createService(keyboard, true)
    await service.updateBackupSettings({ retain: 1, periodic: false })
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 1000 })
    const full = await service.snapshot()
    expect(full.backups).toHaveLength(1)
    const only = full.backups[0]
    expect(only).toBeDefined()
    const restored = await service.restore(only?.id ?? '')
    expect(restored.ok).toBe(true)
    expect(restored.message).toBe('已恢复备份并应用到设备')
    expect(activeProfile(restored.snapshot).value?.value).toBe(1000)
    expect(keyboard.value).toBe(1000)
    expect(restored.snapshot.backups).toHaveLength(1)
  })

  it('P1 回归：目标备份不存在时提示且不创建/不删除任何备份', async () => {
    const keyboard = new FakeKeyboard()
    const { service } = createService(keyboard, true)
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    const before = await service.snapshot()
    const failed = await service.restore('backup-missing.json')
    expect(failed.ok).toBe(false)
    expect(failed.message).toBe('备份不存在')
    expect(failed.snapshot.backups.map((item) => item.id)).toEqual(before.backups.map((item) => item.id))
    expect(activeProfile(failed.snapshot).value?.value).toBe(2000)
  })

  it('备份设置可更新；定期备份只在有变化时生成', async () => {
    const keyboard = new FakeKeyboard()
    const { service } = createService(keyboard, true)
    await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    const updated = await service.updateBackupSettings({ retain: 3, intervalMinutes: 15, periodic: true })
    expect(updated.ok).toBe(true)
    expect(updated.snapshot.backupSettings).toMatchObject({ retain: 3, intervalMinutes: 15 })
    const before = updated.snapshot.backups.length
    service.periodicTick()
    const afterFirst = await service.snapshot()
    expect(afterFirst.backups.length).toBe(before + 1)
    expect(afterFirst.backups[0]?.reason).toBe('periodic')
    service.periodicTick()
    const afterSecond = await service.snapshot()
    expect(afterSecond.backups.length).toBe(before + 1)
  })

  it('写入抛错时标记失败且不影响后续重试', async () => {
    const keyboard = new FakeKeyboard()
    keyboard.mode = 'throw'
    const { service } = createService(keyboard, true)
    const failed = await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
    expect(failed.ok).toBe(false)
    expect(failed.message).toBe('同步失败，请重试')
    expect(activeProfile(failed.snapshot).status).toBe('failed')
    keyboard.mode = 'ok'
    const retried = await service.syncPending(RS7_KEY)
    expect(retried.ok).toBe(true)
    expect(keyboard.value).toBe(2000)
  })

  describe('激活：自动切换专用 activateForAutomation', () => {
    it('已连接：切到目标配置并写入成功；不生成更改时备份', async () => {
      const keyboard = new FakeKeyboard()
      const { service, emitted } = createService(keyboard, true)
      await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
      const created = await service.create(RS7_KEY, '竞技')
      const gaming = created.snapshot.devices.find((item) => item.deviceKey === RS7_KEY)?.profiles.find((p) => p.name === '竞技')
      expect(gaming).toBeDefined()
      await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 1000 })
      const before = await service.snapshot()
      const backupsBefore = before.backups.length
      const beforeWrites = keyboard.writes.length
      const ok = await service.activateForAutomation(RS7_KEY, gaming?.id ?? '')
      expect(ok).toBe(true)
      expect(keyboard.value).toBe(2000)
      expect(keyboard.writes.slice(beforeWrites)).toEqual([2000])
      const after = await service.snapshot()
      const active = activeProfile(after)
      expect(active.name).toBe('竞技')
      expect(active.status).toBe('applied')
      expect(active.value).toMatchObject({ value: 2000, sync: 'applied' })
      expect(after.backups.length).toBe(backupsBefore)
      expect(emitted).toContain(RS7_KEY)
    })

    it('已连接但写入失败：返回 false，活动配置回退到切换前', async () => {
      const keyboard = new FakeKeyboard()
      const { service } = createService(keyboard, true)
      await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
      const created = await service.create(RS7_KEY, '竞技')
      const gaming = created.snapshot.devices.find((item) => item.deviceKey === RS7_KEY)?.profiles.find((p) => p.name === '竞技')
      await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 1000 })
      keyboard.mode = 'mismatch'
      const ok = await service.activateForAutomation(RS7_KEY, gaming?.id ?? '')
      expect(ok).toBe(false)
      const after = await service.snapshot()
      expect(activeProfile(after).name).toBe('默认配置')
      expect(keyboard.value).toBe(1000)
    })

    it('未连接：本地切换（值等待同步）返回 true，不写设备', async () => {
      const keyboard = new FakeKeyboard()
      const { service } = createService(keyboard, false)
      const saved = await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
      expect(saved.ok).toBe(true)
      const created = await service.create(RS7_KEY, '竞技')
      const gaming = created.snapshot.devices.find((item) => item.deviceKey === RS7_KEY)?.profiles.find((p) => p.name === '竞技')
      expect(gaming).toBeDefined()
      const ok = await service.activateForAutomation(RS7_KEY, gaming?.id ?? '')
      expect(ok).toBe(true)
      expect(keyboard.writes).toEqual([])
      const after = await service.snapshot()
      expect(activeProfile(after).name).toBe('竞技')
      expect(activeProfile(after).status).toBe('pending')
      expect(activeProfile(after).value).toMatchObject({ value: 2000, sync: 'pending' })
    })

    it('已是活动配置且无待同步值：返回 true 不写入', async () => {
      const keyboard = new FakeKeyboard()
      const { service } = createService(keyboard, true)
      await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
      const snap = await service.snapshot()
      const activeId = snap.devices.find((item) => item.deviceKey === RS7_KEY)?.activeProfileId ?? ''
      const beforeWrites = keyboard.writes.length
      expect(await service.activateForAutomation(RS7_KEY, activeId)).toBe(true)
      expect(keyboard.writes.length).toBe(beforeWrites)
    })

    it('未知设备/未知配置：返回 false 且不改变活动配置', async () => {
      const keyboard = new FakeKeyboard()
      const { service } = createService(keyboard, true)
      await service.setValue({ deviceKey: RS7_KEY, capabilityId: 'keyboard.polling_rate', value: 2000 })
      expect(await service.activateForAutomation('hid:unknown', 'p')).toBe(false)
      expect(await service.activateForAutomation(RS7_KEY, 'profile-missing')).toBe(false)
      const after = await service.snapshot()
      expect(activeProfile(after).name).toBe('默认配置')
      expect(keyboard.writes).toEqual([2000])
    })
  })
})
