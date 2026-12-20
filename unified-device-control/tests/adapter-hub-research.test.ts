import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  RESEARCH_ENGINE_VERSION,
  isResearchUrlAllowed,
  renderHubResearchMarkdown,
  runHubResearch,
  type ResearchFetch,
  type ResearchFetchResult,
} from '../electron/main/adapter-platform/research/hub-research'
import {
  hubResearchReportSchema,
  type HubResearchReport,
  type HubResearchTarget,
} from '../electron/shared/adapter-platform'

const HUB = 'https://hub.example.test/'
const PRODUCT = 'https://hub.example.test/products/rs7'
const NOW = '2026-12-20T12:00:00.000Z'

type Files = Record<string, string | Uint8Array | ResearchFetchResult>

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex')
}

function makeFetch(files: Files, calls: string[]): ResearchFetch {
  return (url: string): Promise<ResearchFetchResult> => {
    calls.push(url)
    const entry = files[url]
    if (entry === undefined) return Promise.resolve({ ok: false, status: 404, error: 'Not Found' })
    if (typeof entry === 'string' || entry instanceof Uint8Array) return Promise.resolve({ ok: true, status: 200, body: entry })
    return Promise.resolve(entry)
  }
}

function target(overrides?: Partial<HubResearchTarget>): HubResearchTarget {
  return { brand: 'Example', modelName: 'RS7', hubUrl: HUB, downloadUrls: [], ...overrides }
}

function artifact(report: HubResearchReport, url: string) {
  return report.artifacts.find((item) => item.url === url)
}

const HUB_HTML = [
  '<!doctype html>',
  '<html lang="zh"><head>',
  '  <meta charset="utf-8">',
  '  <title>Example HUB · 官方驱动</title>',
  '  <meta property="og:title" content="Example HUB 官方配置中心">',
  '  <link rel="stylesheet" href="/assets/app.css">',
  '  <link rel="preload" as="fetch" href="/assets/engine.wasm">',
  '  <link rel="icon" href="/favicon.ico">',
  '  <script src="/assets/main.js"></script>',
  '  <script src="/assets/ranges.js"></script>',
  '  <script src="https://cdn.external.test/tracker.js"></script>',
  '  <script src="/assets/missing.js"></script>',
  '  <script src="/assets/late.js"></script>',
  '</head><body>',
  '  <h1>Example HUB</h1>',
  '  <img src="/img/card-a.png" alt="a">',
  '  <img src="/img/card-b.png" alt="b">',
  '  <script>window.__boot = { endpoints: ["https://hub.example.test/api/devices", "ws://127.0.0.1:8080/ws"], mode: "WebHID" };</script>',
  '</body></html>',
].join('\n')

const PRODUCT_HTML = [
  '<!doctype html><html><head>',
  '  <title>Example RS7 RGB 磁轴键盘 - 官方商城</title>',
  '  <meta property="og:title" content="Example RS7 RGB 磁轴键盘">',
  '</head><body>',
  '  <h1>Example RS7 RGB 磁轴键盘</h1>',
  '  <h2>RS7 规格</h2>',
  '  <img src="/img/rs7-a.png"><img src="/img/rs7-b.png"><img src="/img/rs7-c.png">',
  '</body></html>',
].join('\n')

const MAIN_JS = [
  'navigator.hid.requestDevice({',
  '  filters: [',
  '    { vendorId: 0x373b, productId: 0x1044, usagePage: 0xFF60, usage: 0x61 },',
  '    { vendorId: 0x373b, productId: 0x1044 }',
  '  ]',
  '});',
  'if (navigator.bluetooth) { /* Web Bluetooth probe */ }',
  '"custom.name": "Example RS7",',
  'title: "Example RS7 RGB 键盘",',
  'model: "RS7",',
  'const ranges = {',
  '  travel: { min: 0.1, max: 3.4 },',
  '  actuation: { minimum: 0.10, maximum: 3.40 },',
  '  dpi: { min: 50, max: 18000 },',
  '};',
  'const endpoints = ["https://hub.example.test/api/config", "wss://hub.example.test/socket"];',
  'const localWs = "ws://127.0.0.1:9000/ws";',
  'const wasmUrl = "/assets/main.wasm";',
  'const wasmReady = typeof WebAssembly !== "undefined";',
].join('\n')

const RANGES_JS = [
  'if (navigator.usb) { navigator.usb.getDevices(); }',
  'const decimalFilter = { productId: 4164, vendorId: 14139, usage: 97, usagePage: 65376 };',
  'const vendorOnly = { vendorId: 0x1111 };',
  'const rangeInfo = {',
  '  rapid: { minimum: 0.02, maximum: 3.4 },',
  '  deadband: { min: 0.02 }',
  '};',
  'const pollingRateMin = 125;',
  'const pollingRateMax = 8000;',
  '// Web Serial / navigator.serial clue',
  '// Web NFC / navigator.nfc clue',
].join('\n')

const LATE_JS = 'const late = { model: "Late Model", title: "Late Title" };'

const FULL_FILES: Files = {
  [HUB]: HUB_HTML,
  [PRODUCT]: PRODUCT_HTML,
  [HUB + 'assets/main.js']: MAIN_JS,
  [HUB + 'assets/ranges.js']: RANGES_JS,
  [HUB + 'assets/late.js']: LATE_JS,
}

