# 00 · 项目审计与跨品牌适配系统实施计划

> 日期：2026-12-20 · 基线：HEAD `f358574`（工作树干净）· 范围：`unified-device-control`（Electron 45.7 + electron-vite + React 19 + TS 5.9 + Tailwind v4 + node-hid + Zod）
> 方法：三名只读审计子代理（核心设备/适配器/能力/事务/Mock/契约；资源更新/适配器授权/Hub 研究；渲染层门控/开发者入口/测试/文档）+ Lead 亲自核对契约、适配器、控制服务与运行装配。**所有结论均读实际源码，不以文档/注释作为完成依据；审计阶段未改代码、未跑测试、未触真机。**
> 原《完整实施任务书 V1.0》未在仓库内落盘（检索 0 命中），本审计按任务书章节与 12 项最终验收标准逐条对齐。

## 1. 审计结论速览

| 领域 | 判定 | 可复用资产 | 主要缺口 |
| --- | --- | --- | --- |
| 设备发现 / 枚举 / 多接口聚合 / 热插拔 | **部分** | `electron/main/hid/{records,enumerate,discovery,watch}.ts`：只读枚举、4s 轮询差集、接口聚合 | 同型号多台被合并（`discovery.ts:28-55` 的 `#n` 分支实际不可达）；无稳定实例 ID；传输按“第一台匹配接口”打开、不按 deviceKey 绑定（`rs7-keyboard-transport.ts:54-63` 等） |
| 身份识别 | **已完成（ATK 3 型号）** | `identity/{rules,resolver,service,evidence,selection-store}.ts`：规则候选、歧义不自动选、用户确认、只读结果 | 仅 ATK；`writeAllowed` 为型号级布尔，与逐能力验证不一致 |
| 品牌型号资料库 | **未开发（仅有散落常量）** | 型号/VID/PID/接口/协议/能力/证据分散在 `identity/rules.ts`、`hub/registry.ts`、`profile/capabilities.ts`、`hub/asset-manifest.ts`、`adapters/atk/*` | 无统一 Zod 数据层、无来源等级 A–D、无硬件/固件版本、无独立于代码的数据文件 |
| 统一 Device Adapter 架构 | **部分/未抽象** | `adapters/atk/rs7-keyboard-adapter.ts`、`compx-mouse-adapter.ts` 及协议/传输模块；`adapter-registry/*` 是“声明式 manifest 授权与更新”另一概念 | 无统一 `DeviceAdapter/AdapterSession` 接口、无驱动注册表与匹配器、无生命周期；RS7 只经 `KeyboardControlService`；COMPX 鼠标只由 CLI 调用；无协议家族抽象 |
| 能力注册 / 验证等级 | **部分** | `profile/capabilities.ts`（`KEYBOARD_CAPABILITY_SPECS` / `CAPABILITY_VERIFICATION`）；`keymap-controller.featureSupport`；`RS7_CAPABILITIES` | 五个事实源、仅 RS7；无 L0–L4 与逐能力状态契约；UI 回报率/灯光仍按 `modelId === 'atk.aero-rs7-rgb'` 硬编码；`KeyboardFeatureSupport` 无 rate/lighting |
| 写入事务 | **部分** | Mock：`capability/service.ts`（per-device 锁+80ms+回读+事件）；真实：`keyboard-control.ts` / `keymap-controller` / `magnetic-controller`（读前值→写→重开回读→失败恢复） | 真实事务未用 `InterfaceLockManager`；全局单队列；真实写不发事件/无审计；`CompxMouseAdapter.writePollingRate` 未事务化 |
| Mock / 虚拟设备 / 协议模拟 / 故障注入 | **未开发（有 Mock 演示）** | `mock/{transport,registry,adapters}.ts`（Nova/Aero 值级 mock，ok/mismatch/timeout）+ 测试内 `FakeRateDevice/FakeKeymapDevice/FakeMagneticDevice`（写失败/回错值等原型） | 值级 mock 不是帧级虚拟 HID；无 Virtual Device Provider、无统一 Virtual Adapter、无故障注入器/日志/控制台；`DeviceDetail.transport` 锁死 `'mock'` |
| 官方 Hub 研究工具 | **部分** | `hub/probe.ts`（ATK 单例，加载官方页/只读 getDevices/网络观测/截图）；`registry.ts` + `docs/S7-HUB-VERIFY.md`；仓库外 `../tools/atk-research|atk-verify|atk-probe` | 硬编码单厂商、无 JS/WASM 静态分析管线、无 A/B/C/D 证据包、产物无 schema/哈希链、脚本在仓库外不可版本化 |
| 键盘/鼠标统一功能模型 | **部分（RS7 专用）** | RS7 键位 4 层 6×16（`rs7-keymap-protocol`/`rs7-layout`）、磁轴 travel/RT/deadband、回报率四档、灯光只读；鼠标 mock 的 dpi/polling/button_mapping | 无通用函数模型/能力→UI 映射；键位几何、默认矩阵、档位、磁轴量程、能力验证均硬编码；鼠标无真实功能 |
| 自动化测试 | **部分（416/416，46 文件）** | 协议固定向量、伪传输服务事务、资源/更新/授权、i18n 四语、CLI/UI smoke（`--smoke/--ui-routes-smoke/--keyboard-ui-smoke/--catalog-ui-smoke/--resources-ui-smoke`） | 无真实传输/多台同型号/虚拟设备/故障矩阵/跨品牌一致性/验证等级/研究工具/签名更新测试；无 CI；无组件/E2E |
| GitHub 资源与安全更新 | **基本完成（TOFU 无签名）** | `resources/{manifest,cache,client,hub}.ts`、`updates/updater.ts`、`adapter-registry/*`：https 白名单、sha256/size、缓存 current/previous、显式确认、权限变化重确认、回滚 | 无数字签名（索引/文件同源可被同时篡改）；`resources[]` 未消费、`releases[]` 未用；无资料库/协议 schema/模拟资源分类；无追加审计日志/手动回滚入口；可执行适配器被拒绝（安全上正确，但“签名可执行适配器”能力不存在） |
| 真机验证等级 L0–L4 | **未开发** | `evidence.ts`（missing/intake/verified）、`CAPABILITY_VERIFICATION`（verified/read-only/researched/unverified）、E4 常量、`docs/s6-evidence` 人工证据 | 无 L0–L4 与逐能力结构化状态；E4 常量是全局开关；虚拟/模拟成功无隔离字段；断电持久化（onboard_saved）未验证 |

