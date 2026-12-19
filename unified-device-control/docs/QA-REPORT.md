# QA 报告（初版）：KM Hub 基线 `ddef1ad` 审查与验收

> 版本：**初版 rev3**（2026-12-19 23:55 更新）· 审查人：`qa`（品保）
> 审查基线：`ddef1add7b3ee92ffdfae957914383811a3a6389`；后续提交 `b6b33ae`/`45ae30c`/`627957` 为波次一平台模块（`platform/*`、`automation/*` 与 5 个测试文件，已提交未接线）。
> 状态说明：D1（设备管理）与平台波次二接线正在集成；**本初版的门禁、真机结果与缺陷针对基线 `ddef1ad`**；待 lead 通知集成完成后，QA 将复跑最终验收并更新本报告与 `docs/TEST-CHECKLIST.md`（task-4 保持 `in_progress`，最终验收后再标记完成）。
> 真机操作说明：首轮 QA（22:58–23:10）在收到“不运行真机写入命令”约束之前执行过一次 `profile:smoke`（1000→2000→恢复 1000）；**23:15 起本轮 QA 未运行任何真机写入命令**，只做文档修订、源码审查与只读核对。lead 已于 2026-12-19 实机补验 4000/8000 两档（见第 3 节）。
> 当前工作区（23:55，F16 修复已落地）处于 D1 与平台波次二集成中间态（`catalog/`、`device-catalog.ts`、共享接线文件与页面改动未提交；`platform/`、`automation/` 已提交 b6b33ae 系列）；未在中间态复跑门禁，避免与并行开发/构建冲突；最终验收时统一复跑。
> **rev2 更新**：① F1 已解决（四档均完成真机 E4；证据文档/COMPATIBILITY 待 lead 同步）；② 新增 **F16（P1）** 备份达保留上限时恢复最旧备份失败且目标被删除（lead 实测；已交 exec-devices 修复，待复核）；③ 待复核项（lead 已交 exec-devices 修复的体验项）见 §5 末尾。
> **rev3 更新**：① **F16 已修复并经 QA 隔离复核通过**（临时目录 + 伪身份/伪键盘，不触真实数据；A–E 场景见 F16）；② F1 文档已同步（`COMPATIBILITY.md` 已写四档 E4；证据 §7.2.1 已补 4000/8000 记录）；③ 待复核项 2–8（F2/F3/F9/F10/F11 与 UI 体验修复）仍在工作区集成中，最终验收逐项复核。

## 1. 结论摘要

- 基线 **可运行、门禁全绿、真机读写闭环可复现**：typecheck/lint/test（114/114）/build/smoke/9 页 UI smoke/keyboard 只读 UI smoke 全部通过；`profile:smoke` 真机 1000→2000→回读→恢复 1000 通过（备份 4 份，`s6:keyboard-probe` 复核 1000 Hz）。
- 已交付并验证：ATK RS7 回报率真实读写——**四档 1000/2000/4000/8000 均完成真机 E4**（1000/2000 由 QA 与 lead 验证；4000/8000 由 lead 于 2026-12-19 实机验证，证据文档/COMPATIBILITY 待同步）、灯光只读、配置档案 CRUD/自动保存/自动写入/同步状态/备份恢复（存在 F16 缺陷修复中）/导入导出、原厂 Hub 隔离窗口、设备发现/身份、主题、简洁 UI、诊断页。
- **不满足“最终成品”的差距集中在**：自动切换与设备管理（集成中）、托盘/开机自启动/后台运行（模块已交付未接线/托盘未实现）、多语言、适配器体系、GitHub 资源中心、更新系统、安装包、鼠标与更多真实设备能力。
- 发现 **2 项已解决**（F1：四档 E4 由 lead 实机补验；F16：备份达上限恢复最旧失败/目标被删，exec-devices 已修复并经 QA 隔离复核通过）、**6 项 P2**（F2–F7，含集成中/未实现项；F2/F3 修复中）、**8 项 P3**（F8–F15；F9/F10/F11 修复中），详见第 5 节。
- 用户手工测试清单见 `docs/TEST-CHECKLIST.md`。

## 2. 复跑门禁（基线 `ddef1ad`，2026-12-19 22:58–23:05）

