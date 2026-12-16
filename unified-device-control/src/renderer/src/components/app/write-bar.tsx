import { AlertTriangle, CheckCircle2, Loader2, TimerOff } from 'lucide-react'
import { cn } from '../../lib/utils'
import type { WriteFeedback } from '../../state/device-store'
import { Button } from '../ui/button'

const TONE = {
  idle: { wrap: 'border-line bg-surface-2 text-ink-2', icon: AlertTriangle },
  pending: { wrap: 'border-line bg-surface-2 text-ink-2', icon: Loader2 },
  success: { wrap: 'border-success/25 bg-success-soft text-success', icon: CheckCircle2 },
  mismatch: { wrap: 'border-warning/25 bg-warning-soft text-warning', icon: AlertTriangle },
  error: { wrap: 'border-danger/25 bg-danger-soft text-danger', icon: TimerOff },
} as const

export function WriteBar({
  feedback,
  onApply,
  disabled,
  applyLabel = '应用并回读',
}: {
  feedback: WriteFeedback
  onApply: () => void
  disabled?: boolean
  applyLabel?: string
}): React.JSX.Element {
  const tone = TONE[feedback.phase]
  const Icon = tone.icon
  return (
    <div className={cn('flex items-center justify-between gap-4 rounded-[14px] border px-4 py-3', tone.wrap)}>
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className={cn('mt-0.5 size-4 shrink-0', feedback.phase === 'pending' && 'animate-spin')} />
        <div className="min-w-0">
          <p className="text-body font-medium">{feedback.title}</p>
          <p className="mt-0.5 truncate text-caption opacity-80">{feedback.detail}</p>
        </div>
      </div>
      <Button variant="primary" size="sm" onClick={onApply} disabled={disabled || feedback.phase === 'pending'}>
        {feedback.phase === 'pending' ? '写入中…' : applyLabel}
      </Button>
    </div>
  )
}
