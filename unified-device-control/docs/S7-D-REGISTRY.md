# S7-D 原厂 Hub 注册表与契约（P3）

> 验证日期：2026-12-19（Asia/Shanghai）
> 阶段：路线 A · S7-D 原厂 Hub 注册表 / 契约补全（P3）
> 基线提交：`1242ba4`（S7-C / P2 完成）
> 目标：每个官方 Hub 条目具备官方来源、型号与连接方式、内嵌验证状态、权限/本地依赖、限制/外部门户回退，并有 strict 契约与测试覆盖。

## 1. 注册表字段（`electron/main/hub/registry.ts`）

| 类别 | 字段 | ATK HUB 内容 |
| --- | --- | --- |
| 身份与来源 | `id` / `brand` / `name` / `origin` / `url` | `atk-hub` · ATK · ATK HUB · `https://hub.atk.pro` · `https://hub.atk.pro/` |
| 观测版本 | `clientVersionObserved` | `3.2.37`（2026-12-19 静态与运行时复核） |
| WebHID 权限 | `webhid.supported` / `origins` / `vendorIds` / `filterEvidence` | `true` · `[https://hub.atk.pro]` · `[0x373b]` · 3 条过滤器/登记/探测证据 |
| 内嵌验证 | `embed.state` / `partition` / `reason` | `verified` · 内存分区 `hub-atk`（非 persist:）· 默认与网页 UA 实测原因 |
| 型号与连接 | `models[].modelId` / `displayName` / `connection` / `level` / `filters` / `evidence` / `note` | 见 `2` |
| 本地依赖 | `localServices[].name` / `status` / `observation` | `ws://127.0.0.1:15073`、`atk-hub-service.exe`、`BykbLightingService.exe` 均 `unconfirmed` + 实测记录 |
| 外部回退 | `externalFallback.method` / `notice` | `system-browser` + 回退时只使用系统默认浏览器打开 |
| 核验记录 | `verification.checkedAt` / `evidenceDoc` / `summary` / `evidence` | 2026-12-19T04:10:59.387Z · `docs/S7-HUB-VERIFY.md` · 6 条证据 |

## 2. 型号与连接方式（证据驱动）

| modelId | displayName | connection | level | 证据数 |
| --- | --- | --- | --- | --- |
| `atk.aero-rs7-rgb` | ATK RS7 RGB（有线 USB） | USB 有线 | `webhid-filter-present` | 4 |
| `atk.mouse-liekong-z1` | ATK 烈空 Z1（经 8K 无线接收器） | 2.4G 无线（经 8K 接收器 0x101B） | `unconfirmed` | 4 |
| `atk.horizon` | ATK Horizon | 待确认（官方前端登记 wired1K） | `unconfirmed` | 3 |

约束保持：`connection` 不靠猜测填写；Horizon 仅按官方前端 chunk 标记 `wired1K` 并显式写「待确认」；烈空 Z1 仍为 `unconfirmed`，不得宣称支持。

## 3. 契约与策略模块

- `electron/shared/contracts.ts`：`hubModelSupportSchema` 现要求 `connection`（非空字符串）；`hubEntrySchema` / `hubEntriesSchema` / `hubViewStateSchema` / `hubCommandInputSchema` 均为 `strict`。
- `electron/main/hub/policy.ts`（新）：无 Electron 依赖的纯策略模块 — `hubPolicyFor`、`isAllowedHubUrl`、`isAllowedOrigin`、`isAllowedExternalUrl`、`pickAllowedHidDevice`。
- `electron/main/hub/session.ts`：改为使用并重导出上述策略；Session 权限处理、`select-hid-device` 白名单选设备、导航/弹窗守卫逻辑不变。
- `electron/preload/index.ts` / `ipc.ts`：读取注册表逐条 `hubEntrySchema.parse`；状态事件载荷 `hubViewStateSchema.parse`。界面 Hub 页型号条目显示连接方式。

## 4. 新增测试

| 文件 | 覆盖 |
| --- | --- |
| `tests/hub-contracts.test.ts`（6） | strict schema、ATK 条目、支持等级/过滤器/连接方式、注册表字段完整性（HTTPS 来源、白名单、非 persist 分区、外部回退、证据非空） |
| `tests/hub-policy.test.ts`（5） | 来源/VID 白名单、HTTPS origin 精确匹配、外部 URL 仅 http/https（拒绝 javascript/file/data/ws）、HID 设备白名单选取 |
| `tests/hub-controller.test.ts`（3） | `vi.mock electron` 下验证：`fallback-only` 不建内嵌窗口并回退系统浏览器、浏览器失败广播 `fallbackOpened=false`、已验证但白名单为空时拒绝内嵌并回退 |
| 既有 `tests/hub-view.test.ts`（4） | 真实设备 → Hub 匹配、Z1 支持未确认、未识别/歧义不匹配、连接与展示 helper |

`pnpm test`：**11 个文件 / 67 项测试全部通过**（P2 为 58 项，P3 新增 9 项）。
`pnpm typecheck` / `pnpm lint` / `pnpm build` / `pnpm smoke` / `pnpm hub:open-smoke`：通过（`hub:open-smoke` transitions 仍为 `loading → ready → idle`）。

## 5. 未确认与边界

1. Z1 的 8K 接收器型号支持仍 `unconfirmed`（官方登记接收器条目、运行时枚举到设备，但页面无对应卡片、控制链路未验证）。
2. 本地服务依赖对点击设备后的控制交互未验证；`localServices` 字段透明保留 `unconfirmed` 与实测记录。
3. 官方页面自动 open 设备与 HID 报文级写入未抓包；KM Hub 自身 HID 写入 0、`writeAllowed=false` 未改、S6 冻结未动。
