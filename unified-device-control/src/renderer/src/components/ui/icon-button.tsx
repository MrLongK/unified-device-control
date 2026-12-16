import { cn } from '../../lib/utils'

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'default' | 'danger'
}

export function IconButton({ className, tone = 'default', ...props }: IconButtonProps): React.JSX.Element {
  return (
    <button
      className={cn(
        'inline-flex size-[30px] items-center justify-center rounded-[9px] text-ink-3 transition-colors duration-150',
        'hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-40',
        tone === 'danger' && 'hover:bg-danger-soft hover:text-danger',
        className,
      )}
      {...props}
    />
  )
}