| 命令 | 结果 | 性质 |
| --- | --- | --- |
| `pnpm typecheck` | 通过（0 error） | 静态 |
| `pnpm lint` | 通过（0 error） | 静态 |
| `pnpm test` | **114/114 通过，18 个测试文件** | 单元/集成；Mock + 协议向量 + 伪键盘/伪身份 |
| `pnpm build` | 通过 | 构建产物写入 `out/`（已忽略） |
| `pnpm smoke` | `SMOKE_OK`（crashed=false） | Electron 启动自检 |
| `pnpm ui:routes-smoke` | **9 页全部加载成功，consoleErrors=0** | 真实渲染进程逐页加载（只读） |
| `pnpm keyboard:ui-smoke` | `ok=true`：真实读到回报率 1000 Hz、灯光模式 4/速度 127/颜色 255,0,0/亮度 100 | 真实设备只读 + 真实 IPC |
| `pnpm hid:discover` | `readOnly=true`，6 设备 / 23 接口 | 真实设备只读枚举 |
| `pnpm identity:map` | RS7 `writeAllowed=true`；Z1/Horizon/3 台未知 `false` | 真实设备只读身份解析 |
| `pnpm s6:keyboard-probe` | 回报率 `1000 Hz`；灯光 `effect=4, speed=127, brightness=100` | 真实设备只读 |
| `pnpm s6:mouse-probe` | `online=false`；DongleVersion 被拒；CID/Version/Config 超时 | 真实设备只读；鼠标休眠/离线 |
| `pnpm profile:smoke` | **`ok=true`**：1000→2000（回读 2000，`已应用到设备`）→1000（回读 1000）；`activeStatus=applied`；`deviceReadback=1000`；`backups=4` | **真机写入 + 回读**（执行后 probe 复核 1000 Hz） |
| `pnpm hub:open-smoke` | 本次未复跑（依赖网络与独立窗口；历史记录 2026-12-19 通过） | 未验证（本次） |

审查方法：源码/契约阅读（主进程服务、IPC/preload、渲染层页面、文档）+ 上述命令实测 + 用户数据文件核对（`%APPDATA%\KM Hub\profiles.json`、`profile-backups/`）。未改动任何源码，仅新增/修订 `docs/TEST-CHECKLIST.md` 与 `docs/QA-REPORT.md`。上表命令均在 22:58–23:10 的基线 `ddef1ad` 上执行；`profile:smoke` 为上一轮 QA 实测（23:04），本轮（23:15 起）按 lead 约定不再运行真机写入。

## 3. 真机验证与数据核对

| 项 | 结果 |
| --- | --- |
| 设备在线 | ATK RS7 RGB（USB 有线）在线；ATK Mouse 8K Dongle 在线但其鼠标 `online=false`（休眠/离线） |
| 键盘回报率写入（1000/2000，QA） | 基线前后一致为 1000 Hz；QA 复跑 `profile:smoke` 写入 2000 并恢复 1000，`s6:keyboard-probe` 复核 1000 Hz |
| 键盘回报率写入（4000/8000，lead 实机 2026-12-19） | lead 用 `--s6-keyboard-verify=4000 --confirm-write` 与 `--s6-keyboard-verify=8000 --confirm-write`：两次均 `verified=true`（before=1000 → 写入 → 回读 4000/8000 → 关闭并重开接口后重读 4000/8000 → 恢复 1000 → 回读 1000）；随后 `s6:keyboard-probe` 复核当前 1000 Hz。**四档均完成真机 E4**；QA 未独立复跑 4000/8000（按约定不运行真机写入） |
| 仍真机未验证（RS7） | 断电保持（`onboard_saved`）、灯光写入；effect 名称/量纲未确认；鼠标 Z1 全部 E3/E4 未做（离线） |
| 配置持久化 | `%APPDATA%\KM Hub\profiles.json`：1 个默认配置（`keyboard.polling_rate=1000`, `sync=applied`），默认/当前一致；`profile-backups/` 4 份备份 |
| 备份设置 | 当前 `onChange=true, periodic=true, intervalMinutes=60, retain=7`（曾由测试改为 60；默认 30） |
| Mock/真机区分 | `capability.test.ts`、`mock.test.ts` 为 Mock；`profile-service/store` 为伪键盘/伪身份；`keyboard-control.test` 伪传输；仅 `profile:smoke` 与 `s6:*-probe`、`keyboard:ui-smoke`、`hid:discover`、`identity:map`、`--s6-keyboard-verify` 触达真实设备；唯一真实写入能力为 RS7 回报率 |

## 4. 需求对照矩阵（总提示词 / v2 手册基线）

状态：✅ 已实现且已验证；🟡 已实现但未真机验证/待手工；🔄 集成中（在研）；❌ 未实现；⚠️ 有缺口/风险。

