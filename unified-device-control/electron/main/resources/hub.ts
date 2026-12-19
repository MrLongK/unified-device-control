/**
 * 资源中心 / 更新 / 适配器授权 的编排服务（lectron 主进程接线用；依赖均注入，便于单测）。
 *
 * 职责：
 * - 汇总快照（资源索引状态、主程序更新状态、适配器授权与待更新列表）给 IPC/Renderer；
 * - 检查：资源索引 + 适配器更新（只读，不自动应用）+ 主程序更新（只读，不自动下载/安装）；
 * - 显式动作：下载更新（用户确认）、打开安装包（用户确认）、导入预览、确认导入、撤销、应用适配器更新（权限变化需确认）；
 * - 通过 emit 通知界面刷新（对应 IpcChannel.resourceHubChangedEvent）；
 * - 导入文件读取（≤64KB）、文件对话框路径与 opener 由调用方注入（Electron 接线传 dialog/shell）。
 *
 * 安全：
 * - 不执行任何第三方代码；manifest 仅声明；授权≠写入许可（写入仍由 evidence/已验证能力门禁决定）；
 * - 主程序更新：检查只读；download/open 仅显式调用；open 走校验后的安装包路径且由注入 opener 打开；
 * - 不自动 authorize、不自动 apply 权限变化的更新。
 */
import { readFileSync, statSync } from 'node:fs'
import type {
  AdapterApplyInput,
  AdapterApplyResult,
  AdapterAuthorizationView,
  AdapterConfirmInput,
  AdapterListView,
  AdapterPreviewResult,
  AdapterPreviewView,
  AdapterUpdateInfo,
  ResourceHubAction,
  ResourceHubSnapshot,
  UpdateView,
} from '../../shared/contracts'
import { ADAPTER_MANIFEST_MAX_BYTES } from '../adapter-registry/constants'
import type { AdapterAuthorizationStore } from '../adapter-registry/authorization'
import { importAdapterManifest, sortPermissions, type AdapterImportPreview } from '../adapter-registry/import'
import type { Updater } from '../updates/updater'
import type { AdapterUpdateCheckResult, ResourceClient } from './client'

export interface ResourceHubServiceOptions {
  client: Pick<ResourceClient, 'fetchIndex' | 'checkAdapterUpdates' | 'applyAdapterUpdate' | 'rollbackAdapter' | 'getState'>
  updater: Pick<Updater, 'getState' | 'checkForUpdate' | 'downloadUpdate' | 'openInstaller'>
  auth: Pick<AdapterAuthorizationStore, 'listRecords' | 'getRecord' | 'authorize' | 'revoke'>
  appVersion: string
  /** 打开“选择适配器 manifest”文件对话框：返回文件路径或 null（取消）。 */
  openAdapterFile: () => Promise<string | null>
  /** 打开已校验的安装包（Electron 接线：shell.openPath；返回非空字符串视为失败）。 */
  openInstallerPath: (installerPath: string) => Promise<void | string>
  /** 读取缓存中某 id/version 的 manifest 文本（用于更新后把授权绑定到新版本）；缺省时更新后不解绑授权，将返回失败以避免出现“已更新但未授权”的不一致状态。 */
  readCachedManifest?: (id: string, version: string) => string | null
  /** 把已确认的 manifest 写入本地缓存（作为回滚基线/更新前版本）；缺省时不写缓存（仅授权）。 */
  writeCachedManifest?: (id: string, version: string, text: string, contentSha256: string) => boolean
  /** 状态变化广播（无窗口/测试可省略）。 */
  emit?: () => void
}

interface PendingPreview {
  text: string
  preview: AdapterImportPreview
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function toPermissions(value: readonly string[]): AdapterPreviewView['permissions'] {
  return sortPermissions(value as Array<'identity' | 'display' | 'read' | 'write'>)
}

export class ResourceHubService {
  private readonly options: ResourceHubServiceOptions
  private readonly emit: () => void
  private readonly pendingPreviews = new Map<string, PendingPreview>()
  private pendingUpdates: AdapterUpdateInfo[] = []
  private adaptersAvailable = 0

  constructor(options: ResourceHubServiceOptions) {
    this.options = options
    this.emit = options.emit ?? (() => undefined)
  }

