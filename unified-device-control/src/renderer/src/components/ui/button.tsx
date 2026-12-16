import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-control font-medium transition-[background-color,color,border-color,box-shadow,transform] duration-150 ease-out disabled:pointer-events-none disabled:opacity-45 motion-safe:active:translate-y-px',
  {
    variants: {
      variant: {
        primary:
          'bg-accent text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-accent-hover',
        secondary:
          'border border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-2',
        soft: 'bg-accent-soft text-accent-ink hover:bg-accent-soft/70',
        ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        outline: 'border border-line-strong text-ink-2 hover:bg-surface-2 hover:text-ink',
        danger: 'bg-danger-soft text-danger hover:bg-danger-soft/75',
      },
      size: {
        sm: 'h-[28px] px-2.5 text-caption',
        md: 'h-[34px] px-3.5 text-body',
        lg: 'h-[40px] px-5 text-title',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps): React.JSX.Element {
  const Component = asChild ? Slot : 'button'
  return <Component className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