| 需求 | 状态 | 证据/说明 |
| --- | --- | --- |
| §3.1 设备能力真实性 | ✅/⚠️ | 真实写入仅 RS7 `keyboard.polling_rate`，四档（1000/2000/4000/8000）均完成真机 E4（F1 关闭；待证据文档/COMPATIBILITY 同步）；灯光/鼠标/其它只读；`writeAllowed` 为型号级（F12） |
| §3.2 自动化优先 + 用户自定义 | ⚠️ | 已实现自动保存/自动写入/自动备份/重连同步；自动切换与设备管理集成中 |
| §3.3 原厂 Hub 作为补充 | ✅ | 独立 BaseWindow + 隔离 Session + 来源/VID 白名单 + 浏览器回退；仅 ATK 一个 Hub |
| §4.1 键盘：回报率/灯光/按键映射/磁轴/宏 | ⚠️ | RS7 回报率四档读写已验证（1000/2000 QA；4000/8000 lead 实测，证据文档待同步）；灯光只读；按键映射/磁轴参数/固件信息未实现；普通机械键盘/无线键盘未支持；宏按需求不开放 |
| §4.2 鼠标：DPI/档位/回报率/按键映射/滚轮测试 | 🟡/❌ | Z1 身份与协议代码存在；鼠标离线，E3/E4 未做；DPI/映射/滚轮测试未实现；其余鼠标品牌未支持 |
| §4.3 按键映射（键盘/鼠标重分配、系统/媒体键） | ❌ | 无实现；仅演示页只读示意 |
| §4.4 宏 | ✅（不开放） | 无宏入口/编辑器，符合当前版本要求 |
| §5.1 自动检测/发现/首页展示 | ⚠️ | 4s 轮询发现；首页仅显示注册表已登记的键鼠型号（F3）；未登记键鼠不在首页/设备库 |
| §5.2 断开移除/保留资料/重连关联 | ⚠️/🟡 | 4s 轮询识别断开；配置/资料保留；重连 deviceKey 稳定；但首页保留卡片并标「未连接/休眠」而非移除（F14，需产品确认）；断连自动写入由单测覆盖，未真机手工复验 |
| §5.3 新设备连接页面切换 | ❌ | 仅更新当前设备键，不自动进入新设备页面（F13） |
| §5.4 设备名称（官方/自定义） | 🔄 | D1 集成中：`catalog/{store,service}.ts`、`device-catalog.ts` 与新测试在研，未接线/未计入基线 |
| §5.5 设备分组（CRUD/拖动/图标/颜色/折叠/排序） | 🔄 | D1 集成中（catalog store 已含分组/图标/颜色/折叠/排序；界面未验收） |
| §5.6 搜索（名称/分组/品牌/型号）+ 定位设置 | 🔄 | D1 集成中（search settings: autoExpand/autoOpen 已在 catalog 模块；界面未验收） |
| §6.1 每设备独立配置 | ✅ | `ProfileService/ProfileStore` 按 deviceKey 隔离；当前仅 RS7 有已验证能力 |
| §6.2 档案管理（CRUD/默认/应用关联/导入导出/数量上限） | ⚠️/🔄 | CRUD/默认/导入导出已实现并单测；应用关联集成中；**数量上限与调整未实现**（F4） |
| §6.3 游戏/应用前台自动切换 | 🔄 | P1/C2 波次一已交付 `automation/{profile-automation,controller}.ts` + `platform/foreground.ts` 与 39 项单测（`docs/PLATFORM-AUTOMATION.md`）；未接线，基线无界面入口 |
| §6.4 桌面默认配置/退出策略/手动切换 | 🔄 | 状态机已实现 desktop/keep/restore、桌面默认与手动覆盖（单测 13 项）；未接线；基线仅有档案「默认配置」 |
| §6.5 导入导出校验 | ✅/🟡 | 格式/版本/型号/能力/取值校验有单测；未做原生文件对话框手工测试（用户按 TEST-CHECKLIST F17–F20 测） |
| §6.6 备份（更改/定期、保留 7 可调、恢复确认） | ✅/🟡 | 实现+单测；恢复前自动备份；周期仅 15/30/60 三档（F8）；F16（达上限恢复最旧失败/目标被删）**已修复并经 QA 隔离复核通过**，待补单测 |
| §6.7 不跨电脑同步、不上传个人配置 | ✅ | 仅本地 `userData` JSON；无上传代码路径；导出需用户手动选择文件 |
| §7.1 自动保存 + 自动写入 | ✅（RS7 回报率） | `profile:smoke` 真机通过 |
| §7.2 写入安全（身份/型号/适配器/能力/权限） | ✅/⚠️ | 主进程重新解析身份 + 型号/能力门禁 + 回读 + 失败恢复；F12 见风险（F1 已关闭） |
| §7.3 离线修改/待同步/重连写入/失败保留 | ✅（逻辑+单测） | `profile-service.test.ts` 覆盖；真机断连手工测试见 TEST-CHECKLIST D6 |
| §7.4 配置状态区分 | ✅/⚠️ | 已应用/等待同步/同步失败/仅本机；`syncing` 未在界面显示（F10）；断开文案见 F9 |
| §8 适配器系统（导入确认/授权/撤销/网页 Hub 分析） | ❌ | 仅内置协议与 Hub 注册表；无导入/授权/网页分析 |
| §9 GitHub 资源中心（清单/校验/缓存/离线） | ❌/⚠️ | 无 GitHub 资源分发；官方图片资源仅白名单 CDN + 内存缓存（F5） |
| §10 更新系统（适配器自动；主程序确认） | ❌ | 无更新器 |
| §11 离线能力 | ⚠️ | 发现/身份/档案/备份/已验证设备写入离线可用；官方 Hub 与图片依赖网络；资源缓存未持久化（F5） |
| §12.1 多语言（zh-Hans/zh-Hant/en/ja） | ❌/🔄 | 设置存储已含 4 语言选项（`app-settings-store`），但界面文案 i18n 未实现/未接线；基线仅简体中文 |
| §12.2 主题（浅/深/跟随系统） | ✅ | `theme.tsx`：localStorage 持久化 + `prefers-color-scheme` 监听 + class dark |
| §12.3 开机自启动（默认关闭） | 🔄 | `platform/auto-start.ts` 封装+单测（6 项）完成；主进程/设置未接线；基线设置页“暂未开放” |
| §12.4 系统托盘/关闭最小化 | ❌/🔄 | 基线无 Tray、关闭即退出；`app-settings` 已含 `closeToTray`（默认 true）；托盘本身未实现，待接线/验证 |
| §12.5 后台运行（持续监测/更新检查） | ❌ | 无后台常驻（无托盘）；退出后停止监测 |
| §13 UI/UX | ✅/⚠️ | 简洁化完成；状态标签/短文案/演示标注；主界面无实现细节；F9 等轻微文案问题 |
| §14 技术架构（分层/协议与 UI 分离/typed IPC） | ✅ | main/preload/renderer 分层；Zod strict 契约；Renderer 不 import Node/electron/node-hid（ESLint） |
| §15 测试要求 | ⚠️ | 基线 114 单测（18 文件）+ smoke/只读 CLI；工作区另有在研新测试（automation/platform/catalog 等）；无组件测试/RTL/Playwright E2E；真机记录在本地 `HARDWARE-TEST-LOG.md` |
| §16 阶段与交付/安装包 | ⚠️ | S0–S5、S7（Hub 隔离）、C1 完成；S6 仅 RS7 回报率；S9（打包/稳定/干净环境安装）未完成 |

