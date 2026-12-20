import { useCallback, useEffect, useMemo, useState, useRef } from 'react'
import type {
  KeyboardKeymapApi,
  KeyboardMagneticApi,
  KeyboardMagneticKey,
  KeyboardMagneticState,
  KeyAction,
  KeyPos,
  MagneticChangeInput,
  NumberRange,
} from '../../lib/keyboard-api'
import type { MessageKey } from '../../i18n'
import { useI18n } from '../../i18n'
import { changeFeedback, errorText, feedbackText, FEEDBACK_CLASS, type KeyboardFeedback } from '../../lib/keyboard-feedback'
import { keycapLabel } from '../../lib/keymap-labels'
import {
  RS7_COLS,
  RS7_ROWS,
  clampNumber,
  featureEnabled,
  formatMm,
  normalizeRange,
  posKey,
  roundToStep,
  samePos,
  toPosMap,
} from '../../lib/keyboard-view'
import {
  magneticSlotPositions,
  orderedSocdKeys,
  socdManagedPositions,
  socdModeLabelKey,
  socdSlotViews,
  summarizeMagnetic,
  type SocdSlotView,
} from '../../lib/magnetic-view'
import { cn } from '../../lib/utils'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { Slider } from '../ui/slider'
import { Switch } from '../ui/switch'
import { ParameterRow } from './parameter-row'
import { KeyboardGrid } from './keyboard-grid'

const FALLBACK_TRAVEL: NumberRange = { min: 0.1, max: 3.4, step: 0.02, unit: 'mm' }
const FALLBACK_RT: NumberRange = { min: 0.02, max: 3.4, step: 0.02, unit: 'mm' }
const FALLBACK_DEADBAND: NumberRange = { min: 0.02, max: 0.5, step: 0.02, unit: 'mm' }

type Phase = 'idle' | 'reading' | 'ready' | 'failed'

interface GlobalDraft {
  travel: number
  rtOn: boolean
  press: number
  release: number
  deadTop: number
  deadBottom: number
}

interface KeyDraft {
  point: number
  rtOn: boolean
  press: number
  release: number
}

function SliderControl({
  label,
  value,
  range,
  disabled,
  onChange,
}: {
  label: string
  value: number
  range: NumberRange
  disabled?: boolean
  onChange: (next: number) => void
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3">
      <Slider
        className="w-[150px]"
        min={range.min}
        max={range.max}
        step={range.step}
        value={[value]}
        disabled={disabled}
        aria-label={label}
        onValueChange={(values) => {
          const next = values[0]
          if (typeof next === 'number') onChange(roundToStep(next, range.step))
        }}
      />
      <span className="tabular w-[64px] text-right text-caption font-medium text-ink">{formatMm(value, range.step)} mm</span>
    </div>
  )
}

/**
 * 磁轴面板：全局/单键触发点、快速触发（按下/抬起灵敏度）、死区、只读 SOCD 槽。
 * - 只显示 features 为 true 的项；不支持的高级项不显示假开关。
 * - SOCD 管理键（advancedSlots 的 key1/key2）：网格角标 SOCD、单键控件禁用并提示、全局汇总排除。
 * - 恢复基线 = 首次读取快照（reset-all / reset-key），不假设固定默认值。
 * - readOnly（magneticWrite=false）：只读展示 + 写入控件禁用。
 */
