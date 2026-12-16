export function StatTile({
  label,
  value,
  unit,
  hint,
  tone = 'neutral',
}: {
  label: string
  value: string | number
  unit?: string
  hint?: string
  tone?: 'neutral' | 'accent' | 'success' | 'warning'
}): React.JSX.Element {
  const toneClass = {
    neutral: 'text-ink',
    accent: 'text-accent',
    success: 'text-success',
    warning: 'text-warning',
  }[tone]
  return (
    <div className="rounded-[14px] border border-line/80 bg-surface-2/60 px-3.5 py-3">
      <p className="text-[11px] text-ink-3">{label}</p>
      <p className="mt-1 flex items-baseline gap-1">
        <span className={`tabular truncate whitespace-nowrap text-[17px] font-semibold tracking-[-0.02em] ${toneClass}`}>{value}</span>
        {unit && <span className="text-caption text-ink-3">{unit}</span>}
      </p>
      {hint && <p className="mt-0.5 text-[11px] text-ink-3">{hint}</p>}
    </div>
  )
}
