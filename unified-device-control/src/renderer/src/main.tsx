import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './styles/main.css'
import { App } from './App'
import { ThemeProvider, type ThemeMode } from './design-system/theme'
import { DeviceStoreProvider } from './state/device-store'
import { HubStoreProvider } from './state/hub-store'
import { TooltipProvider } from './components/ui/tooltip'
import { I18nProvider } from './i18n'
import { useAppSettings } from './state/settings-store'

const params = new URLSearchParams(window.location.search)
const isCapture = params.get('capture') === '1'
if (isCapture) document.documentElement.classList.add('capture')
const themeParam = params.get('theme')
const forcedTheme = themeParam === 'light' || themeParam === 'dark' ? (themeParam as ThemeMode) : undefined
// 强制主题（截图/深链）在首帧渲染前就同步到根元素，避免首屏先按存储主题绘制再切换造成截图混合帧
if (forcedTheme) {
  document.documentElement.classList.toggle('dark', forcedTheme === 'dark')
  document.documentElement.style.colorScheme = forcedTheme
}

/**
 * 根组件：语言来自应用设置（settings.language，未就绪/失败时回退 zh-Hans）；
 * 设置变化时 I18nProvider 即时切换，无需重载页面。
 */
function Root(): React.JSX.Element {
  const { settings } = useAppSettings()
  return (
    <I18nProvider language={settings?.language}>
      <DeviceStoreProvider>
        <HubStoreProvider>
          <App capture={isCapture} initialRoute={params.get('route')} initialDeviceKey={params.get('device')} />
        </HubStoreProvider>
      </DeviceStoreProvider>
    </I18nProvider>
  )
}

const container = document.getElementById('root')
if (!container) throw new Error('Missing #root element')

createRoot(container).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <ThemeProvider forcedMode={forcedTheme === 'system' ? undefined : forcedTheme}>
        <TooltipProvider delayDuration={160}>
          <Root />
        </TooltipProvider>
      </ThemeProvider>
    </MotionConfig>
  </StrictMode>,
)
