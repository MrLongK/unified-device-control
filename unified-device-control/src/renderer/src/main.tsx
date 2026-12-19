import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './styles/main.css'
import { App } from './App'
import { ThemeProvider, type ThemeMode } from './design-system/theme'
import { DeviceStoreProvider } from './state/device-store'
import { HubStoreProvider } from './state/hub-store'
import { TooltipProvider } from './components/ui/tooltip'

const params = new URLSearchParams(window.location.search)
const isCapture = params.get('capture') === '1'
const isSmoke = params.get('smoke') === '1'
if (isCapture) document.documentElement.classList.add('capture')
const themeParam = params.get('theme')
const forcedTheme = themeParam === 'light' || themeParam === 'dark' ? (themeParam as ThemeMode) : undefined

const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 节点')

createRoot(container).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <ThemeProvider forcedMode={forcedTheme === 'system' ? undefined : forcedTheme}>
        <TooltipProvider delayDuration={160}>
          <DeviceStoreProvider>
            <HubStoreProvider>
              <App capture={isCapture || isSmoke} initialRoute={params.get('route')} />
            </HubStoreProvider>
          </DeviceStoreProvider>
        </TooltipProvider>
      </ThemeProvider>
    </MotionConfig>
  </StrictMode>,
)
