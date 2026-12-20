import { cn } from '../../lib/utils'

export type GridTone = 'normal' | 'modified' | 'disabled' | 'inherited' | 'special'

export interface KeyboardGridCell {
  row: number
  col: number
  label: string
  sub?: string
  title?: string
  tone?: GridTone
  /** 右上角小圆点（改键=已修改；磁轴=已开启快速触发）。 */
  dot?: boolean
  /** 左上角小标签（磁轴：SOCD 管理键等）。 */
  tag?: string
  /** 是否禁用点击（如无键位）。 */
  selectable?: boolean
}

const TONE_CLASS: Record<GridTone, string> = {
  normal: 'border-line bg-surface text-ink-2 hover:border-line-strong',
  modified: 'border-line bg-surface text-ink hover:border-line-strong',
  disabled: 'border-dashed border-line bg-surface-2/40 text-ink-3 hover:border-line-strong',
  inherited: 'border-dashed border-line bg-surface-2/30 text-ink-3 hover:border-line-strong',
  special: 'border-line bg-surface-3 text-ink-2 hover:border-line-strong',
}

const SELECTED_CLASS = 'border-accent/50 bg-accent-soft text-accent-ink ring-1 ring-accent/25'

export function KeyboardGrid({
  rows,
  cols,
  cells,
  selected,
  onSelect,
  disabled,
  ariaLabel,
}: {
  rows: number
  cols: number
  cells: KeyboardGridCell[]
  selected?: { row: number; col: number } | null
  onSelect?: (pos: { row: number; col: number }) => void
  disabled?: boolean
  ariaLabel: string
}): React.JSX.Element {
  const cellMap = new Map<string, KeyboardGridCell>()
  for (const cell of cells) cellMap.set(cell.row + ',' + cell.col, cell)
  const rowCount = Math.max(1, rows)
  const colCount = Math.max(1, cols)
  const rowIndexes = Array.from({ length: rowCount }, (_, index) => index)
  const colIndexes = Array.from({ length: colCount }, (_, index) => index)
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="grid gap-1.5"
      style={{ gridTemplateColumns: 'repeat(' + colCount + ', minmax(0, 1fr))' }}
    >
      {rowIndexes.map((row) =>
        colIndexes.map((col) => {
          const cell = cellMap.get(row + ',' + col)
          if (!cell) {
            return <div key={row + '-' + col} aria-hidden className="h-[44px]" />
          }
          const isSelected = !!selected && selected.row === row && selected.col === col
          const tone = cell.tone ?? 'normal'
          const clickable = !!onSelect && cell.selectable !== false
          return (
            <button
              key={row + '-' + col}
              type="button"
              data-key={row + ',' + col}
              data-tone={tone}
              data-selected={isSelected ? 'true' : undefined}
              title={cell.title ?? cell.label}
              disabled={disabled || !clickable}
              aria-pressed={isSelected || undefined}
              onClick={() => clickable && onSelect?.({ row, col })}
              className={cn(
                'relative flex h-[44px] min-w-0 flex-col items-center justify-center rounded-[8px] border px-1 text-center leading-none transition-colors duration-100',
                'disabled:cursor-default',
                isSelected ? SELECTED_CLASS : TONE_CLASS[tone],
                !clickable && 'cursor-default opacity-80',
              )}
            >
              <span className="block max-w-full truncate text-[10.5px] font-medium leading-[13px]">{cell.label}</span>
              {cell.sub && (
                <span className={cn('mt-[3px] block max-w-full truncate text-[9px] leading-none tabular', isSelected ? 'text-accent-ink/80' : 'text-ink-3')}>
                  {cell.sub}
                </span>
              )}
              {cell.tag && (
                <span className="absolute left-[3px] top-[3px] rounded-[3px] bg-accent-soft px-[2px] text-[7px] font-semibold leading-[9px] text-accent-ink">
                  {cell.tag}
                </span>
              )}
              {cell.dot && (
                <span
                  aria-hidden
                  className={cn('absolute right-[4px] top-[4px] size-[5px] rounded-full', isSelected ? 'bg-accent-ink' : 'bg-accent')}
                />
              )}
            </button>
          )
        }),
      )}
    </div>
  )
}
