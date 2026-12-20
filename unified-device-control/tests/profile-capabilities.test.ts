import { describe, expect, it } from 'vitest'
import { capabilityIdSchema } from '../electron/shared/contracts'
import {
  CAPABILITY_VERIFICATION,
  KEYBOARD_CAPABILITY_SPECS,
  VERIFIED_CAPABILITIES,
  capabilityVerificationOf,
  findProfileDevice,
  isCapabilityVerified,
  keyboardCapabilitySpec,
  profileDeviceDefs,
  validateCapabilityValue,
} from '../electron/main/profile/capabilities'

const RS7 = 'atk.aero-rs7-rgb'

describe('统一键盘能力注册与门禁（task-12）', () => {
  it('Profile 标量能力：RS7 当前仅 keyboard.polling_rate verified（改键/磁轴不进标量档案）', () => {
    const caps = VERIFIED_CAPABILITIES[RS7] ?? []
    expect(caps.map((cap) => cap.id)).toEqual(['keyboard.polling_rate'])
    expect(caps[0]).toMatchObject({ label: '回报率', kind: 'numeric', unit: 'hz' })
    expect(caps[0]?.options).toEqual([1000, 2000, 4000, 8000])
    // keymap 虽已 verified，但属于矩阵能力，不进 ProfileService 标量档案；磁轴同理
    for (const id of ['keyboard.keymap', 'keyboard.actuation', 'keyboard.rapid_trigger', 'keyboard.deadband']) {
      expect(caps.some((cap) => cap.id === id), id).toBe(false)
    }
  })

  it('能力语义目录：id 唯一、形态/读写字段合法；写入仅允许出现在 verified 能力上', () => {
    const ids = KEYBOARD_CAPABILITY_SPECS.map((spec) => spec.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const spec of KEYBOARD_CAPABILITY_SPECS) {
      expect(['scalar', 'matrix', 'feature', 'mapping']).toContain(spec.shape)
      expect(typeof spec.label).toBe('string')
      expect(spec.label.length).toBeGreaterThan(0)
      expect(typeof spec.note).toBe('string')
      expect(spec.note.length).toBeGreaterThan(0)
      const verification = capabilityVerificationOf(RS7, spec.id)
      // 写入门禁不变量：write=true 当且仅当该能力在 RS7 上已验证（E4 通过）
      expect(spec.write, `${spec.id} write 与验证等级不一致`).toBe(verification === 'verified')
      // 只读开放的能力必须有证据等级（不能是 unverified）
      if (spec.read) expect(verification === 'verified' || verification === 'researched' || verification === 'read-only').toBe(true)
      if (verification === 'verified') expect(spec.read).toBe(true)
      // 当前注册表：verified ⇔ 可写（仅限真机 E4 通过的 scalar/matrix/feature）
      if (spec.shape !== 'mapping') expect(verification === 'verified').toBe(spec.write)
    }
  })

  it('capabilityIdSchema 对齐：inSchema 标记与契约一致；keymap/actuation/rapid_trigger/deadband 均已入 schema；mt/tgl/rs/oks/aks 仅登记未入 schema', () => {
    for (const spec of KEYBOARD_CAPABILITY_SPECS) {
      const inSchema = capabilityIdSchema.safeParse(spec.id).success
      expect(inSchema, `${spec.id} inSchema 标记`).toBe(spec.inSchema)
    }
    for (const id of ['keyboard.keymap', 'keyboard.actuation', 'keyboard.rapid_trigger', 'keyboard.deadband']) {
      expect(capabilityIdSchema.safeParse(id).success, id).toBe(true)
    }
    for (const id of ['keyboard.mt', 'keyboard.tgl', 'keyboard.rs', 'keyboard.oks', 'keyboard.aks']) {
      expect(capabilityIdSchema.safeParse(id).success, id).toBe(false)
      expect(keyboardCapabilitySpec(id)?.inSchema, id).toBe(false)
    }
  })

  it('型号验证等级表：回报率 + 改键 + 磁轴 travel/RT/deadband verified（app 层 E4 通过）；dks/socd/mt/tgl/rs/oks/aks unverified', () => {
    const table = CAPABILITY_VERIFICATION[RS7] ?? {}
    for (const spec of KEYBOARD_CAPABILITY_SPECS) {
      expect(table[spec.id], `缺少验证等级登记: ${spec.id}`).toBeDefined()
    }
    expect(capabilityVerificationOf(RS7, 'keyboard.polling_rate')).toBe('verified')
    expect(isCapabilityVerified(RS7, 'keyboard.polling_rate')).toBe(true)
    // 2026-12-20 app 层改键 E4 通过（--keymap-e4 --confirm-write）→ keymap verified + 可写
    expect(capabilityVerificationOf(RS7, 'keyboard.keymap')).toBe('verified')
    expect(isCapabilityVerified(RS7, 'keyboard.keymap')).toBe(true)
    expect(keyboardCapabilitySpec('keyboard.keymap')?.write).toBe(true)
    // 2026-12-20 app 层磁轴 E4 通过（--magnetic-e4 --confirm-write）：travel/RT/deadband verified + 可写
    for (const id of ['keyboard.actuation', 'keyboard.rapid_trigger', 'keyboard.deadband']) {
      expect(capabilityVerificationOf(RS7, id), id).toBe('verified')
      expect(isCapabilityVerified(RS7, id), id).toBe(true)
      expect(keyboardCapabilitySpec(id)?.write, id).toBe(true)
    }
    // deadband 已列入 capabilityIdSchema（经磁轴 API 暴露）；未验证能力仍不可写
    expect(keyboardCapabilitySpec('keyboard.deadband')?.inSchema).toBe(true)
    for (const id of ['keyboard.dks', 'keyboard.socd', 'keyboard.mt', 'keyboard.tgl', 'keyboard.rs', 'keyboard.oks', 'keyboard.aks']) {
      expect(capabilityVerificationOf(RS7, id), id).toBe('unverified')
    }
    // 未登记/未知型号默认 unverified（保守拒绝）
    expect(capabilityVerificationOf('unknown.model', 'keyboard.keymap')).toBe('unverified')
    expect(isCapabilityVerified('unknown.model', 'keyboard.polling_rate')).toBe(false)
    expect(capabilityVerificationOf(RS7, 'keyboard.unknown')).toBe('unverified')
  })

  it('查询辅助与 Profile 设备定义：RS7 只用 verified 标量能力；Options 校验有效', () => {
    expect(keyboardCapabilitySpec('keyboard.keymap')?.shape).toBe('matrix')
    expect(keyboardCapabilitySpec('keyboard.keymap')?.inSchema).toBe(true)
    expect(keyboardCapabilitySpec('keyboard.deadband')?.inSchema).toBe(true)
    expect(keyboardCapabilitySpec('nope')).toBeUndefined()

    const defs = profileDeviceDefs()
    expect(defs.map((def) => def.modelId)).toContain(RS7)
    const rs7 = findProfileDevice('hid:373b:1044:atk-rs7-rgb')
    expect(rs7?.modelId).toBe(RS7)
    expect(rs7?.capabilities.map((cap) => cap.id)).toEqual(['keyboard.polling_rate'])

    const rate = rs7?.capabilities[0]
    expect(rate).toBeDefined()
    if (rate) {
      for (const ok of [1000, 2000, 4000, 8000]) expect(validateCapabilityValue(rate, ok), String(ok)).toBe(true)
      for (const bad of [0, 500, 1001, 8001, 16000]) expect(validateCapabilityValue(rate, bad), String(bad)).toBe(false)
      expect(validateCapabilityValue(rate, true)).toBe(false)
    }
  })
})
