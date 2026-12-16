export function ParameterRow({
  label,
  description,
  control,
  hint,
}: {
  label: string
  description?: string
  control: React.ReactNode
  hint?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-6 border-b border-line/70 py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-body font-medium text-ink">{label}</p>
        {description && <p className="mt-0.5 text-caption text-ink-3">{description}</p>}
        {hint && <div className="mt-1.5">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-3">{control}</div>
    </div>
  )
}