## 5. 缺陷、风险与建议

严重度：P1 高（发布前应处理/决议）；P2 中（功能或需求缺口）；P3 低（体验/文档/测试）。

### F1（P1，已解决）未验证的 4000/8000 档位向用户开放为可写

- 原问题（基线 `ddef1ad`）：界面/服务/档案/导入开放 1000/2000/4000/8000 四档，但真机 E4 只做过 1000/2000；4000/8000 未验证（`docs/s6-evidence/keyboard-hid-lighting-protocol.md` §7 与 `COMPATIBILITY.md` 当时均标为未确认）。
- 解决（lead 2026-12-19 实机）：`electron . --s6-keyboard-verify=4000 --confirm-write` 与 `--s6-keyboard-verify=8000 --confirm-write` 两次均 `verified=true`：before=1000 → 写入 → 回读 4000/8000 → 关闭并重开接口后重读 4000/8000 → 恢复 1000 → 回读 1000；随后 `s6:keyboard-probe` 复核当前 1000 Hz。**四档（1000/2000/4000/8000）均完成真机 E4**，F1 关闭。
- 复核边界：4000/8000 由 lead 实测、QA 未独立复跑（按约定不运行真机写入）；**文档已同步**（2026-12-19 23:45 核对）：`docs/COMPATIBILITY.md` 已写“E4 通过（四档）…4000/8000 见 §7.2.1”；`docs/s6-evidence/keyboard-hid-lighting-protocol.md` 已补 §7.2.1（4000/8000，由 lead 实测；完整日志本地 `tools/review/e4-4000-8000.log` 不公开）。
- 仍真机未验证：断电保持（`onboard_saved`）、灯光写入（effect 名称/量纲未确认）；鼠标 Z1 全部 E3/E4（离线）。

### F2（P2，修复中/待复核）设备库过滤隐藏未知/歧义设备，型号选择入口不可达

- 现象：`src/renderer/src/pages/library.tsx:40-41` 按 `view.kind === 'mouse' || 'keyboard'` 过滤；`src/renderer/src/lib/hub-view.ts:160` 中 `kind = candidate?.kind ?? null`；未知设备与歧义设备（无单一候选）`kind=null` → 被过滤，设备库看不到；“选择型号”按钮只对 `status='ambiguous'` 显示（`library.tsx:146`），该状态在当前过滤下永远不可达；未知设备也无法通过设备库确认型号。
- 影响：违反“单台设备识别失败不得影响其他设备/保持只读但可见”的意图；歧义兜底流程实质失效（当前 3 条规则 PID 唯一，所以是潜在缺陷）。
- 建议：设备库保留键鼠相关未知/歧义设备（例如按产品名/候选类型推断展示类别，或在设备库独立“待确认”区显示全部未知 HID）；不要用 `kind` 作为唯一展示过滤；确认 `Horizon`（kind=other）是否需要在设备库/兼容性中展示（若需要则单独分区）。

### F3（P2，修复中/待复核）首页与设备库只展示注册表已登记型号，未登记键鼠不出现

