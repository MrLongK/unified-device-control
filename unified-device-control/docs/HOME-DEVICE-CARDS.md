# 首页键鼠设备卡片迭代（官方资源 + HID 状态）

> 验证日期：2026-12-19（Asia/Shanghai）
> 基线提交：`92f5664`（S7-E / P4 完成）
> 目标：参考 ATK HUB 设备卡片，首页仅展示鼠标/键盘；品牌 Logo、产品图、设备名称取官方 Hub 资源；连接状态取 KM Hub 自己的 HID 发现；建立统一展示数据结构与 `HubAssetService`。

## 1. 结论

本迭代完成并通过门禁：首页键鼠区域只展示 **鼠标与键盘**（当前真实环境为 2 张卡片：`ATK RS7`、`ATK Mouse 8K Dongle`），每张卡片包含左上角独立品牌 Logo 区域、官方产品图、官方展示名称、来自 KM Hub HID 的连接状态，以及底部「打开原厂 Hub」入口；点击卡片进入新增的**设备详情**页。

- 官方资源：ATK GEAR 品牌 Logo、RS7 键盘图、Z1 鼠标图、产品展示名均取自官方 Hub `3.2.37` 的 chunk / 资源映射或官方数据，未猜测 URL。
- 安全边界：Renderer 不直接访问网络/Node/HID；主进程 `HubAssetService` 仅允许审核过的官方 origin；原厂 Hub 仍使用独立内存 Session 与隔离视图。
- 只读：#writeAllowed=false# 未改；未修改 S6 HID 协议实现；未开启原生写入。

## 2. 官方资源证据

| 资源 | 官方来源证据 | 验证 |
| --- | --- | --- |
| ATK GEAR 品牌 Logo | 官方 `index-CeuIjAiS.js` 资源映射 `../assets/icons/v3/common/logo.svg` 为内联 `data:image/svg+xml`（115×32，橙色标记 + 黑色 ATK GEAR 字标） | 解码并本地渲染复核为 ATK GEAR（非 VGN HUB）；本次改为内联官方 Logo，弃用 `logo-long-DhuMOFhK.svg`（该资源实际为母品牌 VGN HUB） |
| ATK RS7 产品图 | 官方 `index-CeuIjAiS.js` 资源映射 `../assets/device/keyboard/rs7/rs7-rainbow.webp` → `https://bpcdn.atkgear.com/hub-v3/production/3.2.37/static/rs7-rainbow-D6D8vh2r.webp` | curl 实测 HTTP 200，`image/webp`，317,886 bytes，1052×440 |
| ATK Mouse 8K Dongle 产品图 | 官方 `index-CeuIjAiS.js` 资源映射 `../assets/device/mouse/z1/black.webp` → `https://bpcdn.atkgear.com/hub-v3/production/3.2.37/static/black-Bgku7NgY.webp` | curl 实测 HTTP 200，`image/webp`，146,438 bytes，628×1102 |
| ATK RS7 展示名 | 官方 `useDevice-Bb8fueP-.js` 设备定义 `name/title: "ATK RS7"` | 与官方页面卡片文本一致 |
| ATK Mouse 8K Dongle 展示名 | 官方 `filter-WLBxHWcC.js`：`vendorId 0x373b / productId 0x101b` 的 `custom.name: "ATK Mouse 8K Dongle"` | 与用户参考截图的卡片名一致 |

资源版本固定为官方 `3.2.37`；升级 Hub 版本时需重新核对资源映射与 digest/内容，不直接沿用旧静态文件名。

## 3. 数据流与安全边界

```text
官方 Hub 3.2.37 资源（审核清单 asset-manifest.ts）
        │ 仅主进程 HTTPS 抓取/内联解析（白名单 + 类型/大小/超时 + 缓存）
        ▼
HubAssetService ──(data URL / failed / missing)──┐
                                                   ▼
KM Hub HID 身份/发现 + DevicePresenceStore ──▶ HubShowcaseService ──▶ IPC hub:showcase（Zod strict）
                                                                    │
                                                                    ▼
                                                   preload getHubShowcase → HubStore
                                                                    │
                                              首页 DeviceCard / 侧栏 / 设备详情页
```

