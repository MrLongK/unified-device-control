import type { MessageKey, Translate } from '../i18n/core'

const CAPABILITY_KEYS: Record<string, MessageKey> = {
  'mouse.dpi': 'cap.mouse.dpi',
  'mouse.polling_rate': 'cap.mouse.pollingRate',
  'mouse.button_mapping': 'cap.mouse.buttonMapping',
  'keyboard.actuation': 'cap.keyboard.actuation',
  'keyboard.rapid_trigger': 'cap.keyboard.rapidTrigger',
  'keyboard.dks': 'cap.keyboard.dks',
  'keyboard.socd': 'cap.keyboard.socd',
  'keyboard.keymap': 'cap.keyboard.keymap',
  'keyboard.polling_rate': 'cap.keyboard.pollingRate',
}

/** 能力 id → 字典键（用于演示页等展示 Main 返回的能力名，避免中英混杂）。 */
export function capabilityLabelKey(id: string): MessageKey | null {
  return CAPABILITY_KEYS[id] ?? null
}

export function capabilityLabel(t: Translate, id: string, fallback: string): string {
  const key = capabilityLabelKey(id)
  return key ? t(key) : fallback
}
