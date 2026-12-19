# UI 纠偏：KM Hub 自绘主界面与独立原厂 Hub 窗口

> 验证日期：2026-12-19（Asia/Shanghai）
> 纠偏对象：提交 `43bad78` 中“将官方 Web Hub 嵌入 KM Hub 主工作区”的错误方向
> 目标：KM Hub 拥有自己的完整 React 主界面；原厂 Hub 作为独立入口，不覆盖或取代主界面。

## 1. 结论

- 已停止把官方 Web Hub 网页作为 KM Hub 主界面；主窗口不再挂载官方 Hub 的 `WebContentsView`。
- 主界面恢复为 KM Hub 自己绘制的 React 组件：顶部栏、默认收缩侧栏、设备主页、设备详情页、原厂 Hub 入口页、S6 冻结演示页与设置页。
- 原厂 Hub 仍可使用，但改为在独立 `BaseWindow`（1360×900）+ 隔离 `WebContentsView` 中打开；窗口标题为 `ATK HUB — ATK 官方 Hub`，与 KM Hub 主窗口互不覆盖。
- 设备名称、产品图、品牌 Logo 仍来自官方资源适配层（`HubAssetService` / `hub:showcase`）；连接状态来自 KM Hub 自己的 HID 只读发现；不使用静态 Mock 冒充真实设备信息。
- S4/S5 未受影响；`writeAllowed=false` 未改；S6 协议实现未动；Hub 独立内存 Session、来源/VID 白名单、无 preload/Node/私有 IPC、系统浏览器回退均保留。

## 2. 修改前后对照

| 项 | 修改前（错误方案） | 修改后（本次纠偏） |
| --- | --- | --- |
| 主界面 | 壳层中部被官方 Web Hub 网页占据（主窗口 `WebContentsView`） | 完全由 KM Hub React 组件绘制：设备主页 / 详情 / Hub 入口页 |
| 默认路由 | `hub`（自动嵌入官方页面） | `devices`（自绘设备展示页） |
| 原厂 Hub | 主窗口内嵌视图 | 独立 `BaseWindow` 窗口；可关闭、重载、回退系统浏览器 |
| 顶部状态 | 反映内嵌视图 loading/ready | 反映独立 Hub 窗口 idle/loading/ready/fallback |
| 设备卡片 | 首版 ATK 自绘卡片在上一轮被删除 | 恢复并重新设计为深色 ATK 风格设备卡片 + 设备详情页 |
| 主进程 IPC | 新增 `hub:viewport` / `attachHostWindow` | 移除上述嵌入专用 API；恢复独立窗口 `HubController` |
| 测试 | 80/80（含嵌入专用 controller 用例） | 79/79（14 文件；嵌入专用用例移除） |

截图（本地，`tools/` 不进公开仓库）：
- 修改前（错误嵌入方案）：`tools/ui-recon/kmhub-atk-final.png`
- 修改后设备主页：`tools/ui-recon/kmhub-own-main.png`
- 修改后展开侧栏：`tools/ui-recon/kmhub-own-expanded.png`
- 修改后设备详情：`tools/ui-recon/kmhub-own-detail.png`
- 修改后原厂 Hub 入口页：`tools/ui-recon/kmhub-own-hub.png`
- 独立原厂 Hub 窗口（已加载官方页面）：`tools/ui-recon/kmhub-own-hub-window.png`
- 独立 Hub 已加载时主窗口状态：`tools/ui-recon/kmhub-own-hub-open.png`

## 3. 当前架构

```text
KM Hub 主窗口（BrowserWindow）
└─ Renderer：KM Hub 自己的 React UI
   ├─ TitleBar（深色 ATK 风格顶栏：品牌/当前设备/Hub 状态胶囊/工具图标/窗口控制）
   ├─ Sidebar（默认 58px 收缩，展开 216px；工作区/键鼠设备/S6 冻结演示/系统）
   └─ 页面：DevicesPage（默认）、DeviceDetailPage、HubPage（自绘入口页）、LibraryPage、S6 冻结页、SettingsPage

原厂 Hub（独立入口）
└─ BaseWindow（1360×900，独立窗口，标题 ATK HUB — ATK 官方 Hub）
   └─ WebContentsView（隔离内存 Session hub-atk，官方 https://hub.atk.pro/）
      └─ 仅官方页面自身逻辑；KM Hub 不注入脚本、不写 HID
```

### 3.1 设备主页（KM Hub 自绘）
- `src/renderer/src/pages/devices.tsx`：默认设备页，只展示鼠标/键盘。
- `src/renderer/src/components/app/device-card.tsx`：深色 ATK 风格卡片（圆角 22px、白色官方 Logo 浮层、浅色产品展示区、名称/状态/Hub 按钮）。产品图与 Logo 来自 `DeviceShowcaseItem` 的 `productImage` / `brandLogo`（官方资源适配层）。
- `src/renderer/src/pages/device-detail.tsx`：卡片点击进入详情页，展示统一展示结构与 HID 状态字段，仍可打开原厂 Hub。
- 连接状态来自真实 HID 发现与 `DevicePresenceStore`；没有静态 Mock 设备列表。
- 全页使用深色主题 token（`styles/main.css` 中的 ATK 橙色 #ff5a1f 与灰色层次、默认深色 `kmhub-theme`）。

