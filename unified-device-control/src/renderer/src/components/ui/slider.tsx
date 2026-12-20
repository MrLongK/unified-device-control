import * as SliderPrimitive from '@radix-ui/react-slider'
import { cn } from '../../lib/utils'

export interface SliderProps extends Omit<SliderPrimitive.SliderProps, 'className'> {
  className?: string
}

export function Slider({ className, ...props }: SliderProps): React.JSX.Element {
  const label = props['aria-label']
  return (
    <SliderPrimitive.Root
      className={cn('relative flex w-full touch-none select-none items-center', className)}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-pill bg-surface-3">
        <SliderPrimitive.Range className="absolute h-full bg-accent" />
      </SliderPrimitive.Track>
      {props.value?.map((_, index) => (
        <SliderPrimitive.Thumb
          key={index}
          aria-label={label}
          className={cn(
            'block size-[18px] rounded-full border border-line-strong bg-surface shadow-[0_2px_8px_-2px_rgba(16,24,40,0.3)]',
            'transition-transform duration-150 hover:scale-105 focus-visible:outline-none',
          )}
        />
      ))}
      {!props.value && (
        <SliderPrimitive.Thumb
          aria-label={label}
          className="block size-[18px] rounded-full border border-line-strong bg-surface shadow-[0_2px_8px_-2px_rgba(16,24,40,0.3)] transition-transform duration-150 hover:scale-105"
        />
      )}
    </SliderPrimitive.Root>
  )
}
