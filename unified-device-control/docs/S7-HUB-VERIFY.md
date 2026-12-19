# S7-B 原厂 Hub 验证报告（P1）

> 验证日期：2026-12-19（Asia/Shanghai）  
> 阶段：路线 A · S7-B 原厂 Hub 验证（P1）  
> 基线提交：`1016faa`（P0）；本阶段代码：`electron/main/hub/{registry,session,controller,probe}.ts`、`--hub-probe`  
> 探测命令：`pnpm hub:probe`（`package.json` 脚本）  
> 原始探测产物（本地，`tools/` 不进入公开仓库）：`tools/hub-probe/hub-probe-2026-12-19T04-10-38-603Z.json`、`hub-probe-2026-12-19T04-10-38-603Z-default.png`、`hub-probe-2026-12-19T04-10-38-603Z-web.png`

## 1. 结论

**`embed.state = verified`**（`electron/main/hub/registry.ts` 的 `ATK_HUB_ENTRY`）。

依据（共 **6 条核验证据**，与 `registry.ts` 中 `verification.evidence` 一一对应）：

| # | 证据 | 实测结果 |
| --- | --- | --- |
| 1 | 隔离视图加载（两种 UA） | 默认 Electron UA 与模拟 Chrome 网页 UA 均加载 `https://hub.atk.pro/`：**HTTP 200**、`document.title = ATK HUB`、`readyState = complete`、静态资产版本 **3.2.37**；无 `did-fail-load`、无崩溃、无超时 |
| 2 | WebHID 运行时 | `navigator.hid` 可用（`hidType = object`，`getDevices`/`requestDevice` 均为函数）；`navigator.hid.getDevices()` 在两种 UA 下均返回 **4 个 ATK 设备**：`0x373B:0x101B ATK Mouse 8K Dongle` ×1、`0x373B:0x1044 ATK RS7 RGB` ×2、`0x373B:0x120C ATK Horizon` ×1 |
| 3 | 页面文本与截图 | 页面显示 `ATK Horizon`、`ATK RS7` 设备卡片（文本共 77 字符，含“ATK HUB客户端”“驱动无法识别蓝牙模式连接…”提示）；可见弹窗 0；两 UA 截图均为 1424×881 非空 PNG（197,433 / 197,360 字节） |
| 4 | 控制台与网络 | 两次均 **0 error、1 warning**（Electron 开发态 CSP 安全警告，打包后不出现）；87 次请求；WebSocket 0、本地地址请求 0；仅 2 条非阻塞失败（百度统计脚本 `ERR_CONNECTION_CLOSED`、OPPO Sans 字库 `ERR_CACHE_MISS`）；`loadFailures = 0`、`crashes = 0` |
| 5 | 官方 3.2.37 静态 WebHID 过滤/登记 | `useDevice-Bb8fueP-.js` 含 RS7 过滤器：`vendorId:14139, productId:4164, usagePage:65376, usage:97`；`filter-WLBxHWcC.js` 含 8K Dongle 接收器登记：`{vendorId:14139, productId:4123, usagePage:65284, usage:2, receiver:true, custom.name:"ATK Mouse 8K Dongle"}` |
| 6 | 本机环境 | `127.0.0.1:15073` 未监听（`ECONNREFUSED`）；`tasklist` 有 2 个 `atk-hub-service.exe`（PID 4060/14132），无 `BykbLightingService.exe`；页面加载/设备枚举期间无任何本地请求仍正常完成 |

判定说明：在 KM Hub 的独立 `WebContentsView` + 独立内存 Session（精确来源白名单 `https://hub.atk.pro`、WebHID 仅放行 VID `0x373B`、无 preload/Node/任意 IPC）中，官方网页版 Hub 可真实加载，WebHID 可用并能枚举到本机 ATK 设备，因此不落回 `fallback-only`。  
**重要限定**：`verified` 只表示“官方 Hub 可嵌入加载 + WebHID 运行时可用 + 设备可枚举/页面露出”；**不等于已完成设备控制写入、回读与重连验证**。真实控制交互与本地服务是否影响控制见 §5、§6。

## 2. 探针实测明细（`--hub-probe` / `pnpm hub:probe`）

环境：Electron 45.7.0 / Chrome 156.0.8078.129 / Node 24.23.0 / Windows 10.0.26300.10075；探测时刻 2026-12-19T04:10:38Z–04:10:59Z。  
探针为两种 UA 各创建**全新的非持久化内存 Session**（`hub-probe-<ua>-<runId>`）与 1440×920 `BaseWindow`（内容区 1424×881），加载后等待 9 s，再执行只读 DOM/WebHID 采集和截图，然后销毁窗口。

