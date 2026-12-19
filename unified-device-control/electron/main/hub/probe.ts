import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { BaseWindow, WebContentsView, session } from 'electron'
import { ATK_HUB_ENTRY } from './registry'
import { attachHubGuards, configureHubSession, hubPolicyFor, type HubSessionPolicy } from './session'

const execFileAsync = promisify(execFile)

export interface HubProbeOptions {
  outDir: string
  waitMs?: number
  loadTimeoutMs?: number
}

type UaMode = 'default' | 'web'

interface UaModeSpec {
  mode: UaMode
  userAgent: string | null
}

interface ProbeConsoleEntry {
  level: string
  message: string
  lineNumber: number
  sourceId: string
  at: string
}

interface ProbeRequest {
  requestId: string
  url: string
  method?: string
  resourceType?: string
}

interface ProbeNetworkFailure {
  url: string
  errorText: string
  blockedReason?: string
}

interface ProbeDeviceCollectionInfo {
  usagePage: number | null
  usage: number | null
  inputReportCount: number | null
  outputReportCount: number | null
  featureReportCount: number | null
}

interface ProbeDeviceInfo {
  vendorId: number
  productId: number
  productName: string | null
  serialNumber: string | null
  opened: boolean | null
  collections: ProbeDeviceCollectionInfo[]
}

interface ProbePageInfo {
  ua: string
  title: string
  url: string
  readyState: string
  htmlLang: string
  hasHid: boolean
  hidType: string
  hasGetDevices: boolean
  hasRequestDevice: boolean
  getDevicesResult: ProbeDeviceInfo[] | null
  getDevicesError: string | null
  text: string
  textLength: number
  resources: string[]
  visibleDialogs: string[]
}

interface ProbeScreenshot {
  path: string
  width: number
  height: number
  bytes: number
  empty: boolean
}

interface ProbeLoadFailure {
  errorCode: number
  errorDescription: string
  validatedURL: string
  isMainFrame: boolean
  at: string
}

interface ProbeRenderGone {
  reason: string
  exitCode: number
  at: string
}

interface ProbeNavigation {
  url: string
  httpResponseCode: number
  httpStatusText: string
  at: string
}

interface ProbeOutcome {
  status: 'loaded' | 'failed' | 'timeout'
  error?: string
}

export interface HubProbeUaResult {
  uaMode: UaMode
  requestedUserAgent: string | null
  actualUserAgent: string
  outcome: ProbeOutcome
  navigation: ProbeNavigation | null
  assetVersion: string | null
  page: {
    title: string
    url: string
    readyState: string
    htmlLang: string
    hasHid: boolean
    hidType: string
    hasGetDevices: boolean
    hasRequestDevice: boolean
    getDevicesResult: ProbeDeviceInfo[] | null
    getDevicesError: string | null
    textLength: number
    textExcerpt: string
    resources: string[]
    visibleDialogs: string[]
  } | null
  pageEvalError: string | null
  console: {
    counts: { error: number; warning: number; info: number; debug: number; other: number }
    entries: ProbeConsoleEntry[]
  }
  network: {
    totalRequests: number
    hosts: string[]
    websockets: string[]
    localService: {
      requests: ProbeRequest[]
      websockets: string[]
      failures: ProbeNetworkFailure[]
    }
    failures: ProbeNetworkFailure[]
  }
  loadFailures: ProbeLoadFailure[]
  crashes: ProbeRenderGone[]
  warnings: string[]
  screenshot: ProbeScreenshot | null
  screenshotError: string | null
}

export interface HubProbeLocalEnvironment {
  checkedAt: string
  wsPort15073: {
    host: string
    port: number
    listening: boolean
    detail: string
  }
  processes: {
    totalProcesses: number
    matched: { name: string; pid: string }[]
    error: string | null
  }
}

export interface HubProbeSummary {
  probedAt: string
  targetUrl: string
  electron: string
  chrome: string
  node: string
  platform: string
  outDir: string
  localEnvironment: HubProbeLocalEnvironment
  runs: HubProbeUaResult[]
}

