# 路线 A：统一入口 + 原厂 Hub（第一阶段产品方向，已被 2026-12-19 选项 B 取代）

> **【已被取代 2026-12-19】** 负责人选择选项 B：恢复“自研统一控制”主线，S6 解冻。本文件保留为历史记录；其“参数调整交给原厂 Hub、S6 不再扩展”不再作为当前产品方向，原厂 Hub 隔离窗口成果保留为补充/回退入口。当前计划见 `docs/S6-R1-PLAN.md` 与 `docs/STATUS-REPORT-2026-12-19.md`。
>
> 决定日期：2026-12-19 · 依据：负责人《KM Hub 下一阶段方向与执行指令 v1.0》
> 基线提交：`e3be5fb`（S0–S5 完成；S6 已取得部分 E1/E2 证据）
> 本文件是第一阶段的产品与工程事实源；与旧 S6/S7 计划冲突时以本文件为准。

## 1. 产品定位

**KM Hub 是跨品牌键鼠的管理入口，不是参数控制引擎。**

KM Hub 负责：

- 发现并识别已连接的键盘、鼠标及接收器（沿用 S4/S5 的只读 HID 发现与身份规则）；
- 按品牌/型号匹配对应的**原厂官方 Hub**；
- 提供统一、清晰的设备列表、启动入口与兼容性/诊断信息；
- 管理 Hub 地址、独立会话、权限与外部打开回退。

**参数调整（DPI、回报率、按键映射、灯光、磁轴参数等）由原厂 Hub 执行。**第一阶段不以自行实现 HID 参数读写为目标，也不以 S6 真实写入作为交付门槛。

## 2. 现有成果处理

| 阶段 | 处置 |
| --- | --- |
| S0 工程骨架 | 保留 |
| S1 设计系统 | 保留 |
| S2 高保真 UI | 保留，按新定位调整页面重点（首页/设备库/官方 Hub 优先） |
| S3 Mock 服务与 IPC | 保留，调整职责为设备发现与 Hub 管理 |
| S4 HID 只读发现 | 保留，作为核心能力 |
| S5 型号身份注册 | 保留，用于匹配原厂 Hub |
| S6 ATK 协议研究 | **暂停主线**；保留代码、测试与证据，不删除、不扩展 |
| S7–S9 | 按新定位重新规划（见第 5 节） |

## 3. 冻结清单（P0）

- 真实设备写入门禁保持不变：`identity/evidence.ts` 中所有真实型号仍为 `intake`/`missing`，**`writeAllowed=false`**。
- 不再主动开展 DPI/回报率/灯光协议写入实验；不新增真实协议适配器。
- S6 代码（`electron/main/adapters/atk/*`、`electron/main/identity/evidence.ts`、`tests/compx-mouse-protocol.test.ts`）与本地取证材料（`tools/atk-probe/`、`tools/b-capture/`、`docs/s6-evidence/`）原样保留；**新主线提交不包含抓包/厂商代码/原始日志**。
- 既有门禁（typecheck/lint/test/build/smoke）保持通过。

## 4. 架构边界（不可放宽）

1. Renderer 不直接访问 Node、HID、文件系统或任意系统资源；所有能力经 typed preload + 固定 IPC 频道。
2. 设备发现仍由受控主进程服务完成（S4）。
3. 每个原厂 Hub 使用**独立 Session / 独立 WebContentsView**，最小权限；不提供 preload、无 Node integration、无任意 IPC。
4. 不向远程网页暴露 Node 集成、应用私有 IPC 或通用 HID 写入能力；WebHID 设备权限按**来源 + 厂商**白名单逐项放行，默认拒绝。
5. 只允许经过核验的官方来源（域名归属、官方页面/客户端交叉印证、HTTPS）；不猜测或伪造官方地址、型号兼容性和支持状态。
6. 无法嵌入时使用**系统浏览器**外部打开作为回退，并在界面明确提示限制。

## 5. 新阶段划分与验收

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| S7-A 冻结 | 本文档、STATUS/README、S6 冻结说明 | writeAllowed=false 未变；门禁通过 |
| S7-B 原厂 Hub 验证 | 盘点官方 Hub、验证在 Electron 独立 WebContentsView 中加载与 WebHID 设备访问（ATK 优先） | 真实探测记录（加载、控制台、WebHID 探测、截图）；结论写入 `docs/S7-HUB-VERIFY.md` |
| S7-C 界面调整 | 首页突出已连接设备/品牌型号/接状态/"打开原厂 Hub"；设备详情给 Hub 匹配、兼容性与故障提示；保留设计系统质感 | 截图复核；不再以自研参数控制为主视觉 |
| S7-D Hub 注册表 | 每品牌/Hub 记录官方来源、型号与连接方式、内嵌验证状态、权限/本地依赖、限制与外部回退 | `electron/main/hub/registry.ts` + 契约 + 测试 |
| S7-E 回归验收 | 设备发现、身份识别、Hub 路由、独立会话、权限、外部回退；typecheck/lint/test/build/smoke；截图 | 全部门禁通过；文档与代码一致 |