## 2. 关键证据索引（文件:行号）

- 发现/身份：`electron/main/hid/{records.ts:9-23,discovery.ts:14-65,watch.ts:38-89}`；`electron/main/identity/{rules.ts:62-106,resolver.ts:9-66,service.ts:15-38,evidence.ts:17-56}`；`tests/hid-discovery.test.ts:28-39`（现断言“合并”，非“多台”）。
- 真实适配器：`electron/main/adapters/atk/rs7-keyboard-adapter.ts:30-66`、`rs7-keyboard-transport.ts:47-192`；`compx-mouse-adapter.ts:46-125`、`compx-mouse-transport.ts:26-...`；`compx-mouse-protocol.ts`（帧/校验/配置块）。
- 事务/门控：`capability/service.ts:34-240`；`control/keyboard-control.ts:103-240,242-365,446-449`；`control/keymap-controller.ts:94-101,520-541`；`control/magnetic-controller.ts`；`device/locks.ts:6-42`（未接入）；`control/keymap-controller.ts` 的 E4 常量。
- 能力事实源：`contracts.ts:75-105,170-184,823-834`；`rs7-keyboard-adapter.ts:30-41`；`profile/capabilities.ts:20-25,99-263`；`keymap-controller.ts:82-101,520-541`；`identity/evidence.ts:5-56`；`mock/adapters.ts:16-91`。
- UI 硬编码：`src/renderer/src/pages/device-detail.tsx:16,85,89-97,210-225`；`feature-rate.tsx:17`；`feature-lighting.tsx:17`；`keyboard-rate-panel.tsx:8-9,143`；`keymap-panel.tsx:23-25,127-139`；`magnetic-panel.tsx:46-48`；`keyboard-api.ts:227-243`（评审钩子 `kmhub.review.keyboard-mock=1` 会绕过门控，属现存风险）。
- 契约/preload/IPC：`electron/shared/contracts.ts`（1562 行，80 IPC 通道）；`electron/preload/index.ts:84-313`；`electron/main/ipc.ts:191-692`；`electron/main/index.ts:248-329`（`createRuntime`）。
- Mock：`electron/main/mock/{transport.ts:32-89,registry.ts:19-60,adapters.ts:9-14}`；`src/renderer/src/lib/keyboard-mock.ts`。
- Hub/研究：`electron/main/hub/{registry.ts:87-190,probe.ts:641-681,controller.ts,session.ts,policy.ts,asset-manifest.ts}`；`docs/S7-HUB-VERIFY.md`；仓库外 `../tools/atk-research`、`../tools/atk-verify`、`../tools/atk-probe`。
- 资源/更新/授权：`electron/main/resources/{manifest.ts,cache.ts,client.ts,hub.ts}`；`updates/updater.ts`；`adapter-registry/{constants,import,authorization}.ts`；`tests/{resource-*,adapter-*,updater,resources-hub}.test.ts`。
- 文档漂移：`docs/S2-MOCK-UI.md` / `docs/S3-MOCK-IPC.md` 为历史阶段描述；`docs/ADAPTERS.md:229` 仍称适配器卡片中文硬编码（实际已 i18n）；`docs/STATUS.md` 同时存在 416 与 413 计数。