export interface HubProbeCompact {
  probedAt: string
  targetUrl: string
  electron: string
  localEnvironment: HubProbeLocalEnvironment
  runs: {
    uaMode: UaMode
    requestedUserAgent: string | null
    actualUserAgent: string
    outcome: ProbeOutcome
    navigation: ProbeNavigation | null
    assetVersion: string | null
    page: HubProbeUaResult['page']
    pageHasHid: boolean | null
    getDevicesResult: ProbeDeviceInfo[] | null
    getDevicesError: string | null
    consoleCounts: HubProbeUaResult['console']['counts']
    consoleErrors: ProbeConsoleEntry[]
    network: {
      totalRequests: number
      hosts: string[]
      websockets: string[]
      localServiceAttempts: number
      localServiceRequests: ProbeRequest[]
      localServiceWebsockets: string[]
      localServiceFailures: ProbeNetworkFailure[]
      failures: ProbeNetworkFailure[]
    }
    loadFailures: ProbeLoadFailure[]
    crashes: ProbeRenderGone[]
    warnings: string[]
    screenshot: ProbeScreenshot | null
    screenshotError: string | null
  }[]
}

const PAGE_EVAL = `(async () => {
  const hid = navigator.hid;
  const bodyText = document.body && typeof document.body.innerText === 'string' ? document.body.innerText : '';
  const info = {
    ua: navigator.userAgent,
    title: document.title,
    url: location.href,
    readyState: document.readyState,
    htmlLang: document.documentElement ? document.documentElement.lang : '',
    hasHid: typeof hid !== 'undefined' && hid !== null,
    hidType: typeof hid,
    hasGetDevices: !!(hid && typeof hid.getDevices === 'function'),
    hasRequestDevice: !!(hid && typeof hid.requestDevice === 'function'),
    getDevicesResult: null,
    getDevicesError: null,
    text: bodyText.slice(0, 12000),
    textLength: bodyText.length,
    resources: performance.getEntriesByType('resource').map(function (r) { return r.name; }).filter(function (n) { return n.indexOf('/production/') !== -1; }).slice(0, 20),
    visibleDialogs: Array.from(document.querySelectorAll('[role="dialog"], [class*="modal"], [class*="Modal"]')).map(function (el) { return (el.innerText || '').slice(0, 500); }).filter(Boolean).slice(0, 5),
  };
  if (info.hasGetDevices) {
    try {
      const devices = await hid.getDevices();
      info.getDevicesResult = devices.map(function (d) {
        const collections = Array.isArray(d.collections) ? d.collections.map(function (c) {
          return {
            usagePage: typeof c.usagePage === 'number' ? c.usagePage : null,
            usage: typeof c.usage === 'number' ? c.usage : null,
            inputReportCount: Array.isArray(c.inputReports) ? c.inputReports.length : null,
            outputReportCount: Array.isArray(c.outputReports) ? c.outputReports.length : null,
            featureReportCount: Array.isArray(c.featureReports) ? c.featureReports.length : null,
          };
        }) : [];
        return {
          vendorId: d.vendorId,
          productId: d.productId,
          productName: typeof d.productName === 'string' ? d.productName : null,
          serialNumber: typeof d.serialNumber === 'string' ? d.serialNumber : null,
          opened: typeof d.opened === 'boolean' ? d.opened : null,
          collections: collections,
        };
      });
    } catch (error) {
      info.getDevicesError = String(error);
    }
  }
  return info;
})()`

function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`
  if (typeof error === 'string') return error
  const json = JSON.stringify(error)
  return json ?? 'undefined error'
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function buildUaModes(): UaModeSpec[] {
  const chrome = process.versions.chrome ?? '142.0.0.0'
  return [
    { mode: 'default', userAgent: null },
    {
      mode: 'web',
      userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`,
    },
  ]
}

function extractAssetVersion(info: ProbePageInfo | null): string | null {
  if (!info) return null
  const candidates = [...info.resources, info.url]
  for (const candidate of candidates) {
    const match = /\/production\/(\d+\.\d+\.\d+)\//.exec(candidate)
    if (match?.[1]) return match[1]
  }
  return null
}

