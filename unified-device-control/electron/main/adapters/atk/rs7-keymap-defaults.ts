/**
 * RS7 出厂默认键位（layer 0）与矩阵几何常量。
 *
 * 来源：2026-12-20 真机只读采集（`tools/atk-research/rs7-keymatrix-observed.json` 的 current 层 0；
 * 设备处于出厂状态：Esc/F1–F12/Del、数字行、QWERTY、修饰键等 80 个物理键 + 16 个空位）。
 * RS7 固件不支持 `0x1E get_default_buffer`（回 0xFF），因此默认矩阵以本常量内置；
 * reset-key / reset-all 后一律以设备回读为准，本表仅用于层 0 的默认值与 UI 键名。
 */
import type { Rs7KeyAction } from './rs7-keymap-protocol'

/** 6 行 × 16 列 = 96 格，row-major。`[keyClass, keyId]`，[0, 0] = 未设置/禁用，[0, 1] = 透传。 */
export const RS7_KEYMAP_DEFAULT_LAYER0: readonly Rs7KeyAction[] = [
  { keyClass: 0, keyId: 41 }, { keyClass: 0, keyId: 58 }, { keyClass: 0, keyId: 59 }, { keyClass: 0, keyId: 60 }, { keyClass: 0, keyId: 61 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 62 }, { keyClass: 0, keyId: 63 },
  { keyClass: 0, keyId: 64 }, { keyClass: 0, keyId: 65 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 66 }, { keyClass: 0, keyId: 67 }, { keyClass: 0, keyId: 68 }, { keyClass: 0, keyId: 69 }, { keyClass: 0, keyId: 76 },
  { keyClass: 0, keyId: 53 }, { keyClass: 0, keyId: 30 }, { keyClass: 0, keyId: 31 }, { keyClass: 0, keyId: 32 }, { keyClass: 0, keyId: 33 }, { keyClass: 0, keyId: 34 }, { keyClass: 0, keyId: 35 }, { keyClass: 0, keyId: 36 },
  { keyClass: 0, keyId: 37 }, { keyClass: 0, keyId: 38 }, { keyClass: 0, keyId: 39 }, { keyClass: 0, keyId: 45 }, { keyClass: 0, keyId: 46 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 42 }, { keyClass: 0, keyId: 73 },
  { keyClass: 0, keyId: 43 }, { keyClass: 0, keyId: 20 }, { keyClass: 0, keyId: 26 }, { keyClass: 0, keyId: 8 }, { keyClass: 0, keyId: 21 }, { keyClass: 0, keyId: 23 }, { keyClass: 0, keyId: 28 }, { keyClass: 0, keyId: 24 },
  { keyClass: 0, keyId: 12 }, { keyClass: 0, keyId: 18 }, { keyClass: 0, keyId: 19 }, { keyClass: 0, keyId: 47 }, { keyClass: 0, keyId: 48 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 49 }, { keyClass: 0, keyId: 75 },
  { keyClass: 0, keyId: 57 }, { keyClass: 0, keyId: 4 }, { keyClass: 0, keyId: 22 }, { keyClass: 0, keyId: 7 }, { keyClass: 0, keyId: 9 }, { keyClass: 0, keyId: 10 }, { keyClass: 0, keyId: 11 }, { keyClass: 0, keyId: 13 },
  { keyClass: 0, keyId: 14 }, { keyClass: 0, keyId: 15 }, { keyClass: 0, keyId: 51 }, { keyClass: 0, keyId: 52 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 40 }, { keyClass: 0, keyId: 78 },
  { keyClass: 0, keyId: 225 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 29 }, { keyClass: 0, keyId: 27 }, { keyClass: 0, keyId: 6 }, { keyClass: 0, keyId: 25 }, { keyClass: 0, keyId: 5 }, { keyClass: 0, keyId: 17 },
  { keyClass: 0, keyId: 16 }, { keyClass: 0, keyId: 54 }, { keyClass: 0, keyId: 55 }, { keyClass: 0, keyId: 56 }, { keyClass: 0, keyId: 229 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 82 }, { keyClass: 0, keyId: 0 },
  { keyClass: 0, keyId: 224 }, { keyClass: 0, keyId: 227 }, { keyClass: 0, keyId: 226 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 44 }, { keyClass: 0, keyId: 0 },
  { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 230 }, { keyClass: 82, keyId: 33 }, { keyClass: 0, keyId: 80 }, { keyClass: 0, keyId: 0 }, { keyClass: 0, keyId: 81 }, { keyClass: 0, keyId: 79 },
]

/** 矩阵几何（RS7：4 层 × 6 行 × 16 列，每层 192 字节）。 */
export const RS7_KEYMAP_GEOMETRY = { layers: 4, rows: 6, cols: 16, keysPerLayer: 96, layerBytes: 192, chunkBytes: 28, keysPerChunk: 14 } as const

/** 返回内置出厂默认矩阵的副本（始终 96 项，row-major）。 */
export function defaultKeymapKeys(): Rs7KeyAction[] {
  return RS7_KEYMAP_DEFAULT_LAYER0.map((action) => ({ ...action }))
}
