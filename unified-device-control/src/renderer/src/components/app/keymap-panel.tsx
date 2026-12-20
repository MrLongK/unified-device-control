import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  KeyAction,
  KeyboardKeymapApi,
  KeymapChangeInput,
  KeymapSetsState,
  KeymapSetSummary,
  KeyPos,
} from '../../lib/keyboard-api'
import {
  FEEDBACK_CLASS,
  actionFeedback,
  changeFeedback,
  errorText,
  errorTextValue,
  feedbackText,
  toKeyboardError,
  type KeyboardError,
  type KeyboardFeedback,
} from '../../lib/keyboard-feedback'
import type { MessageKey } from '../../i18n'
import { useI18n } from '../../i18n'
import { RS7_DEFAULT_MAP } from '../../lib/rs7-layout'
import { buildKeymapCells, resolveKeymapSlots } from '../../lib/keymap-view'
import { RS7_COLS, RS7_ROWS, samePos, toActionMap } from '../../lib/keyboard-view'
import { cn } from '../../lib/utils'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Segmented, SegmentedItem, Tabs } from '../ui/tabs'
import { KeyboardGrid } from './keyboard-grid'
import { KeymapKeyDialog } from './keymap-key-dialog'

const SET_NAME_MAX = 24

type Phase = 'idle' | 'reading' | 'ready' | 'failed'
type SetDialogMode = 'save' | 'rename' | 'delete'
interface SetDialogState {
  mode: SetDialogMode
  name: string
  error: KeyboardError | null
}
type KeymapOp = Omit<KeymapChangeInput, 'deviceKey' | 'layer'>
interface ChangeOutcome {
  ok: boolean
  feedback: KeyboardFeedback
}

/** RS7 四层语义（只作 tooltip 提示）：层 1 主层、层 2/4 为 Fn 层、层 3 为备用键位层。 */
function layerNameKey(index: number): MessageKey | null {
  if (index === 0) return 'keymap.layerName.base'
  if (index === 1 || index === 3) return 'keymap.layerName.fn'
  if (index === 2) return 'keymap.layerName.alt'
  return null
}