  private adapterViews(): AdapterAuthorizationView[] {
    return this.options.auth.listRecords().map((record) => ({
      adapterId: record.adapterId,
      name: record.manifest.name,
      brand: record.manifest.brand,
      version: record.version,
      status: record.status,
      permissions: toPermissions(record.permissions),
      authorizedAt: record.authorizedAt,
      revokedAt: record.revokedAt ?? null,
      sourceUrl: record.manifest.sourceUrl ?? null,
      manifestSha256: record.manifestSha256,
      models: record.manifest.models.map((model) => ({
        modelId: model.modelId,
        displayName: model.displayName,
        vendorId: model.vendorId,
        productId: model.productId,
      })),
    }))
  }

  private adapterList(): AdapterListView {
    return { adapters: this.adapterViews(), updates: this.pendingUpdates.map((item) => ({ ...item })) }
  }

  private updateView(): UpdateView {
    const state = this.options.updater.getState()
    const checkedStatus = state.lastCheckStatus
    const status: UpdateView['status'] = checkedStatus ?? 'idle'
    const release = state.lastAvailable
      ? {
          version: state.lastAvailable.version,
          size: state.lastAvailable.size,
          sha256: state.lastAvailable.sha256,
          notes: state.lastAvailable.notes,
          minAppVersion: state.lastAvailable.minAppVersion,
        }
      : null
    return {
      currentVersion: this.options.appVersion,
      status,
      lastCheckedAt: state.lastCheckedAt ?? null,
      release,
      downloaded: state.downloaded
        ? {
            version: state.downloaded.version,
            size: state.downloaded.size,
            sha256: state.downloaded.sha256,
            downloadedAt: state.downloaded.downloadedAt,
          }
        : null,
      lastOpenedAt: state.lastOpenedAt ?? null,
      error: state.lastError ?? null,
    }
  }

  private resourcesView(): ResourceHubSnapshot['resources'] {
    const state = this.options.client.getState()
    return {
      checkedAt: state.lastIndexCheckAt ?? null,
      online: state.lastIndexOk === true && state.lastIndexOffline !== true,
      cached: state.lastIndexOffline === true,
      indexSha256: state.lastIndexSha256 ?? null,
      adaptersAvailable: this.adaptersAvailable,
      error: state.lastIndexError ?? null,
    }
  }

  snapshotSync(): ResourceHubSnapshot {
    return {
      resources: this.resourcesView(),
      updates: this.updateView(),
      adapters: this.adapterList(),
    }
  }

  async snapshot(): Promise<ResourceHubSnapshot> {
    return Promise.resolve(this.snapshotSync())
  }

  private installedAdapters(): Array<{ id: string; version: string; requiredPermissions: AdapterPreviewView['permissions'] }> {
    return this.options.auth
      .listRecords()
      .filter((record) => record.status === 'authorized')
      .map((record) => ({
        id: record.adapterId,
        version: record.version,
        requiredPermissions: toPermissions(record.permissions),
      }))
  }

  private mapUpdates(result: AdapterUpdateCheckResult): AdapterUpdateInfo[] {
    return result.updates.map((update) => ({
      adapterId: update.id,
      fromVersion: update.fromVersion,
      toVersion: update.toVersion,
      permissionChanged: update.permissionChanged,
      addedPermissions: toPermissions(update.addedPermissions),
      removedPermissions: toPermissions(update.removedPermissions),
      manifestSha256: update.entry.sha256,
    }))
  }

  /** 检查资源索引、适配器更新（只读）与主程序更新（只读）；不下载、不应用、不授权。 */
  async checkAll(): Promise<ResourceHubAction> {
    try {
      const fetched = await this.options.client.fetchIndex()
      this.adaptersAvailable = fetched.index?.adapters.length ?? 0
      const adapterCheck = await this.options.client.checkAdapterUpdates(this.installedAdapters())
      this.pendingUpdates = this.mapUpdates(adapterCheck)
      const updateResult = await this.options.updater.checkForUpdate(this.options.appVersion)
      this.emit()
      const offline = fetched.offline || adapterCheck.offline || updateResult.status === 'offline'
      const ok = fetched.ok && adapterCheck.ok && updateResult.status !== 'error'
      const message = !fetched.ok
        ? fetched.cached
          ? '离线，使用缓存'
          : '检查失败'
        : updateResult.status === 'error'
          ? '检查失败'
          : offline
            ? '离线，使用缓存'
            : updateResult.status === 'available'
              ? '发现新版本'
              : updateResult.status === 'incompatible'
                ? '版本不兼容'
                : '已是最新'
      return { ok, message, snapshot: await this.snapshot() }
    } catch {
      return { ok: false, message: '检查失败', snapshot: await this.snapshot() }
    }
  }