async function probeUa(
  targetUrl: string,
  policy: HubSessionPolicy,
  mode: UaModeSpec,
  runId: string,
  outDir: string,
  waitMs: number,
  loadTimeoutMs: number,
): Promise<HubProbeUaResult> {
  const partition = `hub-probe-${mode.mode}-${runId}`
  const ses = session.fromPartition(partition)
  configureHubSession(ses, policy)

  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      devTools: true,
    },
  })
  const window = new BaseWindow({
    width: 1440,
    height: 920,
    show: true,
    title: `KM Hub Probe — ${mode.mode}`,
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
  })
  window.contentView.addChildView(view)
  const resize = (): void => {
    if (window.isDestroyed()) return
    const bounds = window.getContentBounds()
    view.setBounds({ x: 0, y: 0, width: bounds.width, height: bounds.height })
  }
  resize()
  window.on('resize', resize)

  const wc = view.webContents
  if (mode.userAgent) wc.setUserAgent(mode.userAgent)
  const actualUserAgent = wc.getUserAgent()
  attachHubGuards(wc, policy)

  const warnings: string[] = []
  const consoleEntries: ProbeConsoleEntry[] = []
  const consoleCounts = { error: 0, warning: 0, info: 0, debug: 0, other: 0 }
  const loadFailures: ProbeLoadFailure[] = []
  const crashes: ProbeRenderGone[] = []
  let navigation: ProbeNavigation | null = null

  wc.on('console-message', (event) => {
    const level = String(event.level)
    if (consoleEntries.length < 300) {
      consoleEntries.push({
        level,
        message: event.message.slice(0, 1000),
        lineNumber: event.lineNumber,
        sourceId: event.sourceId.slice(0, 500),
        at: new Date().toISOString(),
      })
    }
    if (level === 'error') consoleCounts.error += 1
    else if (level === 'warning') consoleCounts.warning += 1
    else if (level === 'info') consoleCounts.info += 1
    else if (level === 'debug') consoleCounts.debug += 1
    else consoleCounts.other += 1
  })

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    loadFailures.push({
      errorCode,
      errorDescription,
      validatedURL,
      isMainFrame,
      at: new Date().toISOString(),
    })
  })

  wc.on('did-navigate', (_event, url, httpResponseCode, httpStatusText) => {
    navigation = { url, httpResponseCode, httpStatusText, at: new Date().toISOString() }
  })

  wc.on('render-process-gone', (_event, details) => {
    crashes.push({ reason: details.reason, exitCode: details.exitCode, at: new Date().toISOString() })
  })

  const networkRequests: ProbeRequest[] = []
  const networkHosts = new Set<string>()
  const websocketUrls = new Set<string>()
  const networkFailures: ProbeNetworkFailure[] = []
  let totalRequests = 0

  try {
    ses.webRequest.onBeforeRequest((details, callback) => {
      totalRequests += 1
      const url = details.url
      if (url) {
        try {
          networkHosts.add(new URL(url).host)
        } catch {
          // ignore malformed URL
        }
        if (details.resourceType === 'webSocket' || url.startsWith('ws://') || url.startsWith('wss://')) {
          websocketUrls.add(url)
        }
        if (networkRequests.length < 400) {
          networkRequests.push({
            requestId: String(details.id),
            url,
            method: details.method,
            ...(details.resourceType ? { resourceType: details.resourceType } : {}),
          })
        }
      }
      callback({})
    })
    ses.webRequest.onErrorOccurred((details) => {
      if (networkFailures.length < 100) {
        networkFailures.push({ url: details.url, errorText: details.error })
      }
    })
  } catch (error) {
    warnings.push(`webRequest 观测失败: ${describeError(error)}`)
  }

  let outcome: ProbeOutcome = { status: 'timeout' }
  let pageInfo: ProbePageInfo | null = null
  let pageEvalError: string | null = null
  let screenshot: ProbeScreenshot | null = null
  let screenshotError: string | null = null

  try {
    const timeoutPromise = new Promise<ProbeOutcome>((resolve) => {
      setTimeout(() => resolve({ status: 'timeout' }), loadTimeoutMs)
    })
    const loadPromise: Promise<ProbeOutcome> = wc
      .loadURL(targetUrl)
      .then(() => ({ status: 'loaded' as const }))
      .catch((error: unknown) => ({ status: 'failed' as const, error: describeError(error) }))
    outcome = await Promise.race([loadPromise, timeoutPromise])
    await delay(outcome.status === 'loaded' ? waitMs : 1500)

    try {
      const raw: unknown = await wc.executeJavaScript(PAGE_EVAL, false)
      pageInfo = raw as ProbePageInfo
    } catch (error) {
      pageEvalError = describeError(error)
    }

    try {
      const image = await wc.capturePage()
      const png = image.toPNG()
      const screenshotPath = join(outDir, `hub-probe-${runId}-${mode.mode}.png`)
      writeFileSync(screenshotPath, png)
      const size = image.getSize()
      screenshot = {
        path: screenshotPath,
        width: size.width,
        height: size.height,
        bytes: png.length,
        empty: image.isEmpty(),
      }
    } catch (error) {
      screenshotError = describeError(error)
    }
  } finally {
    if (!window.isDestroyed()) window.destroy()
  }

  const localPattern = /(?:127\.0\.0\.1|localhost)/i
  const localRequests = networkRequests.filter((request) => localPattern.test(request.url))
  const localWebsockets = [...websocketUrls].filter((url) => localPattern.test(url))
  const localFailures = networkFailures.filter((failure) => localPattern.test(failure.url))
  const assetVersion = extractAssetVersion(pageInfo)
  const entriesSnapshot = consoleEntries.slice(0, 120)
  const countsSnapshot = { ...consoleCounts }

  return {
    uaMode: mode.mode,
    requestedUserAgent: mode.userAgent,
    actualUserAgent,
    outcome,
    navigation,
    assetVersion,
    page: pageInfo
      ? {
          title: pageInfo.title,
          url: pageInfo.url,
          readyState: pageInfo.readyState,
          htmlLang: pageInfo.htmlLang,
          hasHid: pageInfo.hasHid,
          hidType: pageInfo.hidType,
          hasGetDevices: pageInfo.hasGetDevices,
          hasRequestDevice: pageInfo.hasRequestDevice,
          getDevicesResult: pageInfo.getDevicesResult,
          getDevicesError: pageInfo.getDevicesError,
          textLength: pageInfo.textLength,
          textExcerpt: pageInfo.text.slice(0, 5000),
          resources: pageInfo.resources.slice(0, 20),
          visibleDialogs: pageInfo.visibleDialogs,
        }
      : null,
    pageEvalError,
    console: {
      counts: countsSnapshot,
      entries: entriesSnapshot,
    },
    network: {
      totalRequests,
      hosts: [...networkHosts].sort(),
      websockets: [...websocketUrls],
      localService: {
        requests: localRequests,
        websockets: localWebsockets,
        failures: localFailures,
      },
      failures: networkFailures.slice(0, 40),
    },
    loadFailures,
    crashes,
    warnings,
    screenshot,
    screenshotError,
  }
}

