import type {
  CatalogActionResult,
  CatalogCollapseInput,
  CatalogCreateGroupInput,
  CatalogMoveDeviceInput,
  CatalogReorderDevicesInput,
  CatalogSearchSettingsInput,
  CatalogSetDeviceNameInput,
  CatalogSnapshot,
  CatalogUpdateGroupInput,
} from '../../shared/contracts'
import type { CatalogStore } from './store'

/**
 * D1 设备目录服务：包装目录存储并把操作结果统一为 { ok, message, snapshot }。
 * 每次变更后通知渲染层刷新；不触碰真实设备写入。
 */
export class CatalogService {
  constructor(
    private readonly store: CatalogStore,
    private readonly emit: () => void = () => undefined,
  ) {}

  snapshot(): CatalogSnapshot {
    return this.store.snapshot()
  }

  private run(okMessage: string, task: () => void): CatalogActionResult {
    try {
      task()
      this.emit()
      return { ok: true, message: okMessage, snapshot: this.store.snapshot() }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error), snapshot: this.store.snapshot() }
    }
  }

  createGroup(input: CatalogCreateGroupInput): CatalogActionResult {
    return this.run('已创建分组', () => this.store.createGroup(input))
  }

  updateGroup(input: CatalogUpdateGroupInput): CatalogActionResult {
    return this.run('已保存分组', () => this.store.updateGroup(input))
  }

  deleteGroup(id: string): CatalogActionResult {
    return this.run('已删除分组，设备移至未分组', () => this.store.deleteGroup(id))
  }

  reorderGroups(ids: string[]): CatalogActionResult {
    return this.run('已保存分组顺序', () => this.store.reorderGroups(ids))
  }

  setGroupCollapsed(input: CatalogCollapseInput): CatalogActionResult {
    return this.run('已更新折叠状态', () => this.store.setGroupCollapsed(input.id, input.collapsed))
  }

  setDeviceName(input: CatalogSetDeviceNameInput): CatalogActionResult {
    return this.run('已更新设备名称', () => this.store.setDeviceName(input))
  }

  moveDevice(input: CatalogMoveDeviceInput): CatalogActionResult {
    return this.run('已移动设备', () => this.store.moveDevice(input))
  }

  reorderDevices(input: CatalogReorderDevicesInput): CatalogActionResult {
    return this.run('已保存设备顺序', () => this.store.reorderDevices(input))
  }

  updateSearch(patch: CatalogSearchSettingsInput): CatalogActionResult {
    return this.run('已保存', () => this.store.updateSearch(patch))
  }
}
