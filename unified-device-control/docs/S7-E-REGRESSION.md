# S7-E 回归验收（P4）

> 验证日期：2026-12-19（Asia/Shanghai）
> 阶段：路线 A · S7-E 回归验收（P4）
> 基线提交：`1242ba4`（S7-C / P2 完成）；P3/P4 变更随本阶段提交
> 验收范围：真实设备发现、型号身份、Hub 路由与注册表、独立会话/权限、外部回退、全部门禁与截图。

## 1. 结论

**通过**。路线 A S7-A~E 全部完成：S7-A 冻结、S7-B 原厂 Hub 验证、S7-C 界面接入、S7-D 注册表/契约补全、S7-E 回归验收。
全部门禁通过；真实设备仍只读（`writeAllowed=false` 未改），本产品代码无 HID 写入路径，S6 冻结资产未动。

## 2. 回归结果矩阵

| 验收项 | 验证方式与证据 | 结果 |
| --- | --- | --- |
| 设备只读发现（S4） | `pnpm hid:discover`（Main CLI 真实 HID 枚举） | `readOnly=true`；`interfaceCount=23`；`deviceCount=6`：AURA LED Controller、Redmi 电脑音箱、ATK Mouse 8K Dongle（10 接口）、ATK RS7 RGB（6 接口）、ATK Horizon（1 接口）、HID VHF Driver |
| 型号身份（S5） | `pnpm identity:map` | 6 台：3 台 `identified`（`atk.mouse-liekong-z1` / `atk.aero-rs7-rgb` / `atk.horizon`）+ 3 台 `unknown`；全部 `readOnly=true`、`writeAllowed=false` |
| Hub 注册表 / 契约（S7-D） | `tests/hub-contracts.test.ts`（6 项）、`hubEntrySchema` strict | 1 个 Hub 条目完整（来源/白名单/分区/回退/6 条核验证据/型号连接方式与证据）；Z1、Horizon 仍 `unconfirmed` |
| Hub 路由与入口（S7-C） | `pnpm hub:open-smoke`（真实 preload `window.deviceAPI.openHub` / `closeHub`） | `ok=true`；`hubId=atk-hub`；`phase=ready`；`embedState=verified`；`url=https://hub.atk.pro/`；状态序列 `loading → ready → idle` |
| 独立会话与权限（S7-B/S7-D） | `tests/hub-policy.test.ts`（5 项）+ `session.ts` 使用策略 + 代码审计 | 仅 HTTPS 精确 origin `https://hub.atk.pro`；WebHID 仅来源 + VID `0x373b` 白名单；外部 URL 仅 http/https（拒绝 javascript/file/data/ws）；设备选取只选白名单 VID；独立内存分区 `hub-atk`（非 persist:）；探针/控制器无内部 Node/私有 IPC 暴露 |
| 外部回退 | `tests/hub-controller.test.ts`（3 项，mock Electron） | `fallback-only` 不建内嵌窗口并回退系统浏览器；浏览器失败广播 `fallbackOpened=false` 与原因；已验证但白名单为空时拒绝内嵌并回退；状态监听正常 |
| 界面 / 截图（S7-C） | 全 7 页 × 浅/深主题，1440×900，共 14 张（本地 `tools/s7-e-shots/`） | 产出全部非空；抽查 `hub`、`mouse`、`keyboard`、`profiles`、`settings`（浅/深）及 P2 的 `dashboard`/`library`：布局、路由分组、真实数据与连接方式显示正常；修复设置页“当前阶段 S5”过期文案后重截 |
| 静态安全边界 | `identity/evidence.ts`、S6 `FROZEN.md`、注册表 | `writeAllowed=false` 未改；S6 冻结代码/测试/证据未扩展；KM Hub 无 HID 写入；官方页面自动 open 设备与 HID 报文级写入未抓包的限定同 S7-B |
| 门禁 | 见 `3 | 全部通过 |

### 真实 HID 设备发现明细（`pnpm hid:discover`）

| deviceKey | product | 接口数 |
| --- | --- | --- |
| `hid:0b05:19af:aura-led-controller` | AURA LED Controller | 1 |
| `hid:2717:5086:redmi` | Redmi 电脑音箱 | 2 |
| `hid:373b:101b:atk-mouse-8k-dongle` | ATK Mouse 8K Dongle | 10 |
| `hid:373b:1044:atk-rs7-rgb` | ATK RS7 RGB | 6 |
| `hid:373b:120c:atk-horizon` | ATK Horizon | 1 |
| `hid:5e2a:71b4:hid-vhf-driver` | HID VHF Driver | 3 |

## 3. 最终门禁（2026-12-19）

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过（0 error） |
| `pnpm lint` | 通过（0 error） |
| `pnpm test` | **67/67** 通过（11 个测试文件） |
| `pnpm build` | 通过（main 104.96 kB / preload 13.05 kB / renderer 1,461.58 kB） |
| `pnpm smoke` | `SMOKE_OK`，`crashed=false` |
| `pnpm hub:open-smoke` | `ok=true`，`loading → ready → idle` |
| `pnpm hid:discover` / `pnpm identity:map` | 通过；只读、23 接口/6 设备；6 身份全部 `writeAllowed=false` |

测试增长：P2 结束时 58 项（9 文件）；P3 新增 `hub-policy` 5 项 + `hub-controller` 3 项 + `hub-contracts` 1 项 = **67 项 / 11 文件**。

## 4. 截图复核（本地，`tools/` 不进入公开仓库）

命令：

```bash
pnpm capture -- --pages=dashboard,mouse,keyboard,profiles,library,hub,settings --sizes=1440x900 --out="E:/Data/DSH-Work/Workspace-KM Hub/tools/s7-e-shots"
```

产物：`tools/s7-e-shots/1440x900-{light,dark}-{dashboard,mouse,keyboard,profiles,library,hub,settings}.png`（14 张，全部非空）。
P2 的三页截图另见 `tools/s7-p2-shots/`（6 张）。
复核发现并修复：Hub 页补上型号「连接方式」显示；设置页「关于 · 当前阶段」由旧 `S5 身份注册 · 真实 HID 只读` 更新为 `S7 路线 A · 真实 HID 只读 + 原厂 Hub`，重截全页。

## 5. 阶段交付对照（ROUTE-A `5 验收）