## 3. 与任务书 12 项最终验收标准的差距

| # | 标准 | 现状 | 本轮/后续计划 |
| --- | --- | --- | --- |
| 1 | 建立多个品牌的设备档案 | 仅 ATK 3 型号常量 | 建立独立数据文件 `resources/adapter-catalog/catalog.json`：ATK（RS7/烈空 Z1/Horizon）+ QMK Generic + VIA Generic（无虚构 VID/PID，未知字段标注 D）+ 虚拟测试型号（单独 `virtual-profiles.json`，不计入真实品牌）；Zod 校验/来源 A–D |
| 2 | 无实体设备型号建立虚拟设备 | 无 | Virtual Device Provider：4 类虚拟档（普通机械/QMK、磁轴、无线、游戏鼠标）+ 可添加/移除/连断/切型号 |
| 3 | 虚拟设备完整运行连接与配置流程 | 无 | 统一服务 + 虚拟传输 + 事务（写→回读→恢复）；CLI smoke + dev console 实测 |
| 4 | 模拟多种协议异常 | mock 3 场景（值级） | Fault Injection：写被拒/写被忽略(回读不一致)/读超时/写超时/设备忙/无效数据/断开，逐设备可注入/清除；测试矩阵 |
| 5 | 统一设备 API 同时服务真实与虚拟 | 两套割裂链路 | `AdapterPlatformService.list/read/write` 同时返回真实（RS7/未知 HID 只读）与虚拟设备；真实 RS7 回报率读写仍走既有 `KeyboardControlService`（不改变已验路径）；IPC `adapterPlatform:*` |
| 6 | 适配器按型号与协议家族选择 | 无注册表 | `DeviceAdapter` 接口 + `AdapterRegistry`：按 modelId / protocolFamily 选择；ATK RS7/COMPX、QMK Raw HID、VIA（raw HID）、Generic HID、Virtual 适配器；匹配测试 |
| 7 | 不同型号能力独立声明 | RS7 硬编码 | 每个型号独立 capability 声明（id/access/范围/level/read/write/simulatedOnly）；未验证/未开放不输出、写入拒绝 |
| 8 | 未验证功能不会错误开放 | 回报率/灯光按型号；评审钩子绕过 | 统一规则：真实设备写仅允许 `level≥L3 && write`；虚拟仅 L2 模拟写并标 `simulated`；未验证/未开放 capability 不进入可用列表且写被拒；保留既有 RS7 UI 门控 |
| 9 | 已有 ATK 真实设备功能不破坏 | 已完成（E3/E4 证据） | 不改 RS7 协议/传输/事务/门控代码；新适配器包装复用；回归既有 416 测试 + UI smoke + 真机只读/（可选）受控写入验证 |
| 10 | GitHub 资源可安全更新 | 有 sha256/授权/回滚，无签名 | 新增签名目录更新：Zod 清单 + Ed25519 验签（内置公钥）+ sha256/size + minAppVersion 兼容 + 当前/上一版本回滚 + JSONL 审计；不执行任何远程代码；可执行适配器仍不允许（manifest 只能声明+内置 driver） |
| 11 | 所有阶段有自动化测试 | 416 项，但新领域空白 | 每个新模块独立测试文件（catalog/registry/protocols/virtual/faults/service/research/release/UI/CLI smoke），实际运行并记录结果 |
| 12 | 真实验证与模拟验证明确区分 | 无字段 | 每条设备/能力带 `source: real|virtual`、`simulatedOnly`、`level: L0–L4`、`evidenceIds`；虚拟成功不写任何真实证据/配置；文档/UI 徽标明确 |