async function checkTcpPort(host: string, port: number, timeoutMs = 1500): Promise<{ listening: boolean; detail: string }> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port })
    let settled = false
    const finish = (listening: boolean, detail: string): void => {
      if (settled) return
      settled = true
      socket.removeAllListeners()
      socket.destroy()
      resolve({ listening, detail })
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true, 'connected'))
    socket.once('timeout', () => finish(false, 'timeout'))
    socket.once('error', (error: NodeJS.ErrnoException) => finish(false, `error:${error.code ?? error.message}`))
  })
}

async function collectProcesses(): Promise<HubProbeLocalEnvironment['processes']> {
  if (process.platform !== 'win32') return { totalProcesses: 0, matched: [], error: 'non-windows' }
  try {
    const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    })
    const lines = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    const matched: { name: string; pid: string }[] = []
    for (const line of lines) {
      if (!line.startsWith('"')) continue
      const columns = line.split('","').map((cell) => cell.replace(/^"|"$/g, ''))
      const name = columns[0] ?? ''
      const pid = columns[1] ?? ''
      if (/atk|bykb|keymouse|kmhub/i.test(name)) matched.push({ name, pid })
    }
    return { totalProcesses: lines.length, matched, error: null }
  } catch (error) {
    return { totalProcesses: 0, matched: [], error: describeError(error) }
  }
}

