import { useEffect, useMemo, useState } from 'react'
import type { KeyAction, KeyPos } from '../../lib/keyboard-api'
import {
  KEY_GROUP_LABEL_KEY,
  actionOptionLabel,
  keyActionOf,
  keyDefSearchText,
  keyOptionGroups,
  keyOptionLabel,
  sameAction,
} from '../../lib/keymap-labels'
import type { KeymapCell } from '../../lib/keymap-view'
import { samePos } from '../../lib/keyboard-view'
import { errorTextValue, type KeyboardError } from '../../lib/keyboard-feedback'
import { useI18n } from '../../i18n'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { Input } from '../ui/input'
import { Segmented, SegmentedItem, Tabs } from '../ui/tabs'
import { KeyboardGrid, type KeyboardGridCell } from './keyboard-grid'

export interface KeymapKeyDialogProps {
  open: boolean
  layer: number
  rows: number
  cols: number
  /** 当前编辑的键（open 时必须非空）。 */
  cell: KeymapCell | null
  /** 当前层全部键格（用于交换目标）。 */
  cells: KeymapCell[]
  busy: boolean
  readOnly?: boolean
  error: KeyboardError | null
  onClose: () => void
  onPick: (action: KeyAction) => void
  onDisable: () => void
  onResetKey: () => void
  onSwap: (target2: KeyPos) => void
}