- 统一展示结构：`DeviceShowcaseItem`（`electron/shared/contracts.ts`）包含 `key/hubId/hubName/hubEmbedState/brand/brandLogo/modelId/displayName/kind/productImage/connection/deviceKey/lastSeenAt`；`hubAssetSchema` 表示 `loaded/failed/missing` 与 data URL。
- `HubAssetService`：仅允许 `https://bpcdn.atkgear.com`；内容类型仅 `image/webp` / `image/png` / `image/jpeg` / `image/svg+xml`；超时 8s、单资源上限 4MB；成功缓存 30min、失败短缓存 30s 后重试；异常转为 `failed`/`missing`，不抛出到设备发现链路。品牌 Logo 使用官方内联字节，无需网络。
- `HubShowcaseService`：调用 `IdentityService.map()`（内部 `HidWatcher.scanNow()`）获取当前 HID 身份；用 `DevicePresenceStore`（userData 小 JSON）记录键鼠型号最近发现时间；键鼠目录来自 Hub 注册表型号（`MODEL_RULES.kind` 仅 mouse/keyboard）与官方资源清单。
- Renderer 只消费 data URL / 占位标记；React 组件没有品牌、型号或图片 URL 硬编码；远程 Hub 页面不暴露 Node、任意 IPC 或预加载；不使用远程页面 DOM 作为数据源。

## 4. 连接状态规则与验收对照

| 状态 | 判定（全部来自 KM Hub 自己的 HID 发现/历史） |
| --- | --- |
| 已连接 `connected` | 当前 HID 身份解析结果包含该型号 |
| 休眠 `sleeping` | 当前缺席，但本机 HID 历史发现过，且型号连接方式为无线（2.4G/蓝牙） |
| 未连接 `disconnected` | 当前缺席且从未发现，或型号为有线连接 |

> 明确不使用原厂 Hub 页面卡片/图片推断连接；当前环境 `ATK Mouse 8K Dongle` 被 KM HID 枚举到，因此显示已连接；它不等同于鼠标本体协议级在线/休眠结论（S6 冻结未改）。

| 验收项 | 实现与证据 |
| --- | --- |
| 1. 首页只显示鼠标和键盘 | 首页设备卡由 `deriveShowcaseEntries` 按 `MODEL_RULES.kind` 仅取鼠标/键盘；ATK Horizon（other/耳机）不进入；首页 Hub 型号列表、未确认卡片与侧栏键鼠设备同步按鼠标/键盘过滤 |
| 2. 左上角独立品牌 Logo 区域 | `DeviceCard` 的 `DeviceBrandLogo` 位于卡片左上角；使用官方内联 ATK GEAR Logo，加载失败回落品牌文字 |
| 3. 名称/产品图来自原厂 Hub 资源 | 官方资源映射与产品数据见 `2`；`HubAssetService` 下发，无 Mock/UI 硬编码 |
| 4. 连接状态来自 KM Hub HID 服务 | `connected/sleeping/disconnected` 派生自 `IdentityService.map()` + `HidWatcher` 快照 + `DevicePresenceStore`；单元测试覆盖三种状态 |
| 5. 图片加载失败仍能展示卡片 | `HubAssetService` 对 404、错误类型、网络异常返回 `failed`/`missing`；`DeviceProductVisual` 在非 `loaded` 时渲染产品图占位；卡片其余信息与 Hub 按钮仍可用；单测覆盖失败路径 |
| 6. 点击卡片进入设备详情 | 卡片 `onClick`/键盘 Enter/Space → App `openDevice` → 隐藏路由 `device` → `DeviceDetailPage`（展示名称、状态、设备键、官方资源状态、Hub 入口） |
| 7. 点击原厂 Hub 入口可打开对应 Hub | 卡片底部按钮停止冒泡后调用 `HubStore.openHub`（内嵌 verified）或 `openHubExternal`（fallback-only）；保留既有 `hub:open-smoke` 能力 |
| 8. 现有检查通过 | typecheck、lint、test 79/79、build、smoke 均通过；见 `6` |

