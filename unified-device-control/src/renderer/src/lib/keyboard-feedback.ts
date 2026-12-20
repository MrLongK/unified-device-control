import type { MessageKey, Translate } from '../i18n/core'
import { messageKeyFromText, translateMessage } from '../i18n/core'
import type { KeymapChangeResult } from './keyboard-api'

export type FeedbackTone = 'neutral' | 'success' | 'warning' | 'danger'

/** 反馈保存字典键而非已翻译文本：切换语言时状态栏同步更新。 */
export interface KeyboardFeedback {
  tone: FeedbackTone
  textKey?: MessageKey
  vars?: Record<string, string | number>
  text?: string
  detail?: string
}

/** 对话框内错误：同反馈，但由对话框组件自行渲染。 */
export interface KeyboardError {
  textKey?: MessageKey
  text?: string
  detail?: string
}

export const FEEDBACK_CLASS: Record<FeedbackTone, string> = {
  neutral: 'bg-surface-2/70 text-ink-2',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function feedbackText(t: Translate, feedback: KeyboardFeedback): string {
  if (feedback.textKey) return t(feedback.textKey, feedback.vars)
  return feedback.text ?? ''
}

export function errorTextValue(t: Translate, error: KeyboardError): string {
  if (error.textKey) return t(error.textKey)
  return error.text ?? ''
}

/** 主进程消息 → 当前语言（已知固定消息走字典，未知技术消息原样，仅放 tooltip）。 */
export function detailOf(t: Translate, message: string | null | undefined): string | undefined {
  const text = translateMessage(t, message)
  return text ? text : undefined
}

/** 已知固定消息 → 当前语言短句；未知返回 null。 */
export function knownMessage(t: Translate, message: string | null | undefined): string | null {
  if (!message) return null
  const hit = messageKeyFromText(message)
  return hit ? t(hit.key, hit.vars) : null
}

/** KeyboardKeymapErrorCode → 四语言短句键。 */
const CODE_KEYS: Record<string, MessageKey> = {
  KEYMAP_INVALID: 'keymap.code.invalid',
  KEYMAP_UNSUPPORTED: 'keymap.code.unsupported',
  BASELINE_MISSING: 'keymap.code.baselineMissing',
  DEVICE_NOT_FOUND: 'keymap.code.deviceNotFound',
  DEVICE_NOT_VERIFIED: 'keymap.code.notVerified',
  DEVICE_AMBIGUOUS: 'keymap.code.ambiguous',
  INTERFACE_BUSY: 'keymap.code.busy',
  PROTOCOL_TIMEOUT: 'keymap.code.timeout',
  WRITE_REJECTED: 'keymap.code.rejected',
  READBACK_MISMATCH: 'keymap.code.mismatch',
  RESTORE_FAILED: 'keymap.code.restoreFailed',
  SET_NOT_FOUND: 'keymap.code.setNotFound',
  SET_NAME_INVALID: 'keymap.code.setNameInvalid',
  SET_NAME_DUPLICATE: 'keymap.code.setNameDuplicate',
  SET_LIMIT: 'keymap.code.setLimit',
  STORE_FAILED: 'keymap.code.storeFailed',
  MAGNETIC_INVALID: 'magnetic.code.invalid',
  MAGNETIC_UNSUPPORTED: 'magnetic.code.unsupported',
}

export function codeMessageKey(code: string | null | undefined): MessageKey | null {
  return code ? CODE_KEYS[code] ?? null : null
}

/** 变更结果 → 反馈：成功=指定成功键；回读不一致/失败按 restored 与 code 给短句，message 只作 tooltip。 */
export function changeFeedback(
  t: Translate,
  result: KeymapChangeResult,
  successKey: MessageKey,
  successVars?: Record<string, string | number>,
): KeyboardFeedback {
  const detail = detailOf(t, result.message)
  if (result.ok) {
    return {
      tone: 'success',
      textKey: successKey,
      ...(successVars ? { vars: successVars } : {}),
      ...(detail ? { detail } : {}),
    }
  }
  const withDetail = detail ? { detail } : {}
  if (result.restored === true) {
    return {
      tone: 'warning',
      textKey: result.code === 'READBACK_MISMATCH' || result.status === 'mismatch' ? 'keyboard.status.mismatchRestored' : 'keyboard.status.failedRestored',
      ...withDetail,
    }
  }
  if (result.restored === false) {
    return { tone: 'danger', textKey: 'keyboard.status.restoreFailed', ...withDetail }
  }
  const codeKey = codeMessageKey(result.code)
  return { tone: 'danger', textKey: codeKey ?? 'keyboard.status.failed', ...withDetail }
}

/** 本地动作（保存/重命名/删除/列表等）结果 → 反馈。 */
export function actionFeedback(
  t: Translate,
  result: { ok?: boolean; code?: string; message?: string },
  successKey: MessageKey,
): KeyboardFeedback {
  const detail = detailOf(t, result.message)
  if (result.ok !== false) {
    return { tone: 'success', textKey: successKey, ...(detail ? { detail } : {}) }
  }
  return {
    tone: 'danger',
    textKey: codeMessageKey(result.code) ?? 'keyboard.status.failed',
    ...(detail ? { detail } : {}),
  }
}

/** 反馈 → 对话框错误（保留字典键与 tooltip）。 */
export function toKeyboardError(feedback: KeyboardFeedback): KeyboardError {
  return {
    ...(feedback.textKey ? { textKey: feedback.textKey } : { text: feedback.text }),
    ...(feedback.detail ? { detail: feedback.detail } : {}),
  }
}
