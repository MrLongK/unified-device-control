import type { Capability, CapabilityId } from '../../shared/contracts'
import type { MockTransport } from './transport'

export interface MockAdapterContext {
  transport: MockTransport
  deviceKey: string
}

export interface MockAdapter {
  readonly id: string
  readonly capabilities: Capability[]
  read(context: MockAdapterContext, capabilityId: CapabilityId): Promise<number | boolean | string>
  write(context: MockAdapterContext, capabilityId: CapabilityId, value: number | boolean): Promise<void>
}

const MOUSE_CAPABILITIES: Capability[] = [
  {
    id: 'mouse.dpi',
    label: 'DPI',
    kind: 'numeric',
    access: 'read-write',
    unit: 'dpi',
    min: 400,
    max: 6400,
    step: 100,
    verified: true,
  },
  {
    id: 'mouse.polling_rate',
    label: '回报率',
    kind: 'numeric',
    access: 'read-write',
    unit: 'hz',
    options: [125, 500, 1000, 8000],
    verified: true,
  },
  {
    id: 'mouse.button_mapping',
    label: '按键映射',
    kind: 'mapping',
    access: 'read-only',
    unit: 'none',
    verified: false,
  },
]

const KEYBOARD_CAPABILITIES: Capability[] = [
  {
    id: 'keyboard.actuation',
    label: '触发点',
    kind: 'numeric',
    access: 'read-write',
    unit: 'mm',
    min: 0.1,
    max: 4,
    step: 0.1,
    verified: true,
  },
  {
    id: 'keyboard.rapid_trigger',
    label: '快速触发',
    kind: 'boolean',
    access: 'read-write',
    unit: 'none',
    verified: true,
  },
  {
    id: 'keyboard.dks',
    label: 'DKS 动态键程',
    kind: 'numeric',
    access: 'read-only',
    unit: 'level',
    verified: false,
  },
  {
    id: 'keyboard.socd',
    label: 'SOCD 清洁',
    kind: 'boolean',
    access: 'read-only',
    unit: 'none',
    verified: false,
  },
  {
    id: 'keyboard.keymap',
    label: '键位映射',
    kind: 'mapping',
    access: 'read-only',
    unit: 'none',
    verified: false,
  },
]

export const mockMouseAdapter: MockAdapter = {
  id: 'mock.mouse.nova-x1',
  capabilities: MOUSE_CAPABILITIES,
  read: (context, capabilityId) => context.transport.readValue(context.deviceKey, capabilityId),
  write: (context, capabilityId, value) => context.transport.writeValue(context.deviceKey, capabilityId, value),
}

export const mockKeyboardAdapter: MockAdapter = {
  id: 'mock.keyboard.aero-75',
  capabilities: KEYBOARD_CAPABILITIES,
  read: (context, capabilityId) => context.transport.readValue(context.deviceKey, capabilityId),
  write: (context, capabilityId, value) => context.transport.writeValue(context.deviceKey, capabilityId, value),
}
