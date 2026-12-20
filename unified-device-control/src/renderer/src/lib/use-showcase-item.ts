import type { DeviceShowcaseItem } from '@shared/contracts'
import { useHubStore } from '../state/hub-store'

/** 按首页展示 key 取当前真实在连设备；不存在（已断开/未连接）返回 null，不回退到其它设备。 */
export function useShowcaseItem(itemKey: string | null): DeviceShowcaseItem | null {
  const { showcase } = useHubStore()
  if (!itemKey) return null
  return (
    showcase.find(
      (item) => item.key === itemKey && (item.kind === 'mouse' || item.kind === 'keyboard'),
    ) ?? null
  )
}
