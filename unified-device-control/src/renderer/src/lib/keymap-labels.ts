import type { MessageKey, Translate } from '../i18n/core'
import type { KeyAction } from './keyboard-api'

/** 键位分类（键位选择器分组）。 */
export type KeyGroup = 'letters' | 'digits' | 'function' | 'editing' | 'arrows' | 'modifiers' | 'media' | 'system'

export interface KeyDef {
  keyClass: number
  keyId: number
  group: KeyGroup
  label?: string
  labelKey?: MessageKey
  cap?: string
  capKey?: MessageKey
  aliases?: string[]
}

const key = (keyId: number, group: KeyGroup, label: string, extra: Partial<KeyDef> = {}): KeyDef => ({
  keyClass: 0,
  keyId,
  group,
  label,
  ...extra,
})

const loc = (keyId: number, group: KeyGroup, labelKey: MessageKey, cap?: string): KeyDef => ({
  keyClass: 0,
  keyId,
  group,
  labelKey,
  ...(cap === undefined ? {} : { cap }),
})

/**
 * 一般键键码表（keyClass=0）。键码沿用 HID 键盘用法码 / QMK-VIA 常用键值：
 * 字母 4–29、数字 30–39、标点 45–56、功能键 F1–F12 58–69、编辑/方向/修饰键 40–82、224–231，
 * 媒体/系统键 0xA5–0xBA。键帽名不翻译（A、Esc、F1…）；媒体/系统键按界面语言显示。
 * 待 researcher 的 ATK code-map 核对后如有差异在此表修正。
 */