  /** 仅检查主程序更新（显式手动检查）；不下载、不安装。 */
  async checkUpdates(): Promise<ResourceHubAction> {
    try {
      const result = await this.options.updater.checkForUpdate(this.options.appVersion)
      this.emit()
      const ok = result.status !== 'error' && result.status !== 'offline'
      const message =
        result.status === 'available'
          ? '发现新版本'
          : result.status === 'incompatible'
            ? '版本不兼容'
            : result.status === 'offline'
              ? '离线'
              : result.status === 'up-to-date'
                ? '已是最新'
                : '检查失败'
      return { ok, message, snapshot: await this.snapshot() }
    } catch {
      return { ok: false, message: '检查失败', snapshot: await this.snapshot() }
    }
  }

  /** 下载主程序更新（仅由显式用户操作触发）；校验 size+sha256 后落盘，不打开/不安装。 */
  async downloadUpdate(version: string): Promise<ResourceHubAction> {
    try {
      const state = this.options.updater.getState()
      const release = state.lastAvailable
      if (!release || release.version !== version) {
        return { ok: false, message: '没有可下载的更新', snapshot: await this.snapshot() }
      }
      const result = await this.options.updater.downloadUpdate(release)
      this.emit()
      return {
        ok: result.ok,
        message: result.ok ? '已下载，可打开安装包' : result.offline === true ? '离线，下载失败' : '下载失败',
        snapshot: await this.snapshot(),
      }
    } catch {
      return { ok: false, message: '下载失败', snapshot: await this.snapshot() }
    }
  }

  /** 打开已下载的安装包（仅由显式用户确认后触发）；校验后交注入 opener；不静默安装。 */
  async openInstaller(version: string): Promise<ResourceHubAction> {
    try {
      const state = this.options.updater.getState()
      const downloaded = state.downloaded
      if (!downloaded || downloaded.version !== version) {
        return { ok: false, message: '安装包未下载', snapshot: await this.snapshot() }
      }
      const result = await this.options.updater.openInstaller(downloaded, (path) => this.options.openInstallerPath(path))
      this.emit()
      return {
        ok: result.ok,
        message: result.ok ? '已打开安装包' : '无法打开安装包',
        snapshot: await this.snapshot(),
      }
    } catch {
      return { ok: false, message: '无法打开安装包', snapshot: await this.snapshot() }
    }
  }

  /** 列出适配器授权记录与待更新列表。 */
  async listAdapters(): Promise<AdapterListView> {
    return Promise.resolve(this.adapterList())
  }

  /** 读取并校验指定 manifest 文件，返回预览（不入库、不启用）。 */
  previewImportFromPath(filePath: string): AdapterPreviewResult {
    try {
      const stat = statSync(filePath)
      if (!stat.isFile()) {
        return { ok: false, canceled: false, error: { code: 'NOT_FILE', message: '所选路径不是文件' }, preview: null }
      }
      if (stat.size > ADAPTER_MANIFEST_MAX_BYTES) {
        return {
          ok: false,
          canceled: false,
          error: { code: 'TOO_LARGE', message: 'manifest 超过 ' + ADAPTER_MANIFEST_MAX_BYTES + ' 字节上限' },
          preview: null,
        }
      }
      const text = readFileSync(filePath, 'utf8')
      const imported = importAdapterManifest(text)
      if (!imported.ok) {
        return { ok: false, canceled: false, error: imported.error, preview: null }
      }
      this.pendingPreviews.set(imported.preview.manifestSha256, { text, preview: imported.preview })
      return { ok: true, canceled: false, error: null, preview: this.toPreviewView(imported.preview) }
    } catch (error) {
      return { ok: false, canceled: false, error: { code: 'IO', message: errorMessage(error) }, preview: null }
    }
  }

  private toPreviewView(preview: AdapterImportPreview): AdapterPreviewView {
    const manifest = preview.manifest
    return {
      adapterId: manifest.id,
      name: manifest.name,
      brand: manifest.brand,
      version: manifest.version,
      description: manifest.description,
      sourceUrl: manifest.sourceUrl ?? null,
      driverId: manifest.driver.id,
      models: manifest.models.map((model) => ({
        modelId: model.modelId,
        displayName: model.displayName,
        vendorId: model.vendorId,
        productId: model.productId,
      })),
      capabilities: manifest.declaredCapabilities.map((capability) => ({
        id: capability.id,
        label: capability.label,
        access: capability.access,
      })),
      permissions: toPermissions(manifest.requestedPermissions),
      manifestSha256: preview.manifestSha256,
      contentSha256: preview.contentSha256,
      size: preview.size,
      warnings: [...preview.warnings],
    }
  }