export function KeymapPanel({
  deviceKey,
  api,
  readOnly = false,
}: {
  deviceKey: string
  api: KeyboardKeymapApi
  /** 只读：可读取/查看按键与配置，但禁用所有写入控件（改键写入未验证时由 feature support 指定）。 */
  readOnly?: boolean
}): React.JSX.Element {
  const { t } = useI18n()
  const [layer, setLayer] = useState(0)
  const layerRef = useRef(0)
  const [layerCount, setLayerCount] = useState(4)
  const [rows, setRows] = useState(RS7_ROWS)
  const [cols, setCols] = useState(RS7_COLS)
  const [current, setCurrent] = useState<Map<string, KeyAction>>(() => new Map())
  const [defaults, setDefaults] = useState<Map<string, KeyAction>>(() => new Map())
  const [base, setBase] = useState<Map<string, KeyAction>>(() => new Map())
  const baseRef = useRef<Map<string, KeyAction>>(new Map())
  const loadSeqRef = useRef(0)
  const [hasData, setHasData] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<KeyboardFeedback>({ tone: 'neutral', textKey: 'common.reading' })
  const [selected, setSelected] = useState<KeyPos | null>(null)
  const [dialogError, setDialogError] = useState<KeyboardError | null>(null)
  const [sets, setSets] = useState<KeymapSetSummary[]>([])
  const [activeSetId, setActiveSetId] = useState<string | null>(null)
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null)
  const [setDialog, setSetDialog] = useState<SetDialogState | null>(null)
  const [resetAllOpen, setResetAllOpen] = useState(false)

  useEffect(() => {
    layerRef.current = layer
  }, [layer])

  const applySetsState = useCallback((state: KeymapSetsState, preferSetId?: string | null): void => {
    const nextSets = state.sets ?? []
    const active = state.activeSetId ?? null
    setSets(nextSets)
    setActiveSetId(active)
    setSelectedSetId((existing) => {
      if (preferSetId && nextSets.some((item) => item.id === preferSetId)) return preferSetId
      if (existing && nextSets.some((item) => item.id === existing)) return existing
      if (active && nextSets.some((item) => item.id === active)) return active
      return null
    })
  }, [])

  const loadLayer = useCallback(
    async (targetLayer: number, silent: boolean): Promise<boolean> => {
      const seq = loadSeqRef.current + 1
      loadSeqRef.current = seq
      if (!silent) {
        setPhase('reading')
        setFeedback({ tone: 'neutral', textKey: 'common.reading' })
      }
      try {
        const keymap = await api.readKeyboardKeymap(deviceKey, targetLayer)
        if (seq !== loadSeqRef.current) return false
        const setState: KeymapSetsState | null = await api
          .listKeyboardKeymapSets(deviceKey)
          .catch((): KeymapSetsState | null => null)
        if (seq !== loadSeqRef.current) return false
        const resolvedLayer = typeof keymap.layer === 'number' ? keymap.layer : targetLayer
        const nextRows = typeof keymap.rows === 'number' && keymap.rows > 0 ? keymap.rows : RS7_ROWS
        const nextCols = typeof keymap.cols === 'number' && keymap.cols > 0 ? keymap.cols : RS7_COLS
        const isRs7Grid = nextRows === RS7_ROWS && nextCols === RS7_COLS
        const defMap = toActionMap(keymap.defaults ?? [])
        const baselineMap = toActionMap(keymap.baseline ?? [])
        let effectiveDefaults: Map<string, KeyAction>
        if (resolvedLayer === 0) {
          // 层 0：默认 = 内置出厂矩阵（defaults）；后端未返回时用 RS7 静态兜底。
          const baseMap = defMap.size > 0 ? defMap : isRs7Grid ? RS7_DEFAULT_MAP : defMap
          baseRef.current = baseMap
          setBase(baseMap)
          effectiveDefaults = baseMap
        } else {
          if (baseRef.current.size === 0) {
            const fallbackBase = defMap.size > 0 ? defMap : isRs7Grid ? RS7_DEFAULT_MAP : new Map<string, KeyAction>()
            baseRef.current = fallbackBase
            setBase(fallbackBase)
          }
          // 层 1–3：本层“默认”以本层基线（baseline）为准；无基线时默认未知 → 不标已修改、不提供恢复。
          effectiveDefaults = baselineMap.size > 0 ? baselineMap : new Map<string, KeyAction>()
        }
        setCurrent(toActionMap(keymap.keys ?? []))
        setDefaults(effectiveDefaults)
        setRows(nextRows)
        setCols(nextCols)
        setLayerCount(typeof keymap.layerCount === 'number' && keymap.layerCount > 0 ? keymap.layerCount : 1)
        setLayer(resolvedLayer)
        setHasData(true)
        setPhase('ready')
        if (setState) applySetsState(setState)
        if (!silent) setFeedback({ tone: 'neutral', textKey: 'status.readOk' })
        return true
      } catch (error) {
        if (seq !== loadSeqRef.current) return false
        if (!silent) {
          setPhase('failed')
          setFeedback({ tone: 'danger', textKey: 'status.readFailedRetry', detail: errorText(error) })
        }
        return false
      }
    },
    [api, applySetsState, deviceKey],
  )

  useEffect(() => {
    baseRef.current = new Map()
    loadSeqRef.current += 1
    layerRef.current = 0
    setLayer(0)
    setBase(new Map())
    setCurrent(new Map())
    setDefaults(new Map())
    setHasData(false)
    setSelected(null)
    setDialogError(null)
    setSetDialog(null)
    setResetAllOpen(false)
    void loadLayer(0, false)
  }, [loadLayer])

  useEffect(() => {
    const off = window.deviceAPI.onHidChanged(() => {
      void loadLayer(layerRef.current, true)
    })
    return off
  }, [loadLayer])

  const refreshSets = useCallback(
    async (preferSetId?: string | null): Promise<boolean> => {
      try {
        const state = await api.listKeyboardKeymapSets(deviceKey)
        applySetsState(state, preferSetId)
        return true
      } catch (error) {
        setFeedback({ tone: 'danger', textKey: 'keyboard.status.failed', detail: errorText(error) })
        return false
      }
    },
    [api, applySetsState, deviceKey],
  )

  const runChange = useCallback(
    async (input: KeymapOp, successKey: MessageKey): Promise<ChangeOutcome> => {
      if (busy) return { ok: false, feedback: { tone: 'danger', textKey: 'keyboard.status.failed' } }
      setBusy(true)
      try {
        const result = await api.changeKeyboardKeymap({ deviceKey, layer: layerRef.current, ...input })
        const fb = changeFeedback(t, result, successKey)
        setFeedback(fb)
        await loadLayer(layerRef.current, true)
        return { ok: result.ok === true, feedback: fb }
      } catch (error) {
        const fb: KeyboardFeedback = { tone: 'danger', textKey: 'keyboard.status.failed', detail: errorText(error) }
        setFeedback(fb)
        return { ok: false, feedback: fb }
      } finally {
        setBusy(false)
      }
    },
    [api, busy, deviceKey, loadLayer, t],
  )

  const slots = useMemo(() => resolveKeymapSlots(current, defaults, base), [current, defaults, base])
  const cells = useMemo(
    () => buildKeymapCells({ t, layer, current, defaults, base, slots }),
    [t, layer, current, defaults, base, slots],
  )
  const selectedCell = useMemo(
    () => (selected ? cells.find((cell) => samePos(cell.pos, selected)) ?? null : null),
    [cells, selected],
  )
  const locked = busy || phase === 'reading'
  const writeLocked = locked || readOnly
  const defaultsKnown = defaults.size > 0

  useEffect(() => {
    if (selected && hasData && !cells.some((cell) => samePos(cell.pos, selected))) {
      setSelected(null)
      setDialogError(null)
    }
  }, [cells, hasData, selected])

  const gridCells = useMemo(
    () =>
      cells.map((cell) => ({
        row: cell.pos.row,
        col: cell.pos.col,
        label: cell.label,
        ...(cell.sub ? { sub: cell.sub } : {}),
        tone: cell.tone,
        dot: cell.modified,
        title:
          cell.kind === 'inherited'
            ? cell.label + ' · ' + t('keymap.transparent')
            : cell.sub
              ? cell.label + ' · ' + cell.sub
              : cell.label,
      })),
    [cells, t],
  )

  const layerIndexes = useMemo(
    () => Array.from({ length: Math.max(1, layerCount) }, (_, index) => index),
    [layerCount],
  )

  const changeLayer = (next: number): void => {
    if (locked || next === layer) return
    setSelected(null)
    setDialogError(null)
    void loadLayer(next, false)
  }

  const editingSet = useMemo(
    () => (selectedSetId ? sets.find((item) => item.id === selectedSetId) ?? null : null),
    [selectedSetId, sets],
  )

  const applyDialogError = (outcome: ChangeOutcome): void => {
    setDialogError(toKeyboardError(outcome.feedback))
  }

  const handlePick = async (action: KeyAction): Promise<void> => {
    const target = selected
    if (!target) return
    const outcome = await runChange({ operation: 'set', target, action }, 'status.applied')
    if (outcome.ok) {
      setSelected(null)
      setDialogError(null)
    } else {
      applyDialogError(outcome)
    }
  }

  const handleDisable = async (): Promise<void> => {
    const target = selected
    if (!target) return
    const outcome = await runChange({ operation: 'disable', target }, 'keymap.status.disabled')
    if (outcome.ok) {
      setSelected(null)
      setDialogError(null)
    } else {
      applyDialogError(outcome)
    }
  }

  const handleResetKey = async (): Promise<void> => {
    const target = selected
    if (!target) return
    const outcome = await runChange({ operation: 'reset-key', target }, 'keymap.status.keyReset')
    if (outcome.ok) {
      setSelected(null)
      setDialogError(null)
    } else {
      applyDialogError(outcome)
    }
  }

  const handleSwap = async (target2: KeyPos): Promise<void> => {
    const target = selected
    if (!target) return
    const outcome = await runChange({ operation: 'swap', target, target2 }, 'keymap.status.swapped')
    if (outcome.ok) {
      setSelected(null)
      setDialogError(null)
    } else {
      applyDialogError(outcome)
    }
  }

  const confirmResetAll = async (): Promise<void> => {
    if (busy) return
    setResetAllOpen(false)
    await runChange({ operation: 'reset-all' }, 'keymap.status.resetAll')
  }

  const applySelectedSet = async (): Promise<void> => {
    if (!selectedSetId || busy) return
    const target = sets.find((item) => item.id === selectedSetId) ?? null
    const targetLayer = target?.layer ?? layerRef.current
    setBusy(true)
    try {
      const result = await api.applyKeyboardKeymapSet({ deviceKey, setId: selectedSetId })
      setFeedback(changeFeedback(t, result, 'status.applied'))
      await loadLayer(result.ok ? targetLayer : layerRef.current, true)
    } catch (error) {
      setFeedback({ tone: 'danger', textKey: 'keyboard.status.failed', detail: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  const submitSetDialog = async (): Promise<void> => {
    if (!setDialog || busy) return
    const mode = setDialog.mode
    if (mode === 'delete') {
      if (!editingSet) return
      setBusy(true)
      try {
        const result = await api.deleteKeyboardKeymapSet({ deviceKey, setId: editingSet.id })
        if (result.ok === false) {
          setSetDialog((cur) => (cur ? { ...cur, error: toKeyboardError(actionFeedback(t, result, 'keymap.status.deleted')) } : cur))
          return
        }
        setSetDialog(null)
        setFeedback(actionFeedback(t, result, 'keymap.status.deleted'))
        if (result.sets) applySetsState(result.sets, null)
        else await refreshSets(null)
      } catch (error) {
        setSetDialog((cur) => (cur ? { ...cur, error: { textKey: 'keyboard.status.failed', detail: errorText(error) } } : cur))
      } finally {
        setBusy(false)
      }
      return
    }
    const name = setDialog.name.trim()
    if (!name) {
      setSetDialog((cur) => (cur ? { ...cur, error: { textKey: 'keymap.sets.nameRequired' } } : cur))
      return
    }
    setBusy(true)
    try {
      if (mode === 'save') {
        const result = await api.saveKeyboardKeymapSet({ deviceKey, name, layer: layerRef.current })
        if (result.ok === false) {
          setSetDialog((cur) => (cur ? { ...cur, error: toKeyboardError(actionFeedback(t, result, 'keymap.status.saved')) } : cur))
          return
        }
        setSetDialog(null)
        setFeedback(actionFeedback(t, result, 'keymap.status.saved'))
        if (result.sets) applySetsState(result.sets, result.set?.id ?? null)
        else await refreshSets(result.set?.id ?? null)
      } else {
        if (!editingSet) return
        const result = await api.renameKeyboardKeymapSet({ deviceKey, setId: editingSet.id, name })
        if (result.ok === false) {
          setSetDialog((cur) => (cur ? { ...cur, error: toKeyboardError(actionFeedback(t, result, 'keymap.status.renamed')) } : cur))
          return
        }
        setSetDialog(null)
        setFeedback(actionFeedback(t, result, 'keymap.status.renamed'))
        if (result.sets) applySetsState(result.sets, editingSet.id)
        else await refreshSets(editingSet.id)
      }
    } catch (error) {
      setSetDialog((cur) => (cur ? { ...cur, error: { textKey: 'keyboard.status.failed', detail: errorText(error) } } : cur))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      {/* 工具栏：层切换 + 刷新 + 恢复本层默认 */}
      <div className="flex flex-wrap items-center gap-2">
        {layerCount > 1 && (
          <Tabs value={String(layer)} onValueChange={(value) => changeLayer(Number(value))}>
            <Segmented aria-label={t('keymap.layersLabel')}>
              {layerIndexes.map((index) => {
                const nameKey = layerCount === 4 ? layerNameKey(index) : null
                return (
                  <SegmentedItem
                    key={index}
                    value={String(index)}
                    disabled={locked}
                    title={nameKey ? t(nameKey) : undefined}
                  >
                    {t('keymap.layer', { n: index + 1 })}
                  </SegmentedItem>
                )
              })}
            </Segmented>
          </Tabs>
        )}
        {readOnly && <Badge tone="outline">{t('status.readOnly')}</Badge>}
        <span className="ml-auto" />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={locked}
          onClick={() => {
            void loadLayer(layer, false)
          }}
        >
          {phase === 'reading' ? t('common.reading') : t('common.refresh')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={writeLocked || !hasData || !defaultsKnown}
          title={!defaultsKnown && hasData ? t('keymap.resetUnavailable') : undefined}
          onClick={() => setResetAllOpen(true)}
        >
          {t('keymap.resetAll')}
        </Button>
      </div>

      {/* 键盘布局 */}
      <div className="mt-3">
        {hasData ? (
          <KeyboardGrid
            rows={rows}
            cols={cols}
            cells={gridCells}
            selected={selected}
            disabled={locked}
            ariaLabel={t('keymap.gridAria')}
            onSelect={(pos) => {
              if (locked) return
              setDialogError(null)
              setSelected(pos)
            }}
          />
        ) : phase === 'reading' || phase === 'idle' ? (
          <div className="h-[294px] animate-pulse rounded-[12px] border border-line bg-surface-2/50 motion-reduce:animate-none" />
        ) : (
          <p className="rounded-[12px] border border-dashed border-line px-3 py-8 text-center text-caption text-ink-3">
            {t('keymap.notRead')}
          </p>
        )}
      </div>

      {/* 图例 */}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-3">
        <span className="flex items-center gap-1.5">
          <span className="size-[5px] rounded-full bg-accent" aria-hidden />
          {t('keymap.modifiedLegend')}
        </span>
        <span className="ml-auto">{readOnly ? t('keymap.gridHintReadOnly') : t('keymap.gridHint')}</span>
      </div>

      {/* 状态 */}
      <p
        role="status"
        title={feedback.detail}
        className={cn('mt-3 rounded-[10px] px-3 py-2.5 text-caption', FEEDBACK_CLASS[feedback.tone])}
      >
        {feedbackText(t, feedback)}
      </p>

      {/* 按键配置（多套） */}
      <div className="mt-4 border-t border-line/70 pt-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-caption font-medium text-ink-2">{t('keymap.sets.title')}</span>
          <Select
            value={selectedSetId ?? ''}
            onValueChange={(value) => {
              if (!locked && value) setSelectedSetId(value)
            }}
            disabled={locked || sets.length === 0}
          >
            <SelectTrigger className="h-[28px] w-[164px] text-[11px]" aria-label={t('keymap.sets.selectAria')}>
              <SelectValue placeholder={sets.length === 0 ? t('keymap.sets.none') : t('keymap.sets.placeholder')} />
            </SelectTrigger>
            <SelectContent>
              {sets.map((set) => (
                <SelectItem key={set.id} value={set.id}>
                  {layerCount > 1 && set.layer !== undefined ? set.name + ' · ' + t('keymap.layer', { n: set.layer + 1 }) : set.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedSetId && selectedSetId === activeSetId && <Badge tone="success">{t('keymap.sets.active')}</Badge>}
          <Button
            type="button"
            size="sm"
            variant="soft"
            disabled={writeLocked || !selectedSetId}
            onClick={() => {
              void applySelectedSet()
            }}
          >
            {t('keymap.sets.apply')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={writeLocked || !hasData}
            onClick={() => setSetDialog({ mode: 'save', name: '', error: null })}
          >
            {t('keymap.sets.saveCurrent')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={writeLocked || !editingSet}
            onClick={() => {
              if (editingSet) setSetDialog({ mode: 'rename', name: editingSet.name, error: null })
            }}
          >
            {t('common.rename')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={writeLocked || !editingSet}
            onClick={() => {
              if (editingSet) setSetDialog({ mode: 'delete', name: editingSet.name, error: null })
            }}
          >
            {t('common.delete')}
          </Button>
        </div>
        {sets.length === 0 && <p className="mt-2 text-caption text-ink-3">{t('keymap.sets.empty')}</p>}
      </div>

      {/* 按键编辑 / 交换弹层 */}
      <KeymapKeyDialog
        open={selectedCell !== null}
        layer={layer}
        rows={rows}
        cols={cols}
        cell={selectedCell}
        cells={cells}
        busy={busy}
        readOnly={readOnly}
        error={dialogError}
        onClose={() => {
          if (busy) return
          setSelected(null)
          setDialogError(null)
        }}
        onPick={(action) => {
          void handlePick(action)
        }}
        onDisable={() => {
          void handleDisable()
        }}
        onResetKey={() => {
          void handleResetKey()
        }}
        onSwap={(target2) => {
          void handleSwap(target2)
        }}
      />

      {/* 恢复本层默认确认 */}
      <Dialog
        open={resetAllOpen}
        onOpenChange={(open) => {
          if (!open && !busy) setResetAllOpen(false)
          if (open && !busy) setResetAllOpen(true)
        }}
      >
        <DialogContent>
          <DialogTitle>{t('keymap.resetAllTitle')}</DialogTitle>
          <DialogDescription>{t('keymap.resetAllDesc', { layer: t('keymap.layer', { n: layer + 1 }) })}</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setResetAllOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() => {
                void confirmResetAll()
              }}
            >
              {busy ? t('keyboard.working') : t('keymap.resetAllConfirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 保存 / 重命名 / 删除按键配置 */}
      <Dialog
        open={setDialog !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setSetDialog(null)
        }}
      >
        <DialogContent>
          {setDialog && (
            <>
              <DialogTitle>
                {setDialog.mode === 'save'
                  ? t('keymap.sets.saveTitle')
                  : setDialog.mode === 'rename'
                    ? t('keymap.sets.renameTitle')
                    : t('keymap.sets.deleteTitle')}
              </DialogTitle>
              <DialogDescription>
                {setDialog.mode === 'save'
                  ? t('keymap.sets.saveDesc')
                  : setDialog.mode === 'rename'
                    ? t('keymap.sets.renameDesc')
                    : t('keymap.sets.deleteDesc', { name: editingSet?.name ?? '' })}
              </DialogDescription>
              {setDialog.mode !== 'delete' ? (
                <Input
                  className="mt-4"
                  autoFocus
                  maxLength={SET_NAME_MAX}
                  placeholder={t('keymap.sets.namePlaceholder')}
                  value={setDialog.name}
                  onChange={(event) =>
                    setSetDialog((cur) => (cur ? { ...cur, name: event.target.value, error: null } : cur))
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void submitSetDialog()
                    }
                  }}
                />
              ) : (
                editingSet && (
                  <div className="mt-4 rounded-[12px] border border-line bg-surface-2/50 px-3 py-2.5 text-caption text-ink-2">
                    {layerCount > 1 && editingSet.layer !== undefined
                      ? editingSet.name + ' · ' + t('keymap.layer', { n: editingSet.layer + 1 })
                      : editingSet.name}
                  </div>
                )
              )}
              {setDialog.error && (
                <p
                  role="status"
                  title={setDialog.error.detail}
                  className="mt-3 rounded-[10px] bg-danger-soft px-3 py-2 text-caption text-danger"
                >
                  {errorTextValue(t, setDialog.error)}
                </p>
              )}
              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setSetDialog(null)}>
                  {t('common.cancel')}
                </Button>
                {setDialog.mode === 'delete' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => {
                      void submitSetDialog()
                    }}
                  >
                    {busy ? t('keyboard.working') : t('common.delete')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={busy || !setDialog.name.trim()}
                    onClick={() => {
                      void submitSetDialog()
                    }}
                  >
                    {busy ? t('keyboard.working') : t('common.save')}
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