### 2.1 两种 UA 对照

| 项 | 默认 UA | 模拟网页 UA |
| --- | --- | --- |
| 请求 UA | 未设置（Electron 默认） | 仅设置 `webContents.setUserAgent` |
| 实际 UA | `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) KMHub/0.1.0 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36` | `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.129 Safari/537.36` |
| 加载结果 | `loaded` | `loaded` |
| 主文档导航 | `https://hub.atk.pro/`，HTTP **200** | `https://hub.atk.pro/`，HTTP **200** |
| 标题 / 语言 / readyState | `ATK HUB` / `zh-CN` / `complete` | `ATK HUB` / `zh-CN` / `complete` |
| 资产版本 | **3.2.37** | **3.2.37** |
| `navigator.hid` | `object`，`getDevices` / `requestDevice` 均存在 | `object`，`getDevices` / `requestDevice` 均存在 |
| `getDevices()` 结果 | 4 个 ATK 设备（见 2.2），`getDevicesError = null` | 同左（完全一致） |
| 页面文本 | 77 字符：`首页 / 鼠标异常休眠，点我！ / ATK HUB客户端 / ATK Horizon / ATK RS7 / 新增设备 / 驱动无法识别蓝牙模式连接，请使用2.4G接收器或连接线` | 同左（两卡片文本顺序略有前后差异） |
| 可见弹窗 | 0 | 0 |
| 控制台 | **0 error / 1 warning / 0 info / 0 debug**；warning 为 Electron CSP 开发警告 | **0 error / 1 warning**（同上） |
| 网络请求总数 | 87 | 87 |
| 请求主机 | `hub.atk.pro`、`bpcdn.atkgear.com`、`api-hub-cloud.atk.pro`、`api-hub.vxe.com`、`api.vxe.com`、`analysis.atkgear.com`、`hm.baidu.com` | 同左 |
| WebSocket | 无（`[]`） | 无（`[]`） |
| 本地地址请求（`127.0.0.1` / `localhost` / 15073） | 0 请求、0 WebSocket、0 失败 | 0 / 0 / 0 |
| 网络失败 | 2 条：`https://hm.baidu.com/hm.js?...` → `net::ERR_CONNECTION_CLOSED`；`...OPPO-Sans-4.0-CLWyZFQr.woff` → `net::ERR_CACHE_MISS` | 同左 2 条 |
| `did-fail-load` / 渲染崩溃 / 探针警告 | 0 / 0 / 0 | 0 / 0 / 0 |
| 截图 | 1424×881 PNG，197,433 字节，非空；sha256 `ee050e63868bf9921667c2dcf6fcca9f5ad4973364ef4f118991506a2a34be67` | 1424×881 PNG，197,360 字节，非空（页面与默认 UA 一致） |

### 2.2 `navigator.hid.getDevices()` 返回（两种 UA 相同）

| # | VID:PID | `productName` | `opened` | top-level collections（usagePage/usage，input/output/feature 报告数） |
| --- | --- | --- | --- | --- |
| 1 | `0x373B:0x101B`（14139:4123） | `ATK Mouse 8K Dongle` | `true` | 6 个：`0xFF05/0`、`0xFF03/0`、`0x000C/1`、`0xFF02/2`（in1/out1）、`0xFF04/2`（feature1）、`0xFF06/2`（in1/out1） |
| 2 | `0x373B:0x1044`（14139:4164） | `ATK RS7 RGB` | `true` | `0xFF60/97`（in1/out1） |
| 3 | `0x373B:0x1044`（14139:4164） | `ATK RS7 RGB` | `false` | `0x000C/1`（in1） |
| 4 | `0x373B:0x120C`（14139:4620） | `ATK Horizon` | `true` | `0x000C/1`（in3/out2） |

`serialNumber` 均为 `null`。  
**注意**：探针**没有调用** `navigator.hid.requestDevice`，也没有从 KM Hub 代码调用 `HIDDevice.open()`；但 `getDevices()` 返回的 4 个设备中有 3 个 `opened = true`，说明**官方页面自身**在加载后打开了这些设备（并且 `getDevices()` 能直接看到设备，是因为 Session 权限策略对受信来源 + VID `0x373B` 放行）。HID 报文级（Feature/Output Report）流量本次未抓包，无法证明官方页面加载/打开期间未发送任何报告；KM Hub 自身代码无 HID 写入路径。

### 2.3 静态证据复核（当前线上版本 3.2.37）

资源根：`https://bpcdn.atkgear.com/hub-v3/production/3.2.37/static/`（2026-12-19 复核）：

