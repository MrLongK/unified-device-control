# ATK 风格壳层与原厂 Hub 主工作区（UI 重构）

> **已纠偏（2026-12-19 晚）**：本方案（将官方 Hub Web 页面嵌入 KM Hub 主工作区）已撤销，仅作历史记录保留。当前实现见 [ATK-UI-OWN-MAIN.md](ATK-UI-OWN-MAIN.md)。

> 验证日期：2026-12-19（Asia/Shanghai）
> 基线提交：`12eb703`（首页键鼠设备卡片迭代）
> 目标：按 ATK HUB 的视觉语言重构 KM Hub 壳层与主工作区；原厂 Hub 成为主工作区核心并使用真实官方页面。

## 1. 结论

KM Hub 已从“传统左侧导航 + 右侧仪表盘”重构为 **ATK 风格深色壳层 + 官方 Hub 主工作区**：

- 顶部 52px 深色工具栏（品牌标记、当前键鼠设备、居中 Hub 状态胶囊、重载/外部浏览器/主题/设置、窗口控制）。
- 侧栏**默认收缩**为 58px 图标轨（只显示必要图标：展开/收起、原厂 Hub、设备库、键鼠设备、设置、只读边界提示）；点击展开按钮后显示 216px 完整导航（工作区、键鼠设备、S6 冻结演示、系统）。
- 主工作区由 **正式官方 Hub 页面（hub.atk.pro）** 在隔离 WebContentsView 中直接占据；不是手工仿制页面。
- 原首页统计卡片、设备大卡片、重复设备信息与设备详情页已从主路由/主工作区移除；默认路由改为 `hub`。
- 默认主题改为深色 ATK 风格（橙色强调 #ff5a1f、深灰层次），保留浅色主题切换；S6 冻结演示页保留在展开导航中。

## 2. 视觉与环境检查记录

- 使用系统 PowerShell 桌面截屏与鼠标点击脚本实际查看了重构前后的 KM Hub 窗口，并实测了侧栏展开/收起与设备切换。
- Windows-MCP bridge 在本会话未注册（`uv`/`windows-mcp` 未安装、注册工具 0 个），因此桌面控制采用 PowerShell + Win32 截屏/点击替代。
- ATK HUB 桌面客户端（进程 `ATK HUB`，窗口标题 `ATK HUB`）当前处于管理员会话且最小化，普通权限无法恢复/前台显示（`ShowWindow` 后仍 iconic）；因此视觉参考使用官方 Web Hub 实页（`tools/hub-probe/...-web.png`）与用户此前提供的截图；最终实际交付直接运行官方 Web Hub，而非仿制。
- 官方 Web Hub 本身当前是浅色页面；KM Hub 不修改/注入远程页面样式，深色 ATK 风格应用于 KM Hub 外壳与控件。真实官方页面的浅色是“优先使用真实原厂页面”的直接结果。

## 3. 布局与层级对照

| 区域 | 重构后 |
| --- | --- |
| 顶部工具栏 | 52px；左：橙色闪电 + `KM HUB` 标识、当前设备名称与连接状态；中：居中黑色胶囊（Hub 阶段 + 来源域名，加载旋转/就绪绿点/错误红色）；右：重新载入 Hub、系统浏览器打开、主题切换、设置、分隔线、最小化/最大化/关闭 |
| 侧栏（默认收起） | 58px；展开按钮 + 原厂 Hub（当前项橙色）/设备库图标，键鼠设备图标（带状态点，点击切换当前设备并回到 Hub），设置；底部只读盾牌 |
| 侧栏（展开） | 216px；分组显示工作区、键鼠设备（名称/品牌/状态）、S6 冻结演示、系统；原厂 Hub 带核验状态点；底部“HID 只读发现 · 参数调整交还原厂 Hub · v0.1.0” |
| 主工作区 | 占满剩余空间；原厂 Hub 内嵌视图全区域显示（官方页面真实加载）；仅 idle/fallback/错误时渲染 KM Hub 的深色占位/回退卡片 |
| 已移除 | 首页统计卡片、设备大卡片、设备详情页、重复的 Hub 注册/证据长面板；原 `dashboard.tsx` / `device-detail.tsx` / `device-card.tsx` 删除 |

