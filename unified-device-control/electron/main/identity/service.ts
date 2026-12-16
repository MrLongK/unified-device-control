import type { HidDeviceSummary, IdentityResult, IdentitySelectInput } from '../../shared/contracts'
import type { HidWatcher } from '../hid/watch'
import { resolveDevices, resolveDevice } from './resolver'
import { MODEL_RULES, type ModelRule } from './rules'
import type { IdentitySelectionStore } from './selection-store'

/** S5 身份服务：规则解析 + 用户选择 + 只读结果（不做任何写入/握手）。 */
export class IdentityService {
  constructor(
    private readonly hid: HidWatcher,
    private readonly selections: IdentitySelectionStore,
    private readonly rules: ModelRule[] = MODEL_RULES,
  ) {}

  async map(): Promise<IdentityResult[]> {
    const snapshot = await this.hid.scanNow()
    return resolveDevices(snapshot.devices, this.rules, this.selections.all())
  }

  async resolveOne(deviceKey: string): Promise<IdentityResult | null> {
    const snapshot = await this.hid.scanNow()
    const devices: HidDeviceSummary[] = snapshot.devices
    const device = devices.find((item) => item.deviceKey === deviceKey)
    if (!device) return null
    return resolveDevice(device, this.rules, this.selections.all())
  }

  select(input: IdentitySelectInput): IdentityResult | null {
    const snapshot = this.hid.getSnapshot()
    const device = snapshot?.devices.find((item) => item.deviceKey === input.deviceKey)
    if (!device) return null
    const candidates = this.rules.filter((rule) => resolveDevice(device, [rule], {}).status === 'identified')
    if (!candidates.some((rule) => rule.modelId === input.modelId)) {
      throw new Error('所选型号不在该设备的候选集合内')
    }
    this.selections.select(input.deviceKey, input.modelId)
    return resolveDevice(device, this.rules, this.selections.all())
  }
}
