import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-pill border px-2 text-caption font-medium leading-[18px]',
  {
    variants: {
      tone: {
        neutral: 'border-line bg-surface-2 text-ink-2',
        accent: 'border-accent/25 bg-accent-soft text-accent-ink',
        success: 'border-success/20 bg-success-soft text-success',
        warning: 'border-warning/25 bg-warning-soft text-warning',
        danger: 'border-danger/20 bg-danger-soft text-danger',
        outline: 'border-line-strong bg-transparent text-ink-3',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps): React.JSX.Element {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />
}

export function StatusDot({ tone = 'neutral', pulse = false }: { tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent'; pulse?: boolean }): React.JSX.Element {
  const color = {
    neutral: 'bg-ink-3',
    success: 'bg-success',
    warning: 'bg-warning',
    danger: 'bg-danger',
    accent: 'bg-accent',
  }[tone]
  return (
    <span className="relative inline-flex size-[7px] shrink-0 items-center justify-center">
      <span className={cn('size-[7px] rounded-full', color)} />
      {pulse && <span className={cn('absolute size-[7px] animate-ping rounded-full opacity-60', color)} />}
    </span>
  )
}
