import { z } from 'zod'

/**
 * 跨进程共享契约（唯一事实源）。
 * Renderer / Preload / Main 只依赖本模块的 Zod schema 与推导类型；
 * 不得在此引入 node-hid、electron 或 Node API。
 */

export const hidInterfaceDescriptorSchema = z
  .object({
    vendorId: z.number().int().min(0).max(0xffff),
    productId: z.number().int().min(0).max(0xffff),
    usagePage: z.number().int().min(0).max(0xffff).optional(),
    usage: z.number().int().min(0).max(0xffff).optional(),
    interfaceNumber: z.number().int().min(-1).max(0xff).optional(),
    manufacturer: z.string().optional(),
    product: z.string().optional(),
    release: z.number().int().min(0).max(0xffff).optional(),
  })
  .strict()

export type HidInterfaceDescriptor = z.infer<typeof hidInterfaceDescriptorSchema>

export const hidDiagnosticsSnapshotSchema = z
  .object({
    capturedAt: z.string(),
    readOnly: z.literal(true),
    runtime: z.object({
      electron: z.string(),
      node: z.string(),
      platform: z.string(),
      arch: z.string(),
    }),
    transport: z.object({ name: z.literal('node-hid'), version: z.string() }),
    interfaceCount: z.number().int().min(0),
    interfaces: z.array(hidInterfaceDescriptorSchema),
    warnings: z.array(z.string()),
  })
  .strict()

export type HidDiagnosticsSnapshot = z.infer<typeof hidDiagnosticsSnapshotSchema>

export const appInfoSchema = z
  .object({
    name: z.string(),
    version: z.string(),
    electron: z.string(),
  })
  .strict()

export type AppInfo = z.infer<typeof appInfoSchema>

export const windowControlActionSchema = z.enum(['minimize', 'toggle-maximize', 'close'])

export type WindowControlAction = z.infer<typeof windowControlActionSchema>

/** IPC 通道常量集中定义；Renderer 不得拼接任意 channel 字符串。 */
export const IpcChannel = {
  appInfo: 'app:info',
  hidSnapshot: 'diagnostics:hid-snapshot',
  windowControl: 'window:control',
} as const

export type IpcChannelName = (typeof IpcChannel)[keyof typeof IpcChannel]
