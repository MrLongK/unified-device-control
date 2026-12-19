/**
 * 路线 A · S7-B：官方 Hub 注册表（单一事实源，证据驱动）。
 *
 * 约束：
 * - 只登记经过核验的官方来源（HTTPS、页面可访问、静态资源版本可定位）；
 * - 型号支持等级必须有证据，证据不足一律 unconfirmed，不得宣称支持；
 * - 内嵌状态 `embed.state` 由 --hub-probe 实测结论确定（见 docs/S7-HUB-VERIFY.md）；
 * - 不包含任何协议写入能力；参数控制交还原厂官方 Hub。
 */

export const ATK_VENDOR_ID = 0x373b
export const ATK_HUB_ORIGIN = 'https://hub.atk.pro'
export const ATK_HUB_URL = 'https://hub.atk.pro/'

/** verified = 实测可在独立 WebContentsView 中加载；fallback-only = 仅使用系统浏览器外部打开 */
export type HubEmbedState = 'verified' | 'fallback-only'

/**
 * webhid-filter-present：官方前端存在匹配过滤器/登记项且运行时枚举到同一 VID/PID 设备；
 * 不等同于已完成真实设备控制链路（写入/回读/重连）验收。
 * unconfirmed：证据不足或页面未登记，禁止宣称支持。
 */
export type HubModelSupportLevel = 'webhid-filter-present' | 'unconfirmed'

/** 本地服务依赖：unconfirmed 表示已做加载期实测但控制交互期尚未证实是否必需/是否影响控制。 */
export type HubLocalServiceStatus = 'unconfirmed' | 'required' | 'not-required'

export interface HubWebHidFilter {
  vendorId: number
  productId: number
  usagePage?: number
  usage?: number
}

export interface HubModelSupport {
  modelId: string
  displayName: string
  /** 连接方式（证据来源见 evidence/note；不凭猜测填写） */
  connection: string
  level: HubModelSupportLevel
  filters: HubWebHidFilter[]
  evidence: string[]
  note: string
}

export interface HubLocalServiceNote {
  name: string
  status: HubLocalServiceStatus
  observation: string
}

export interface OfficialHubEntry {
  id: string
  brand: string
  name: string
  /** 官方来源 origin（HTTPS，Session/导航白名单精确匹配） */
  origin: string
  url: string
  clientVersionObserved: string
  webhid: {
    supported: boolean
    origins: string[]
    /** 允许访问 WebHID 的厂商白名单（按 VID 逐项放行） */
    vendorIds: number[]
    filterEvidence: string[]
  }
  embed: {
    state: HubEmbedState
    /** 独立内存 Session 分区（非 persist:，不与应用默认会话共享状态） */
    partition: string
    reason: string
  }
  models: HubModelSupport[]
  localServices: HubLocalServiceNote[]
  externalFallback: {
    method: 'system-browser'
    notice: string
  }
  verification: {
    checkedAt: string
    evidenceDoc: string
    summary: string
    evidence: string[]
  }
}