| 阶段 | 验收项 | 结果 |
| --- | --- | --- |
| S7-A 冻结 | 文档/STATUS/README/S6 冻结说明；`writeAllowed=false` 未变 | 完成（`1016faa` 及后续保持一致） |
| S7-B 原厂 Hub 验证 | 真实探测记录写 `docs/S7-HUB-VERIFY.md` | 完成（`embed.state=verified`，6 条核验证据，ATK HUB 3.2.37） |
| S7-C 界面调整 | 首页/设备库/官方 Hub 真实注册表与入口；截图复核 | 完成（`docs/S7-C-UI.md`；P4 重截 14 张） |
| S7-D Hub 注册表 | 每品牌/Hub 来源、型号与连接方式、嵌入验证、权限/本地依赖、限制/外部回退；契约+测试 | 完成（`docs/S7-D-REGISTRY.md`） |
| S7-E 回归验收 | 发现、身份、Hub 路由、独立会话、权限、外部回退；门禁；文档与代码一致 | 完成（本文件） |

## 6. 仍未确认事项（保留，不宣称）

1. **烈空 Z1 的 8K 接收器型号支持**：官方前端有接收器登记、运行时枚举到 `ATK Mouse 8K Dongle`，但页面未展示对应卡片、控制链路未验证；仍 `unconfirmed`。
2. **ATK Horizon**：页面显示卡片且运行时枚举，但官方前端归类为 `HEADSET / sound-mai-headset（wired1K）`；键鼠控制能力与支持等级仍 `unconfirmed`。
3. **本地服务对控制交互的依赖**：`ws://127.0.0.1:15073` / `atk-hub-service.exe` / `BykbLightingService.exe` 对加载与设备枚举未观察到依赖；点击设备后的控制交互未验证。
4. **真实控制交互与 HID 报文级写入**：官方页面加载后自动 `open` 3 个设备的背景同 S7-B；未做 HID 报文抓包，KM Hub 自身 HID 写入 0。
5. **权限粒度**：当前“来源 + VID”白名单使官方页面无需用户手势即可 `getDevices()` 并 `open` 白名单 VID 设备；是否收紧为逐设备/逐 usage 受控授权留待后续评估。