## 4. 关键风险与约束（实施必须遵守）

1. **不破坏既有真实链路**：RS7 回报率/改键/磁轴协议、`KeyboardControlService`、`KeymapController`、`MagneticController`、`ProfileService`、`showcase`、`hub` 原样保留；新平台在旁路新增，不替换现有 IPC/UI 行为；真实 RS7 写入仍走已验证的 `KeyboardControlService`。
2. **不重写既有契约**：新增 `electron/shared/adapter-platform.ts` 独立 Zod 契约与通道；`contracts.ts` 只追加 IPC 通道键；旧 `capabilitySchema/deviceSummarySchema/...` 不改，保证 416 测试与旧渲染代码不破。
3. **虚拟数据隔离**：`virtual:*` 设备键永不进入 `showcase/identity/catalog/profiles/presence/identity-selections/adapter-authorizations`；虚拟写入只改内存/虚拟日志，不写 `profiles.json` 等真实 userData；不调用 `--keymap-e4/--magnetic-e4/--profile-smoke`。
4. **同型号多台/传输绑定问题（既有 P0）**：不在本轮大改 deviceKey 格式；在 catalog/registry 层按 `deviceKey` 与 model 匹配，真实 RS7 仍用现有已验证路径；新增测试记录该已知限制（两台同型号设备/写错设备风险）作为未解决问题列入报告（需要独立迁移方案，避免破坏 `profiles/keymaps/automation/catalog` 数据键）。
5. **资料不伪造**：未知 VID/PID/固件/接口一律缺省或标 `D`/`unknown`；QMK/VIA 仅登记公开协议事实（来源公开文档），不虚构具体型号硬件身份；虚拟型号单独命名空间（`virtual.*`），不代表真实产品。
6. **可执行适配器**：本平台不加载/执行任何 GitHub 远程代码；所有适配器随应用内置；manifest 只允许声明+内置 driver；后续若开放可执行适配器需另行签名+沙箱+权限设计。
7. **研究合规**：Hub Research 只抓公开 URL（https 白名单），不绕过登录/加密/访问控制，不执行远程 JS/WASM，不写设备；分析产物只作候选证据（B/C/D），需人工复核才可升入库。
8. **未验证即未验证**：没有实体设备的型号最高 L2（协议实现+虚拟测试）；本轮无新增真机验证，QMK/VIA 真实硬件保持未验证；RS7 维持既有 L3 证据（E3/E4 报告）。
9. **SSH/推送**：按仓库约定由 Lead 在门禁后提交；不覆盖用户真实 `%APPDATA%\KM Hub`（smoke 全部 `--data-dir` 临时目录）。
10. **文档历史漂移**：新文档明确“当前权威”；S2/S3 等历史文档不做全量重写，只在新报告/README/STATUS 标注。

## 5. 技术方案与模块划分

新增旁路子系统 `electron/main/adapter-platform/` + 独立共享契约 `electron/shared/adapter-platform.ts` + 数据目录 `resources/adapter-catalog/`：