**本阶段完成标准**：能发现并正确识别目标设备；能为已支持设备匹配正确官方 Hub；至少完成 ATK Hub 的 Electron 运行与设备控制可行性验证；无法内嵌时可靠外部打开并提示限制；S0–S5 功能与门禁保持通过。

## 6. 后续演进

路线 C（混合模式）仅作未来可选扩展：当原厂 Hub 不存在、不可用或确有统一控制价值时，再针对具体型号评估原生协议适配。任何原生控制都必须独立通过协议证据、读取验证、写入回读、重连验证与恢复测试；不得因某型号验证成功推定同品牌其他型号兼容。现有 S6 证据与代码可作为路线 C 的起点保留，但不作为第一阶段交付门槛。

## 7. 进度记录

- 2026-12-19：P0 完成（本文档 + 冻结说明 + STATUS/README 更新）。
- 2026-12-19：S7-B（P1）实测完成：ATK HUB 3.2.37 在隔离 WebContentsView + 独立 Session 中加载成功（默认/网页 UA），WebHID 可用并枚举 4 个 ATK 设备，`embed.state=verified`；证据与未确认项见 `docs/S7-HUB-VERIFY.md`。
- 2026-12-19：S7-C（P2）界面接入完成：共享 Hub strict 契约与 IPC、`HubStore`、兼容性视图模型；首页/设备库/官方 Hub 改为真实 HID 设备、兼容性与注册表入口；S6 参数页归入冻结演示分组；`pnpm hub:open-smoke` 通过（loading→ready→idle）；1440×900 浅/深 6 张截图复核；`pnpm test` 58/58；详见 `docs/S7-C-UI.md`。
- 2026-12-19：S7-D（P3）完成：注册表补型号连接方式；新增无 Electron 依赖的 `policy.ts` 纯策略（来源/VID 白名单、外部 URL 仅 http/https、设备选择）；新增 hub-policy 5 / hub-controller 3 / hub-contracts 完整性测试；`pnpm test` 67/67；详见 `docs/S7-D-REGISTRY.md`。
- 2026-12-19：S7-E（P4）回归通过：`hid:discover` 23 接口/6 设备；`identity:map` 3 identified + 3 unknown 全只读；`hub:open-smoke` 通过；typecheck/lint/build/smoke 与 67/67 测试通过；7 页浅/深 14 张 1440×900 截图复核（`tools/s7-e-shots`，本地）；路线 A S7-A~E 完成；仍未确认项见 `docs/S7-E-REGRESSION.md`。
- 2026-12-19：首页键鼠设备卡片迭代完成：首页仅鼠标/键盘；`HubAssetService` 从官方 Hub 3.2.37 资源映射获取 ATK GEAR Logo、ATK RS7 与 ATK Mouse 8K Dongle 产品图/名称（白名单 HTTPS 来源、缓存、失败占位）；连接状态来自 KM Hub HID 发现/历史；新增 `hub:showcase` 契约与设备详情页；测试 79/79；截图 `tools/s8-home-cards-shots`（本地）；详见 `docs/HOME-DEVICE-CARDS.md`。
- 2026-12-19：ATK 风格壳层与原厂 Hub 主工作区重构完成：顶部 52px 深色工具栏（品牌/当前设备/状态胶囊/工具图标/窗口控制）；侧栏默认 58px 收缩、展开 216px 完整导航；官方 Hub `WebContentsView` 嵌入主窗口 contentView（HubController 改造 + `hub:viewport` + ResizeObserver）；移除首页统计/大卡片/设备详情；`pnpm test` 80/80；smoke/hub:open-smoke/hid:discover/identity:map 全部通过；截图 `tools/ui-recon`（本地）；详见 `docs/ATK-UI-REFACTOR.md`。
- 2026-12-19（纠偏）：撤销官方 Hub 网页嵌入 KM Hub 主界面的方案；主界面恢复为 KM Hub 自己 React 组件（设备主页/详情/顶栏/侧栏，深色 ATK 风格）；原厂 Hub 改为独立 BaseWindow 窗口入口；移除 `hub:viewport`/`attachHostWindow` 与嵌入专用测试；测试 79/79，typecheck/lint/build/smoke/hid:discover/identity:map 全部通过；截图 `tools/ui-recon/kmhub-own-*`（本地）；详见 `docs/ATK-UI-OWN-MAIN.md`。