  /** 打开文件对话框选择 manifest → 预览（仅显式调用）。 */
  async previewImport(): Promise<AdapterPreviewResult> {
    try {
      const filePath = await this.options.openAdapterFile()
      if (!filePath) return { ok: false, canceled: true, error: null, preview: null }
      return this.previewImportFromPath(filePath)
    } catch (error) {
      return { ok: false, canceled: false, error: { code: 'IO', message: errorMessage(error) }, preview: null }
    }
  }

  /** 用户确认后启用：仅凭 id + 预览哈希核对主进程暂存内容并重新校验，再写入授权记录。 */
  async confirmImport(input: AdapterConfirmInput): Promise<ResourceHubAction> {
    try {
      const pending = this.pendingPreviews.get(input.manifestSha256)
      if (!pending) {
        return { ok: false, message: '预览已过期，请重新导入', snapshot: await this.snapshot() }
      }
      const reimported = importAdapterManifest(pending.text)
      if (!reimported.ok) {
        return { ok: false, message: 'manifest 校验失败：' + reimported.error.message, snapshot: await this.snapshot() }
      }
      if (reimported.preview.manifest.id !== input.adapterId) {
        return { ok: false, message: '适配器标识不一致', snapshot: await this.snapshot() }
      }
      if (reimported.preview.manifestSha256 !== input.manifestSha256) {
        return { ok: false, message: 'manifest 哈希不一致', snapshot: await this.snapshot() }
      }
      const authorized = this.options.auth.authorize(input.adapterId, reimported.preview.manifest)
      if (!authorized.ok) {
        return { ok: false, message: authorized.error.message, snapshot: await this.snapshot() }
      }
      // 已确认的 manifest 写入缓存：作为后续更新回滚的基线（失败不影响本次启用）
      try {
        this.options.writeCachedManifest?.(
          reimported.preview.manifest.id,
          reimported.preview.manifest.version,
          pending.text,
          reimported.preview.contentSha256,
        )
      } catch {
        // 缓存写入失败仅影响回滚基线，不阻断启用
      }
      this.pendingPreviews.delete(input.manifestSha256)
      this.emit()
      return { ok: true, message: '已启用', snapshot: await this.snapshot() }
    } catch (error) {
      return { ok: false, message: errorMessage(error), snapshot: await this.snapshot() }
    }
  }

  /** 撤销授权（显式调用）：立即不生效。 */
  async revokeAdapter(adapterId: string): Promise<ResourceHubAction> {
    try {
      const result = this.options.auth.revoke(adapterId)
      this.emit()
      return {
        ok: result.ok,
        message: result.ok ? '已撤销' : result.error.code === 'NOT_FOUND' ? '适配器不存在' : result.error.message,
        snapshot: await this.snapshot(),
      }
    } catch (error) {
      return { ok: false, message: errorMessage(error), snapshot: await this.snapshot() }
    }
  }

  /** 检查适配器更新（只读）：基于当前索引与已授权版本比较；不应用。 */
  async checkAdapterUpdates(): Promise<ResourceHubAction> {
    try {
      const result = await this.options.client.checkAdapterUpdates(this.installedAdapters())
      this.pendingUpdates = this.mapUpdates(result)
      this.emit()
      return {
        ok: result.ok,
        message: result.ok ? (this.pendingUpdates.length > 0 ? '有可用更新' : '已是最新') : result.offline ? '离线' : '检查失败',
        snapshot: await this.snapshot(),
      }
    } catch (error) {
      return { ok: false, message: errorMessage(error), snapshot: await this.snapshot() }
    }
  }