### 3.2 原厂 Hub 独立入口
- `src/renderer/src/pages/hub.tsx` 是 KM Hub 自己绘制的入口/状态页，不是嵌入网页；提供：
  - “打开原厂 Hub 窗口”（已核验时打开独立 BaseWindow）
  - “系统浏览器打开”（回退路径）
  - “重新载入窗口”“关闭原厂 Hub”（显示当前是否已打开）
  - 运行状态、官方地址/版本/隔离分区、已登记支持范围、只读边界说明
- `electron/main/hub/controller.ts` 恢复独立 `BaseWindow` + `WebContentsView`；窗口复用、加载状态广播、关闭后 idle、失败回退系统浏览器。
- 主窗口默认不自动打开原厂 Hub；顶栏状态显示“ATK HUB · 未打开”，用户点击后加载。

### 3.3 顶部栏与侧栏
- 顶栏“打开或重新载入原厂 Hub”按钮：先关闭已有 Hub 窗口再重新打开（或直接打开）；顶栏状态胶囊随 Hub 状态更新。
- 侧栏设备点击：设为当前设备并回到 `devices`；设备卡片点击：设为当前设备并进入 `device` 详情。
- 侧栏展开/收起在自绘 UI 中均会重排设备卡片（实测见截图）。

## 4. 实际运行与交互验证

通过 PowerShell 桌面截屏与鼠标点击实际验证：
1. 应用启动后默认进入设备主页（`devices`），显示 ATK RS7 与 ATK Mouse 8K Dongle 两张真实资源卡片，状态均为 HID 只读发现“已连接”；顶部 Hub 状态“未打开”。
2. 展开侧栏 → 完整导航（工作区/键鼠设备/S6 冻结演示/系统）正常显示；收起恢复 58px 图标轨。
3. 点击设备卡片 → 进入 KM Hub 自己的设备详情页，产品图、Logo、HID 状态、型号信息、官方资源判定均正常。
4. 从侧栏进入“原厂 Hub” → 显示自绘入口页；点击“打开原厂 Hub 窗口”后出现独立窗口 `ATK HUB — ATK 官方 Hub`，官方 Web Hub 页面在独立窗口中加载完成（首次加载约需数秒到十几秒）。
5. Hub 打开后主窗口顶栏变为“ATK HUB · 已加载 hub.atk.pro”，入口页显示“已加载”，并出现“重新载入窗口 / 关闭原厂 Hub”按钮。
6. 点击“关闭原厂 Hub”后主窗口状态回到“ATK HUB · 未打开”，主界面仍正常显示。
7. 自动化入口回归 `pnpm hub:open-smoke` 通过：`ok=true`、`transitions=[loading, ready, idle]`、`closedPhase=idle`。

说明：本会话的 Windows-MCP 桌面桥仍未注册，桌面操作使用 PowerShell 截屏/点击脚本完成；交互与截图均来自实际运行的 Electron 应用。

## 5. 测试与门禁

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | **79/79** 通过（14 个测试文件） |
| `pnpm build` | 通过 |
| `pnpm smoke` | `SMOKE_OK`，`crashed=false` |
| `pnpm hub:open-smoke` | `ok=true`；独立窗口加载 `loading→ready→idle`；`embedState=verified`（仅用于隔离窗口验证） |
| `pnpm hid:discover` | 只读，6 设备 / 23 接口（S4 回归） |
| `pnpm identity:map` | 6 项，3 identified + 3 unknown，全部 `writeAllowed=false`（S5 回归） |

注：本轮移除了上一轮为“主窗口内嵌 Hub”新增的 controller 用例，因此测试总数从 80 回到 79。

## 6. 本次纠偏修改的文件

- 主进程/共享（从 `12eb703` 恢复独立窗口架构）：
  `electron/main/hub/controller.ts`、`electron/main/index.ts`、`electron/main/ipc.ts`、`electron/preload/index.ts`、`electron/shared/contracts.ts`、`tests/hub-controller.test.ts`
- Renderer：
  - 新增 `src/renderer/src/pages/devices.tsx`、`src/renderer/src/components/app/device-card.tsx`
  - 恢复并适配 `src/renderer/src/pages/device-detail.tsx`
  - 重写 `src/renderer/src/pages/hub.tsx`（自绘 Hub 入口/状态页）
  - 更新 `src/renderer/src/app/routes.ts`（新增 `devices` 默认路由；`device` 为隐藏详情路由）、`src/renderer/src/App.tsx`、`src/renderer/src/app/sidebar.tsx`、`src/renderer/src/app/titlebar.tsx`
  - 恢复 `src/renderer/src/main.tsx`（移除上一轮 `smoke` 查询参数逻辑）
- 文档：
  - 新增本文件 `docs/ATK-UI-OWN-MAIN.md`
  - `docs/ATK-UI-REFACTOR.md` 顶部标注为已纠偏/历史方案
  - README / `docs/STATUS.md` / `docs/ROUTE-A.md` 更新当前架构与纠偏记录

## 7. 限制与后续

1. 外部 ATK HUB 桌面客户端自动拉起未实现：当前仅提供经过验证的官方 Web Hub 独立窗口与系统浏览器回退；桌面客户端的启动契约（AppID/命令行/权限）未确认，不贸然以未验证方式启动或强行嵌入。
2. 官方 Hub 独立窗口仍由官方页面负责设备参数；KM Hub 保持 HID 只读，`writeAllowed=false` 未改。
3. 独立 Hub 窗口首次加载较慢（页面资源与网络决定），窗口打开后短暂可能出现白色加载画面；已通过 `hub:open-smoke` 与 UI 实测确认加载完成后状态与页面正常。
4. 旧嵌入方案文档保留为历史；当前实现以本文件为准。
