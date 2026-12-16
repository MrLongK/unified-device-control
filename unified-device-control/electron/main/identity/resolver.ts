import type { HidDeviceSummary, IdentityCandidate, IdentityResult } from '../../shared/contracts'
import { matchesRule, toCandidate, type ModelRule } from './rules'
import { isWriteAllowed } from './evidence'

/**
 * 型号解析：VID/PID 仅作候选筛选；命中 0 条 = 未识别只读，命中 1 条 = 已识别（保留置信度），
 * 命中多条 = 有歧义，绝不自动选第一候选（必须由用户选择）。
 */
export function resolveDevice(
  device: HidDeviceSummary,
  rules: ModelRule[],
  selections: Record<string, string>,
): IdentityResult {
  const matched: ModelRule[] = rules.filter((rule) => matchesRule(rule, device))
  const selectedModelId = selections[device.deviceKey]
  const selectedRule = selectedModelId ? matched.find((rule) => rule.modelId === selectedModelId) : undefined

  if (selectedRule) {
    return {
      deviceKey: device.deviceKey,
      status: 'confirmed',
      modelId: selectedRule.modelId,
      candidateCount: matched.length,
      candidates: matched.map(toCandidate),
      readOnly: true,
      writeAllowed: isWriteAllowed(selectedRule.modelId),
      note: '由用户确认的型号；仍需协议证据才能进入读写',
    }
  }

  const candidates: IdentityCandidate[] = matched.map(toCandidate)

  if (matched.length === 0) {
    return {
      deviceKey: device.deviceKey,
      status: 'unknown',
      candidateCount: 0,
      candidates: [],
      readOnly: true,
      writeAllowed: false,
      note: '无匹配规则；保持只读，不做探测性写入',
    }
  }
  if (matched.length === 1) {
    const only = matched[0]
    return {
      deviceKey: device.deviceKey,
      status: 'identified',
      ...(only ? { modelId: only.modelId } : {}),
      candidateCount: 1,
      candidates,
      readOnly: true,
      writeAllowed: isWriteAllowed(only?.modelId),
      note: '单一候选（置信度见 candidate）；未验证能力前仍只读',
    }
  }
  return {
    deviceKey: device.deviceKey,
    status: 'ambiguous',
    candidateCount: matched.length,
    candidates,
    readOnly: true,
    writeAllowed: false,
    note: '存在多个候选，必须由用户选择；当前状态禁止写入',
  }
}

export function resolveDevices(
  devices: HidDeviceSummary[],
  rules: ModelRule[],
  selections: Record<string, string>,
): IdentityResult[] {
  return devices.map((device) => resolveDevice(device, rules, selections))
}
