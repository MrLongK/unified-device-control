/**
 * 适配器注册表常量（声明式适配器，不执行第三方代码）。
 *
 * 权限词汇同时被 resources/index.json 的 requiredPermissions 与适配器 manifest 的
 * requestedPermissions 复用；本文件不依赖 Electron/Node，便于单测。
 */

export const ADAPTER_PERMISSIONS = ['identity', 'display', 'read', 'write'] as const
export type AdapterPermission = (typeof ADAPTER_PERMISSIONS)[number]

export const ADAPTER_PERMISSION_LABELS: Record<AdapterPermission, string> = {
  identity: '识别设备',
  display: '展示信息',
  read: '读取参数',
  write: '写入参数',
}

/** 写入权限说明：适配器授权≠写入许可；真实写入仍由本地证据与已验证能力门禁决定。 */
export const WRITE_PERMISSION_NOTE =
  '写入仍受本地证据与已验证能力门禁约束：授权适配器不等于获得写入许可'

/** 内置驱动白名单：导入的声明式 manifest 只能引用这些随应用构建的驱动。 */
export const BUILTIN_DRIVER_IDS = ['atk.compx.mouse-8k-dongle', 'atk.rs7-rgb.keyboard'] as const
export type BuiltinDriverId = (typeof BUILTIN_DRIVER_IDS)[number]

export const ADAPTER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/
export const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

/** 适配器 manifest 文件大小上限（64KB）；resources/index.json 的 adapter 条目 size 同上限。 */
export const ADAPTER_MANIFEST_MAX_BYTES = 64 * 1024

/** 声明式适配器 manifest 的键集合（用于导入校验与文档；未知字段由 strict schema 拒绝）。 */
export const ADAPTER_MANIFEST_KEYS = [
  'schemaVersion',
  'id',
  'name',
  'brand',
  'version',
  'description',
  'sourceUrl',
  'driver',
  'models',
  'declaredCapabilities',
  'requestedPermissions',
] as const