- 现象：`electron/main/hub/showcase.ts:83-84` 的 `deriveShowcaseEntries` 只遍历各 Hub 注册表的 `models`；`src/renderer/src/pages/devices.tsx:21` 仅过滤 showcase。因此未登记品牌/型号的真实鼠标或键盘即使被 HID 发现，也不会出现在首页（仅诊断页扫描可见）。
- 影响：与 §5.1“首页展示所有已发现的设备”及多品牌目标存在差距；用户换一只普通鼠标/键盘时首页“消失”，可能误判为未发现。
- 建议：将 HID 发现中未匹配注册表的键鼠（或全部未登记设备）以“未识别”卡片并入首页/设备库（只读、无原厂 Hub 时显示提示）；或至少在设备库增加“未登记设备”分区，并在文档/UI 明确说明支持范围仅 ATK 已登记型号。

### F4（P2）配置档案数量上限与用户调整未实现

- 需求 §6.2：“配置档案数量默认有限制，但允许用户调整”。代码 `electron/main/profile/store.ts` 只有名称长度限制（`PROFILE_NAME_MAX=24`），无档案数量上限/设置；`C1-PROFILES.md` §4 未提及；UI 无设置项。
- 建议：实现默认上限（如每设备 10 个）与设置项（范围与上限可调，结合设备存储/协议限制说明）；或由负责人明确将该项推迟并在文档标注“未实现”。

### F5（P2）离线资源缓存未持久化

- 现象：`electron/main/hub/asset-service.ts` 成功/失败缓存均在内存（30 分钟/30 秒）；应用重启后离线状态下官方产品图/Logo 无法命中缓存 → `failed` → 占位。
- 影响：需求 §9/§11“本地保留缓存；断网时使用已缓存资源”在官方图片资源层面未满足（不影响设备发现/控制，卡片仍以占位展示）。
- 建议：将成功的资源（data URL 或原始字节）持久化到 `userData` 资源缓存并带 TTL/版本键；失败回退占位保持；启动时先读本地缓存。

### F6（P2，集成中）D1 设备管理与 P1/C2 平台/自动切换尚未集成

- 现状（基线 `ddef1ad`）：无自定义名称/分组/排序/搜索；设置页“开机启动/最小化到托盘”为“暂未开放”；无托盘、无前台应用自动切换、无应用关联/退出策略；关闭窗口即退出应用。
- 当前进度（2026-12-19 23:20 工作区）：
  - **P1/C2 波次一已交付独立模块与单测**（`docs/PLATFORM-AUTOMATION.md`）：`platform/app-settings-store.ts`、`platform/foreground.ts`、`platform/auto-start.ts`、`automation/profile-automation.ts`、`automation/controller.ts` + 5 个测试文件共 39 项（`foreground` 5、`profile-automation` 13、`automation-controller` 5、`app-settings-store` 7、`auto-start` 6）；文档明确“尚未接入主进程/界面（波次二由 lead 接线）”。
  - **D1 设备管理**：`electron/main/catalog/{store,service}.ts`、`src/renderer/src/lib/device-catalog.ts`、新测试（`catalog-store`、`device-catalog`）与页面改动在研（未完成接线/验收）。
  - 工作区共享接线文件（`index.ts`、`ipc.ts`、`preload`、`contracts.ts`、页面）有未提交改动，处于集成中间态；未计入基线结论。
- 建议：集成后必须复跑全部门禁 + 新增界面/托盘/自启动/自动切换的真机或桌面验证（子项见 `TEST-CHECKLIST.md` 第 3、9 节）；托盘需单独实现与验证；`closeToTray` 默认开启需与“关闭即退出”的旧行为明确切换；开机自启动需真实注销/重启验证且默认关闭；自动切换需真实前台应用切换验证（后台不抢占、退出策略、手动覆盖、失败回退重试）。

### F7（P2）多个需求模块尚未开始/实现

- 适配器系统（§8：导入展示、一次确认长期授权、重大权限变化再确认、撤销、网页 Hub 分析生成与隔离）；GitHub 资源中心（§9：清单/哈希/本地缓存/离线/自动更新检查）；更新系统（§10：适配器自动 + 主程序确认）；多语言（§12.1：zh-Hant/en/ja）；Windows 安装包/干净环境安装（§16 阶段七）；非 ATK 品牌与普通键鼠功能（DPI/按键映射/磁轴/固件信息等，§4）。
- 这些是“最终成品”相对总提示词的显性缺口；建议在最终交付说明中明确列为后续阶段/未实现，不得在界面/文档宣称已支持。

### F8（P3）导入导出/备份的功能粒度

- 配置中心「导出」只导出当前配置（`profiles.tsx:208` 只传 `device.deviceKey`，未提供 profileId 选择，虽然后端 `exportProfileText` 支持）；无法从界面导出非当前档案。
- 备份间隔仅 15/30/60 三档固定值（需求称可自定义频率）；保留数量可 1–50；恢复为整库快照（不能单档案恢复）；`C1-PROFILES.md` 已如实声明。
- 建议：如时间允许，导出按钮加档案选择/每卡片导出；备份间隔增加自定义输入；文档保持“未包含”章节更新。

