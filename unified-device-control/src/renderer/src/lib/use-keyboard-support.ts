import { useEffect, useMemo, useState } from 'react'
import type { DeviceShowcaseItem } from '@shared/contracts'
import { resolveKeyboardApi, type DetectedKeyboardApi, type KeyboardFeatureSupport } from './keyboard-api'

export interface KeyboardSupportState {
  /** 支持探测是否已完成（无设备/无探测方法时也置为 true） */
  checked: boolean
  support: KeyboardFeatureSupport | null
  /** 是否处于显式示例数据模式（仅布局验证用） */
  mock: boolean
  detected: DetectedKeyboardApi
}

/**
 * 读取设备真实功能支持（只读，不打开设备写入）。
 * 只按该设备自己的 deviceKey 探测；断开/无 deviceKey 时不探测、不回退到任何写死设备。
 */
export function useKeyboardSupport(item: DeviceShowcaseItem | null): KeyboardSupportState {
  const deviceKey = item?.deviceKey ?? null
  const connected = item?.connection === 'connected'
  const detected = useMemo(
    () => resolveKeyboardApi(typeof window === 'undefined' ? undefined : window.deviceAPI),
    [],
  )
  const supportProbe = detected.support
  const [checked, setChecked] = useState(false)
  const [support, setSupport] = useState<KeyboardFeatureSupport | null>(null)

  useEffect(() => {
    let cancelled = false
    setSupport(null)
    setChecked(false)
    if (!deviceKey || !connected || !supportProbe) {
      setChecked(true)
      return () => {
        cancelled = true
      }
    }
    supportProbe(deviceKey)
      .then((next) => {
        if (!cancelled) {
          setSupport(next)
          setChecked(true)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSupport(null)
          setChecked(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [deviceKey, connected, supportProbe])

  return { checked, support, mock: detected.mock, detected }
}

export interface KeyboardFeatureFlags {
  keymapRead: boolean
  keymapWrite: boolean
  magneticRead: boolean
  magneticWrite: boolean
}

/** 改键/磁轴能力判定：与主进程 featureSupport 一致；未拿到支持结果时真实后端按“不支持”处理，不显示假开关。 */
export function keyboardFeatureFlags(
  detected: DetectedKeyboardApi,
  support: KeyboardFeatureSupport | null,
): KeyboardFeatureFlags {
  const legacyKeymap = support?.keymap === true && support.verified !== false
  const legacyMagnetic = support?.magnetic === true && support.verified !== false
  const keymapRead = detected.keymap !== null && (support ? (support.keymapRead ?? legacyKeymap) : detected.mock)
  const keymapWrite = keymapRead && (support ? (support.keymapWrite ?? support.keymapWritable !== false) : true)
  const magneticRead =
    detected.magnetic !== null && (support ? (support.magneticRead ?? legacyMagnetic) : detected.mock)
  const magneticWrite =
    magneticRead && (support ? (support.magneticWrite ?? support.magneticWritable !== false) : true)
  return { keymapRead, keymapWrite, magneticRead, magneticWrite }
}
