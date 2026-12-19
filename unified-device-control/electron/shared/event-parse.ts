/**
 * 事件载荷解析（preload 事件回调与测试共用；不依赖 electron）。
 *
 * 背景：preload 运行在隔离世界，CSP（script-src 'self'）禁止 new Function；
 * zod 4 默认对复杂 schema 做 JIT 编译（new Function），在受限上下文会抛 EvalError，
 * 导致整个事件回调被吞（设置/语言即时切换、设备/档案/目录刷新全部失效）。
 * contracts.ts 已在创建任何 schema 之前调用 `z.config({ jitless: true })`（zod 在 schema
 * 创建时就捕获 JIT 开关，所以必须早于 schema 定义），根因已消除；
 * 此处再包一层 try/catch，保证任何解析异常都不会逃逸为未捕获异常。
 */

export interface EventPayloadSchema<T> {
  safeParse: (value: unknown) => { success: true; data: T } | { success: false }
}

/** 解析事件 payload：成功返回数据；校验失败或抛错（如受限环境 JIT 被禁）返回 null，不抛出。 */
export function parseEventPayload<T>(schema: EventPayloadSchema<T>, payload: unknown): T | null {
  try {
    const parsed = schema.safeParse(payload)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** 仅含 at 字段的简单事件（目录/资源刷新）的最小结构回退：解析异常时仍可驱动界面刷新。 */
export function parseAtEvent(payload: unknown): { at: string } | null {
  if (payload !== null && typeof payload === 'object' && !Array.isArray(payload)) {
    const at = (payload as { at?: unknown }).at
    if (typeof at === 'string') return { at }
  }
  return null
}