export function MagneticPanel({
  deviceKey,
  api,
  keymapApi,
  readOnly = false,
}: {
  deviceKey: string
  api: KeyboardMagneticApi
  keymapApi: KeyboardKeymapApi | null
  /** 只读：可读取/查看当前值，但禁用所有写入控件（磁轴写入未验证时由 feature support 指定）。 */
  readOnly?: boolean
}): React.JSX.Element {
  const { t } = useI18n()
  const [phase, setPhase] = useState<Phase>('idle')
  const [busy, setBusy] = useState(false)
  const [magnetic, setMagnetic] = useState<KeyboardMagneticState | null>(null)
  const [labelMap, setLabelMap] = useState<Map<string, KeyAction>>(() => new Map())
  const [selected, setSelected] = useState<KeyPos | null>(null)
  const [feedback, setFeedback] = useState<KeyboardFeedback>({ tone: 'neutral', textKey: 'common.reading' })
  const [globalDraft, setGlobalDraft] = useState<GlobalDraft | null>(null)
  const [keyDraft, setKeyDraft] = useState<KeyDraft | null>(null)
  const [resetAllOpen, setResetAllOpen] = useState(false)
  const loadSeqRef = useRef(0)

  const keyMap = useMemo(() => toPosMap(magnetic?.keys ?? []), [magnetic])

  const loadLabels = useCallback(
    async (state: KeyboardMagneticState): Promise<Map<string, KeyAction>> => {
      const fromState = toPosMap(state.defaults ?? [])
      if (fromState.size > 0) return fromState
      if (!keymapApi) return new Map()
      try {
        const keymap = await keymapApi.readKeyboardKeymap(deviceKey, 0)
        return toPosMap(keymap.defaults ?? [])
      } catch {
        return new Map()
      }
    },
    [deviceKey, keymapApi],
  )

  const load = useCallback(
    async (silent: boolean): Promise<boolean> => {
      const seq = loadSeqRef.current + 1
      loadSeqRef.current = seq
      if (!silent) {
        setPhase('reading')
        setFeedback({ tone: 'neutral', textKey: 'common.reading' })
      }
      try {
        const state = await api.readKeyboardMagnetic(deviceKey)
        if (seq !== loadSeqRef.current) return false
        const labels = await loadLabels(state)
        if (seq !== loadSeqRef.current) return false
        setMagnetic(state)
        setLabelMap(labels)
        setPhase('ready')
        if (!silent) setFeedback({ tone: 'neutral', textKey: 'status.readOk' })
        return true
      } catch (error) {
        if (seq !== loadSeqRef.current) return false
        if (!silent) {
          setMagnetic(null)
          setPhase('failed')
          setFeedback({ tone: 'danger', textKey: 'status.readFailedRetry', detail: errorText(error) })
        }
        return false
      }
    },
    [api, deviceKey, loadLabels],
  )

  useEffect(() => {
    loadSeqRef.current += 1
    setMagnetic(null)
    setLabelMap(new Map())
    setSelected(null)
    setGlobalDraft(null)
    setKeyDraft(null)
    setResetAllOpen(false)
    void load(false)
  }, [load])

  useEffect(() => {
    const off = window.deviceAPI.onHidChanged(() => {
      void load(true)
    })
    return off
  }, [load])

  const travelRange = useMemo(() => normalizeRange(magnetic?.ranges?.travel, FALLBACK_TRAVEL), [magnetic])
  const rtRange = useMemo(() => normalizeRange(magnetic?.ranges?.rt, FALLBACK_RT), [magnetic])
  const deadbandRange = useMemo(() => normalizeRange(magnetic?.ranges?.deadband, FALLBACK_DEADBAND), [magnetic])

  const features = magnetic?.features ?? null
  const showTravel = featureEnabled(features, ['travel', 'actuation', 'travelAll', 'travelKey'], true)
  const showRt = featureEnabled(features, ['rt', 'rapidTrigger', 'rtAll', 'rtKey'], true)
  const showDeadband = featureEnabled(features, ['deadband'], false) && (magnetic?.deadband ?? null) !== null

  const socdSlots = useMemo(() => socdSlotViews(magnetic?.advancedSlots), [magnetic])
  const managed = useMemo(() => socdManagedPositions(socdSlots), [socdSlots])
  // 只读 SOCD 块：后端返回 advancedSlots 且 features.socd 为真时显示（空则「未配置 SOCD」）。
  const hasAdvanced = Array.isArray(magnetic?.advancedSlots) && featureEnabled(features, ['socd'], true)
  const canReset = !!magnetic?.baseline

  const summary = useMemo(() => (magnetic ? summarizeMagnetic(magnetic.keys ?? [], managed) : null), [magnetic, managed])

  useEffect(() => {
    if (!magnetic || !summary) {
      setGlobalDraft(null)
      return
    }
    setGlobalDraft({
      travel: roundToStep(clampNumber(summary.travel.value, travelRange), travelRange.step),
      rtOn: summary.rtOn,
      press: roundToStep(clampNumber(summary.press.value, rtRange), rtRange.step),
      release: roundToStep(clampNumber(summary.release.value, rtRange), rtRange.step),
      deadTop: roundToStep(clampNumber(magnetic.deadband?.top ?? deadbandRange.min, deadbandRange), deadbandRange.step),
      deadBottom: roundToStep(clampNumber(magnetic.deadband?.bottom ?? deadbandRange.min, deadbandRange), deadbandRange.step),
    })
  }, [magnetic, summary, travelRange, rtRange, deadbandRange])

  const selectedKey = useMemo<KeyboardMagneticKey | null>(
    () => (selected ? keyMap.get(posKey(selected)) ?? null : null),
    [selected, keyMap],
  )
  const selectedSocd = !!selected && managed.has(posKey(selected))

  useEffect(() => {
    if (!selectedKey) {
      setKeyDraft(null)
      return
    }
    setKeyDraft({
      point: roundToStep(clampNumber(selectedKey.point, travelRange), travelRange.step),
      rtOn: selectedKey.rtOn,
      press: roundToStep(clampNumber(selectedKey.pressRt, rtRange), rtRange.step),
      release: roundToStep(clampNumber(selectedKey.releaseRt, rtRange), rtRange.step),
    })
    // 仅在所选按键或其读数变化时同步草稿；拖动滑块不触发。
  }, [selectedKey, travelRange, rtRange])

  const locked = busy || phase === 'reading'
  const writeLocked = locked || readOnly

  const runChange = useCallback(
    async (input: Omit<MagneticChangeInput, 'deviceKey'>, successKey: MessageKey): Promise<boolean> => {
      if (busy) return false
      setBusy(true)
      try {
        const result = await api.changeKeyboardMagnetic({ deviceKey, ...input })
        setFeedback(changeFeedback(t, result, successKey))
        await load(true)
        return result.ok === true
      } catch (error) {
        setFeedback({ tone: 'danger', textKey: 'keyboard.status.failed', detail: errorText(error) })
        return false
      } finally {
        setBusy(false)
      }
    },
    [api, busy, deviceKey, load, t],
  )

  const slotPositions = useMemo(() => magneticSlotPositions(magnetic?.defaults, magnetic?.keys ?? []), [magnetic])

  const keyLabelAt = useCallback(
    (pos: KeyPos): string => {
      const action = labelMap.get(posKey(pos)) ?? null
      return action ? keycapLabel(t, action) : t('keymap.positionKey', { pos: (pos.row + 1) + '·' + (pos.col + 1) })
    },
    [labelMap, t],
  )

  const gridCells = useMemo(
    () =>
      slotPositions.map((pos) => {
        const key = keyMap.get(posKey(pos))
        const action = labelMap.get(posKey(pos)) ?? null
        const label = keyLabelAt(pos)
        const sub = showTravel && key ? formatMm(key.point, travelRange.step) : undefined
        const isSocd = managed.has(posKey(pos))
        const managedHint = isSocd ? ' · ' + t('magnetic.socdManagedHint') : ''
        return {
          row: pos.row,
          col: pos.col,
          label,
          ...(sub ? { sub } : {}),
          tone: action && action.keyClass !== 0 ? ('special' as const) : ('normal' as const),
          dot: showRt && !!key?.rtOn,
          ...(isSocd ? { tag: 'SOCD' } : {}),
          selectable: !!key,
          title: (sub ? label + ' · ' + sub : label) + managedHint,
        }
      }),
    [slotPositions, keyMap, labelMap, keyLabelAt, managed, showTravel, showRt, travelRange.step, t],
  )

  const selectedLabel = selected ? keyLabelAt(selected) : ''

  const applyGlobalTravel = async (): Promise<void> => {
    if (!globalDraft) return
    await runChange({ operation: 'travel-all', travel: globalDraft.travel }, 'status.applied')
  }
  const applyGlobalRt = async (): Promise<void> => {
    if (!globalDraft) return
    await runChange(
      { operation: 'rt-all', rt: { on: globalDraft.rtOn, press: globalDraft.press, release: globalDraft.release } },
      'status.applied',
    )
  }
  const applyDeadband = async (): Promise<void> => {
    if (!globalDraft) return
    await runChange(
      { operation: 'deadband', deadband: { top: globalDraft.deadTop, bottom: globalDraft.deadBottom } },
      'status.applied',
    )
  }
  const applyKeyTravel = async (): Promise<void> => {
    if (!selected || !keyDraft || selectedSocd) return
    await runChange({ operation: 'travel-key', target: selected, travel: keyDraft.point }, 'status.applied')
  }
  const applyKeyRt = async (): Promise<void> => {
    if (!selected || !keyDraft || selectedSocd) return
    await runChange(
      { operation: 'rt-key', target: selected, rt: { on: keyDraft.rtOn, press: keyDraft.press, release: keyDraft.release } },
      'status.applied',
    )
  }
  const applyKeyReset = async (): Promise<void> => {
    if (!selected || selectedSocd) return
    await runChange({ operation: 'reset-key', target: selected }, 'magnetic.status.keyReset')
  }
  const confirmResetAll = async (): Promise<void> => {
    if (busy) return
    setResetAllOpen(false)
    await runChange({ operation: 'reset-all' }, 'magnetic.status.resetAll')
  }

  const hasControls = showTravel || showRt || showDeadband
  const travelMixed = summary ? !summary.travel.uniform : false
  const socdNames = (slot: SocdSlotView): string => {
    const keys = orderedSocdKeys(slot)
    if (keys.length === 0) return '—'
    return keys.map((pos) => keyLabelAt(pos)).join(' + ')
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-caption text-ink-3">{t('magnetic.gridHint')}</span>
        {readOnly && <Badge tone="outline">{t('status.readOnly')}</Badge>}
        <span className="ml-auto" />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={writeLocked || !magnetic || !canReset}
          title={magnetic && !canReset ? t('magnetic.resetUnavailable') : undefined}
          onClick={() => setResetAllOpen(true)}
        >
          {t('magnetic.resetAll')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={locked}
          onClick={() => {
            void load(false)
          }}
        >
          {phase === 'reading' ? t('common.reading') : t('common.refresh')}
        </Button>
      </div>

      <div className="mt-3">
        {magnetic ? (
          <KeyboardGrid
            rows={magnetic.rows > 0 ? magnetic.rows : RS7_ROWS}
            cols={magnetic.cols > 0 ? magnetic.cols : RS7_COLS}
            cells={gridCells}
            selected={selected}
            disabled={locked}
            ariaLabel={t('magnetic.gridAria')}
            onSelect={(pos) => {
              if (locked) return
              setSelected((cur) => (samePos(cur, pos) ? null : pos))
            }}
          />
        ) : phase === 'reading' || phase === 'idle' ? (
          <div className="h-[294px] animate-pulse rounded-[12px] border border-line bg-surface-2/50 motion-reduce:animate-none" />
        ) : (
          <p className="rounded-[12px] border border-dashed border-line px-3 py-8 text-center text-caption text-ink-3">
            {t('magnetic.notRead')}
          </p>
        )}
      </div>

      {magnetic && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-3">
          {showRt && (
            <span className="flex items-center gap-1.5">
              <span className="size-[5px] rounded-full bg-accent" aria-hidden />
              {t('magnetic.rtLegend')}
            </span>
          )}
          {managed.size > 0 && (
            <span className="flex items-center gap-1.5">
              <span className="rounded-[3px] bg-accent-soft px-[2px] text-[7px] font-semibold leading-[10px] text-accent-ink">SOCD</span>
              {t('magnetic.socdManagedHint')}
            </span>
          )}
          {showTravel && <span>{t('magnetic.unitHint')}</span>}
        </div>
      )}

      <p
        role="status"
        title={feedback.detail}
        className={cn('mt-3 rounded-[10px] px-3 py-2.5 text-caption', FEEDBACK_CLASS[feedback.tone])}
      >
        {feedbackText(t, feedback)}
      </p>

      {magnetic && !hasControls && !hasAdvanced && <p className="mt-4 text-caption text-ink-3">{t('magnetic.none')}</p>}

      {magnetic && hasControls && (
        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          {/* 全局 */}
          <div className="rounded-[14px] border border-line/70 bg-surface-2/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-body font-semibold text-ink">{t('magnetic.globalTitle')}</h4>
              {showTravel && (
                <span className="text-[11px] text-ink-3">
                  {travelMixed
                    ? t('magnetic.valuesDiffer')
                    : t('magnetic.currentValue', { value: formatMm(summary?.travel.value ?? 0, travelRange.step) })}
                </span>
              )}
            </div>
            {managed.size > 0 && <p className="mt-1 text-[11px] text-ink-3">{t('magnetic.socdSkipHint')}</p>}

            <div className="mt-2">
              {showTravel && globalDraft && (
                <ParameterRow
                  label={t('magnetic.travel')}
                  control={
                    <div className="flex items-center gap-2">
                      <SliderControl
                        label={t('magnetic.travel')}
                        value={globalDraft.travel}
                        range={travelRange}
                        disabled={writeLocked}
                        onChange={(next) => setGlobalDraft((cur) => (cur ? { ...cur, travel: next } : cur))}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="soft"
                        disabled={writeLocked}
                        onClick={() => {
                          void applyGlobalTravel()
                        }}
                      >
                        {t('common.apply')}
                      </Button>
                    </div>
                  }
                />
              )}

              {showRt && globalDraft && (
                <>
                  <ParameterRow
                    label={t('magnetic.rt')}
                    description={summary?.rtMixed ? t('magnetic.rtPartial') : undefined}
                    control={
                      <div className="flex items-center gap-2">
                        <Switch
                          aria-label={t('magnetic.rt')}
                          checked={globalDraft.rtOn}
                          disabled={writeLocked}
                          onCheckedChange={(checked) => setGlobalDraft((cur) => (cur ? { ...cur, rtOn: checked } : cur))}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="soft"
                          disabled={writeLocked}
                          onClick={() => {
                            void applyGlobalRt()
                          }}
                        >
                          {t('common.apply')}
                        </Button>
                      </div>
                    }
                  />
                  <ParameterRow
                    label={t('magnetic.rtPress')}
                    control={
                      <SliderControl
                        label={t('magnetic.rtPress')}
                        value={globalDraft.press}
                        range={rtRange}
                        disabled={writeLocked || !globalDraft.rtOn}
                        onChange={(next) => setGlobalDraft((cur) => (cur ? { ...cur, press: next } : cur))}
                      />
                    }
                  />
                  <ParameterRow
                    label={t('magnetic.rtRelease')}
                    control={
                      <SliderControl
                        label={t('magnetic.rtRelease')}
                        value={globalDraft.release}
                        range={rtRange}
                        disabled={writeLocked || !globalDraft.rtOn}
                        onChange={(next) => setGlobalDraft((cur) => (cur ? { ...cur, release: next } : cur))}
                      />
                    }
                  />
                </>
              )}

              {showDeadband && globalDraft && (
                <>
                  <ParameterRow
                    label={t('magnetic.deadbandTop')}
                    control={
                      <SliderControl
                        label={t('magnetic.deadbandTop')}
                        value={globalDraft.deadTop}
                        range={deadbandRange}
                        disabled={writeLocked}
                        onChange={(next) => setGlobalDraft((cur) => (cur ? { ...cur, deadTop: next } : cur))}
                      />
                    }
                  />
                  <ParameterRow
                    label={t('magnetic.deadbandBottom')}
                    control={
                      <SliderControl
                        label={t('magnetic.deadbandBottom')}
                        value={globalDraft.deadBottom}
                        range={deadbandRange}
                        disabled={writeLocked}
                        onChange={(next) => setGlobalDraft((cur) => (cur ? { ...cur, deadBottom: next } : cur))}
                      />
                    }
                  />
                  <div className="flex justify-end pt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="soft"
                      disabled={writeLocked}
                      onClick={() => {
                        void applyDeadband()
                      }}
                    >
                      {t('magnetic.applyDeadband')}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* 所选按键 */}
          <div className="rounded-[14px] border border-line/70 bg-surface-2/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-body font-semibold text-ink">{t('magnetic.selectedTitle')}</h4>
              {selected && (
                <span className="flex items-center gap-1.5">
                  {selectedSocd && <Badge tone="outline">SOCD</Badge>}
                  <Badge tone="accent">{selectedLabel}</Badge>
                </span>
              )}
            </div>

            {selected && selectedSocd && selectedKey ? (
              <div className="mt-3">
                <p className="rounded-[10px] bg-surface-2/70 px-3 py-2.5 text-caption text-ink-2">{t('magnetic.socdManagedHint')}</p>
                <p className="mt-2.5 text-caption text-ink-2">
                  {showTravel && t('magnetic.currentValue', { value: formatMm(selectedKey.point, travelRange.step) })}
                  {showTravel && showRt && ' · '}
                  {showRt && t('magnetic.rt') + ' ' + (selectedKey.rtOn ? t('demo.on') : t('demo.off'))}
                </p>
              </div>
            ) : selected && keyDraft && selectedKey ? (
              <div className="mt-2">
                {showTravel && (
                  <ParameterRow
                    label={t('magnetic.travel')}
                    hint={<span className="text-[11px] text-ink-3">{t('magnetic.currentValue', { value: formatMm(selectedKey.point, travelRange.step) })}</span>}
                    control={
                      <div className="flex items-center gap-2">
                        <SliderControl
                          label={t('magnetic.travel')}
                          value={keyDraft.point}
                          range={travelRange}
                          disabled={writeLocked}
                          onChange={(next) => setKeyDraft((cur) => (cur ? { ...cur, point: next } : cur))}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="soft"
                          disabled={writeLocked}
                          onClick={() => {
                            void applyKeyTravel()
                          }}
                        >
                          {t('common.apply')}
                        </Button>
                      </div>
                    }
                  />
                )}

                {showRt && (
                  <>
                    <ParameterRow
                      label={t('magnetic.rt')}
                      control={
                        <div className="flex items-center gap-2">
                          <Switch
                            aria-label={t('magnetic.rt')}
                            checked={keyDraft.rtOn}
                            disabled={writeLocked}
                            onCheckedChange={(checked) => setKeyDraft((cur) => (cur ? { ...cur, rtOn: checked } : cur))}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="soft"
                            disabled={writeLocked}
                            onClick={() => {
                              void applyKeyRt()
                            }}
                          >
                            {t('common.apply')}
                          </Button>
                        </div>
                      }
                    />
                    <ParameterRow
                      label={t('magnetic.rtPress')}
                      control={
                        <SliderControl
                          label={t('magnetic.rtPress')}
                          value={keyDraft.press}
                          range={rtRange}
                          disabled={writeLocked || !keyDraft.rtOn}
                          onChange={(next) => setKeyDraft((cur) => (cur ? { ...cur, press: next } : cur))}
                        />
                      }
                    />
                    <ParameterRow
                      label={t('magnetic.rtRelease')}
                      control={
                        <SliderControl
                          label={t('magnetic.rtRelease')}
                          value={keyDraft.release}
                          range={rtRange}
                          disabled={writeLocked || !keyDraft.rtOn}
                          onChange={(next) => setKeyDraft((cur) => (cur ? { ...cur, release: next } : cur))}
                        />
                      }
                    />
                  </>
                )}

                <div className="flex justify-end pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={writeLocked || !canReset}
                    title={!canReset ? t('magnetic.resetUnavailable') : undefined}
                    onClick={() => {
                      void applyKeyReset()
                    }}
                  >
                    {t('magnetic.resetKey')}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-caption text-ink-3">{t('magnetic.noSelection')}</p>
            )}
          </div>
        </div>
      )}

      {/* 只读 SOCD 槽（高级动作只读展示；不提供编辑） */}
      {magnetic && hasAdvanced && (
        <div className="mt-4 rounded-[14px] border border-line/70 bg-surface-2/20 p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-body font-semibold text-ink">{t('magnetic.socdTitle')}</h4>
            <Badge tone="outline">{t('status.readOnly')}</Badge>
          </div>
          {socdSlots.length === 0 ? (
            <p className="mt-3 text-caption text-ink-3">{t('magnetic.socdNone')}</p>
          ) : (
            <ul className="mt-2.5 space-y-1.5">
              {socdSlots.map((slot) => (
                <li
                  key={slot.index}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[10px] border border-line/60 bg-surface px-3 py-2 text-caption text-ink-2"
                >
                  <span className="font-medium text-ink">{socdNames(slot)}</span>
                  <Badge tone="neutral" title={slot.modeName}>
                    {socdModeLabelKey(slot.mode, slot.modeName) ? t(socdModeLabelKey(slot.mode, slot.modeName) ?? 'magnetic.socdTitle') : slot.modeName}
                  </Badge>
                  {slot.point !== null && <span>{t('magnetic.socdPoint', { value: formatMm(slot.point, travelRange.step) })}</span>}
                  {slot.rt !== null && <span>{t('magnetic.rt') + ' ' + (slot.rt ? t('demo.on') : t('demo.off'))}</span>}
                  {slot.layer > 0 && <span className="text-ink-3">{t('keymap.layer', { n: slot.layer + 1 })}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 恢复磁轴基线确认 */}
      <Dialog
        open={resetAllOpen}
        onOpenChange={(open) => {
          if (busy) return
          setResetAllOpen(open)
        }}
      >
        <DialogContent>
          <DialogTitle>{t('magnetic.resetAllTitle')}</DialogTitle>
          <DialogDescription>{t('magnetic.resetAllDesc')}</DialogDescription>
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
              {busy ? t('keyboard.working') : t('magnetic.resetAllConfirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