## 4. 主进程 Hub 内嵌架构

```text
Renderer: HubPage 锚点（顶栏下、侧栏右）
   │ ResizeObserver 量测 getBoundingClientRect
   ▼ IPC hub:viewport { hubId, bounds|null }（Zod hubViewportInputSchema）
HubController.setViewport → clamp 到 BrowserWindow content size → WebContentsView.setBounds/setVisible
   ▲
HubController.open(hub)
   ├─ embed.state === verified + 来源/VID 白名单校验
   ├─ createHubSession(hub)（独立内存 Session，既有权限处理）
   ├─ new WebContentsView({ session, contextIsolation:true, nodeIntegration:false, sandbox:true, webSecurity:true, webviewTag:false, devTools:false })
   ├─ hostWindow.contentView.addChildView(view)
   ├─ attachHubGuards（导航/重定向/弹窗/webview 守卫）
   └─ loadURL(hub.url)；dom-ready / did-finish-load（URL 再校验后去重 emit ready）
```

- 主窗口通过 `hub.attachHostWindow(window)` 绑定；无宿主/未验证/失败/进程异常均回退系统浏览器并广播 `fallback`。
- 用户关闭/视图销毁后从 `views` 移除；后续 `render-process-gone` / `did-fail-load` 不再触发回退（修复 smoke 中关闭后误弹浏览器的问题）。
- 依旧保留：独立内存分区 `hub-atk`（非 persist）、精确 origin `https://hub.atk.pro` + VID `0x373b` 白名单、无 preload/Node/私有 IPC、外链守卫、系统浏览器回退。
- S4/S5 HID 只读发现与身份逻辑未修改；未开启原生写入，`writeAllowed=false` 不变；S6 协议实现未动。

## 5. 状态同步稳定性

真实界面运行中发现并修复两类问题：

1. 主窗口隐藏时内嵌视图可正常加载，但可见窗口中创建后立即 `setVisible(false)` 可能挂起加载；改为渲染端在挂载后即下发工作区 bounds，主进程在视图创建后按 bounds 显示（loading/ready 阶段显示真实官方页面，仅 fallback/错误/idle 显示占位层）。
2. `did-finish-load` 在可见页面下可能迟迟不触发；主进程增加 `dom-ready` 就绪通道（URL 白名单校验、`readyEmitted` 去重），HubStore 订阅移到 `useLayoutEffect`，open 返回 loading 时短暂轮询主进程状态并以时间戳防止旧状态覆盖新状态。

## 6. 实测交互与截图（本地，`tools/` 不进公开仓库）

| 场景 | 结果 | 截图/证据 |
| --- | --- | --- |
| 默认启动 | 默认路由 `hub`，自动在独立 Session 加载 hub.atk.pro；侧栏默认收缩 58px；顶部状态“ATK HUB · 已加载”；官方页面三张设备卡（Horizon、RS7、Mouse 8K Dongle 休眠） | `tools/ui-recon/kmhub-atk-final.png` |
| 展开侧栏 | 点击按钮后 216px 完整导航显示；官方 Hub 视图同步缩窄重排（鼠标点击实测） | `tools/ui-recon/kmhub-atk-expanded.png` |
| 设备切换 | 展开侧栏点击 ATK Mouse 8K Dongle → 顶部当前设备变为鼠标并标“已连接”，选中行高亮；再点 ATK RS7 恢复 | `tools/ui-recon/kmhub-atk-mouse.png` |
| 收起侧栏 | 回到 58px 图标轨；官方视图恢复全宽 | `tools/ui-recon/kmhub-atk-final.png` |
| 官方 Hub 入口 smoke | `pnpm hub:open-smoke` 经 preload→IPC 打开/关闭内嵌视图，`ok=true`、transitions `loading→ready→idle` | 命令输出 |

桌面截屏/点击脚本：`tools/win_capture.ps1`、`tools/click_xy.ps1`（本地）。Windows-MCP 未桥接、ATK HUB 客户端无法恢复窗口的限制见 `2`。

## 7. 修改文件