## 5. 修改文件

**主进程/共享**
- `electron/main/hub/asset-manifest.ts`（新）：官方 ATK GEAR 内联 Logo、RS7/Z1 官方图、官方名称与证据；审核 origin 白名单。
- `electron/main/hub/asset-service.ts`（新）：HubAssetService（白名单、超时/大小/类型校验、缓存、data URL、失败回退）。
- `electron/main/hub/presence-store.ts`（新）：键鼠 HID 发现历史持久化（用于休眠/未连接推断）。
- `electron/main/hub/showcase.ts`（新）：纯派生 `deriveShowcaseEntries` + `HubShowcaseService`。
- `electron/shared/contracts.ts`、`electron/main/ipc.ts`、`electron/preload/index.ts`、`electron/main/index.ts`：`hub:showcase` 契约/预加载/运行时装配与捕获页注册。

**Renderer**
- `src/renderer/src/components/app/device-card.tsx`（新）：品牌 Logo 区、产品图、失败占位、名称、状态、原厂 Hub 入口、卡片点击。
- `src/renderer/src/pages/device-detail.tsx`（新）：设备详情页与官方资源/判定说明。
- `src/renderer/src/pages/dashboard.tsx`：重写设备展示区为仅鼠标/键盘双列卡片；首页型号/未确认/侧栏过滤。
- `src/renderer/src/app/sidebar.tsx`、`src/renderer/src/app/routes.ts`、`src/renderer/src/App.tsx`：键鼠设备列表、隐藏详情路由与导航。
- `src/renderer/src/state/hub-store.tsx`、`src/renderer/src/lib/hub-view.ts`：`showcase` 状态、刷新、连接状态映射。

**Tests**
- `tests/hub-assets.test.ts`（6）：官方清单/内联 Logo/外链 Logo/产品图抓取缓存、缺失、越权来源、失败与 TTL 重试。
- `tests/device-presence.test.ts`（2）：发现历史持久化与损坏文件清理。
- `tests/device-showcase.test.ts`（4）：仅鼠标/键盘、三种状态规则、歧义处理、Service 输出契约与资源失败不阻断。

## 6. 验证结果

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | **79/79** 通过（14 个测试文件；P4 为 67/67，本次 +12） |
| `pnpm build` | 通过（主进程/预加载/Renderer 构建成功） |
| `pnpm smoke` | `SMOKE_OK`，`crashed=false` |
| 截图 | 本地 `tools/s8-home-cards-shots/1440x900-{light,dark}-{dashboard,device}.png`（4 张，首页与详情页）；另 `hub`/`library` 截图在本地验证未受影响 |

截图复核：首页 1440×900 浅/深均为双列键鼠卡片（两列响应式网格 `md:grid-cols-2`），卡片左上角 ATK GEAR 官方 Logo、官方产品图与名称、绿色已连接状态、底部「打开原厂 Hub」；设备详情页展示官方资源状态与 HID 判定说明。

## 7. 限制与未确认

1. 当前仅登记 ATK 两个键鼠型号的官方资源映射；新增品牌/型号需重新从官方 Web Hub 取证并登记资源清单，不猜测地址。
2. `sleeping` 是基于“无线连接 + 本机曾发现 + 当前缺席”的推断；若无线设备被拔掉/接收器断电，也可能显示为休眠，不等同协议级睡眠检测。S6 HID 协议保持冻结，不使用报文级查询。
3. `ATK Mouse 8K Dongle` 使用官方接收器产品名与官方 `mouse/z1/black.webp` 产品图；官方 Web Hub 页面当前不一定渲染接收器卡片；名称/图片来源已在 `asset-manifest.ts` 中逐条记录，不从页面 DOM 抓取。
4. 资源失败分支由 `HubAssetService` 单测与 `DeviceProductVisual` 占位分支覆盖；未做断网条件下的整页截图回归。
5. #writeAllowed=false# 与 S6 冻结资产保持不变；原厂页面参数写入仍由官方 Hub 页面负责。