describe('adapter hub research', () => {
  it('isResearchUrlAllowed 允许公网 https，并按 allowedHosts 精确/子域匹配', () => {
    expect(isResearchUrlAllowed('https://hub.atk.pro/')).toBe(true)
    expect(isResearchUrlAllowed('https://hub.atk.pro/config?x=1')).toBe(true)
    expect(isResearchUrlAllowed('https://sub.hub.atk.pro/app.js', ['hub.atk.pro'])).toBe(true)
    expect(isResearchUrlAllowed('https://hub.atk.pro/app.js', ['hub.atk.pro', 'cdn.example.com'])).toBe(true)
    expect(isResearchUrlAllowed('https://cdn.example.com/app.js', ['hub.atk.pro', 'cdn.example.com'])).toBe(true)
    expect(isResearchUrlAllowed('https://8.8.8.8/', ['8.8.8.8'])).toBe(true)
    expect(isResearchUrlAllowed('https://evilhub.atk.pro/x', ['hub.atk.pro'])).toBe(false)
    expect(isResearchUrlAllowed('https://hub.atk.pro.evil.com/x', ['hub.atk.pro'])).toBe(false)
    expect(isResearchUrlAllowed('https://allowed.test.evil.com/x', ['allowed.test'])).toBe(false)
    expect(isResearchUrlAllowed('https://x.test/', [])).toBe(false)
  })

  it('isResearchUrlAllowed 拒绝 http、内网/本机、凭据与非法 URL', () => {
    const rejected = [
      'http://hub.atk.pro/',
      'ftp://hub.atk.pro/',
      'javascript:alert(1)',
      'not a url',
      '',
      'https://localhost/',
      'https://localhost:8443/',
      'https://foo.localhost/',
      'https://intranet/',
      'https://router.lan/',
      'https://printer.local/',
      'https://127.0.0.1/',
      'https://127.1.2.3/',
      'https://0.0.0.0/',
      'https://10.0.0.5/',
      'https://172.16.0.1/',
      'https://172.31.255.255/',
      'https://192.168.1.1/',
      'https://169.254.169.254/',
      'https://[::1]/',
      'https://[::]/',
      'https://[fc00::1]/',
      'https://[fe80::1]/',
      'https://[::ffff:127.0.0.1]/',
      'https://user:pass@hub.atk.pro/',
      'https://user@hub.atk.pro/',
    ]
    for (const url of rejected) {
      expect(isResearchUrlAllowed(url), url).toBe(false)
    }
    // 私网主机即使出现在 allowedHosts 中也不放行
    expect(isResearchUrlAllowed('https://127.0.0.1/', ['127.0.0.1'])).toBe(false)
    expect(isResearchUrlAllowed('https://172.16.0.1/', ['172.16.0.1'])).toBe(false)
    // 边界：公网 172.32/192.169 允许
    expect(isResearchUrlAllowed('https://172.32.0.1/')).toBe(true)
    expect(isResearchUrlAllowed('https://192.169.1.1/')).toBe(true)
  })

  it('runHubResearch 主流程：抓取产物、哈希、过滤器、机制、端点、参数、B 级证据与来源', async () => {
    const calls: string[] = []
    const report = await runHubResearch({
      target: target({ productUrl: PRODUCT }),
      fetchImpl: makeFetch(FULL_FILES, calls),
      now: () => NOW,
    })

    expect(report.schemaVersion).toBe(1)
    expect(report.engineVersion).toBe(RESEARCH_ENGINE_VERSION)
    expect(report.generatedAt).toBe(NOW)
    expect(report.target).toEqual(target({ productUrl: PRODUCT }))
    expect(() => hubResearchReportSchema.parse(report)).not.toThrow()

    // 抓取顺序与范围：不抓外链脚本、WASM、CSS、下载
    expect(calls).toEqual([
      HUB,
      PRODUCT,
      HUB + 'assets/main.js',
      HUB + 'assets/ranges.js',
      HUB + 'assets/missing.js',
      HUB + 'assets/late.js',
    ])
    expect(calls.some((url) => url.includes('cdn.external.test'))).toBe(false)
    expect(calls.some((url) => url.endsWith('.wasm'))).toBe(false)

    const hubArt = artifact(report, HUB)
    expect(hubArt?.kind).toBe('html')
    expect(hubArt?.status).toBe('fetched')
    expect(hubArt?.bytes).toBe(Buffer.byteLength(HUB_HTML, 'utf8'))
    expect(hubArt?.sha256).toBe(sha256(HUB_HTML))

    const productArt = artifact(report, PRODUCT)
    expect(productArt?.status).toBe('fetched')
    expect(productArt?.sha256).toBe(sha256(PRODUCT_HTML))

    const mainArt = artifact(report, HUB + 'assets/main.js')
    expect(mainArt?.status).toBe('fetched')
    expect(mainArt?.sha256).toBe(sha256(MAIN_JS))
    expect(artifact(report, HUB + 'assets/ranges.js')?.status).toBe('fetched')
    expect(artifact(report, HUB + 'assets/late.js')?.status).toBe('fetched')
    expect(artifact(report, HUB + 'assets/missing.js')?.status).toBe('failed')
    expect(artifact(report, HUB + 'assets/missing.js')?.note).toContain('404')

    expect(artifact(report, 'https://cdn.external.test/tracker.js')?.status).toBe('blocked')
    expect(artifact(report, 'https://cdn.external.test/tracker.js')?.note).toContain('白名单')
    expect(artifact(report, HUB + 'assets/app.css')?.kind).toBe('stylesheet')
    expect(artifact(report, HUB + 'assets/app.css')?.status).toBe('skipped')
    expect(artifact(report, HUB + 'favicon.ico')?.kind).toBe('image')

    // WASM 仅记录引用，不下载
    const engineArt = artifact(report, HUB + 'assets/engine.wasm')
    expect(engineArt?.kind).toBe('wasm')
    expect(engineArt?.status).toBe('skipped')
    expect(engineArt?.note).toBe('WASM 仅记录引用，不下载/不反编译/不执行')
    const mainWasmArt = artifact(report, HUB + 'assets/main.wasm')
    expect(mainWasmArt?.kind).toBe('wasm')
    expect(mainWasmArt?.status).toBe('skipped')

    const findings = report.findings
    expect(findings.mechanisms).toEqual(['WebHID', 'WebUSB', 'WASM（引用）', '本地服务/WebSocket（线索）'])
    expect(findings.webusbMentions).toBe(true)
    expect(findings.webApiHits).toEqual(['navigator.bluetooth', 'navigator.serial', 'navigator.nfc'])
    expect(findings.scriptCount).toBe(4)
    expect(findings.wasmCount).toBe(2)
    expect(findings.wasmRefs).toEqual([HUB + 'assets/engine.wasm', HUB + 'assets/main.wasm'])

    // WebHID 过滤器：十六进制/十进制/乱序/无 usage 项，十进制重复项被去重
    expect(findings.webhidFilters).toHaveLength(3)
    const fullFilter = findings.webhidFilters.find((item) => item.usagePage === 0xff60)
    expect(fullFilter).toMatchObject({ vendorId: 0x373b, productId: 0x1044, usagePage: 0xff60, usage: 0x61, grade: 'B' })
    expect(fullFilter?.source).toContain('assets/main.js')
    expect(fullFilter?.source).toContain('@')
    const minimalFilter = findings.webhidFilters.find((item) => item.usagePage === null && item.productId === 0x1044)
    expect(minimalFilter).toMatchObject({ vendorId: 0x373b, productId: 0x1044, usagePage: null, usage: null, grade: 'B' })
    const vendorOnlyFilter = findings.webhidFilters.find((item) => item.productId === null)
    expect(vendorOnlyFilter).toMatchObject({ vendorId: 0x1111, productId: null, usagePage: null, usage: null, grade: 'B' })
    expect(vendorOnlyFilter?.source).toContain('assets/ranges.js')
    expect(findings.webhidFilters.every((item) => item.grade === 'B')).toBe(true)

    // 端点
    expect(findings.endpoints).toContain('https://hub.example.test/api/devices')
    expect(findings.endpoints).toContain('ws://127.0.0.1:8080/ws')
    expect(findings.endpoints).toContain('https://hub.example.test/api/config')
    expect(findings.endpoints).toContain('wss://hub.example.test/socket')
    expect(findings.endpoints).toContain('ws://127.0.0.1:9000/ws')
    expect(findings.endpoints.every((item) => item.length <= 200)).toBe(true)

    // modelHints：标题/og:title/heading/脚本字符串
    expect(findings.modelHints).toContain('Example RS7 RGB 磁轴键盘 - 官方商城')
    expect(findings.modelHints).toContain('Example RS7 RGB 磁轴键盘')
    expect(findings.modelHints).toContain('RS7 规格')
    expect(findings.modelHints).toContain('Example HUB · 官方驱动')
    expect(findings.modelHints).toContain('Example HUB 官方配置中心')
    expect(findings.modelHints).toContain('Example RS7')
    expect(findings.modelHints).toContain('Example RS7 RGB 键盘')
    expect(findings.modelHints).toContain('RS7')
    expect(findings.modelHints).toContain('Late Model')
    expect(findings.modelHints).toContain('Late Title')
    expect(findings.modelHints.length).toBeLessThanOrEqual(20)
    expect(new Set(findings.modelHints).size).toBe(findings.modelHints.length)

    // 参数候选（C 级推测）
    expect(findings.paramHints).toHaveLength(6)
    const param = (name: string) => findings.paramHints.find((item) => item.name === name)
    expect(param('travel')).toMatchObject({ min: 0.1, max: 3.4, grade: 'C' })
    expect(param('actuation')).toMatchObject({ min: 0.1, max: 3.4, grade: 'C' })
    expect(param('dpi')).toMatchObject({ min: 50, max: 18000, grade: 'C' })
    expect(param('rapid')).toMatchObject({ min: 0.02, max: 3.4, grade: 'C' })
    expect(param('deadband')).toMatchObject({ min: 0.02, max: null, grade: 'C' })
    expect(param('pollingRate')).toMatchObject({ min: 125, max: 8000, grade: 'C' })
    expect(findings.paramHints.every((item) => item.grade === 'C')).toBe(true)
    expect(findings.paramHints.every((item) => item.source.includes('@'))).toBe(true)

    // 证据与来源
    expect(report.evidence.grade).toBe('B')
    expect(report.evidence.summary).toContain('B')
    expect(report.evidence.summary.length).toBeLessThanOrEqual(1000)
    expect(report.evidence.proven.some((item) => item.includes('WebHID 过滤器'))).toBe(true)
    expect(report.evidence.proven.some((item) => item.includes('img 候选 3'))).toBe(true)
    expect(report.evidence.inferred.some((item) => item.includes('参数范围候选'))).toBe(true)
    expect(report.evidence.unknowns.some((item) => item.includes('固件版本'))).toBe(true)
    expect(report.evidence.unknowns.some((item) => item.includes('真实设备读写验证'))).toBe(true)
    expect(report.evidence.unknowns.some((item) => item.includes('WASM 内容'))).toBe(true)
    expect(report.evidence.unknowns.some((item) => item.includes('未抓取的资产'))).toBe(true)
    expect(report.evidence.nextSteps.some((item) => item.includes('真机只读探测'))).toBe(true)
    expect(report.evidence.nextSteps.some((item) => item.includes('动态加载'))).toBe(true)
    expect(report.evidence.nextSteps.some((item) => item.includes('参数范围真机核对'))).toBe(true)
    expect(report.evidence.nextSteps.some((item) => item.includes('官方文档'))).toBe(true)

    expect(report.sources.map((source) => source.id)).toEqual(['hub-page', 'product-page', 'script-1', 'script-2', 'script-3'])
    expect(report.sources[0]).toMatchObject({ grade: 'A', method: 'E1', url: HUB, artifactSha256: sha256(HUB_HTML), retrievedAt: NOW })
    expect(report.sources[1]).toMatchObject({ grade: 'A', method: 'E1', url: PRODUCT, artifactSha256: sha256(PRODUCT_HTML) })
    expect(report.sources[2]).toMatchObject({ grade: 'B', method: 'E1', url: HUB + 'assets/main.js', artifactSha256: sha256(MAIN_JS) })
    expect(report.sources[3]?.url).toBe(HUB + 'assets/ranges.js')
    expect(report.sources[4]?.url).toBe(HUB + 'assets/late.js')
    expect(report.sources.every((source) => source.url?.startsWith('https://'))).toBe(true)
  })

  it('Markdown 渲染包含目标/证据等级/机制/过滤器/参数/端点/产物/已证明/推测/未知/下一步/来源关键行', async () => {
    const calls: string[] = []
    const report = await runHubResearch({
      target: target({ productUrl: PRODUCT }),
      fetchImpl: makeFetch(FULL_FILES, calls),
      now: () => NOW,
    })
    const markdown = renderHubResearchMarkdown(report)
    const needles = [
      '# Hub 研究报告：Example · RS7',
      '## 目标',
      '- 官方 Hub：https://hub.example.test/',
      '## 证据等级',
      '- 等级：B（公开代码证明）',
      '## 机制',
      '- WebHID',
      '## WebHID 过滤器',
      '0x373b',
      '14139',
      '0xff60',
      '## 参数候选（C 级推测）',
      'travel',
      '3.4',
      '## 端点',
      'https://hub.example.test/api/devices',
      '## 产物',
      'https://hub.example.test/assets/main.js',
      'fetched',
      'skipped',
      'blocked',
      'failed',
      '## 已证明',
      '## 推测',
      '## 未知',
      '## 下一步',
      '## 来源',
      'hub-page',
      'script-1',
    ]
    for (const needle of needles) expect(markdown, needle).toContain(needle)
    expect(markdown).toContain('## 型号/产品候选')
    expect(markdown).toContain('## WASM 引用（仅记录）')
    expect(markdown).toContain('WASM 仅记录引用，不下载/不反编译/不执行')
  })

  it('sha256 按原始字节计算（Uint8Array 二进制内容）', async () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 255, 254, 10])
    const hub = '<html><head><script src="/bin.js"></script></head><body></body></html>'
    const calls: string[] = []
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: hub, [HUB + 'bin.js']: bytes }, calls),
      now: () => NOW,
    })
    const scriptArt = artifact(report, HUB + 'bin.js')
    expect(scriptArt?.status).toBe('fetched')
    expect(scriptArt?.bytes).toBe(bytes.length)
    expect(scriptArt?.sha256).toBe(sha256(Buffer.from(bytes)))
    expect(report.sources.find((source) => source.id === 'script-1')?.artifactSha256).toBe(sha256(Buffer.from(bytes)))
    expect(() => hubResearchReportSchema.parse(report)).not.toThrow()
  })

  it('Hub 页面 404/failed 时报告仍产出、grade 为 D 且 sources 记录无哈希', async () => {
    const calls: string[] = []
    const report = await runHubResearch({ target: target(), fetchImpl: makeFetch({}, calls), now: () => NOW })
    expect(calls).toEqual([HUB])
    const hubArt = artifact(report, HUB)
    expect(hubArt?.status).toBe('failed')
    expect(hubArt?.note).toContain('404')
    expect(hubArt?.sha256).toBeUndefined()
    expect(report.evidence.grade).toBe('D')
    expect(report.findings.webhidFilters).toEqual([])
    expect(report.findings.scriptCount).toBe(0)
    expect(report.findings.mechanisms).toEqual([])
    expect(report.sources).toHaveLength(1)
    expect(report.sources[0]).toMatchObject({ id: 'hub-page', grade: 'A', method: 'E1', url: HUB })
    expect(report.sources[0]?.artifactSha256).toBeUndefined()
    expect(report.evidence.proven.some((item) => item.includes('抓取失败'))).toBe(true)
    expect(renderHubResearchMarkdown(report)).toContain('Hub 页面抓取失败')
    expect(() => hubResearchReportSchema.parse(report)).not.toThrow()

    // ok=true 但状态码 404 同样按失败处理
    const report2 = await runHubResearch({
      target: target(),
      fetchImpl: () => Promise.resolve({ ok: true, status: 404, body: 'nope' }),
      now: () => NOW,
    })
    expect(artifact(report2, HUB)?.status).toBe('failed')
    expect(report2.evidence.grade).toBe('D')
  })

  it('fetch 抛异常时记录 failed artifact 并继续产出报告', async () => {
    const report = await runHubResearch({
      target: target(),
      fetchImpl: () => Promise.reject(new Error('network down')),
      now: () => NOW,
    })
    const hubArt = artifact(report, HUB)
    expect(hubArt?.status).toBe('failed')
    expect(hubArt?.note).toContain('network down')
    expect(report.evidence.grade).toBe('D')
    expect(report.evidence.proven.some((item) => item.includes('network down'))).toBe(true)
    expect(() => hubResearchReportSchema.parse(report)).not.toThrow()
  })

  it('产品页提取 title/og:title/heading 与 img 候选，并写入 modelHints', async () => {
    const hub = '<html><head><title>Example HUB</title><script src="/app.js"></script></head><body></body></html>'
    const calls: string[] = []
    const report = await runHubResearch({
      target: target({ productUrl: PRODUCT }),
      fetchImpl: makeFetch({ [HUB]: hub, [HUB + 'app.js']: 'const x = 1;', [PRODUCT]: PRODUCT_HTML }, calls),
      now: () => NOW,
    })
    expect(calls).toEqual([HUB, PRODUCT, HUB + 'app.js'])
    const productArt = artifact(report, PRODUCT)
    expect(productArt?.status).toBe('fetched')
    expect(productArt?.sha256).toBe(sha256(PRODUCT_HTML))
    expect(productArt?.note).toContain('img 候选 3')
    expect(report.findings.modelHints).toContain('Example RS7 RGB 磁轴键盘 - 官方商城')
    expect(report.findings.modelHints).toContain('Example RS7 RGB 磁轴键盘')
    expect(report.findings.modelHints).toContain('RS7 规格')
    expect(report.findings.modelHints.filter((item) => item === 'Example RS7 RGB 磁轴键盘')).toHaveLength(1)
    expect(report.evidence.proven.some((item) => item.includes('img 候选 3'))).toBe(true)
    expect(report.sources.find((source) => source.id === 'product-page')).toMatchObject({
      grade: 'A',
      method: 'E1',
      url: PRODUCT,
      artifactSha256: sha256(PRODUCT_HTML),
    })
  })

  it('外链/私网脚本不抓取并记录 blocked；allowedHosts 允许的 CDN 脚本可抓取', async () => {
    const html = [
      '<html><head>',
      '<script src="/ok.js"></script>',
      '<script src="https://cdn.allowed.test/lib.js"></script>',
      '<script src="https://cdn.external.test/t.js"></script>',
      '<script src="https://127.0.0.1/priv.js"></script>',
      '</head><body></body></html>',
    ].join('\n')
    const files: Files = {
      [HUB]: html,
      [HUB + 'ok.js']: 'const a = 1;',
      'https://cdn.allowed.test/lib.js': 'navigator.usb.getDevices();',
    }
    const callsAllowed: string[] = []
    const withAllowlist = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch(files, callsAllowed),
      allowedHosts: ['hub.example.test', 'cdn.allowed.test'],
      now: () => NOW,
    })
    expect(callsAllowed).toEqual([HUB, HUB + 'ok.js', 'https://cdn.allowed.test/lib.js'])
    expect(artifact(withAllowlist, 'https://cdn.allowed.test/lib.js')?.status).toBe('fetched')
    expect(artifact(withAllowlist, 'https://cdn.external.test/t.js')?.status).toBe('blocked')
    expect(artifact(withAllowlist, 'https://cdn.external.test/t.js')?.note).toContain('白名单')
    expect(artifact(withAllowlist, 'https://127.0.0.1/priv.js')?.status).toBe('blocked')
    expect(artifact(withAllowlist, 'https://127.0.0.1/priv.js')?.note).toContain('安全校验')
    expect(withAllowlist.findings.scriptCount).toBe(2)
    expect(withAllowlist.evidence.grade).toBe('C')

    // 未提供 allowedHosts 时默认仅同源脚本可抓取
    const callsDefault: string[] = []
    const noAllowlist = await runHubResearch({ target: target(), fetchImpl: makeFetch(files, callsDefault), now: () => NOW })
    expect(callsDefault).toEqual([HUB, HUB + 'ok.js'])
    expect(artifact(noAllowlist, 'https://cdn.allowed.test/lib.js')?.status).toBe('blocked')
    expect(noAllowlist.findings.scriptCount).toBe(1)
  })

  it('downloadUrls 仅登记不下载；非 https 被丢弃；外链下载记 blocked', async () => {
    const calls: string[] = []
    const report = await runHubResearch({
      target: target({
        downloadUrls: [HUB + 'downloads/rs7.zip', 'https://cdn.external.test/pkg.zip', 'http://insecure.test/x.zip'],
      }),
      fetchImpl: makeFetch({ [HUB]: '<html><body>ok</body></html>' }, calls),
      allowedHosts: ['hub.example.test'],
      now: () => NOW,
    })
    expect(calls).toEqual([HUB])
    expect(report.target.downloadUrls).toEqual([HUB + 'downloads/rs7.zip', 'https://cdn.external.test/pkg.zip'])
    const localDownload = artifact(report, HUB + 'downloads/rs7.zip')
    expect(localDownload?.kind).toBe('other')
    expect(localDownload?.status).toBe('skipped')
    expect(localDownload?.note).toContain('不下载')
    const externalDownload = artifact(report, 'https://cdn.external.test/pkg.zip')
    expect(externalDownload?.status).toBe('blocked')
    expect(report.artifacts.some((item) => item.url === 'http://insecure.test/x.zip')).toBe(false)
    expect(() => hubResearchReportSchema.parse(report)).not.toThrow()
  })

  it('WASM 引用仅记录跳过、不下载；外部 wasm 记 blocked；最多 4 条', async () => {
    const manyLinks = [1, 2, 3, 4, 5].map((index) => '<link rel="preload" as="fetch" href="/w' + index + '.wasm">').join('')
    const callsMany: string[] = []
    const many = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: '<html><head>' + manyLinks + '</head><body></body></html>' }, callsMany),
      now: () => NOW,
    })
    expect(callsMany).toEqual([HUB])
    expect(many.findings.wasmRefs).toHaveLength(4)
    expect(many.findings.wasmCount).toBe(4)
    expect(many.artifacts.filter((item) => item.kind === 'wasm')).toHaveLength(4)
    expect(artifact(many, HUB + 'w1.wasm')?.status).toBe('skipped')
    expect(artifact(many, HUB + 'w1.wasm')?.note).toBe('WASM 仅记录引用，不下载/不反编译/不执行')
    expect(artifact(many, HUB + 'w5.wasm')).toBeUndefined()

    const callsExternal: string[] = []
    const external = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch(
        { [HUB]: '<html><head><link rel="preload" href="/a.wasm"><link rel="preload" href="https://cdn.external.test/b.wasm"></head></html>' },
        callsExternal,
      ),
      now: () => NOW,
    })
    expect(callsExternal).toEqual([HUB])
    expect(artifact(external, HUB + 'a.wasm')?.status).toBe('skipped')
    expect(artifact(external, 'https://cdn.external.test/b.wasm')?.status).toBe('blocked')
    expect(artifact(external, 'https://cdn.external.test/b.wasm')?.note).toContain('WASM 仅记录引用')
    expect(external.findings.wasmRefs).toEqual([HUB + 'a.wasm'])
    expect(external.findings.wasmCount).toBe(1)
  })

  it('maxScripts 限制抓取数量，其余脚本 skipped', async () => {
    const html = '<html><head><script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script></head><body></body></html>'
    const calls: string[] = []
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: html, [HUB + 'a.js']: 'const a = 1;', [HUB + 'b.js']: 'const b = 2;', [HUB + 'c.js']: 'const c = 3;' }, calls),
      maxScripts: 1,
      now: () => NOW,
    })
    expect(calls).toEqual([HUB, HUB + 'a.js'])
    expect(artifact(report, HUB + 'a.js')?.status).toBe('fetched')
    expect(artifact(report, HUB + 'b.js')?.status).toBe('skipped')
    expect(artifact(report, HUB + 'b.js')?.note).toContain('maxScripts=1')
    expect(artifact(report, HUB + 'c.js')?.status).toBe('skipped')
    expect(report.findings.scriptCount).toBe(3)
  })

  it('脚本超过 maxArtifactBytes 时 skipped 且不参与分析', async () => {
    const html = '<html><head><script src="/big.js"></script><script src="/small.js"></script></head><body></body></html>'
    const big = '// ' + 'x'.repeat(300) + '\nnavigator.hid.requestDevice({ filters: [{ vendorId: 0x373b, productId: 0x1044 }] });\n'
    const small = 'navigator.hid.requestDevice({ filters: [{ vendorId: 0x2222, productId: 0x3333 }] });\n'
    const calls: string[] = []
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: html, [HUB + 'big.js']: big, [HUB + 'small.js']: small }, calls),
      maxArtifactBytes: 120,
      now: () => NOW,
    })
    expect(calls).toEqual([HUB, HUB + 'big.js', HUB + 'small.js'])
    const bigArt = artifact(report, HUB + 'big.js')
    expect(bigArt?.status).toBe('skipped')
    expect(bigArt?.note).toContain('maxArtifactBytes=120')
    expect(bigArt?.bytes).toBeGreaterThan(120)
    expect(bigArt?.sha256).toBeUndefined()
    expect(artifact(report, HUB + 'small.js')?.status).toBe('fetched')
    expect(report.findings.webhidFilters).toHaveLength(1)
    expect(report.findings.webhidFilters[0]).toMatchObject({ vendorId: 0x2222, productId: 0x3333, grade: 'B' })
    expect(report.evidence.grade).toBe('B')
    expect(report.sources.map((source) => source.id)).toEqual(['hub-page', 'script-1'])
    expect(report.sources[1]?.url).toBe(HUB + 'small.js')
  })

  it('累计超过 maxTotalBytes 后其余资产 skipped 且不再抓取', async () => {
    const html = '<html><head><script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script></head><body></body></html>'
    const a = 'const a = 1;'
    const b = 'const b = 2;'
    const c = 'const c = 3;'
    const maxTotalBytes = Buffer.byteLength(html, 'utf8') + Buffer.byteLength(a, 'utf8') + 5
    const calls: string[] = []
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: html, [HUB + 'a.js']: a, [HUB + 'b.js']: b, [HUB + 'c.js']: c }, calls),
      maxTotalBytes,
      now: () => NOW,
    })
    // b.js 需先抓取才知道大小；合计超限即 skipped 并停止继续抓取，c.js 不再请求
    expect(calls).toEqual([HUB, HUB + 'a.js', HUB + 'b.js'])
    expect(artifact(report, HUB + 'a.js')?.status).toBe('fetched')
    expect(artifact(report, HUB + 'b.js')?.status).toBe('skipped')
    expect(artifact(report, HUB + 'b.js')?.note).toContain('总字节上限')
    expect(artifact(report, HUB + 'c.js')?.status).toBe('skipped')
    expect(artifact(report, HUB + 'c.js')?.note).toContain('总字节上限')
    expect(artifact(report, HUB + 'c.js')?.bytes).toBeUndefined()
    expect(report.findings.scriptCount).toBe(3)
    expect(report.sources.map((source) => source.id)).toEqual(['hub-page', 'script-1'])
  })

  it('maxEndpoints 限制、去重、排除 blob:/data: 并截断超长 URL', async () => {
    const longUrl = 'https://a.example.test/' + 'x'.repeat(240)
    const text = [
      'https://a.example.test/1',
      'https://a.example.test/2',
      'https://a.example.test/1',
      'https://a.example.test/3',
      'https://a.example.test/4',
      'blob:https://a.example.test/blob-inner',
      'data:text/plain,hello',
      longUrl,
    ].join(' ')
    const html = '<html><body><p>' + text + '</p></body></html>'
    const files: Files = { [HUB]: html }

    const callsLimited: string[] = []
    const limited = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch(files, callsLimited),
      maxEndpoints: 3,
      now: () => NOW,
    })
    expect(limited.findings.endpoints).toEqual(['https://a.example.test/1', 'https://a.example.test/2', 'https://a.example.test/3'])
    expect(limited.evidence.grade).toBe('C')

    const callsAll: string[] = []
    const all = await runHubResearch({ target: target(), fetchImpl: makeFetch(files, callsAll), maxEndpoints: 10, now: () => NOW })
    expect(all.findings.endpoints).toContain('https://a.example.test/4')
    expect(all.findings.endpoints.some((item) => item.includes('blob-inner'))).toBe(false)
    expect(all.findings.endpoints.some((item) => item.startsWith('blob:') || item.startsWith('data:'))).toBe(false)
    const clipped = all.findings.endpoints.find((item) => item.startsWith('https://a.example.test/xxx'))
    expect(clipped?.length).toBe(200)
    expect(clipped?.endsWith('…')).toBe(true)
  })

  it('参数候选覆盖 travel/actuation/dpi/rapid/deadband/pollingRate，min/max 可为 null，grade 为 C', async () => {
    const pJs = [
      'const a = { travel: { min: 0.1, max: 3.4 } };',
      'const b = { rapidTrigger: { minimum: 0.02, maximum: 3.4 } };',
      'const deadband = { min: 0.02 };',
      'const pollingRateMin = 125, pollingRateMax = 8000;',
      'const c = { min: 50, max: 18000, name: "dpi" };',
      'const actuationMin = 0.1, actuationMax = 3.4;',
    ].join('\n')
    const calls: string[] = []
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: '<html><head><script src="/p.js"></script></head><body></body></html>', [HUB + 'p.js']: pJs }, calls),
      now: () => NOW,
    })
    const params = report.findings.paramHints
    expect(params).toHaveLength(6)
    const param = (name: string) => params.find((item) => item.name === name)
    expect(param('travel')).toMatchObject({ min: 0.1, max: 3.4, grade: 'C' })
    expect(param('rapid')).toMatchObject({ min: 0.02, max: 3.4, grade: 'C' })
    expect(param('deadband')).toMatchObject({ min: 0.02, max: null, grade: 'C' })
    expect(param('pollingRate')).toMatchObject({ min: 125, max: 8000, grade: 'C' })
    expect(param('dpi')).toMatchObject({ min: 50, max: 18000, grade: 'C' })
    expect(param('actuation')).toMatchObject({ min: 0.1, max: 3.4, grade: 'C' })
    expect(params.every((item) => item.grade === 'C')).toBe(true)
    expect(params.every((item) => item.source.includes('p.js'))).toBe(true)
  })

  it('WebHID 过滤器支持十六进制/十进制/乱序/无 usage 项并去重，且可从内联脚本提取', async () => {
    const html = [
      '<html><body><script>',
      'const a = { "vendorId": 0x373b, "productId": 0x1044, "usagePage": 0xFF60, "usage": 0x61 };',
      'const b = { usage: 0x61, usagePage: 0xff60, productId: 0x1044, vendorId: 0x373b };',
      'const c = { vendorId: 14139, productId: 4164, usagePage: 65376, usage: 97 };',
      'const d = { vendorId: 0x1111 };',
      '</script></body></html>',
    ].join('\n')
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: html }, []),
      now: () => NOW,
    })
    expect(report.findings.webhidFilters).toHaveLength(2)
    expect(report.findings.webhidFilters[0]).toMatchObject({
      vendorId: 0x373b,
      productId: 0x1044,
      usagePage: 0xff60,
      usage: 0x61,
      grade: 'B',
    })
    expect(report.findings.webhidFilters[0]?.source).toContain('https://hub.example.test/')
    expect(report.findings.webhidFilters[1]).toMatchObject({ vendorId: 0x1111, productId: null, usagePage: null, usage: null })
    expect(report.evidence.grade).toBe('B')
    expect(report.sources).toHaveLength(1)
    expect(report.sources[0]?.grade).toBe('A')
  })

  it('webApiHits 识别 navigator.bluetooth/serial/nfc 且去重，不混入 HID/USB', async () => {
    const html = [
      '<html><body><script>',
      'navigator.bluetooth.requestDevice({ acceptAllDevices: true });',
      '// Web Bluetooth and navigator.bluetooth again',
      '// Web Serial / navigator.serial',
      '// Web NFC / navigator.nfc',
      'navigator.hid.requestDevice({ filters: [] });',
      'navigator.usb.getDevices();',
      '</script></body></html>',
    ].join('\n')
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: html }, []),
      now: () => NOW,
    })
    expect(report.findings.webApiHits).toEqual(['navigator.bluetooth', 'navigator.serial', 'navigator.nfc'])
    expect(report.findings.webusbMentions).toBe(true)
    expect(report.findings.mechanisms).toContain('WebHID')
    expect(report.findings.mechanisms).toContain('WebUSB')
    expect(report.findings.webApiHits).not.toContain('navigator.hid')
    expect(report.findings.webApiHits).not.toContain('navigator.usb')
    expect(report.evidence.grade).toBe('C')
  })

  it('无效/不安全 target 抛错，且不发起任何抓取', async () => {
    const bad: Array<[string, Partial<HubResearchTarget>, readonly string[] | undefined]> = [
      ['http hub', { hubUrl: 'http://hub.example.test/' }, undefined],
      ['loopback hub', { hubUrl: 'https://127.0.0.1/' }, undefined],
      ['private hub', { hubUrl: 'https://10.0.0.8/' }, undefined],
      ['credential hub', { hubUrl: 'https://user:pass@hub.example.test/' }, undefined],
      ['invalid hub', { hubUrl: 'not a url' }, undefined],
      ['http product', { productUrl: 'http://hub.example.test/p' }, undefined],
      ['private product', { productUrl: 'https://192.168.1.10/p' }, undefined],
      ['allowlist mismatch', {}, ['only.test']],
    ]
    for (const [label, overrides, allowedHosts] of bad) {
      const calls: string[] = []
      await expect(
        runHubResearch({ target: target(overrides), fetchImpl: makeFetch({}, calls), allowedHosts, now: () => NOW }),
        label,
      ).rejects.toThrow(/安全校验/)
      expect(calls, label).toEqual([])
    }
  })

  it('空页面 grade 为 D；只有端点或 Web API 线索时为 C；不输出 A', async () => {
    const empty = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: '<html><body>hello</body></html>' }, []),
      now: () => NOW,
    })
    expect(empty.evidence.grade).toBe('D')
    expect(empty.findings.mechanisms).toEqual([])

    const endpointOnly = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: '<html><body>https://hub.example.test/api/devices</body></html>' }, []),
      now: () => NOW,
    })
    expect(endpointOnly.findings.endpoints).toContain('https://hub.example.test/api/devices')
    expect(endpointOnly.findings.webhidFilters).toEqual([])
    expect(endpointOnly.evidence.grade).toBe('C')

    const apiOnly = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: '<html><body><script>navigator.bluetooth.getAvailability()</script></body></html>' }, []),
      now: () => NOW,
    })
    expect(apiOnly.findings.webApiHits).toEqual(['navigator.bluetooth'])
    expect(apiOnly.evidence.grade).toBe('C')

    for (const report of [empty, endpointOnly, apiOnly]) {
      expect(report.evidence.grade).not.toBe('A')
    }
  })

  it('modelHints 最多 20 条且脚本字符串限定 2..60 字符', async () => {
    const lines: string[] = ['<html><head><title>Max Model HUB</title><meta property="og:title" content="Max Model 官方"></head><body><script>', 'const items = [']
    for (let index = 1; index <= 25; index += 1) lines.push('  { title: "Model ' + index + '" },')
    lines.push('  { title: "A" },')
    lines.push('  { title: "' + 'X'.repeat(61) + '" },')
    lines.push('  { model: "Valid Model" },')
    lines.push('];')
    lines.push('</script></body></html>')
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: lines.join('\n') }, []),
      now: () => NOW,
    })
    const hints = report.findings.modelHints
    expect(hints).toHaveLength(20)
    expect(hints).toContain('Max Model HUB')
    expect(hints).toContain('Max Model 官方')
    expect(hints).toContain('Model 1')
    expect(hints).toContain('Model 18')
    expect(hints).not.toContain('Model 19')
    expect(hints).not.toContain('Valid Model')
    expect(hints.some((item) => item === 'A')).toBe(false)
    expect(hints.some((item) => item.includes('XXXX'))).toBe(false)
    expect(() => hubResearchReportSchema.parse(report)).not.toThrow()
  })

  it('源码静态检查：无动态求值/远程代码执行/Electron/文件写入依赖，且不执行脚本内容', async () => {
    const source = readFileSync(new URL('../electron/main/adapter-platform/research/hub-research.ts', import.meta.url), 'utf8')
    expect(source).toContain("RESEARCH_ENGINE_VERSION = '1.0.0'")
    expect(source).not.toMatch(/\beval\b/)
    expect(source).not.toMatch(/new\s+Function\b/)
    expect(source).not.toMatch(/\bvm\b/)
    expect(source).not.toContain('node:vm')
    expect(source).not.toContain('child_process')
    expect(source).not.toContain('node:fs')
    expect(source).not.toContain("from 'electron'")
    expect(source).not.toContain('require(')
    expect(source).not.toMatch(/\bwriteFile\b|\bappendFile\b/)
    expect(source).not.toContain('execSync')

    // 抓取到的脚本内容只做正则分析，绝不执行
    const marker = '__hubResearchExecutedMarker'
    const script = 'globalThis.' + marker + ' = true; navigator.hid.requestDevice({ filters: [{ vendorId: 0x373b, productId: 0x1044 }] });'
    const report = await runHubResearch({
      target: target(),
      fetchImpl: makeFetch({ [HUB]: '<html><head><script src="/exec-test.js"></script></head></html>', [HUB + 'exec-test.js']: script }, []),
      now: () => NOW,
    })
    expect((globalThis as unknown as Record<string, unknown>)[marker]).toBeUndefined()
    expect(report.findings.webhidFilters).toHaveLength(1)
    expect(report.evidence.grade).toBe('B')
  })
})