  /**
   * 应用适配器更新（仅显式调用）：
   * - 必须已授权；从索引定位条目（id+version+sha256 一致，否则要求重新检查）；
   * - 权限变化且未 confirmPermissions → 返回 requires-confirmation（不下载、不改缓存、不改授权）；
   * - 权限无变化或已确认 → 下载校验并更新缓存（保留旧版回滚），再把授权记录绑定到新 manifest；
   * - 写入门禁不变（本方法不授予任何设备写入能力）。
   */
  async applyAdapterUpdate(input: AdapterApplyInput): Promise<AdapterApplyResult> {
    const base = {
      permissionChanged: false,
      addedPermissions: [] as AdapterPreviewView['permissions'],
      removedPermissions: [] as AdapterPreviewView['permissions'],
    }
    try {
      const fetched = await this.options.client.fetchIndex()
      if (!fetched.index) {
        return {
          ok: false,
          status: 'failed',
          message: '无法获取资源索引',
          ...base,
          snapshot: await this.snapshot(),
        }
      }
      const entry = fetched.index.adapters.find(
        (item) => item.id === input.adapterId && item.version === input.version && item.sha256 === input.sha256,
      )
      if (!entry) {
        return {
          ok: false,
          status: 'failed',
          message: '更新条目已变化，请重新检查',
          ...base,
          snapshot: await this.snapshot(),
        }
      }
      const record = this.options.auth.getRecord(entry.id)
      const authorized = record?.status === 'authorized'
      const installedPermissions = authorized && record ? toPermissions(record.permissions) : undefined
      const result = await this.options.client.applyAdapterUpdate(entry, authorized, {
        ...(installedPermissions !== undefined ? { installedPermissions } : {}),
        ...(input.confirmPermissions === true ? { confirmedPermissions: true } : {}),
      })
      const added = toPermissions(result.addedPermissions ?? [])
      const removed = toPermissions(result.removedPermissions ?? [])
      const permissionChanged = result.permissionChanged === true
      if (result.status === 'requires-confirmation') {
        return {
          ok: false,
          status: 'requires-confirmation',
          message: added.length > 0 ? '更新需要新增权限，请确认' : '更新权限有变化，请确认',
          permissionChanged,
          addedPermissions: added,
          removedPermissions: removed,
          snapshot: await this.snapshot(),
        }
      }
      if (result.status === 'unauthorized') {
        return {
          ok: false,
          status: 'unauthorized',
          message: '适配器未授权，请先导入并确认',
          ...base,
          snapshot: await this.snapshot(),
        }
      }
      if (result.status === 'failed') {
        return {
          ok: false,
          status: 'failed',
          message: result.error ?? '更新失败',
          permissionChanged,
          addedPermissions: added,
          removedPermissions: removed,
          snapshot: await this.snapshot(),
        }
      }
      // applied / up-to-date：缓存已更新；把授权记录绑定到新版本的 manifest（哈希/权限已在本动作中确认或未变化）
      let manifestBound = false
      let bindError = ''
      if (result.status === 'applied' || result.status === 'up-to-date') {
        const text = this.options.readCachedManifest ? this.options.readCachedManifest(entry.id, entry.version) : null
        if (text !== null) {
          const reimported = importAdapterManifest(text, { sourceSha256: entry.sha256 })
          if (reimported.ok && reimported.preview.manifest.id === entry.id) {
            // 索引声明的权限必须与 manifest 实际请求权限一致；不一致拒绝启用（避免按索引判“无变化”而 manifest 实际扩权）
            const indexPermissions = toPermissions(entry.requiredPermissions ?? [])
            const manifestPermissions = toPermissions(reimported.preview.manifest.requestedPermissions)
            const permissionsConsistent =
              entry.requiredPermissions === undefined ||
              (indexPermissions.length === manifestPermissions.length &&
                indexPermissions.every((permission, index) => permission === manifestPermissions[index]))
            if (!permissionsConsistent) {
              bindError = '索引权限与 manifest 不一致'
            } else {
              const authorizedNow = this.options.auth.authorize(entry.id, reimported.preview.manifest)
              manifestBound = authorizedNow.ok
              if (!authorizedNow.ok) bindError = authorizedNow.error.message
            }
          } else {
            bindError = reimported.ok ? 'manifest 与索引不一致' : reimported.error.message
          }
        } else {
          bindError = '无法读取已下载的 manifest'
        }
      }
      if (!manifestBound && (result.status === 'applied' || result.status === 'up-to-date')) {
        // 绑定失败：回滚缓存，保持“缓存版本 = 授权记录版本”，避免出现未授权的新版本残留
        const rolled = this.options.client.rollbackAdapter(entry.id)
        this.emit()
        return {
          ok: false,
          status: 'failed',
          message: (rolled.ok ? '授权绑定失败，已回滚：' : '授权绑定失败且无法回滚：') + (bindError || '未知原因'),
          permissionChanged,
          addedPermissions: added,
          removedPermissions: removed,
          snapshot: await this.snapshot(),
        }
      }
      if (result.status === 'applied' || result.status === 'up-to-date') {
        this.pendingUpdates = this.pendingUpdates.filter((item) => item.adapterId !== entry.id || item.toVersion !== entry.version)
      }
      this.emit()
      return {
        ok: true,
        status: result.status,
        message: result.status === 'up-to-date' ? '已是最新' : '已更新',
        permissionChanged,
        addedPermissions: added,
        removedPermissions: removed,
        snapshot: await this.snapshot(),
      }
    } catch (error) {
      return {
        ok: false,
        status: 'failed',
        message: errorMessage(error),
        ...base,
        snapshot: await this.snapshot(),
      }
    }
  }
}