```text
electron/shared/adapter-platform.ts        # Zod 契约：来源/等级、catalog、protocol family、virtual profile/device、fault、统一设备视图、读写结果、research 报告、catalog release
resources/adapter-catalog/
  catalog.json                             # 品牌/协议家族/型号资料（独立数据，Zod 严格校验；含来源 A–D、能力与等级、统一功能表）
  virtual-profiles.json                    # 虚拟设备档（机械/QMK、磁轴、无线、游戏鼠标）；仅测试/开发用
electron/main/adapter-platform/
  catalog.ts                               # 加载 + Zod 校验 + 查询（型号/协议家族/能力/品牌）
  protocols.ts                             # 协议家族常量与帧编解码：QMK Raw HID（0xFF60/0x61, 32B）、VIA（0xFF60/0x61, 32B, 0x01/0x02/0x03/0x04... 子集）、Generic HID 能力边界、虚拟协议
  adapters.ts                              # DeviceAdapter/Session 接口 + 适配器实现（ATK RS7、ATK COMPX、QMK、VIA、Generic HID、Virtual）
  registry.ts                              # AdapterRegistry：按 modelId/protocolFamily 选择与匹配评分
  virtual/provider.ts                      # VirtualDeviceProvider：Profile→设备、连接/断开、能力开关/范围、故障注入、通信日志、重置
  unified-service.ts                       # AdapterPlatformService：真实+虚拟统一 list/read/write、事务（锁→校验→写→settle→回读→恢复）、来源标记；真实 RS7 回报率委托 KeyboardControlService
  catalog-release.ts                       # 签名目录更新：清单验签(Ed25519)+sha256/size+兼容+apply/rollback+审计 JSONL
  research/hub-research.ts                 # Hub Research：公开页/JS/WASM 静态分析、证据 A–D、报告产出；不执行远程代码
  ipc.ts                                   # 新通道注册（adapterPlatform:snapshot/read/write/virtual/catalog-update），注入依赖
electron/shared/contracts.ts               # 仅追加 IpcChannel 键
electron/preload/index.ts                  # 追加 adapterPlatform 命名空间
electron/main/index.ts                     # 运行时组装 + --adapter-platform-smoke / --hub-research / --adapter-catalog-* CLI
src/renderer/src/pages/adapter-lab.tsx     # 开发者测试控制台（隐藏路由 adapterLab；诊断页入口）
```

**验证等级口径（与任务书对齐）**：L0 已发现资料；L1 已建立设备识别；L2 协议已实现+虚拟测试通过、真实硬件未验证；L3 真实设备验证通过；L4 正式发布。单项能力独立登记 `level/read/write/evidenceIds`；整体等级不自动推导能力状态。数据文件映射：
- RS7 `keyboard.polling_rate`：L3（既有 E3 只读 + E4 写入回读恢复）；`keymap/actuation/rapid_trigger/deadband`：L3（app 层 E4 通过、恢复）；`socd/dks`：L1（仅研究/只读展示，不开放写）；灯光只读原值不进入可写能力。
- ATK 烈空 Z1（COMPX）`mouse.polling_rate`：L2（协议实现+虚拟/协议测试；真实 E3/E4 未完成）→ 真实设备 read/write=false（不开放）；虚拟鼠标可模拟。
- QMK/VIA 参考型号：L1/L2（公开协议资料+虚拟协议模拟通过；无真实硬件验证）→ 真实不开放读写；虚拟 QMK/VIA 设备可模拟。
- 虚拟档：L2（simulatedOnly=true）；写结果标 `source:'virtual', simulated:true`，不落证据/不升 L3。

## 6. 实施顺序（轮次）与验收

| 轮次 | 内容 | 交付/验收 |
| --- | --- | --- |
| R1（本轮） | 项目审计 + 契约/数据模型 + 数据文件（catalog/virtual profiles） | 本文件 + Zod 校验测试；门禁绿；提交 |
| R2 | 协议家族 + 适配器接口/注册表 + 虚拟 Provider + 统一服务 | 单测：catalog/registry/protocol/virtual/faults/unified；RS7 门控/虚拟模拟/真实未验证拒绝 |
| R3 | 开发者控制台（隐藏路由 + 诊断入口 + 四语）+ 新 IPC/preload + CLI smoke | `--adapter-platform-smoke` 通过；打包版/开发版 routes smoke 含新路由；截图 |
| R4 | Hub Research 模块 + 真实 ATK 公开页只读研究样例 + 测试 | `--hub-research` 报告（JSON/MD）+ 假 fetch 单测；不绕登录/不执行远程代码 |
| R5 | 签名目录更新 + 审计日志 + 回滚 + 测试（含“可执行适配器拒绝”） | 假 fetch 测试：坏签名/篡改/不兼容/回滚/审计；真实 GitHub 拉取如网络允许则记录，否则标未验证 |
| R6 | 全量门禁 + 既有 UI/真机只读回归 + 文档（README/STATUS/新文档）+ 新安装包（如时间允许） | vitest 全绿、tsc/lint/build、ui-routes-smoke、keyboard-ui-smoke、真实 RS7 只读/（按需）写入回归；最终报告 |

**不纳入本轮/明确未验证**：真实第二品牌硬件（无设备）、可执行适配器（安全设计未立）、断电持久化、COMPX 真实写入、QMK/VIA 真机、USB 抓包/新协议逆向、应用签名证书、安装包覆盖安装。所有真实设备写入仅使用既有已验证命令（如 `--profile-smoke`），不新增真实写入协议。
