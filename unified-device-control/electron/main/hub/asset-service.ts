import { Buffer } from 'node:buffer'
import type { HubAsset } from '../../shared/contracts'
import {
  APPROVED_ASSET_ORIGINS,
  HUB_BRAND_ASSETS,
  HUB_PRODUCT_ASSETS,
  type HubBrandAsset,
  type HubProductAsset,
} from './asset-manifest'

export interface AssetFetchResponse {
  ok: boolean
  status: number
  headers: { get(name: string): string | null }
  arrayBuffer(): Promise<ArrayBuffer>
}

export type AssetFetch = (url: string, init?: { signal?: AbortSignal }) => Promise<AssetFetchResponse>

export interface HubAssetServiceOptions {
  fetchImpl?: AssetFetch
  brandAssets?: readonly HubBrandAsset[]
  productAssets?: readonly HubProductAsset[]
  approvedOrigins?: readonly string[]
  successTtlMs?: number
  failureTtlMs?: number
  requestTimeoutMs?: number
  maxBytes?: number
  now?: () => number
}

interface CacheEntry {
  result: HubAsset
  expiresAt: number
}

const ALLOWED_IMAGE_TYPES = new Set(['image/webp', 'image/png', 'image/jpeg', 'image/svg+xml'])

function missingAsset(message: string): HubAsset {
  return { url: null, status: 'missing', dataUrl: null, error: message }
}

function failedAsset(url: string, error: string): HubAsset {
  return { url, status: 'failed', dataUrl: null, error }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 官方 Hub 展示资源服务（仅主进程）：
 * - 从审核过的官方 origin 抓取品牌 Logo / 产品图，并转换为 data URL 通过窄化 IPC 交给 Renderer；
 * - 不把远程 Hub 页面 DOM 当作数据源；资源失败/缺失返回占位标记，不抛出到设备发现链路；
 * - 成功资源按会话缓存，失败资源短 TTL 缓存后允许重试。
 */
export class HubAssetService {
  private readonly fetchImpl: AssetFetch
  private readonly brandAssets: Map<string, HubBrandAsset>
  private readonly productAssets: Map<string, HubProductAsset>
  private readonly approvedOrigins: Set<string>
  private readonly cache = new Map<string, CacheEntry>()
  private readonly inFlight = new Map<string, Promise<HubAsset>>()
  private readonly now: () => number
  private readonly successTtlMs: number
  private readonly failureTtlMs: number
  private readonly requestTimeoutMs: number
  private readonly maxBytes: number

  constructor(options: HubAssetServiceOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init))
    this.brandAssets = new Map((options.brandAssets ?? HUB_BRAND_ASSETS).map((item) => [item.hubId, item]))
    this.productAssets = new Map((options.productAssets ?? HUB_PRODUCT_ASSETS).map((item) => [item.modelId, item]))
    this.approvedOrigins = new Set(options.approvedOrigins ?? APPROVED_ASSET_ORIGINS)
    this.now = options.now ?? Date.now
    this.successTtlMs = options.successTtlMs ?? 30 * 60 * 1000
    this.failureTtlMs = options.failureTtlMs ?? 30 * 1000
    this.requestTimeoutMs = options.requestTimeoutMs ?? 8000
    this.maxBytes = options.maxBytes ?? 4 * 1024 * 1024
  }

  /** 设备展示名称（官方来源）；名称清单随 manifest 缓存。 */
  getDisplayName(modelId: string): string | null {
    return this.productAssets.get(modelId)?.displayName ?? null
  }

  getBrandLogo(hubId: string): Promise<HubAsset> {
    const asset = this.brandAssets.get(hubId)
    if (!asset) return Promise.resolve(missingAsset(`未登记品牌 Logo：${hubId}`))
    if (asset.inlineDataUrl) {
      return Promise.resolve({ url: asset.url, status: 'loaded', dataUrl: asset.inlineDataUrl, error: null })
    }
    if (!asset.url) return Promise.resolve(missingAsset(`品牌 Logo 缺少官方资源地址：${hubId}`))
    return this.resolve(`brand:${hubId}`, asset.url)
  }

  getProductImage(modelId: string): Promise<HubAsset> {
    const asset = this.productAssets.get(modelId)
    if (!asset) return Promise.resolve(missingAsset(`未登记产品图：${modelId}`))
    return this.resolve(`product:${modelId}`, asset.imageUrl)
  }

  clearCache(): void {
    this.cache.clear()
  }

  private isApproved(url: string): boolean {
    try {
      const parsed = new URL(url)
      return parsed.protocol === 'https:' && this.approvedOrigins.has(parsed.origin)
    } catch {
      return false
    }
  }

  private resolve(cacheKey: string, url: string): Promise<HubAsset> {
    const hit = this.cache.get(cacheKey)
    if (hit && hit.expiresAt > this.now()) return Promise.resolve(hit.result)
    const pending = this.inFlight.get(cacheKey)
    if (pending) return pending
    const task = this.load(url)
      .then((result) => {
        const ttl = result.status === 'loaded' ? this.successTtlMs : this.failureTtlMs
        this.cache.set(cacheKey, { result, expiresAt: this.now() + ttl })
        return result
      })
      .finally(() => {
        this.inFlight.delete(cacheKey)
      })
    this.inFlight.set(cacheKey, task)
    return task
  }

  private async load(url: string): Promise<HubAsset> {
    if (!this.isApproved(url)) return failedAsset(url, '不允许的资源来源：仅限已审核官方来源')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs)
    try {
      const response = await this.fetchImpl(url, { signal: controller.signal })
      if (!response.ok) return failedAsset(url, `官方资源加载失败：HTTP ${response.status}`)
      const contentType = ((response.headers.get('content-type') ?? '').split(';')[0] ?? '').trim().toLowerCase()
      if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
        return failedAsset(url, `不支持的官方资源类型：${contentType || '未知'}`)
      }
      const buffer = Buffer.from(await response.arrayBuffer())
      if (buffer.byteLength === 0) return failedAsset(url, '官方资源为空')
      if (buffer.byteLength > this.maxBytes) return failedAsset(url, `官方资源超过大小上限（${this.maxBytes} bytes）`)
      return { url, status: 'loaded', dataUrl: `data:${contentType};base64,${buffer.toString('base64')}`, error: null }
    } catch (error) {
      return failedAsset(url, `官方资源网络异常：${errorMessage(error)}`)
    } finally {
      clearTimeout(timer)
    }
  }
}
