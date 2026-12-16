import { KEYBOARD_LAYOUT } from '../data/mock'
import { cn } from '../lib/utils'

export function KeyboardLayout({
  selectedKey,
  onSelect,
}: {
  selectedKey: string
  onSelect: (key: string) => void
}): React.JSX.Element {
  return (
    <div className="space-y-1.5 rounded-[14px] border border-line/70 bg-surface-2/40 p-3">
      {KEYBOARD_LAYOUT.map((row, rowIndex) => (
        <div key={rowIndex} className="flex gap-1.5">
          {row.keys.map((key, keyIndex) => {
            const selectable = Boolean(key.id)
            const selected = key.id === selectedKey
            return (
              <button
                key={`${rowIndex}-${keyIndex}`}
                onClick={() => key.id && onSelect(key.id)}
                disabled={!selectable}
                style={{ flexGrow: key.width ?? 1, flexBasis: 0 }}
                className={cn(
                  'flex h-[34px] min-w-0 items-center justify-center rounded-[7px] border text-[10px] leading-none transition-colors duration-100',
                  key.tone === 'modifier' ? 'bg-surface-3' : 'bg-surface',
                  selected
                    ? 'border-accent/50 bg-accent-soft font-semibold text-accent-ink ring-1 ring-accent/25'
                    : 'border-line text-ink-2 hover:border-line-strong',
                  !selectable && 'cursor-default opacity-70',
                )}
              >
                <span className="truncate px-1">{key.label}</span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