### F9（P3，修复中/待复核）设备详情断连状态文案不准确

- 位置：`src/renderer/src/pages/device-detail.tsx:87-88`：设备未连接且本地有值（即使 `sync` 已是 `applied`）就显示 `已保存，等待设备连接`（黄色 pending 样式）。此时并无待同步项，重连后也不会重写。
- 建议：按本地值实际同步状态显示：`已应用` 时显示 `未连接`（中性）；仅 `pending/failed` 时显示 `已保存，等待设备连接`。

### F10（P3，修复中/待复核）`syncing` 状态未在界面呈现

- 契约与 `profiles.tsx` 的 `STATUS_META` 含 `syncing`（同步中），但服务端不产生该状态（写入期间仅设备详情按钮显示“同步中…”）；存档状态在返回前保持旧值（pending/旧 applied）。
- 影响：与 §7.4“正在同步”状态的可视区分略有差距；无功能错误。建议写入开始时先置 syncing 并广播，或从 UI 中移除未使用状态以免误导。

### F11（P3，修复中/待复核）配置文件导入无大小限制且同步读取

- `electron/main/ipc.ts` `profileImport` 使用 `readFileSync` 读取用户所选文件后 `JSON.parse`，无大小上限；超大/恶意文件可导致主进程阻塞或内存压力（本地用户主动选择，风险低）。
- 建议：读取前 `stat.size` 限制（如 ≤256KB）并在协议层限制字段数量/长度；超过时提示“文件过大”。

### F12（P3）`writeAllowed` 为型号级，能力验证为能力级

- `identity/evidence.ts` 将 RS7 标为 `verified` → `identity:map` 返回 `writeAllowed=true`；但唯一真实写能力是 `keyboard.polling_rate`（且仅 1000/2000 验证，见 F1）。当前没有通用写入路径，写入口均按能力校验；`library/hub-view` 的 `readOnlyNote` 已说明“当前仅 RS7 回报率”。
- 风险：后续若新增 IPC/UI 时误用 `isWriteAllowed(modelId)` 作为整机写门禁会扩大权限。建议在文档/类型上强调能力级门禁；`identity:map` 输出可增补已验证能力清单（或保持只读语义）。

### F13（P3）新设备连接自动进入新设备页面未实现（§5.3）

- `src/renderer/src/state/hub-store.tsx:107-112` 仅在 showcase 变化时更新 `activeDeviceKey`，不改变路由；当前无“没有选择设备时自动进入新设备页面”的行为。
- 建议：D1 集成时一并实现：新增设备且当前未选择/路由为设备页时可自动打开其详情（不打断正在查看/操作其它设备的用户）；后台完成识别。若决定不做，请在交付说明标注偏差。

### F14（P3）设备断开后首页保留卡片 vs “从当前设备列表移除”（§5.2）

- 当前首页是按注册表型号的“设备目录”，RS7 拔出后卡片仍显示 `未连接`，Z1 休眠显示 `休眠`；设备资料/配置均保留、重连自动恢复关联（满足后半句）。与 §5.2“自动从首页当前设备列表移除”的字面要求不一致。
- 建议：由负责人确认产品语义（“保留卡片+状态”更利于管理，符合 G HUB/ATK 风格）；若接受，请在 README/STATUS 明确该设计取舍；若要求移除，则首页仅在连接/历史设备范围内显示。

### F15（P3）测试覆盖缺口

- 无组件级/RTL 测试、无 Playwright E2E；界面交互（新建/重命名/复制/删除/应用、恢复确认、导入导出对话框、设备库选择型号、原厂 Hub 开关）未自动化，只由 `ui:routes-smoke`/`keyboard:ui-smoke` 做加载与文本断言；`hub:open-smoke` 本次未复跑（网络依赖）。
- 真机覆盖 RS7 回报率四档（1000/2000 由 QA/lead；4000/8000 由 lead 实测）；鼠标、灯光写、断电保持未验证。
- 建议：最终交付前至少手工走完 `docs/TEST-CHECKLIST.md` 第 1–10 节；可在打包/稳定阶段补 Playwright（启动、连接 Mock、修改参数、导入导出、Hub 开关）与安全回归（不白名单 origin 拒绝、IPC sender 校验）。

### F16（P1，修复中/待复核）备份达到保留上限时恢复最旧备份失败且目标被删除