const KEY_DEFS: KeyDef[] = [
  // 字母 A–Z
  key(4, 'letters', 'A'), key(5, 'letters', 'B'), key(6, 'letters', 'C'), key(7, 'letters', 'D'),
  key(8, 'letters', 'E'), key(9, 'letters', 'F'), key(10, 'letters', 'G'), key(11, 'letters', 'H'),
  key(12, 'letters', 'I'), key(13, 'letters', 'J'), key(14, 'letters', 'K'), key(15, 'letters', 'L'),
  key(16, 'letters', 'M'), key(17, 'letters', 'N'), key(18, 'letters', 'O'), key(19, 'letters', 'P'),
  key(20, 'letters', 'Q'), key(21, 'letters', 'R'), key(22, 'letters', 'S'), key(23, 'letters', 'T'),
  key(24, 'letters', 'U'), key(25, 'letters', 'V'), key(26, 'letters', 'W'), key(27, 'letters', 'X'),
  key(28, 'letters', 'Y'), key(29, 'letters', 'Z'),
  // 数字与符号
  key(30, 'digits', '1'), key(31, 'digits', '2'), key(32, 'digits', '3'), key(33, 'digits', '4'),
  key(34, 'digits', '5'), key(35, 'digits', '6'), key(36, 'digits', '7'), key(37, 'digits', '8'),
  key(38, 'digits', '9'), key(39, 'digits', '0'),
  key(45, 'digits', '-'), key(46, 'digits', '='), key(47, 'digits', '['), key(48, 'digits', ']'),
  key(49, 'digits', '\\'), key(51, 'digits', ';'), key(52, 'digits', "'"),
  key(53, 'digits', '~', { aliases: ['\x60'] }), key(54, 'digits', ','), key(55, 'digits', '.'),
  key(56, 'digits', '/'),
  // 功能键
  key(58, 'function', 'F1'), key(59, 'function', 'F2'), key(60, 'function', 'F3'), key(61, 'function', 'F4'),
  key(62, 'function', 'F5'), key(63, 'function', 'F6'), key(64, 'function', 'F7'), key(65, 'function', 'F8'),
  key(66, 'function', 'F9'), key(67, 'function', 'F10'), key(68, 'function', 'F11'), key(69, 'function', 'F12'),
  // 编辑键
  key(41, 'editing', 'Esc'), key(43, 'editing', 'Tab'), key(57, 'editing', 'CapsLock', { cap: 'Caps' }),
  key(42, 'editing', 'Backspace', { cap: 'Bksp' }), key(40, 'editing', 'Enter'), key(44, 'editing', 'Space'),
  key(73, 'editing', 'Insert', { cap: 'Ins' }), key(76, 'editing', 'Delete', { cap: 'Del' }),
  key(74, 'editing', 'Home'), key(77, 'editing', 'End'), key(75, 'editing', 'PageUp', { cap: 'PgUp' }),
  key(78, 'editing', 'PageDown', { cap: 'PgDn' }), key(70, 'editing', 'PrtSc'), key(72, 'editing', 'Pause'),
  key(101, 'editing', 'Menu'),
  // 方向键
  key(82, 'arrows', '↑'), key(81, 'arrows', '↓'), key(80, 'arrows', '←'), key(79, 'arrows', '→'),
  // 修饰键（左右区分；键帽显示短名，选择器显示左右）
  loc(225, 'modifiers', 'keymap.k.leftShift', 'Shift'), loc(229, 'modifiers', 'keymap.k.rightShift', 'Shift'),
  loc(224, 'modifiers', 'keymap.k.leftCtrl', 'Ctrl'), loc(228, 'modifiers', 'keymap.k.rightCtrl', 'Ctrl'),
  loc(226, 'modifiers', 'keymap.k.leftAlt', 'Alt'), loc(230, 'modifiers', 'keymap.k.rightAlt', 'Alt'),
  loc(227, 'modifiers', 'keymap.k.leftWin', 'Win'), loc(231, 'modifiers', 'keymap.k.rightWin', 'Win'),
  // 媒体键
  loc(168, 'media', 'keymap.k.mute'), loc(169, 'media', 'keymap.k.volUp'), loc(170, 'media', 'keymap.k.volDown'),
  loc(174, 'media', 'keymap.k.playPause'), loc(172, 'media', 'keymap.k.prev'), loc(171, 'media', 'keymap.k.next'),
  loc(173, 'media', 'keymap.k.stop'), loc(175, 'media', 'keymap.k.mediaSelect'), loc(176, 'media', 'keymap.k.eject'),
  // 系统键
  loc(165, 'system', 'keymap.k.power'), loc(166, 'system', 'keymap.k.sleep'), loc(167, 'system', 'keymap.k.wake'),
  loc(177, 'system', 'keymap.k.mail'), loc(178, 'system', 'keymap.k.calc'), loc(179, 'system', 'keymap.k.myComputer'),
  loc(180, 'system', 'keymap.k.wwwSearch'), loc(181, 'system', 'keymap.k.wwwHome'), loc(182, 'system', 'keymap.k.wwwBack'),
  loc(183, 'system', 'keymap.k.wwwForward'), loc(184, 'system', 'keymap.k.wwwStop'), loc(185, 'system', 'keymap.k.wwwRefresh'),
  loc(186, 'system', 'keymap.k.wwwFavorites'),
]

/**
 * 非选择器键（小键盘、F13+、HID 媒体/系统变体等）的展示名兜底（来自 ATK KEY_* 枚举，只用于键帽显示）。
 * 这些键不在键位选择器中；RS7 层 2 顶行出现的小键盘宏键（如 KP C）借此如实显示，不显示「其他键」。
 */
