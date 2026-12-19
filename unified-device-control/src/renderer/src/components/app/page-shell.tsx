export function PageShell({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-7 py-6">
      <header className="flex items-start justify-between gap-6 pb-5">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-ink">{title}</h1>
          {description && <p className="mt-1 text-body text-ink-2">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  )
}