async function collectLocalEnvironment(): Promise<HubProbeLocalEnvironment> {
  const [port, processes] = await Promise.all([checkTcpPort('127.0.0.1', 15073), collectProcesses()])
  return {
    checkedAt: new Date().toISOString(),
    wsPort15073: {
      host: '127.0.0.1',
      port: 15073,
      listening: port.listening,
      detail: port.detail,
    },
    processes,
  }
}

function compactResult(summary: HubProbeSummary): HubProbeCompact {
  return {
    probedAt: summary.probedAt,
    targetUrl: summary.targetUrl,
    electron: summary.electron,
    localEnvironment: summary.localEnvironment,
    runs: summary.runs.map((run) => {
      const localAttempts =
        run.network.localService.requests.length +
        run.network.localService.websockets.length +
        run.network.localService.failures.length
      return {
        uaMode: run.uaMode,
        requestedUserAgent: run.requestedUserAgent,
        actualUserAgent: run.actualUserAgent,
        outcome: run.outcome,
        navigation: run.navigation,
        assetVersion: run.assetVersion,
        page: run.page
          ? { ...run.page, textExcerpt: run.page.textExcerpt.slice(0, 2000) }
          : null,
        pageHasHid: run.page ? run.page.hasHid : null,
        getDevicesResult: run.page ? run.page.getDevicesResult : null,
        getDevicesError: run.page ? run.page.getDevicesError : null,
        consoleCounts: run.console.counts,
        consoleErrors: run.console.entries.filter((entry) => entry.level === 'error').slice(0, 20),
        network: {
          totalRequests: run.network.totalRequests,
          hosts: run.network.hosts,
          websockets: run.network.websockets,
          localServiceAttempts: localAttempts,
          localServiceRequests: run.network.localService.requests,
          localServiceWebsockets: run.network.localService.websockets,
          localServiceFailures: run.network.localService.failures,
          failures: run.network.failures.slice(0, 20),
        },
        loadFailures: run.loadFailures,
        crashes: run.crashes,
        warnings: run.warnings,
        screenshot: run.screenshot,
        screenshotError: run.screenshotError,
      }
    }),
  }
}

/**
 * S7-B 探测：真实加载官方网页版 Hub（默认 UA 与模拟网页 UA），采集：
 * navigator.hid / getDevices()、控制台、导航状态、webRequest 网络（本地服务连接尝试）、页面文本、截图，
 * 同时收集本机 127.0.0.1:15073 端口与相关进程（只读）。
 * 不调用 requestDevice，不授权/打开任何真实 HID 设备，不向设备发送任何报文。
 *
 * 注意：本机 Windows 11 26300 上必须使用 electron.exe 的绝对路径启动（相对路径会触发
 * Chromium STATUS_BREAKPOINT 0x80000003 启动崩溃）；CDP debugger.attach/Network.enable 会挂起，
 * 故网络观测使用 session.webRequest。
 */
export async function runHubProbe(options: HubProbeOptions): Promise<{
  summary: HubProbeSummary
  summaryPath: string
  compact: HubProbeCompact
}> {
  const outDir = options.outDir
  mkdirSync(outDir, { recursive: true })
  const waitMs = options.waitMs ?? 10000
  const loadTimeoutMs = options.loadTimeoutMs ?? 45000
  const runId = new Date().toISOString().replace(/[:.]/g, '-')
  const policy = hubPolicyFor(ATK_HUB_ENTRY)
  const localEnvironment = await collectLocalEnvironment()
  const runs: HubProbeUaResult[] = []
  for (const mode of buildUaModes()) {
    runs.push(await probeUa(ATK_HUB_ENTRY.url, policy, mode, runId, outDir, waitMs, loadTimeoutMs))
  }
  const summary: HubProbeSummary = {
    probedAt: new Date().toISOString(),
    targetUrl: ATK_HUB_ENTRY.url,
    electron: process.versions.electron ?? 'unknown',
    chrome: process.versions.chrome ?? 'unknown',
    node: process.versions.node,
    platform: process.platform,
    outDir,
    localEnvironment,
    runs,
  }
  const summaryPath = join(outDir, `hub-probe-${runId}.json`)
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8')
  return { summary, summaryPath, compact: compactResult(summary) }
}
