import type { KeyAction, KeyPos } from './keyboard-api'
import { posKey } from './keyboard-view'

/**
 * RS7 物理键位与第 0 层出厂默认矩阵（只读实测：tools/atk-research/rs7-keymatrix-observed.json，2026-12-20）。
 * 6 行 × 16 列 = 96 格：80 个物理键 + 16 个空位（(0,5) 等）；Fn 键为 (82,33)。
 * 仅作后端 defaults/物理键位缺失时的兜底；后端返回 defaults 时优先采用后端数据。
 */
const G = (keyId: number): KeyAction => ({ keyClass: 0, keyId })

export const RS7_EMPTY_SLOTS: KeyPos[] = [
  { row: 0, col: 5 }, { row: 0, col: 10 },
  { row: 1, col: 13 },
  { row: 2, col: 13 },
  { row: 3, col: 12 }, { row: 3, col: 13 },
  { row: 4, col: 1 }, { row: 4, col: 13 }, { row: 4, col: 15 },
  { row: 5, col: 3 }, { row: 5, col: 4 }, { row: 5, col: 5 }, { row: 5, col: 7 }, { row: 5, col: 8 }, { row: 5, col: 9 }, { row: 5, col: 13 },
]

/** RS7 第 0 层默认键位（物理键 80 个；顺序为 row/col 升序）。 */
export const RS7_DEFAULT_LAYER0: (KeyPos & KeyAction)[] = [
  // row 0
  { row: 0, col: 0, ...G(41) }, { row: 0, col: 1, ...G(58) }, { row: 0, col: 2, ...G(59) }, { row: 0, col: 3, ...G(60) },
  { row: 0, col: 4, ...G(61) }, { row: 0, col: 6, ...G(62) }, { row: 0, col: 7, ...G(63) }, { row: 0, col: 8, ...G(64) },
  { row: 0, col: 9, ...G(65) }, { row: 0, col: 11, ...G(66) }, { row: 0, col: 12, ...G(67) }, { row: 0, col: 13, ...G(68) },
  { row: 0, col: 14, ...G(69) }, { row: 0, col: 15, ...G(76) },
  // row 1
  { row: 1, col: 0, ...G(53) }, { row: 1, col: 1, ...G(30) }, { row: 1, col: 2, ...G(31) }, { row: 1, col: 3, ...G(32) },
  { row: 1, col: 4, ...G(33) }, { row: 1, col: 5, ...G(34) }, { row: 1, col: 6, ...G(35) }, { row: 1, col: 7, ...G(36) },
  { row: 1, col: 8, ...G(37) }, { row: 1, col: 9, ...G(38) }, { row: 1, col: 10, ...G(39) }, { row: 1, col: 11, ...G(45) },
  { row: 1, col: 12, ...G(46) }, { row: 1, col: 14, ...G(42) }, { row: 1, col: 15, ...G(73) },
  // row 2
  { row: 2, col: 0, ...G(43) }, { row: 2, col: 1, ...G(20) }, { row: 2, col: 2, ...G(26) }, { row: 2, col: 3, ...G(8) },
  { row: 2, col: 4, ...G(21) }, { row: 2, col: 5, ...G(23) }, { row: 2, col: 6, ...G(28) }, { row: 2, col: 7, ...G(24) },
  { row: 2, col: 8, ...G(12) }, { row: 2, col: 9, ...G(18) }, { row: 2, col: 10, ...G(19) }, { row: 2, col: 11, ...G(47) },
  { row: 2, col: 12, ...G(48) }, { row: 2, col: 14, ...G(49) }, { row: 2, col: 15, ...G(75) },
  // row 3
  { row: 3, col: 0, ...G(57) }, { row: 3, col: 1, ...G(4) }, { row: 3, col: 2, ...G(22) }, { row: 3, col: 3, ...G(7) },
  { row: 3, col: 4, ...G(9) }, { row: 3, col: 5, ...G(10) }, { row: 3, col: 6, ...G(11) }, { row: 3, col: 7, ...G(13) },
  { row: 3, col: 8, ...G(14) }, { row: 3, col: 9, ...G(15) }, { row: 3, col: 10, ...G(51) }, { row: 3, col: 11, ...G(52) },
  { row: 3, col: 14, ...G(40) }, { row: 3, col: 15, ...G(78) },
  // row 4
  { row: 4, col: 0, ...G(225) }, { row: 4, col: 2, ...G(29) }, { row: 4, col: 3, ...G(27) }, { row: 4, col: 4, ...G(6) },
  { row: 4, col: 5, ...G(25) }, { row: 4, col: 6, ...G(5) }, { row: 4, col: 7, ...G(17) }, { row: 4, col: 8, ...G(16) },
  { row: 4, col: 9, ...G(54) }, { row: 4, col: 10, ...G(55) }, { row: 4, col: 11, ...G(56) }, { row: 4, col: 12, ...G(229) },
  { row: 4, col: 14, ...G(82) },
  // row 5
  { row: 5, col: 0, ...G(224) }, { row: 5, col: 1, ...G(227) }, { row: 5, col: 2, ...G(226) }, { row: 5, col: 6, ...G(44) },
  { row: 5, col: 10, ...G(230) }, { row: 5, col: 11, keyClass: 82, keyId: 33 }, { row: 5, col: 12, ...G(80) },
  { row: 5, col: 14, ...G(81) }, { row: 5, col: 15, ...G(79) },
]

export const RS7_PHYSICAL_SLOTS: KeyPos[] = RS7_DEFAULT_LAYER0.map(({ row, col }) => ({ row, col }))

/** 物理键集合（按 r,c 升序）→ 用于判断 (row,col) 是否真实物理键。 */
export const RS7_PHYSICAL_SET: Set<string> = new Set(RS7_DEFAULT_LAYER0.map((item) => posKey(item)))

export const RS7_DEFAULT_MAP: Map<string, KeyAction> = new Map(
  RS7_DEFAULT_LAYER0.map((item) => [posKey(item), { keyClass: item.keyClass, keyId: item.keyId }]),
)
