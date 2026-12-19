import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveDevice, resolveDevices } from '../electron/main/identity/resolver'
import { matchesRule, MODEL_RULES, type ModelRule } from '../electron/main/identity/rules'
import { IdentitySelectionStore } from '../electron/main/identity/selection-store'
import type { HidDeviceSummary } from '../electron/shared/contracts'

function device(partial: Partial<HidDeviceSummary> & { vendorId: number; productId: number; deviceKey: string }): HidDeviceSummary {
  return {
    deviceKey: partial.deviceKey,
    vendorId: partial.vendorId,
    productId: partial.productId,
    ...(partial.product ? { product: partial.product } : {}),
    ...(partial.manufacturer ? { manufacturer: partial.manufacturer } : {}),
    interfaceCount: partial.interfaceCount ?? 1,
    interfaces: partial.interfaces ?? [{ usagePage: 1, usage: 6 }],
  }
}

function syntheticRule(overrides: Partial<ModelRule> & Pick<ModelRule, 'modelId' | 'vendorId' | 'productIds'>): ModelRule {
  return {
    brand: 'Test',
    displayName: overrides.modelId,
    kind: 'mouse',
    confidence: 'low',
    evidence: ['test'],
    productIncludes: [],
    ...overrides,
  }
}

describe('S5 型号解析（只读，不自动选候选）', () => {
  it('单一候选 → identified，并保留置信度与证据', () => {
    const target = device({ vendorId: 0x373b, productId: 0x1044, product: 'ATK RS7 RGB', deviceKey: 'hid:373b:1044:atk-rs7-rgb' })
    const result = resolveDevice(target, MODEL_RULES, {})
    expect(result.status).toBe('identified')
    expect(result.modelId).toBe('atk.aero-rs7-rgb')
    expect(result.candidates[0]?.confidence).toBe('medium')
    expect(result.readOnly).toBe(true)
    // S6-R1（2026-12-19）：RS7 的 keyboard.polling_rate 已通过 E3+E4，写入门禁按能力开放
    expect(result.writeAllowed).toBe(true)
  })

  it('同 VID 不同 PID 不会互相误判', () => {
    const dongle = device({ vendorId: 0x373b, productId: 0x101b, product: 'ATK Mouse 8K Dongle', interfaceCount: 10, deviceKey: 'hid:373b:101b:atk-mouse-8k-dongle' })
    const result = resolveDevice(dongle, MODEL_RULES, {})
    expect(result.modelId).toBe('atk.mouse-liekong-z1')
    expect(result.writeAllowed).toBe(false)
    expect(result.candidates).toHaveLength(1)
  })

  it('无匹配 → unknown，保持只读', () => {
    const unknown = device({ vendorId: 0x2717, productId: 0x5086, product: 'Redmi 电脑音箱', deviceKey: 'hid:2717:5086:redmi' })
    const result = resolveDevice(unknown, MODEL_RULES, {})
    expect(result.status).toBe('unknown')
    expect(result.candidateCount).toBe(0)
    expect(result.candidates).toHaveLength(0)
    expect(result.readOnly).toBe(true)
  })

  it('多候选 → ambiguous，绝不自动选第一条', () => {
    const generic = syntheticRule({ modelId: 'generic.receiver', vendorId: 0x9999, productIds: [0x0001] })
    const specific = syntheticRule({ modelId: 'specific.receiver', vendorId: 0x9999, productIds: [0x0001], productIncludes: ['receiver'] })
    const target = device({ vendorId: 0x9999, productId: 0x0001, product: 'Test Receiver', deviceKey: 'hid:9999:0001:test-receiver' })
    const ambiguous = resolveDevice(target, [generic, specific], {})
    expect(ambiguous.status).toBe('ambiguous')
    expect(ambiguous.candidateCount).toBe(2)
    expect(ambiguous.modelId).toBeUndefined()

    const selected = resolveDevice(target, [generic, specific], { 'hid:9999:0001:test-receiver': 'specific.receiver' })
    expect(selected.status).toBe('confirmed')
    expect(selected.modelId).toBe('specific.receiver')
  })

  it('已选择但设备不再命中该规则时，不会被错误沿用', () => {
    const rule = syntheticRule({ modelId: 'a', vendorId: 1, productIds: [2] })
    const other = device({ vendorId: 1, productId: 3, deviceKey: 'hid:0001:0003:x' })
    const result = resolveDevice(other, [rule], { 'hid:0001:0003:x': 'a' })
    expect(result.status).toBe('unknown')
  })

  it('产品名不匹配则不命中（仅 PID 不足以判定）', () => {
    const rule = syntheticRule({ modelId: 'x', vendorId: 1, productIds: [2], productIncludes: ['expected'] })
    const target = device({ vendorId: 1, productId: 2, product: 'Other Device', deviceKey: 'hid:0001:0002:other-device' })
    expect(matchesRule(rule, target)).toBe(false)
  })

  it('批量解析对每台设备独立给出结果', () => {
    const devices = [
      device({ vendorId: 0x373b, productId: 0x1044, product: 'ATK RS7 RGB', deviceKey: 'hid:373b:1044:atk-rs7-rgb' }),
      device({ vendorId: 0x2717, productId: 0x5086, product: 'Redmi 电脑音箱', deviceKey: 'hid:2717:5086:redmi' }),
    ]
    const results = resolveDevices(devices, MODEL_RULES, {})
    expect(results.map((item) => item.status)).toEqual(['identified', 'unknown'])
  })
})

describe('S5 型号选择持久化', () => {
  it('写入后可重新读取，且能清除', () => {
    const dir = mkdtempSync(join(tmpdir(), 'udc-identity-'))
    try {
      const file = join(dir, 'identity-selections.json')
      const store = new IdentitySelectionStore(file)
      store.select('hid:1:2:x', 'model.x')
      expect(new IdentitySelectionStore(file).all()).toEqual({ 'hid:1:2:x': 'model.x' })
      store.clear('hid:1:2:x')
      expect(new IdentitySelectionStore(file).all()).toEqual({})
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