const KEY_DISPLAY_NAMES: Record<number, string> = {
  50: "#", 71: "ScrLk", 83: "NumLock", 84: "KP /", 85: "KP *", 86: "KP -", 87: "KP +", 88: "KP Enter",
  89: "KP 1", 90: "KP 2", 91: "KP 3", 92: "KP 4", 93: "KP 5", 94: "KP 6", 95: "KP 7", 96: "KP 8",
  97: "KP 9", 98: "KP 0", 99: "KP .", 100: "\\", 102: "Pwr", 103: "KP =", 104: "F13", 105: "F14",
  106: "F15", 107: "F16", 108: "F17", 109: "F18", 110: "F19", 111: "F20", 112: "F21", 113: "F22",
  114: "F23", 115: "F24", 116: "Execute", 117: "Help", 118: "Menu", 119: "Select", 120: "Stop", 121: "Again",
  122: "Undo", 123: "Cut", 124: "Copy", 125: "Paste", 126: "Find", 127: "Mute", 128: "Volume Up", 129: "Volume Down",
  130: "NumCapsLk", 131: "NumLk", 132: "ScrLk", 133: "KP ,", 134: "KP EQUAL SIGN", 135: "Ro", 136: "Katakanahiragana", 137: "Yen",
  138: "Henkan", 139: "Muhenkan", 140: "Kpjpcomma", 141: "Intl7", 142: "Intl8", 143: "Intl9", 144: "Hangeul", 145: "Hanja",
  146: "Katakana", 147: "Hiragana", 148: "Zenkakuhankaku", 149: "Lang6", 150: "Lang7", 151: "Lang8", 152: "Lang9", 153: "Alterase",
  154: "Sysreq", 155: "Cancel", 156: "Clear", 157: "Prior", 158: "Return", 159: "Separator", 160: "Out", 161: "Oper",
  162: "Clearagain", 163: "Crsel", 164: "Exsel", 187: "KP BACKSPACE", 188: "KP A", 189: "KP B", 190: "KP C", 191: "KP D",
  192: "KP E", 193: "KP F", 194: "KP XOR", 195: "KP POWER", 196: "KP PERCENT", 197: "KP LESS", 198: "KP GREATER", 199: "KP AMPERSAND",
  200: "KP DBLAMPERSAND", 201: "KP VERTICALBAR", 202: "KP DBLVERTICALBAR", 203: "KP COLON", 204: "KP HASH", 205: "KP SPACE", 206: "KP AT", 207: "KP EXCLAM",
  208: "KP MEMSTORE", 209: "KP MEMRECALL", 210: "KP MEMCLEAR", 211: "KP MEMADD", 212: "KP MEMSUBTRACT", 213: "KP MEMMULTIPLY", 214: "KP MEMDIVIDE", 215: "KP PLUSMINUS",
  216: "KP CLEAR", 217: "KP CLEARENTRY", 218: "KP BINARY", 219: "KP OCTAL", 220: "KP DECIMAL", 221: "KP HEXADECIMAL",
}

export const KEY_GROUP_ORDER: KeyGroup[] = ['letters', 'digits', 'function', 'editing', 'arrows', 'modifiers', 'media', 'system']

export const KEY_GROUP_LABEL_KEY: Record<KeyGroup, MessageKey> = {
  letters: 'keymap.group.letters',
  digits: 'keymap.group.digits',
  function: 'keymap.group.function',
  editing: 'keymap.group.editing',
  arrows: 'keymap.group.arrows',
  modifiers: 'keymap.group.modifiers',
  media: 'keymap.group.media',
  system: 'keymap.group.system',
}

const KEY_BY_CODE = new Map<string, KeyDef>()
for (const def of KEY_DEFS) KEY_BY_CODE.set(def.keyClass + ':' + def.keyId, def)

/** 特殊键型（非一般键 keyClass）的展示名：完整名 + 键帽短名。 */
const SPECIAL_CLASS_LABEL: Record<number, { labelKey: MessageKey; capKey: MessageKey }> = {
  64: { labelKey: 'keymap.special.layer', capKey: 'keymap.special.layerCap' },
  65: { labelKey: 'keymap.special.layer', capKey: 'keymap.special.layerCap' },
  66: { labelKey: 'keymap.special.layer', capKey: 'keymap.special.layerCap' },
  67: { labelKey: 'keymap.special.layer', capKey: 'keymap.special.layerCap' },
  82: { labelKey: 'keymap.special.layer', capKey: 'keymap.special.layerCap' },
  86: { labelKey: 'keymap.special.swap', capKey: 'keymap.special.swapCap' },
  87: { labelKey: 'keymap.special.tapDance', capKey: 'keymap.special.tapDanceCap' },
  112: { labelKey: 'keymap.special.magic', capKey: 'keymap.special.magicCap' },
  119: { labelKey: 'keymap.special.macro', capKey: 'keymap.special.macroCap' },
  120: { labelKey: 'keymap.special.light', capKey: 'keymap.special.lightCap' },
  124: { labelKey: 'keymap.special.system', capKey: 'keymap.special.systemCap' },
  126: { labelKey: 'keymap.special.advanced', capKey: 'keymap.special.advancedCap' },
}

