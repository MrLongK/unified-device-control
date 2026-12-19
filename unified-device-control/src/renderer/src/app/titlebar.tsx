import { Minus, Moon, Search, Settings2, Square, Sun, X } from 'lucide-react'
import { useTheme } from '../design-system/theme'
import { Badge } from '../components/ui/badge'
import { IconButton } from '../components/ui/icon-button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/ui/tooltip'

export function TitleBar({ pageLabel, onOpenSettings }: { pageLabel: string; onOpenSettings: () => void }): React.JSX.Element {
  const { resolved, toggle } = useTheme()

  const call = (action: 'minimize' | 'toggleMaximize' | 'close'): void => {
    const api = window.deviceAPI?.window
    if (!api) return
    if (action === 'minimize') void api.minimize()
    else if (action === 'toggleMaximize') void api.toggleMaximize()
    else void api.close()
  }

  return (
    <header className="drag-region flex h-[44px] shrink-0 items-center gap-3 border-b border-line/80 bg-surface/70 px-3 backdrop-blur-xl">
      <div className="flex items-center gap-2.5 pl-1">
        <div className="relative flex size-[24px] items-center justify-center overflow-hidden rounded-[8px] bg-gradient-to-br from-accent to-[#8f9dff] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
          <span className="size-[7px] rounded-full border border-white/80" />
        </div>
        <span className="text-[13px] font-semibold tracking-[-0.01em]">KM Hub</span>
        <span className="hidden text-[10px] tracking-[0.06em] text-ink-3 sm:inline">KEYMOUSE HUB</span>
        <span className="mx-1 h-3.5 w-px bg-line-strong/70" />
        <span className="text-caption text-ink-3">{pageLabel}</span>
      </div>

      <div className="no-drag mx-auto hidden h-[28px] w-[300px] items-center gap-2 rounded-[9px] border border-line bg-surface-2/80 px-2.5 text-caption text-ink-3 md:flex">
        <Search className="size-3.5" />
        <span className="flex-1 text-left">搜索设备、型号或原厂 Hub…</span>
        <span className="rounded-[5px] border border-line-strong/70 bg-surface px-1 text-[10px] text-ink-3">Ctrl K</span>
      </div>

      <div className="no-drag ml-auto flex items-center gap-1">
        <Badge tone="accent" className="mr-1 hidden sm:inline-flex">只读发现 · 原厂 Hub</Badge>
        <Tooltip>
          <TooltipTrigger asChild>
            <IconButton aria-label="切换主题" onClick={toggle}>
              {resolved === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>切换浅色 / 深色主题</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <IconButton aria-label="设置与诊断" onClick={onOpenSettings}>
              <Settings2 className="size-4" />
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>设置与诊断</TooltipContent>
        </Tooltip>
        <span className="mx-1 h-3.5 w-px bg-line-strong/60" />
        <button
          aria-label="最小化"
          onClick={() => call('minimize')}
          className="flex size-[30px] items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <Minus className="size-3.5" />
        </button>
        <button
          aria-label="最大化或还原"
          onClick={() => call('toggleMaximize')}
          className="flex size-[30px] items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <Square className="size-3" />
        </button>
        <button
          aria-label="关闭"
          onClick={() => call('close')}
          className="flex size-[30px] items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-danger hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </header>
  )
}