export function KeymapKeyDialog({
  open,
  layer,
  rows,
  cols,
  cell,
  cells,
  busy,
  readOnly = false,
  error,
  onClose,
  onPick,
  onDisable,
  onResetKey,
  onSwap,
}: KeymapKeyDialogProps): React.JSX.Element {
  const { t } = useI18n()
  const [mode, setMode] = useState<'pick' | 'swap'>('pick')
  const [picked, setPicked] = useState<KeyAction | null>(null)
  const [query, setQuery] = useState('')
  const [swapTarget, setSwapTarget] = useState<KeyPos | null>(null)
  const posCode = cell ? cell.key : ''

  useEffect(() => {
    if (!open) return
    setMode('pick')
    setPicked(null)
    setQuery('')
    setSwapTarget(null)
  }, [open, posCode])

  const groups = useMemo(() => {
    const text = query.trim().toLowerCase()
    return keyOptionGroups()
      .map((entry) => ({
        group: entry.group,
        keys: text ? entry.keys.filter((def) => keyDefSearchText(t, def).includes(text)) : entry.keys,
      }))
      .filter((entry) => entry.keys.length > 0)
  }, [query, t])

  const swapCells = useMemo<KeyboardGridCell[]>(
    () =>
      cells.map((entry) => ({
        row: entry.pos.row,
        col: entry.pos.col,
        label: entry.label,
        tone: entry.tone,
        dot: entry.modified,
        selectable: entry.key !== posCode,
        title: entry.label,
      })),
    [cells, posCode],
  )

  const handleOpenChange = (next: boolean): void => {
    if (next || busy) return
    onClose()
  }

  const canApplyPick = !!picked && !busy && !sameAction(picked, cell?.current ?? null)
  const canSwap = !!swapTarget && !busy && !samePos(swapTarget, cell?.pos ?? null)
  const canDisable = !!cell && cell.kind !== 'disabled' && cell.kind !== 'empty'

  return (
    <Dialog open={open && cell !== null} onOpenChange={handleOpenChange}>
      <DialogContent className="w-[560px] max-w-[calc(100vw-32px)]">
        {cell && (
          <>
            <DialogTitle>{t('keymap.dialog.title', { key: cell.label })}</DialogTitle>
            <DialogDescription>{readOnly ? t('keymap.dialog.descReadOnly') : t('keymap.dialog.desc')}</DialogDescription>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="min-w-0 rounded-[12px] border border-line bg-surface-2/50 px-3 py-2.5">
                <p className="text-[11px] text-ink-3">{t('keymap.dialog.currentKey')}</p>
                <p className="mt-1 truncate text-title font-semibold text-ink" title={cell.label}>
                  {cell.label}
                </p>
                {cell.kind === 'inherited' && (
                  <p className="mt-0.5 text-[11px] text-ink-3">{t('keymap.transparent')}</p>
                )}
                {cell.kind === 'disabled' && cell.modified && (
                  <p className="mt-0.5 text-[11px] text-ink-3">{t('keymap.dialog.disabledHint')}</p>
                )}
              </div>
              <div className="min-w-0 rounded-[12px] border border-line bg-surface-2/50 px-3 py-2.5">
                <p className="text-[11px] text-ink-3">{t('keymap.dialog.defaultKey')}</p>
                <p className="mt-1 truncate text-title font-medium text-ink-2" title={cell.defaultLabel}>
                  {cell.defaultLabel}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-3">{t('keymap.layer', { n: layer + 1 })}</p>
              </div>
            </div>

            {readOnly ? (
              <>
                <p className="mt-4 rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-2">{t('keymap.readOnlyHint')}</p>
                <div className="mt-4 flex justify-end">
                  <Button type="button" size="sm" variant="secondary" onClick={onClose}>
                    {t('common.close')}
                  </Button>
                </div>
              </>
            ) : (
              <>
            <Tabs
              value={mode}
              onValueChange={(value) => setMode(value === 'swap' ? 'swap' : 'pick')}
            >
              <Segmented className="mt-4">
                <SegmentedItem value="pick">{t('keymap.dialog.tabPick')}</SegmentedItem>
                <SegmentedItem value="swap">{t('keymap.dialog.tabSwap')}</SegmentedItem>
              </Segmented>
            </Tabs>

            {mode === 'pick' ? (
              <>
                <Input
                  className="mt-3"
                  autoFocus
                  placeholder={t('keymap.dialog.searchPlaceholder')}
                  aria-label={t('keymap.dialog.searchLabel')}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                <div className="mt-2.5 max-h-[216px] space-y-2.5 overflow-y-auto pr-1">
                  {groups.map((entry) => (
                    <div key={entry.group}>
                      <p className="mb-1.5 text-[11px] font-medium text-ink-3">{t(KEY_GROUP_LABEL_KEY[entry.group])}</p>
                      <div className="flex flex-wrap gap-1">
                        {entry.keys.map((def) => {
                          const action = keyActionOf(def)
                          const active = sameAction(action, picked)
                          return (
                            <button
                              key={def.keyClass + ':' + def.keyId}
                              type="button"
                              disabled={busy}
                              aria-pressed={active}
                              data-key-option={def.keyClass + ':' + def.keyId}
                              onClick={() => setPicked(action)}
                              className={cn(
                                'h-[28px] whitespace-nowrap rounded-[7px] border px-2 text-[11px] leading-none transition-colors duration-100',
                                active
                                  ? 'border-accent/50 bg-accent-soft font-medium text-accent-ink'
                                  : 'border-line bg-surface text-ink-2 hover:border-line-strong',
                              )}
                            >
                              {keyOptionLabel(t, def)}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                  {groups.length === 0 && (
                    <p className="py-5 text-center text-caption text-ink-3">{t('keymap.dialog.noMatch')}</p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {cell.canReset && (
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onResetKey}>
                      {t('keymap.dialog.resetKey')}
                    </Button>
                  )}
                  {canDisable && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-danger hover:bg-danger-soft hover:text-danger"
                      disabled={busy}
                      onClick={onDisable}
                    >
                      {t('keymap.dialog.disable')}
                    </Button>
                  )}
                  {picked && (
                    <span className="truncate text-caption text-ink-3">
                      {t('keymap.dialog.picked', { key: actionOptionLabel(t, picked) })}
                    </span>
                  )}
                  <span className="ml-auto" />
                  <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onClose}>
                    {t('common.cancel')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={!canApplyPick}
                    onClick={() => {
                      if (picked) onPick(picked)
                    }}
                  >
                    {busy ? t('keyboard.applying') : t('common.apply')}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-3 text-caption text-ink-3">{t('keymap.dialog.swapHint')}</p>
                <div className="mt-2 max-h-[260px] overflow-y-auto pr-1">
                  <KeyboardGrid
                    rows={rows}
                    cols={cols}
                    cells={swapCells}
                    selected={swapTarget}
                    disabled={busy}
                    ariaLabel={t('keymap.dialog.swapTargetAria')}
                    onSelect={(pos) => setSwapTarget((current) => (samePos(current, pos) ? null : pos))}
                  />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {swapTarget && (
                    <span className="truncate text-caption text-ink-3">
                      {t('keymap.dialog.swapSelected', { key: cells.find((entry) => samePos(entry.pos, swapTarget))?.label ?? '' })}
                    </span>
                  )}
                  <span className="ml-auto" />
                  <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onClose}>
                    {t('common.cancel')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={!canSwap}
                    onClick={() => {
                      if (swapTarget) onSwap(swapTarget)
                    }}
                  >
                    {busy ? t('keyboard.applying') : t('keymap.dialog.swapApply')}
                  </Button>
                </div>
              </>
            )}

            {error && (
              <p role="status" title={error.detail} className="mt-3 rounded-[10px] bg-danger-soft px-3 py-2 text-caption text-danger">
                {errorTextValue(t, error)}
              </p>
            )}
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
