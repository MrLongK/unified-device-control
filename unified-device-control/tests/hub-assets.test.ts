import { describe, expect, it } from 'vitest'
import {
  HubAssetService,
  type AssetFetch,
  type AssetFetchResponse,
} from '../electron/main/hub/asset-service'
import {
  APPROVED_ASSET_ORIGINS,
  HUB_BRAND_ASSETS,
  HUB_PRODUCT_ASSETS,
  type HubBrandAsset,
} from '../electron/main/hub/asset-manifest'

const BYTES = new Uint8Array([1, 2, 3, 4])

function makeResponse(contentType: string, options: { ok?: boolean; status?: number } = {}): AssetFetchResponse {
  const body = new Uint8Array(BYTES).buffer
  return {
    ok: options.ok ?? true,
    status: options.status ?? 200,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    arrayBuffer: () => Promise.resolve(body),
  }
}

describe('HubAssetService（官方资源抓取/缓存/失败回退）', () => {
  it('官方资源清单仅引用审核过的 origin 并带有证据', () => {
    const approved = new Set<string>(APPROVED_ASSET_ORIGINS)
    for (const asset of HUB_BRAND_ASSETS) {
      expect(asset.evidence.length).toBeGreaterThan(0)
      if (asset.inlineDataUrl) {
        expect(asset.inlineDataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true)
      } else {
        expect(asset.url).not.toBeNull()
        if (asset.url) expect(approved.has(new URL(asset.url).origin)).toBe(true)
      }
    }
    for (const asset of HUB_PRODUCT_ASSETS) {
      expect(asset.imageUrl.startsWith('https://')).toBe(true)
      expect(approved.has(new URL(asset.imageUrl).origin)).toBe(true)
      expect(asset.evidence.length).toBeGreaterThan(0)
    }
    expect(HUB_BRAND_ASSETS.some((asset) => asset.hubId === 'atk-hub')).toBe(true)
    expect(HUB_PRODUCT_ASSETS.map((asset) => asset.displayName)).toEqual(['ATK RS7', 'ATK Mouse 8K Dongle'])
  })

  it('官方 ATK 品牌 Logo 使用官方内联资源；产品图从审核 origin 抓取并缓存', async () => {
    const calls: string[] = []
    const fetchImpl: AssetFetch = (url) => {
      calls.push(url)
      return Promise.resolve(makeResponse('image/webp'))
    }
    const service = new HubAssetService({ fetchImpl })
    const logo = await service.getBrandLogo('atk-hub')
    expect(logo.status).toBe('loaded')
    expect(logo.url).toBeNull()
    expect(logo.dataUrl?.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(calls).toEqual([])

    const image = await service.getProductImage('atk.aero-rs7-rgb')
    expect(image.status).toBe('loaded')
    expect(image.dataUrl).toBe('data:image/webp;base64,AQIDBA==')

    const againLogo = await service.getBrandLogo('atk-hub')
    const againImage = await service.getProductImage('atk.aero-rs7-rgb')
    expect(againLogo).toEqual(logo)
    expect(againImage).toEqual(image)
    expect(calls).toHaveLength(1)
    expect(service.getDisplayName('atk.aero-rs7-rgb')).toBe('ATK RS7')
    expect(service.getDisplayName('atk.mouse-liekong-z1')).toBe('ATK Mouse 8K Dongle')
    expect(service.getDisplayName('unknown')).toBeNull()
  })

  it('外部品牌 Logo 仅从审核 origin 抓取并缓存', async () => {
    const calls: string[] = []
    const remoteLogoUrl = 'https://bpcdn.atkgear.com/hub-v3/production/3.2.37/static/example-logo.svg'
    const brandAssets: HubBrandAsset[] = [{ hubId: 'other', url: remoteLogoUrl, evidence: ['test'] }]
    const service = new HubAssetService({
      brandAssets,
      productAssets: [],
      fetchImpl: (url) => {
        calls.push(url)
        return Promise.resolve(makeResponse('image/svg+xml'))
      },
    })
    const logo = await service.getBrandLogo('other')
    expect(logo.status).toBe('loaded')
    expect(logo.dataUrl).toBe('data:image/svg+xml;base64,AQIDBA==')
    expect(await service.getBrandLogo('other')).toEqual(logo)
    expect(calls).toEqual([remoteLogoUrl])
  })

  it('缺失资源返回 missing 且不发起请求', async () => {
    const calls: string[] = []
    const fetchImpl: AssetFetch = (url) => {
      calls.push(url)
      return Promise.resolve(makeResponse('image/webp'))
    }
    const service = new HubAssetService({ fetchImpl })
    const logo = await service.getBrandLogo('unknown-hub')
    const image = await service.getProductImage('atk.horizon')
    expect(logo).toMatchObject({ url: null, status: 'missing', dataUrl: null })
    expect(image).toMatchObject({ url: null, status: 'missing', dataUrl: null })
    expect(logo.error).toContain('未登记品牌 Logo')
    expect(image.error).toContain('未登记产品图')
    expect(calls).toEqual([])
  })

  it('拒绝未审核来源，网络和内容类型异常转为 failed', async () => {
    const calls: string[] = []
    const brandAssets: HubBrandAsset[] = [
      { hubId: 'evil', url: 'https://evil.example/logo.svg', evidence: [] },
    ]
    const blocked = new HubAssetService({
      brandAssets,
      productAssets: [],
      fetchImpl: (url) => {
        calls.push(url)
        return Promise.resolve(makeResponse('image/svg+xml'))
      },
    })
    const unauthorized = await blocked.getBrandLogo('evil')
    expect(unauthorized.status).toBe('failed')
    expect(unauthorized.error).toContain('不允许的资源来源')
    expect(calls).toEqual([])

    const httpError = new HubAssetService({
      fetchImpl: () => Promise.resolve(makeResponse('image/webp', { ok: false, status: 404 })),
    })
    expect((await httpError.getProductImage('atk.aero-rs7-rgb')).error).toContain('HTTP 404')

    const wrongType = new HubAssetService({
      fetchImpl: () => Promise.resolve(makeResponse('text/plain')),
    })
    expect((await wrongType.getProductImage('atk.aero-rs7-rgb')).error).toContain('不支持的官方资源类型')

    const offline = new HubAssetService({
      fetchImpl: () => Promise.reject(new Error('offline')),
    })
    const networkError = await offline.getProductImage('atk.aero-rs7-rgb')
    expect(networkError.status).toBe('failed')
    expect(networkError.dataUrl).toBeNull()
    expect(networkError.error).toContain('官方资源网络异常：offline')
  })

  it('失败结果短 TTL 缓存，过期后重试成功', async () => {
    let current = 1_000
    let attempts = 0
    const fetchImpl: AssetFetch = () => {
      attempts += 1
      return Promise.resolve(
        attempts === 1
          ? makeResponse('image/webp', { ok: false, status: 503 })
          : makeResponse('image/webp'),
      )
    }
    const service = new HubAssetService({ fetchImpl, now: () => current, failureTtlMs: 100 })
    const first = await service.getProductImage('atk.aero-rs7-rgb')
    const second = await service.getProductImage('atk.aero-rs7-rgb')
    expect(first.status).toBe('failed')
    expect(second.status).toBe('failed')
    expect(attempts).toBe(1)
    current += 101
    const third = await service.getProductImage('atk.aero-rs7-rgb')
    expect(third.status).toBe('loaded')
    expect(attempts).toBe(2)
  })
})
