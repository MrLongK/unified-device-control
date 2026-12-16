import { cn } from '../../lib/utils'

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  return (
    <input
      className={cn(
        'h-[32px] w-full rounded-control border border-line bg-surface px-2.5 text-caption text-ink',
        'transition-colors duration-150 placeholder:text-ink-3 hover:border-line-strong',
        'focus:border-accent/50 focus:outline-none disabled:opacity-45',
        className,
      )}
      {...props}
    />
  )
}
