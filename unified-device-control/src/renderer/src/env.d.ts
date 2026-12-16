/// <reference types="vite/client" />

import type { DeviceAPI } from '../../../electron/preload/index'

declare global {
  interface Window {
    deviceAPI: DeviceAPI
  }
}

export {}