- 发现（lead 2026-12-19 实测）：配置中心备份数量达到保留上限（retain=7，列表 7 条）时，点最旧一条「恢复」→ 确认 → 提示 `备份不存在`；同时该旧备份被本次「手动」恢复前备份挤出并删除（按保留份数裁剪）。
- 根因（代码定位）：`electron/main/profile/service.ts:395-400` 的 `restore()` 先调用 `this.store.createBackup('manual')`；`electron/main/profile/store.ts:453-470` 的 `createBackup()` 写入新备份后立即 `pruneBackups(retain)`（`store.ts:499-505` 按 `createdAt` 降序保留最新 `retain` 份），把最旧的目标备份删除；随后 `restoreBackup(backupId)`（`store.ts:507-509`）因文件不存在抛出 `ProfileError('备份不存在')`，由 `guard` 捕获返回 `ok=false`，旧备份已丢失。
- 影响：数据保护关键路径失败——用户无法恢复所选最旧备份，且该备份被删除（数据损失）；当备份数 < 上限时不触发，因此当前 4 份备份的默认状态未暴露。
- 修复（exec-devices，工作区 2026-12-19 23:40 已落地）：`service.restore()` 改为先 `store.readBackup(backupId)`（不存在/损坏/版本不兼容即抛错，且不做任何修改），再 `createBackup('manual')`，最后 `applyBackup(payload)`（使用内存快照，不再按 id 读文件）；失败路径不创建新备份、不删除既有备份。`store.restoreBackup()` 也改为 read→apply（未再被 service 调用）。
- **QA 隔离复核（2026-12-19 23:45，临时目录 + 伪身份/伪键盘；未触真实设备与 `%APPDATA%\KM Hub`；脚本在系统临时目录运行并清理）**：
  - A 达上限（retain=2，已有 2 份）恢复最旧：`ok=true`，提示 `已恢复备份，等待设备连接`；恢复值 1000（pending）；备份数保持 2；**无 `备份不存在`**。所选最旧文件在成功恢复后被新的恢复前备份按保留策略挤出（`targetStillListed=false`）——恢复结果正确；若产品要求目标文件也保留，需另行从裁剪中排除目标（非阻断）。
  - B 目标不存在：`ok=false`，`备份不存在`；既有备份 2 份完整、列表不变（未新增恢复前备份）。
  - C 目标损坏：`ok=false`，`备份文件损坏，无法恢复`；既有备份 2 份完整、列表不变。
  - D 版本不兼容：`ok=false`，`备份版本不兼容，无法恢复`；既有备份 2 份完整、列表不变。
  - E 未达上限（retain=7，3 份）恢复最旧：`ok=true`；备份 3→4；目标仍保留；恢复值 1000。
- 遗留：`tests/` 尚无“达上限恢复最旧 / 失败不删备份”的自动化用例（建议 exec-devices 补单测）；工作区修复未提交，最终验收随集成复跑 `pnpm test`。
- 状态：**已解决（QA 隔离复核通过）**；待补单测并随最终提交。

### 待最终验收复核（lead 2026-12-19 23:28 已交 exec-devices 修复的体验项）

以下项已交 exec-devices 修复/集成，最终验收逐项复核并更新状态：
1. **F16 备份达上限恢复**——已修复并经 QA 隔离复核通过（2026-12-19 23:45）；待 exec-devices 补单测（达上限恢复最旧/失败不删备份）并入最终提交。
2. 档案状态标签简化（当前/默认/已应用/仅本机）——复核不再出现多余/冲突标签（如并排「已确认+未确认」类）。
3. 备份列表噪声——复核备份条目仅保留必要信息（时间/原因/恢复）。
4. 灯光原始值标注——复核只读原始值标注清晰且不暴露实现细节（符合 UI 文案规范）。
5. 重复的「打开原厂 Hub」入口——复核详情页/卡片/标题栏不再重复提供同一入口。
6. 侧栏品牌重复——复核侧栏设备项不重复显示品牌信息。
7. 设备库「已确认+未确认」并排与 F2/F3 可见性——复核标签不冲突、未知/歧义/未登记键鼠按最终设计可见（F2/F3 状态随之更新）。
8. F9（断连状态文案）、F10（同步中状态）、F11（导入大小限制）——按修复结果更新为已解决/待办。

## 6. 代码/契约审查要点（非缺陷）

- 写入门禁：`KeyboardControlService.requireVerifiedKeyboard` 由主进程重新解析身份；`writeReportRate` 仅接受 `keyboard.polling_rate` 与合法档位；`ProfileService` 只登记 `VERIFIED_CAPABILITIES` 中的能力。Renderer 传入的 deviceKey/capability 均被主进程校验；导入配置不会绕过写入验证（先成为 `pending`，仅经 `writeReportRate` 写）。未发现绕过路径。
- 安全边界：Renderer 不直接 import Node/electron/node-hid（ESLint 规则）；preload 只暴露固定方法；IPC 入参/返回经 Zod strict 校验；原厂 Hub 使用独立内存 Session + 无 preload 的 WebContentsView + 来源/VID 白名单 + 外链白名单。
- 持久化：`profiles.json` 原子写入（tmp+rename）；损坏文件改名 `.corrupt-<ts>` 后回退空状态；备份保留份数裁剪；备份/恢复版本校验；`app-settings`/`catalog`（在研）同类模式。
- 并发/重试：`KeyboardControlService` 串行队列 + 写入后 12s 内重开重试回读 + 失败最多两次恢复；`ProfileService` 的 `setValue/activate/restore` 依赖该串行，重复点击由界面 `busy` 禁用。
- 文档一致性：`README`、`docs/STATUS.md`、`docs/COMPATIBILITY.md`、`docs/C1-PROFILES.md` 与 `ddef1ad` 实测一致（114/114、profile:smoke、9 页 smoke）；`HARDWARE-TEST-LOG.md` 为本地不公开文件；`docs/TEST-CHECKLIST.md` 与本报告为 QA 新增。

