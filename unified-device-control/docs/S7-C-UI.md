# S7-C 界面接入验收（P2）

> 验证日期：2026-12-19（Asia/Shanghai）
> 阶段：路线 A · S7-C 界面调整（P2）
> 基线提交：`afd4689`（S7-B / P1 完成）；本阶段变更已随文档更新提交
> 目标：首页 / 设备库 / 官方 Hub 页改为真实注册表与入口；保留设计系统质感；不再以自研参数控制为主视觉。

## 1. 结论

P2 完成：三个主页面已切换到 **真实 HID 只读发现 + S5 型号身份 + S7-B 官方 Hub 注册表 + 隔离控制器状态广播**；S6 冻结参数页保留但归入「S6 冻结演示」分组，不再作为主视觉。

无新增 HID 写入路径：`writeAllowed=false` 与 `identity/evidence.ts` 未改；`HubController` 仅提供打开/关闭隔离窗口与状态，不代管参数写入。

## 2. 页面与壳层改造

| 页面/区域 | 数据源 | 改动 |
| --- | --- | --- |
| 设备首页 `pages/dashboard.tsx` | `HubStore`：`hub:entries` + `hub:state` + `identity:map` + `hid:discovery` | 真实 HID 设备统计（6 台 / 已识别 3 / 已匹配 Hub 3）、真实设备卡片（品牌、型号、VID:PID、身份状态、Hub 匹配与支持等级、兼容性/未确认说明、打开原厂 Hub 或系统浏览器回退）、原厂 Hub 注册表卡片（版本/证据数/型号等级/运行状态/关闭窗口）、未确认与只读清单、路线 A 边界；移除 Mock 能力/最近活动/验证阶梯主视觉 |
| 设备库 `pages/library.tsx` | 同上，另含 S5 身份选择能力 | 真实 HID 列表（全部/已匹配 Hub/支持未确认/未匹配 + 关键词搜索）、身份状态与支持等级徽标、Hub 兼容性与故障提示、证据折叠、打开 Hub/系统浏览器、选择/确认型号对话框；右侧原厂 Hub 注册表、兼容性图例、证据要求与 0x373B 共用 VID 警示；Mock 设备列表整体移除 |
| 官方 Hub `pages/hub.tsx` | `HubStore`：`hub:entries` / `hub:state` / `onHubStateChanged` / 操作 API | 真实注册表卡片：官方来源/地址/版本 3.2.37、`embed.state`、证据 6 条、WebHID 白名单（来源 + VID 0x373b）、独立分区 `hub-atk`、型号支持等级与过滤器标签、核验结论与证据清单、本地服务实测、外部门户回退说明；打开隔离窗口 / 系统浏览器打开 / 关闭窗口；实时状态条展示 loading/ready/fallback/idle |
| 路由 `app/routes.ts`、`App.tsx` | — | 分组重排为「设备入口 / 管理与 Hub / S6 冻结演示 / 系统」；library 接收 `onNavigate`；鼠标/键盘/配置中心标记为 S6 冻结 Mock 演示 |
| 侧栏 `app/sidebar.tsx` | `HubStore` 真实设备视图 | 「已发现设备」改为真实 HID 设备（6 台）并跳转设备库；底部策略文案更新为路线 A；官方 Hub 项显示已核验/回退标记 |
| 标题栏 `app/titlebar.tsx` | — | 顶部全局徽标从「Mock 演示数据」改为「只读发现 · 原厂 Hub」；搜索占位改为「搜索设备、型号或原厂 Hub…」 |
| 数据 `data/mock.ts` | — | 删除废弃 `MOCK_HUBS` / `MOCK_ACTIVITY` / `SUPPORT_STATUS_LABEL`；仅保留 S6 冻结演示页的档案与键盘布局 |

新增渲染层模块：

- `src/renderer/src/lib/hub-view.ts`：真实设备 → Hub 兼容性视图模型（身份/支持等级标签与语气、VID/PID 解析、`matchHubForModel`、`toRealDeviceViews`、`hubDisplayName`、阶段标签等），纯函数、无 Electron 依赖。
- `src/renderer/src/state/hub-store.tsx`：`HubStoreProvider` / `useHubStore`，统一加载 Hub 注册表、运行状态、真实设备身份与 HID 发现，订阅 `onHubStateChanged` / `onHidChanged`，提供 `openHub` / `openHubExternal` / `closeHub`。

## 3. 契约与 IPC 链路