- `useDevice-Bb8fueP-.js`：RS7 键盘过滤器片段
  `filters:[{vendorId:14139,productId:4164,usagePage:65376,usage:97,custom:{...kQ,shaft:"magnetic-jade"},boot:{...CQ,vendorId:14139,productId:8194}}]`
- `filter-WLBxHWcC.js`：8K 接收器登记片段
  `{vendorId:14139,productId:4123,usagePage:65284,usage:2,receiver:true,custom:{name:"ATK Mouse 8K Dongle",firmwareMark:"dongle"}}`
- `useDevice-Bb8fueP-.js`：Horizon 登记片段（`deviceType:va.HEADSET, component:"sound-mai-headset"`）
  `filters:[{vendorId:14139,productId:4620,usage:1,usagePage:12,custom:{connectType:Ra.wired1K,title:"ATK Horizon",model:"ttgk",...}}]`

> 与 P0 预研相比：`useDevice` 的 chunk 文件名已改为 `useDevice-Bb8fueP-.js`（版本仍为 3.2.37）；`0x101B` 的接收器登记项确认为官方前端静态数据的一部分，但该条登记**只证明前端登记了接收器过滤器**，尚不足以确认烈空 Z1 型号的完整控制支持（页面未出现对应卡片，见 §5）。

### 2.4 本地环境实测（只读）

- `127.0.0.1:15073` TCP 连接：**未监听**（`ECONNREFUSED`）。
- `tasklist` 匹配（共 206 进程）：`atk-hub-service.exe` ×2（PID 4060、14132）；未发现 `BykbLightingService.exe`。
- 页面网络：0 次 `127.0.0.1`/`localhost` 请求，0 次 WebSocket 连接尝试。

### 2.5 结论与边界

- **页面加载与 WebHID 设备枚举不依赖本地服务**：15073 未监听、页面无本地请求，仍成功渲染设备卡片并枚举到 4 个 ATK 设备。
- **本地服务对“点击设备卡片之后的控制交互”是否有影响：未验证**（探针不点击、不控制，避免触发真实设备参数写入）；继续保持 `unconfirmed`。
- 原厂页面的设备卡片为 `ATK Horizon`、`ATK RS7`；未展示烈空 Z1/8K Dongle 卡片（页面同时提示“鼠标异常休眠，点我！”）；Z1 支持仍列为未确认，不得宣称支持。官方前端将 `0x120C` 归为 `HEADSET / sound-mai-headset`（`wired1K`），不属已验证的键鼠控制能力。

## 3. 隔离边界与实现映射

| 边界 | 实现位置 | 本次实测 |
| --- | --- | --- |
| 独立 Session/分区、无 preload/Node/私有 IPC | `electron/main/hub/session.ts`、`controller.ts` | 探针每次用新的非持久化分区 `hub-probe-<ua>-<runId>`；`contextIsolation=true`、`nodeIntegration=false`、`sandbox=true`、`webviewTag=false`、无 preload |
| WebHID 权限按来源 + VID 白名单逐项放行，默认拒绝 | `session.ts` | 仅 `https://hub.atk.pro` + `vendorId 0x373B`；`setPermissionCheckHandler` / `setPermissionRequestHandler` / `setDevicePermissionHandler` / `select-hid-device` 全部显式校验；非 hid 权限、非白名单来源、非白名单 VID、USB/串口/蓝牙一律拒绝 |
| 导航/弹窗守卫 | `session.ts` | 离开 `https://hub.atk.pro` 的导航阻止并交系统浏览器（仅 http/https）；`window.open` 拒绝；禁止 webview |
| 官方来源核验 | `registry.ts` | 精确来源 `https://hub.atk.pro`；页面/资产版本与静态过滤器证据登记；外部回退 `system-browser` |
| 写入安全边界 | 未改 `identity/evidence.ts` | `writeAllowed` 全为 `false`；KM Hub 代码未调用任何 HID 写入；探针不调用 `requestDevice` |

`controller.ts` 已在 P1 实现（独立 `BaseWindow` + `WebContentsView`、状态广播 `onStateChange`、加载失败/渲染崩溃/离开白名单时回退系统浏览器、未验证状态直接回退），供 P2 界面/IPC 接入。

## 4. 探测方式修正记录（对应 P1 执行步骤第 2 步）