export const ATK_HUB_ENTRY: OfficialHubEntry = {
  id: 'atk-hub',
  brand: 'ATK',
  name: 'ATK HUB',
  origin: ATK_HUB_ORIGIN,
  url: ATK_HUB_URL,
  clientVersionObserved: '3.2.37',
  webhid: {
    supported: true,
    origins: [ATK_HUB_ORIGIN],
    vendorIds: [ATK_VENDOR_ID],
    filterEvidence: [
      '官方网页版 3.2.37 懒加载 chunk useDevice-Bb8fueP-.js 键盘过滤器：{vendorId:14139 (0x373B), productId:4164 (0x1044), usagePage:65376 (0xFF60), usage:97 (0x61)}（2026-12-19 复核）',
      '官方网页版 3.2.37 chunk filter-WLBxHWcC.js 接收器登记：{vendorId:14139 (0x373B), productId:4123 (0x101B), usagePage:65284 (0xFF04), usage:2, receiver:true, custom.name:"ATK Mouse 8K Dongle"}（2026-12-19 复核）',
      '--hub-probe 实测：默认 UA 与模拟网页 UA 下 navigator.hid 可用，getDevices() 均返回 4 个 ATK 设备（0x101B×1、0x1044×2、0x120C×1）（2026-12-19T04:10:38Z，docs/S7-HUB-VERIFY.md）',
    ],
  },
  embed: {
    state: 'verified',
    partition: 'hub-atk',
    reason: '--hub-probe 实测：默认 UA 与网页 UA 均加载成功（HTTP 200、标题 ATK HUB、资产版本 3.2.37），WebHID 可用且枚举到 4 个 ATK 设备；无加载失败/渲染崩溃（docs/S7-HUB-VERIFY.md）',
  },
  models: [
    {
      modelId: 'atk.aero-rs7-rgb',
      displayName: 'ATK RS7 RGB（有线 USB）',
      connection: 'USB 有线',
      level: 'webhid-filter-present',
      filters: [
        { vendorId: ATK_VENDOR_ID, productId: 0x1044, usagePage: 0xff60, usage: 0x61 },
      ],
      evidence: [
        '官方网页版 3.2.37 chunk useDevice-Bb8fueP-.js 过滤器：vendorId 14139 / productId 4164 (0x1044) / usagePage 65376 (0xFF60) / usage 97 (0x61)（2026-12-19 复核）',
        '--hub-probe 实测（默认与网页 UA）：WebHID getDevices() 返回两个 0x373B:0x1044 "ATK RS7 RGB" 设备（usagePage 0xFF60/usage 97 与 usagePage 0x000C/usage 1）；官方页面显示 ATK RS7 设备卡片',
        '本机只读 HID 枚举：VID 0x373B / PID 0x1044 / product "ATK RS7 RGB" / 6 个接口（S0/S4，2026-12-16）',
        'Windows PnP 证实 RS7 为 USB 有线连接，系统中无 ATK 蓝牙 HID 设备（2026-12-16）',
      ],
      note: '官方前端过滤器存在且运行时枚举/页面露出；尚未完成真实设备控制写入、回读与重连验证；不宣称磁轴等具体能力。',
    },
    {
      modelId: 'atk.mouse-liekong-z1',
      displayName: 'ATK 烈空 Z1（经 8K 无线接收器）',
      connection: '2.4G 无线（经 8K 接收器 0x101B）',
      level: 'unconfirmed',
      filters: [],
      evidence: [
        '官方网页版 3.2.37 chunk filter-WLBxHWcC.js 登记接收器条目：vendorId 14139 / productId 4123 (0x101B) / usagePage 65284 (0xFF04) / usage 2 / receiver:true / custom.name "ATK Mouse 8K Dongle"（2026-12-19 复核）',
        '--hub-probe 实测：WebHID getDevices() 返回 0x373B:0x101B "ATK Mouse 8K Dongle"（opened:true）；但页面设备卡片仅出现 ATK Horizon 与 ATK RS7，未出现烈空 Z1 / 8K Dongle 卡片',
        '本机只读 HID 枚举：VID 0x373B / PID 0x101B / product "ATK Mouse 8K Dongle" / 10 个接口（S0/S4，2026-12-16）',
        '用户确认样机为烈空 Z1（经 8K 无线接收器，2026-12-16）',
      ],
      note: '官方前端登记了 8K Dongle 接收器过滤器且运行时枚举到设备，但页面未展示对应型号卡片、未验证无线鼠标在线与控制链路；不得宣称烈空 Z1 已支持。',
    },
    {
      modelId: 'atk.horizon',
      displayName: 'ATK Horizon',
      connection: '待确认（官方前端登记 wired1K）',
      level: 'unconfirmed',
      filters: [],
      evidence: [
        '--hub-probe 实测：WebHID getDevices() 返回 0x373B:0x120C "ATK Horizon"（usagePage 0x000C/usage 1，opened:true）；官方页面显示 ATK Horizon 设备卡片',
        '官方网页版 3.2.37 chunk useDevice-Bb8fueP-.js：deviceType HEADSET、component "sound-mai-headset"、filters:[{vendorId:14139, productId:4620, usagePage:12, usage:1, custom:{connectType:\"wired1K\", title:\"ATK Horizon\", model:\"ttgk\"}}]（2026-12-19 复核）',
        '本机只读 HID 枚举：VID 0x373B / PID 0x120C / product "ATK Horizon"（S0/S4，2026-12-16）',
      ],
      note: '官方页面露出设备卡片且运行时枚举到设备；官方前端将其归为 HEADSET / sound-mai-headset（wired1K），不属于已验证的键鼠控制能力；具体功能与支持等级仍 unconfirmed，不宣称支持。',
    },
  ],
  localServices: [
    {
      name: 'ws://127.0.0.1:15073',
      status: 'unconfirmed',
      observation: '--hub-probe 实测：端口未监听（ECONNREFUSED）；页面加载/设备枚举期间 webRequest 零次访问 127.0.0.1/localhost，WebSocket 次数 0；页面仍正常加载并显示设备卡片。是否影响点击设备后的控制交互未验证。',
    },
    {
      name: 'atk-hub-service.exe',
      status: 'unconfirmed',
      observation: '--hub-probe 实测：本机存在 2 个进程（PID 4060 / 14132）；页面加载与设备枚举期间未观察到与其通信。是否为控制交互必需未验证。',
    },
    {
      name: 'BykbLightingService.exe',
      status: 'unconfirmed',
      observation: '--hub-probe 实测：tasklist 未匹配到该进程，15073 未监听；页面加载/设备枚举不受影响。是否影响灯光/音频等控制未验证。',
    },
  ],
  externalFallback: {
    method: 'system-browser',
    notice: '无法内嵌或未通过内嵌验证时，使用系统默认浏览器打开官方 Hub；KM Hub 不代管该页面中的参数写入。',
  },
  verification: {
    checkedAt: '2026-12-19T04:10:59.387Z',
    evidenceDoc: 'docs/S7-HUB-VERIFY.md',
    summary: 'verified：官方网页版 3.2.37 在独立隔离 WebContentsView（默认 UA 与网页 UA）中均加载成功，WebHID 可用并枚举到 4 个 ATK 设备；真实设备控制交互、HID 报文级写入与本地服务依赖未验证。',
    evidence: [
      '加载：默认 UA 与模拟网页 UA 均以 HTTP 200 加载 https://hub.atk.pro/，标题 ATK HUB，资产版本 3.2.37，readyState=complete',
      'WebHID：navigator.hid 可用（hidType=object；getDevices/requestDevice 均存在）；getDevices() 两次均返回 4 个 ATK 设备（0x373B：0x101B ATK Mouse 8K Dongle ×1、0x1044 ATK RS7 RGB ×2、0x120C ATK Horizon ×1）',
      '页面与截图：页面文本显示 ATK Horizon / ATK RS7 设备卡片，visibleDialogs=0；默认/网页 UA 截图 1424×881 非空（197,433 / 197,360 字节）',
      '控制台与网络：两次各 1 条 Electron 开发态 CSP 警告、0 error；87 次请求；无 WebSocket、无 127.0.0.1/localhost 请求；仅 2 条非阻塞失败（百度统计 ERR_CONNECTION_CLOSED、OPPO Sans 字库 ERR_CACHE_MISS）；loadFailures=0、crashes=0',
      '官方 3.2.37 静态过滤器：useDevice-Bb8fueP-.js 含 RS7 过滤器 {vendorId:14139, productId:4164, usagePage:65376, usage:97}；filter-WLBxHWcC.js 含 8K Dongle 接收器登记 {vendorId:14139, productId:4123, usagePage:65284, usage:2, receiver:true, custom.name:"ATK Mouse 8K Dongle"}',
      '本机环境：127.0.0.1:15073 未监听（ECONNREFUSED）；tasklist 有 2 个 atk-hub-service.exe、无 BykbLightingService.exe；页面无本地请求仍完成加载与设备枚举',
    ],
  },
}

export const HUB_ENTRIES: OfficialHubEntry[] = [ATK_HUB_ENTRY]

export function findModelSupport(hub: OfficialHubEntry, modelId: string): HubModelSupport | undefined {
  return hub.models.find((model) => model.modelId === modelId)
}

export function findHubForModel(modelId: string): { hub: OfficialHubEntry; support: HubModelSupport } | undefined {
  for (const hub of HUB_ENTRIES) {
    const support = findModelSupport(hub, modelId)
    if (support) return { hub, support }
  }
  return undefined
}