/** 具体特殊键的键帽短名（如有）；RS7 的 Fn 键为 (82,33)，layer2 的 (82,35) 同为 Fn 键。 */
const SPECIAL_ACTION_CAP: Record<string, string> = {
  '82:33': 'Fn',
  '82:35': 'Fn',
}

export function keyActionCode(action: KeyAction): string {
  return action.keyClass + ':' + action.keyId
}

export function findKeyDef(action: KeyAction): KeyDef | undefined {
  return KEY_BY_CODE.get(keyActionCode(action))
}

export function isNoneAction(action: KeyAction | null | undefined): boolean {
  return !action || (action.keyClass === 0 && action.keyId === 0)
}

/** (0,1)：透传/继承下层（层 0 之外常见）。 */
export function isTransparentAction(action: KeyAction | null | undefined): boolean {
  return !!action && action.keyClass === 0 && action.keyId === 1
}

/** 是否为实际可用的键（排除未设置/禁用与透传）。 */
export function isRealAction(action: KeyAction | null | undefined): action is KeyAction {
  return !!action && !isNoneAction(action) && !isTransparentAction(action)
}

export function sameAction(first: KeyAction | null | undefined, second: KeyAction | null | undefined): boolean {
  if (!first || !second) return !first && !second
  return first.keyClass === second.keyClass && first.keyId === second.keyId
}

/** 键帽短名（键盘布局与当前键展示）。 */
export function keycapLabel(t: Translate, action: KeyAction | null | undefined): string {
  if (!action || isNoneAction(action)) return t('keymap.emptyKey')
  if (isTransparentAction(action)) return t('keymap.transparent')
  const def = findKeyDef(action)
  if (def) {
    if (def.capKey) return t(def.capKey)
    if (def.cap) return def.cap
    if (def.labelKey) return t(def.labelKey)
    if (def.label) return def.label
  }
  if (action.keyClass !== 0) {
    const special = SPECIAL_ACTION_CAP[keyActionCode(action)]
    if (special) return special
    const entry = SPECIAL_CLASS_LABEL[action.keyClass]
    return entry ? t(entry.capKey) : t('keymap.specialKey')
  }
  const display = KEY_DISPLAY_NAMES[action.keyId]
  if (display) return display
  return t('keymap.unknownKey')
}

/** 键位选择器中的名称（修饰键区分左右，媒体/系统键按语言）。 */
export function keyOptionLabel(t: Translate, def: KeyDef): string {
  if (def.labelKey) return t(def.labelKey)
  return def.label ?? keycapLabel(t, { keyClass: def.keyClass, keyId: def.keyId })
}

export function actionOptionLabel(t: Translate, action: KeyAction): string {
  const def = findKeyDef(action)
  return def ? keyOptionLabel(t, def) : keycapLabel(t, action)
}

export function keyDefSearchText(t: Translate, def: KeyDef): string {
  return [def.label, def.labelKey ? t(def.labelKey) : '', def.cap ?? '', ...(def.aliases ?? [])]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(' ')
    .toLowerCase()
}

export function keyOptionGroups(): { group: KeyGroup; keys: KeyDef[] }[] {
  return KEY_GROUP_ORDER.map((group) => ({ group, keys: KEY_DEFS.filter((def) => def.group === group) }))
}

export function keyActionOf(def: KeyDef): KeyAction {
  return { keyClass: def.keyClass, keyId: def.keyId }
}

/** 供测试/诊断：键码表条目总数。 */
export const KEY_DEF_COUNT = KEY_DEFS.length
