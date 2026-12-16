import { Keyboard, Mouse } from 'lucide-react'
import { cn } from '../../lib/utils'

export function DeviceGlyph({ kind, className }: { kind: 'mouse' | 'keyboard'; className?: string }): React.JSX.Element {
  const Icon = kind === 'mouse' ? Mouse : Keyboard
  return (
    <div
      className={cn(
        'flex size-[42px] items-center justify-center rounded-[13px] border border-line bg-gradient-to-br from-surface-2 to-surface-3 text-ink-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]',
        className,
      )}
    >
      <Icon className="size-[20px]" />
    </div>
  )
}