| 层 | 变更 |
| --- | --- |
| `electron/shared/contracts.ts` | 新增 S7 strict Zod 契约：`hubEntrySchema` / `hubEntriesSchema`、模型支持等级/过滤器、本地服务状态、`hubViewStateSchema`（idle/loading/ready/fallback，含 hubId/embedState/url/fallbackOpened/at）、`hubCommandInputSchema`；新增 IPC 信道 `hub:entries`、`hub:state`、`hub:open`、`hub:open-external`、`hub:close`、`events:hub-state-changed` |
| `electron/main/ipc.ts` | 固定 handler：注册表读取（逐条 schema 校验）、状态读取、打开/外部打开/关闭（校验 `hubId` 必须已登记）、`broadcastHubState` 向所有应用窗口广播状态事件；`IpcDependencies` 接入 `HubController` |
| `electron/main/index.ts` | `createRuntime` 实例化 `HubController`，注册 `onStateChange(broadcastHubState)`；新增 `--hub-open-smoke` 入口回归模式 |
| `electron/preload/index.ts` | `window.deviceAPI` 新增 `listHubs` / `getHubState` / `openHub` / `openHubExternal` / `closeHub` / `onHubStateChanged`；事件载荷经 `hubViewStateSchema.safeParse` 校验 |
| `electron/main/hub/controller.ts` | 既有打开窗口重复点击时按 `webContents.isLoading()` 广播 loading 或 ready，避免加载中误报 ready |

## 4. 截图复核

命令（本地）：

```bash
pnpm capture -- --pages=dashboard,library,hub --sizes=1440x900 --out="E:/Data/DSH-Work/Workspace-KM Hub/tools/s7-p2-shots"
```

产物（本地 `tools/` 不进入公开仓库）：

- `tools/s7-p2-shots/1440x900-light-dashboard.png` / `1440x900-dark-dashboard.png`
- `tools/s7-p2-shots/1440x900-light-library.png` / `1440x900-dark-library.png`
- `tools/s7-p2-shots/1440x900-light-hub.png` / `1440x900-dark-hub.png`

复核结果：

- 浅/深主题均正常：design token、卡片层级、文字对比与既有 S1/S2 风格一致；无空白页或 IPC 读取错误。
- 首页：真实设备 6 台、已识别/已确认 3 台、已匹配 Hub 3 台、官方 Hub 已核验 1/1；卡片上未确认 Z1 显示「支持未确认」及提示；`打开 ATK HUB` 入口可见。
- 设备库：筛选项（全部/已匹配 Hub/支持未确认/未匹配）与搜索栏正常；未知设备显示「未识别（只读）/未匹配 Hub」；Z1 行显示警告与证据折叠；右侧原厂 Hub 注册表显示 `v3.2.37 · WebHID 运行时可用 · 核验证据 6 条`。
- 官方 Hub：显示 `ATK HUB`、`https://hub.atk.pro · 观测版本 3.2.37`、`已核验可内嵌`、`核验证据 6 条`、RS7 过滤器标签 `WebHID 0x373b:0x1044 · 0xff60/0x0061`、Z1/Horizon 支持未确认、三条本地服务实测与右侧白名单。
- 复核中发现并修复：Hub 标题曾渲染为「ATK ATK HUB」（`brand + name` 重复），新增 `hubDisplayName()` 后统一为「ATK HUB」，并重新截图确认。

## 5. 入口端到端回归

新增 `pnpm hub:open-smoke`（`electron . --hub-open-smoke`）：启动应用窗口后通过真实 `window.deviceAPI.openHub('atk-hub')` / `closeHub('atk-hub')` 走 preload → IPC → HubController → 状态广播 → 读回状态，最后关闭 Hub 窗口。

实际输出（2026-12-19）：

```json
{
  "ok": true,
  "hubId": "atk-hub",
  "phase": "ready",
  "embedState": "verified",
  "url": "https://hub.atk.pro/",
  "message": "ATK HUB 已在隔离视图中加载（来源仅限 https://hub.atk.pro）",
  "transitions": ["loading", "ready", "idle"],
  "closedPhase": "idle"
}
```

边界：该 smoke 不调用 `requestDevice`、不点击页面；加载官方页面时官方前端自身自动 `open` 设备的既有限制同 S7-B（本次仍未做 HID 报文级抓包），KM Hub 代码无 HID 写入路径。

## 6. 自动化门禁

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | **58/58** 通过（9 个文件；新增 `tests/hub-contracts.test.ts` 5 项 + `tests/hub-view.test.ts` 4 项；旧 `tests/mock.test.ts` 移除 2 项已删除 Mock Hub/状态文案断言） |
| `pnpm build` | 通过 |
| `pnpm smoke` | `SMOKE_OK`，`crashed=false` |
| `pnpm hub:open-smoke` | 通过，`ok=true`（transitions loading→ready→idle） |

## 7. 仍未确认 / 后续

1. 烈空 Z1 的 8K 接收器型号支持仍 `unconfirmed`；界面显示「支持未确认」，不宣称支持。
2. 本地服务（`ws://127.0.0.1:15073` / `atk-hub-service.exe` / `BykbLightingService.exe`）对点击设备后控制交互的影响未验证；界面展示实测事实与未确认状态。
3. 真实控制交互与 HID 报文级写入仍按 S7-B 的口径未验证（官方页面自动 open 设备的背景不变）。
4. 后续 S7-D（P3）：注册表/契约补全与测试扩展；S7-E（P4）：全量回归与截图验收（含 S6 冻结演示页仅作为参考）。