1. **必须以绝对路径启动 Electron**：在本机 Windows 11 build 26300.10075 上，直接以相对路径调用 `node_modules/electron/dist/electron.exe` 会在启动早期以 `STATUS_BREAKPOINT`（`0x80000003` / 退出码 `-2147483645`）崩溃，主进程代码尚未到达 `app.whenReady()`；使用 **绝对路径** 则稳定运行（最小应用对照：相对路径 0/3 成功、绝对路径 3/3 成功）。`pnpm hub:probe` 内部解析到的 electron 可执行文件为绝对路径，可直接使用；手工执行时须写绝对路径。
2. **网络观测不用 CDP debugger**：`webContents.debugger.attach('1.3')` + `Network.enable` 在本环境挂起（曾导致探针停滞在加载前）；改为 `session.webRequest.onBeforeRequest` / `onErrorOccurred` 采集全部页面请求与失败，并结合 `console-message`、`did-fail-load`、`did-navigate`、`render-process-gone`。
3. **保持只读探针**：不调用 `requestDevice`，不点击页面按钮，不执行 `executeJavaScript` 以外的页面交互；`getDevices()` 仅读取已授权设备元数据；设备实际 `opened` 由官方页面自身触发。
4. **探针比较的 UA**：默认 Electron UA 与从当前 Chrome 版本派生的 Windows 桌面 Chrome UA（去掉 Electron token）。两种 UA 均加载成功、返回一致设备列表，因此未发现 UA 门控/客户端强制跳转。

## 5. 注册表结论（`electron/main/hub/registry.ts`）

| 项 | 值 |
| --- | --- |
| Hub | ATK HUB · `https://hub.atk.pro/` · 观测版本 `3.2.37` |
| `embed.state` | **verified** |
| `embed.partition` | `hub-atk`（非 `persist:`，内存隔离） |
| WebHID 允许来源 / VID | `https://hub.atk.pro` / `[0x373B]` |
| 型号支持等级 | `atk.aero-rs7-rgb` = `webhid-filter-present`（静态过滤器 + 运行时枚举 + 页面卡片）；`atk.mouse-liekong-z1` = `unconfirmed`；`atk.horizon` = `unconfirmed` |

## 6. 未确认事项（移交给 P2/P3 或后续验收）

1. **烈空 Z1 的 8K 接收器（0x101B）型号支持**：官方前端存在 8K Dongle 接收器登记且运行时 `getDevices()` 返回 `ATK Mouse 8K Dongle`，但页面卡片未出现该型号、未验证无线鼠标在线/控制链路；**不得宣称烈空 Z1 已支持**，继续保持 `unconfirmed`。
2. **ATK Horizon 的类别/协议/能力**：页面出现卡片、WebHID 返回设备且被打开；官方前端 `useDevice-Bb8fueP-.js` 将其归为 `HEADSET / sound-mai-headset`（`wired1K`，`model:"ttgk"`），不属于已验证的键鼠控制能力；支持等级仍 `unconfirmed`，不得据此推断协议能力。
3. **本地服务依赖（`ws://127.0.0.1:15073`、`atk-hub-service.exe`、`BykbLightingService.exe`）**：页面加载与设备枚举不依赖；但点击设备卡片进入控制后是否必需、是否影响灯光/音频/参数等功能**未验证**。本机实测 15073 未监听、无 `BykbLightingService.exe`、2 个 `atk-hub-service.exe` 在运行。
4. **真实控制交互与报文级写入**：未点击任何设备卡片/按钮；官方页面加载后将 3 个设备置为 `opened=true`，是否发送 Feature/Output Report 未抓包核实；本产品代码自身零 HID 写入、`writeAllowed=false` 未改。若后续要求严格证明“官方页面打开设备时零 HID 写入”，需在具备管理员抓包条件时另行取证（不在 P1 范围）。
5. **权限粒度风险（供 S7-E 复核）**：当前按“来源 + VID”放行后，官方页面无需用户手势即可通过 `getDevices()` 看到并 `open` 全部白名单 VID 设备；是否在 P2/P3 收紧为“用户手势 + 逐设备/逐 usage 过滤器”授权，需结合官方页面实际设备发现流程决定。
6. **环境性限制**：本机 Electron 必须以绝对路径启动（见 §4）；测试脚本需沿用此约束。

## 7. 门禁与复现

- `pnpm typecheck`：通过
- `pnpm lint`：通过
- `pnpm test`：**51/51** 通过
- `pnpm build`：通过
- `pnpm hub:probe`：通过（退出码 0）

复现：

```bash
cd unified-device-control
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm hub:probe
# 产物：../tools/hub-probe/hub-probe-<timestamp>.json + -default.png / -web.png
```

> 手工直接启动 electron.exe 时请使用绝对路径（见 §4）；不要用相对路径 `./node_modules/electron/dist/electron.exe`。