## 7. 建议处理顺序（发布前）

1. **F1/F16 已解决**：F16 隔离复核通过，建议 exec-devices 补单测（retain 达上限恢复最旧成功、失败不删既有备份）并随最终提交；F1 文档已同步（最终验收核对 README/STATUS 表述一致）。
2. **集成 D1 与平台波次二** 后全量复跑：`typecheck/lint/test/build/smoke/ui:routes-smoke/keyboard:ui-smoke/hub:open-smoke` + 新增模块测试 + 托盘/自启动/自动切换/设备管理的手工验证；同步核对 `docs/s6-evidence/keyboard-hid-lighting-protocol.md` §7 与 `COMPATIBILITY.md` 已更新四档 E4（F1 文档一致）；更新 `STATUS/README/TEST-CHECKLIST`。
3. **F2/F3 可见性**（已交 exec-devices 修复）：复核未识别/未登记键鼠在设备库/首页的可见性与“已确认/未确认”标签；更新 F2/F3 状态。
4. **F4/F5**：配置数量上限与调整；离线资源持久缓存（按最终范围决定实现或列“未实现”）。
5. **F6/F7**：按最终成品范围决定托盘/多语言/适配器/资源中心/更新/打包；未实现项在交付说明中逐条列明（不得宣称支持）。
6. 复核待复核项 2–8（F9/F10/F11 等）；其余低优先级 F8–F15 按时间处理。

## 8. 复验清单（架构/集成完成后）

- [ ] 门禁：`pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm smoke`
- [ ] 界面：`pnpm ui:routes-smoke`（页数随新页面增加）、`pnpm keyboard:ui-smoke`；若有新页面/新路由需更新期望列表
- [ ] 真机只读：`hid:discover`、`identity:map`、`s6:keyboard-probe`、`s6:mouse-probe`
- [ ] 真机写入：`profile:smoke` 仅 lead 授权时运行；四档（1000/2000/4000/8000）证据文档与 COMPATIBILITY 已同步；如新增能力/档位补验收记录
- [x] **F16 备份上限恢复**：QA 隔离复核通过（2026-12-19 23:45，临时目录；A–E 场景）；待 exec-devices 补单测并随最终提交
- [ ] 待复核项 2–8（状态标签/备份列表/灯光标注/重复入口/侧栏品牌/设备库可见性 F2/F3/F9/F10/F11）
- [ ] 原厂 Hub：`pnpm hub:open-smoke`（需网络）
- [ ] 手工：`docs/TEST-CHECKLIST.md` 第 1–10 节（含第 3 节 D1、第 9 节 J–O 集成后/待实现项）
- [ ] 文档：`STATUS`、`README`、`COMPATIBILITY`、`C1-PROFILES`、`TEST-CHECKLIST` 与最终行为一致；未实现项列表更新
- [ ] 提交：最终 diff 审核；`git status` 干净；`origin/main` 与本地 HEAD 一致

## 9. 交付物与公开边界

- 本报告 `docs/QA-REPORT.md` 与 `docs/TEST-CHECKLIST.md` 未提交；请负责人决定是否随最终提交公开（二者不含密钥、抓包、设备路径/序列号；含内部风险清单）。若仅内部保留，请加入 `.git/info/exclude`；用户测试清单通常建议随仓库公开。
- QA 未改动源码、未提交、未推送；当前工作区还有其它 agent 的未提交集成改动，提交时请与 QA 文档一并处理。
- 任务状态：`task-4` 保持 `in_progress`；rev2 已更新 F1（已解决）与 F16（P1，修复中待复核）及相关清单；待 D1 与平台波次二接线完成、lead 通知后，QA 复跑最终验收、更新本报告与清单终版，再标记完成。
- 真机操作记录：首轮 QA 在 22:58–23:10 执行过 `profile:smoke`（1000→2000→恢复 1000，备份 4 份）与只读探测；23:15 起本轮未运行任何真机写入命令；lead 于 2026-12-19 实机补验 4000/8000 两档并复核 1000 Hz；QA 未独立复跑 4000/8000。F16 在系统临时目录 + 伪身份/伪键盘上复核（不触真实设备与真实用户数据）。最终验收的真机写入由 lead 授权后执行或由用户按清单手工执行。