**主进程/共享**
- `electron/shared/contracts.ts`：`hubViewportBoundsSchema` / `hubViewportInputSchema` / `HubViewportBounds`；`hub:viewport` 信道。
- `electron/main/hub/controller.ts`：从独立 BaseWindow 改为挂接主窗口 contentView；`attachHostWindow`、`setViewport`、自适应 bounds、dom-ready 就绪、关闭后忽略异常事件。
- `electron/main/ipc.ts`、`electron/preload/index.ts`：`hub:viewport` IPC / `setHubViewport`。
- `electron/main/index.ts`：主窗口创建后 `attachHostWindow`；smoke/capture 子模式绑定宿主；`smoke=1` 查询参数抑制自动打开；默认背景色 #090b0d；capture 页面改为 hub/library/settings。
- `tests/hub-controller.test.ts`：新增“主窗口未挂载时已验证 Hub 回退系统浏览器”用例（共 4 项）。

**Renderer**
- `src/renderer/src/App.tsx`：默认路由 `hub`；侧栏展开状态；移除 dashboard/device 详情页面；请求 HubPage。
- `src/renderer/src/app/routes.ts`：路由精简为 hub/library/mouse/keyboard/profiles/settings，启用/旧组分类更新。
- `src/renderer/src/app/titlebar.tsx`：ATK 风格顶栏（品牌/设备/状态胶囊/工具图标/窗口控制）。
- `src/renderer/src/app/sidebar.tsx`：默认收缩 58px / 展开 216px；完整导航、设备切换、S6 冻结组。
- `src/renderer/src/pages/hub.tsx`：主工作区 Hub 页面（官方视图锚点、ResizeObserver、自动打开、状态/错误/回退卡片）。
- `src/renderer/src/state/hub-store.tsx`：activeDeviceKey/设备切换、layout effect 订阅、open 后状态轮询与时间戳保护。
- `src/renderer/src/pages/dashboard.tsx`、`device-detail.tsx`、`components/app/device-card.tsx`：删除（旧主工作区/大卡片）。
- `src/renderer/src/design-system/theme.tsx`、`src/renderer/src/styles/main.css`：默认深色、`kmhub-theme` 存储键、ATK 橙色/深灰 token。
- `src/renderer/src/main.tsx`：`smoke=1` 时禁用自动打开 Hub。

**文档**
- `docs/ATK-UI-REFACTOR.md`（本文件）、README / STATUS / ROUTE-A 同步更新。

## 8. 门禁结果（真实）

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | **80/80** 通过（14 个测试文件） |
| `pnpm build` | 通过 |
| `pnpm smoke` | `SMOKE_OK`，`crashed=false`（`?smoke=1` 不自动打开 Hub） |
| `pnpm hub:open-smoke` | `ok=true`；`loading→ready→idle`；`closedPhase=idle` |
| `pnpm hid:discover` | `readOnly=true`，6 设备 / 23 接口 |
| `pnpm identity:map` | 6 项，3 identified，全部 `writeAllowed=false` / `readOnly=true` |

## 9. 限制与未确认

1. 官方 Web Hub 页面本身为浅色；KM Hub 未注入/改写远程页面 CSS。ATK 深色风格体现在壳层、顶栏、侧栏、状态/错误/回退界面。
2. ATK HUB 桌面客户端窗口当前被管理员会话/最小化占用，普通权限无法恢复；无法做桌面客户端逐屏对照。官方 Web Hub 真页已实际嵌入并交互验证。
3. 设备切换是 KM Hub 当前设备上下文与侧栏选中状态的切换（同一 ATK Hub 下不改变官方页面内部选中项）；未猜测官方页面内部路由/设备深链，未向远程页面注入脚本。
4. 自动进入 Hub 会加载官方页面；官方页面仍可能自动 open 白名单内设备（与 S7-B 记录一致），KM Hub 自身不做 HID 写入。
5. S6 冻结演示页仍在展开侧栏中可访问，内容为旧 Mock 演示；未修改 S6 协议实现。
6. 未修改 `writeAllowed=false` 与 HID 只读发现实现；S4/S5 回归通过。
