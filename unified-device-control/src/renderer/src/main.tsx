import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './styles/main.css'
import { App } from './App'
import { ThemeProvider, type ThemeMode } from './design-system/theme'
import { MockStoreProvider } from './state/mock-store'
import { TooltipProvider } from './components/ui/tooltip'

const params = new URLSearchParams(window.location.search)
const isCapture = params.get('capture') === '1'
if (isCapture) {
  document.documentElement.classList.add('capture')
}
const themeParam = params.get('theme')
const forcedTheme = themeParam === 'light' || themeParam === 'dark' ? (themeParam as ThemeMode) : undefined

const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 节点')

createRoot(container).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <ThemeProvider forcedMode={forcedTheme === 'system' ? undefined : forcedTheme}>
        <TooltipProvider delayDuration={160}>
          <MockStoreProvider>
            <App capture={isCapture} initialRoute={params.get('route')} />
          </MockStoreProvider>
        </TooltipProvider>
      </ThemeProvider>
    </MotionConfig>
  </StrictMode>,
)
