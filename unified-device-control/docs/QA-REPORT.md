# QA 报告（终版）：KM Hub 最终验收

> 版本：**终版 v1.0** · 2026-12-20 11:48（Asia/Shanghai）· 审查人：`qa`（品保）
> 代码基线：**产品代码 `8605d3864ca6c120cd33c4c17b12535be0ba9a9f`**；`resources:ui-smoke` 陈旧断言修正由 lead 在 `electron/main/index.ts` 完成（仅测试断言，产品代码未变；lead 随后提交为新 HEAD；产品行为与 `8605d38` 一致）。QA 仅修改 `docs/QA-REPORT.md` 与 `docs/TEST-CHECKLIST.md`，**未改源码、未提交/推送**。
> 最终安装包：`release/KM-Hub-Setup-0.1.0.exe`（HEAD `8605d38`）129,851,192 B、sha256 `72344fb59b25bf9ac0ab0fcb44b9780a5b3394da312e3ecc7505a17e5d17d9aa`、未签名（QA `Get-AuthenticodeSignature` = NotSigned，2026-12-20 11:30 核对）；`docs/BUILD-RELEASE.md` §6.9 已记录 researcher 实测：安装/只读探针/自启动开→关/卸载（自启动开与关）Run 清理/数据保留/重装再注册均通过；旧 `f4a438e` 包 `e24b64cc…`（§6.8）已被取代。
> 真机/数据说明：本轮 QA 全部使用 `--data-dir` 临时目录；未触及 `%APPDATA%\KM Hub` 真实数据；`profile:smoke` 写入 2000 并恢复 1000，随后 `s6:keyboard-probe` 复核 1000 Hz；隐藏测试实例及临时目录测试后清理；当前无 KM Hub/QA electron 进程。

## 1. 结论摘要

- **核心交付、全部门禁与真机闭环通过**：`typecheck`/`lint`/`test` **313/313（40 文件）**/`build`/`smoke`/`ui:routes-smoke`（9 路由，0 控制台错误）/`keyboard:ui-smoke`/`catalog:ui-smoke`（20/20）/`catalog:persist-check`/`resources:ui-smoke`（**14/14，exit 0**）/`resources-smoke-verify`/`resources:check`/`hid:discover`/`identity:map`/`s6:keyboard-probe`/真机 `profile:smoke`/`hub:open-smoke` 均通过；侧栏设备项行为与四语言切换经 QA CDP 实测通过；最终安装包安装/探针/自启动清理/卸载/数据保留经 researcher 实测通过（§6）。
- **G2 门禁断言已关闭**：`resources-card-fields` 由 lead 修正为校验 `最近检查/尚未检查/检查更新`（不再要求已移除的“当前版本”；产品代码未变）；QA 重建后复跑 `resources:ui-smoke --data-dir=<临时>` → **14/14、exit 0、consoleErrors=[]**；`resources-smoke-verify` exit 0、`resources:check` 正常。
- 已解决的关键 P1：**F1**（四档 1000/2000/4000/8000 真机 E4，lead 实机补验 4000/8000，证据/兼容矩阵已同步）；**F16**（备份达保留上限时恢复最旧失败/目标被删，恢复顺序已改为先读入内存；新增 3 项服务回归测试 + store 测试；QA 在临时目录 A–E 场景复核通过）。
- 已复核关闭：F2（设备库全量 HID + 其他 HID 折叠 + 支持标签，未知/歧义可见；F2 关闭）、F9（断连/等待/失败文案分态）、F10（移除 `syncing` 状态）、F11（导入 ≤256KB/≤50 字段）、preload zod-JIT 吞事件、路由动画阻塞、D1 搜索重复列表、灯光原始值标注、重复“打开原厂 Hub”、侧栏品牌重复、备份列表/保留份数/标签精简、资源卡重复版本行/“已是最新”、automation 文案去重、侧栏设备项进入各自设备页（QA CDP 实测）。
- 已关闭：**G1** 自启动开启时卸载 Run 项残留（`8605d38` 修复；researcher §6.9 实测：卸载后 Run 无 `electron.app.KM Hub`、其他 Run 项未动、数据保留；重装按 autoStart:true 再注册）；**G2** 资源 UI smoke 陈旧断言（lead 修复，QA 复跑 14/14 exit 0）。
- 仍开放/部分：F3 首页未登记键鼠不显示（设备库已全量，首页为设计限制，部分解决）；F4 配置档案数量上限与调整未实现；F5 官方产品图/Logo 离线缓存仍为内存；F8 备份间隔仅 15/30/60、导出仅当前、整库恢复；F12 `writeAllowed` 型号级语义；F13 新设备自动进入页面未实现；F14 断开后首页保留卡片（设计取舍）；G3 适配器“自动下载/自动安装”与数字签名未按需求实现；G4/G5 若干未验证/限制。
- **评分：85/100**（相对总提示词全部要求；对当前已交付范围为高质量、但未达全部需求）。**验收结论：通过（附已知限制与未验证项，见 §7/§8）**：全门禁绿、最终安装包验收通过、F1/F16/G1/G2 关闭；无未关闭的阻断缺陷；发布说明须列明已知限制/未验证项，负责人对 §5.2 仍开放项与 §7 未验证项作出接受/后续排期决定。
- 用户手工测试清单（终版）：`docs/TEST-CHECKLIST.md`（A–P 共约 120 项，6 列表格；实际结果/通过栏留空）。

## 2. 最终门禁结果（产品代码 `8605d38` + 资源 smoke 断言修正；2026-12-20 11:18–11:40 实跑）

| 命令/项 | 结果 | 性质/备注 |
| --- | --- | --- |
| `pnpm typecheck` | 通过（0 error） | 静态 |
| `pnpm lint` | 通过（0 error） | 静态 |
| `pnpm test` | **313/313 通过，40 个测试文件** | 单元/集成；Mock + 协议向量 + 伪键盘/伪身份/fake fetch |
| `pnpm build` | 通过；renderer 1,716.23 kB | 构建 |
| `pnpm smoke` | `SMOKE_OK`，crashed=false | Electron 启动自检 |
| `pnpm ui:routes-smoke` | 9 路由全 ok（顶层 ok）；`consoleErrors: []`；exit 0 | 真实渲染进程逐页加载 |
| `pnpm keyboard:ui-smoke` | ok=true；真实读到 1000 Hz；`灯光（原始值）只读模式4速度127颜色255,0,0亮度100` | 真实设备只读 + 真实 IPC |
| `catalog:ui-smoke --data-dir=<临时>` | exit 0；**20 项检查全 ok**（输出含顶层 ok 共 21 个 `ok:true`） | 真实窗口 + 临时数据；D1 UI 全流程 |
| `catalog:persist-check --data-dir=<同>` | exit 0；`ok=true`：分组「竞技」、`我的 RS7`、autoExpand=false/autoOpen=true、折叠/归属/`sidebarDup=false` | 重启持久化 |
| `resources:ui-smoke --data-dir=<临时>` | **exit 0；14/14 通过；consoleErrors: []**（lead 修正 `resources-card-fields` 陈旧断言后 QA 重建复跑；修正前 13/14、唯一失败为该断言；产品代码未变） | 资源卡 + 适配器导入/确认/撤销/重确认全流程通过 |
| `resources-smoke-verify --data-dir=<同>` | exit 0；`ok=true`；`atk.example-adapter` 重启后 authorized/effective | 重启持久化 |
| `resources:check --data-dir=<临时>`（真实网络） | exit 0；`ok=true`、`已是最新`、online=true、cached=false、indexSha256 `874d410e…`、adaptersAvailable=0、updates=up-to-date、version 0.1.0 | 真实 raw 可达 |
| `hid:discover` | readOnly=true，6 设备 / 23 接口 | 真实设备只读 |
| `identity:map` | RS7 `writeAllowed=true`；Z1/Horizon/3 台未知 false | 真实设备只读 |
| `s6:keyboard-probe` | 回报率 **1000 Hz**；灯光 effect=4/speed=127/RGB 255,0,0/brightness=100 | 真实设备只读 |
| `profile:smoke --data-dir=<临时>`（授权真机写入一次） | **ok=true**：before 1000 → 2000（`已应用到设备`，回读 2000）→ 1000（回读 1000）；`activeStatus=applied`；`deviceReadback=1000`；backups=2；随后 probe **1000 Hz** | 真机写入+回读+恢复；参数 `--data-dir` 在 smoke 中生效（app.setPath userData） |
| `hub:open-smoke`（真实网络） | `ok=true`：独立窗口 `embedState=verified`、`https://hub.atk.pro/`、`loading→ready→idle`、`closedPhase=idle` | 依赖网络/独立窗口 |
| 侧栏设备项 CDP 实测（`8605d38`，隐藏窗口、temp data） | 键盘项→主区仅 RS7（无 Mouse 名；含回报率 1000 Hz、灯光原始值）；鼠标项→主区仅 `ATK Mouse 8K Dongle`（无 RS7、无写入控件）；返回→“我的设备” | QA 独立验证新修复；`main.innerText` 断言 |
| i18n CDP 实测（`f4a438e` 构建，§3） | 四语言即时切换（`window.__qaMarker` 不丢失）、`html lang` 切换、重启前无需刷新；en 页面仅允许的官方名/连接描述/语言原生名/真实产品名残留；切回 zh-Hans 持久化 | `8605d38` 相对 `f4a438e` 仅改 App/sidebar/installer/docs，未改 i18n 文件；结论沿用 |
| 最终安装包 | `release/KM-Hub-Setup-0.1.0.exe` = 129,851,192 B、sha256 `72344fb5…`（11:17）；未签名；`BUILD-RELEASE.md` §6.9：安装/只读探针/UI 修复/自启动开→关/**卸载（自启动开）Run 清理**/数据保留/重装再注册/最终卸载均通过（§6） | QA 核对哈希/大小/签名；安装卸载引用 researcher §6.9 |

`profile:smoke` 前/后使用 `--data-dir` 临时目录；真实 `%APPDATA%\KM Hub` 未被本轮 QA 修改；设备已恢复 1000 Hz。

## 3. 真机与 i18n 验证记录

### 3.1 真实设备

| 项 | 结果 |
| --- | --- |
| ATK RS7 RGB 回报率（四档） | 1000/2000：QA 本轮 `profile:smoke` 真机写入 2000→恢复 1000 并通过 probe 复核；4000/8000：lead 2026-12-19 用 `--s6-keyboard-verify=4000/8000 --confirm-write` 实测 `verified=true`（写→回读→关重开接口重读→恢复 1000→回读 1000），probe 复核 1000；证据文档 §7.2.1 与 `COMPATIBILITY.md` 已同步四档；QA 未独立复跑 4000/8000 |
| 灯光 | 只读：模式 4、速度 127、RGB 255,0,0、亮度 100（probe 与 UI 一致）；无写入 |
| 鼠标 Z1 | 离线（`online=false`），E3/E4 未做；只读展示；无写入 |
| 其它 HID | 6 设备/23 接口；仅 RS7 writeAllowed=true |
| 本轮真机写入 | 仅授权的一次 `profile:smoke`（1000→2000→1000），无其它真机写入；测试后 probe 1000 Hz |
| 断电保持/灯光写入 | 未验证；文档/清单已列明 |

### 3.2 i18n（四语言；`f4a438e` 构建，QA CDP 实测）

- 启动：`--data-dir=<temp> --hidden --remote-debugging-port=9333`；CDP 连接后展开侧栏、逐页点击并读取 `document.body.innerText` 与 `html lang`。
- 切换：`updateSettings({language})` 依次 en→ja→zh-Hant→zh-Hans；页面 marker `window.__qaMarker` 始终存在（未重载）；lang 分别为 en/ja/zh-Hant/zh-Hans；页面文案即时变化；结束后 `app-settings.json` 保存 `zh-Hans`（重启持久化）。
- en 全页 CJK 残留（与允许项一致）：Devices/Profiles/Mouse/Magnetic keyboard 零中文；Library：`烈空`、`经`、`无线接收器`（官方型号/连接描述）；Vendor Hub：`有线`、`烈空`、`经`、`无线接收器`；Settings：`简体中文`、`繁體中文`、`日本語`（语言原生名）；Diagnostics：`电脑音箱`（真实 HID 产品名）；Device detail：`有线`（官方连接描述）。**无其它中文残留。**
- ja：首屏 `デバイス…` 文案正常；zh-Hant：`已連線/裝置/原廠 Hub/設定檔…` 正常；zh-Hans 返回中文。
- 未由 QA 目视：日期/数字本地化（单测/Intl 覆盖，用户清单 K4）、托盘菜单真实点击（BitDock 限制，K7）。
- 已知限制：主进程消息仍 zh-Hans，渲染层映射已知消息、未知回退原文；官方型号/连接描述/真实 HID 产品名/语言原生名不翻译；托盘菜单代码随语言（真实点击未验证）。

## 4. 需求对照矩阵（总提示词 / 已确认基线，`8605d38`）

状态：✅ 已实现且已验证；🟡 已实现但部分未真机/待手工；⚠️ 有缺口/需注意；❌ 未实现；🔄 不适用（无）。

| 需求 | 状态 | 证据/说明 |
| --- | --- | --- |
| §3.1 设备能力真实性 | ✅/⚠️ | 真实写入仅 RS7 `keyboard.polling_rate` 四档（1000/2000 QA；4000/8000 lead 实测，证据同步）；灯光/鼠标/其它只读；适配器授权 ≠ 写入；F1 关闭；F12 型号级 `writeAllowed` 语义仍为 P3 |
| §3.2 自动化优先 + 用户自定义 | ✅/🟡 | 自动保存/自动写入/自动备份/重连同步/前台自动切换/启动自动检查均已接线；自动切换/自启动/关闭到托盘/搜索行为可在设置/配置中心关闭或自定义；自启动默认关闭；自动切换默认开启但无关联不轮询；未知失败冷却仅单测 |
| §3.3 原厂 Hub 作为补充 | ✅ | 独立 BaseWindow + 隔离内存 Session + WebContentsView；来源/VID 白名单；无 preload/Node/私有 IPC；外部浏览器回退；`hub:open-smoke` 通过；ATK 桌面客户端自动拉起未实现（不宣称） |
| §4.1 键盘（回报率/灯光/映射/磁轴/固件/宏） | ⚠️ | RS7 回报率四档真机通过；灯光只读；按键映射/磁轴参数/固件信息未实现；其它键盘/无线键盘未支持；宏按需求不开放 |
| §4.2 鼠标（DPI/档位/回报率/映射/滚轮测试） | ⚠️/❌ | Z1 身份与协议代码存在；鼠标离线，E3/E4 未做；DPI/映射/滚轮测试未实现；其它品牌未支持；演示页仅虚构数据 |
| §4.3 按键映射（键鼠重分配、系统/媒体键） | ❌ | 无实现；仅演示页示意 |
| §4.4 宏 | ✅（不开放） | 无宏编辑器/录制/执行入口，符合当前版本要求 |
| §5.1 自动检测/发现/首页展示 | ✅/⚠️ | 4s 轮询发现全部 HID；首页展示**已登记**键鼠卡片；设备库展示全部真实 HID（其他 HID 折叠）；未登记键鼠不在首页（F3 部分解决，限制已文档化） |
| §5.2 断开移除/保留资料/重连关联 | 🟡/⚠️ | 断开检测 4s；资料/配置保留；重连状态恢复、配置自动写入由单测/清单覆盖；首页保留卡片标“未连接/休眠”而非移除（F14 设计取舍，待产品确认） |
| §5.3 新设备连接页面切换 | ❌ | 未实现自动进入新设备页面（F13）；新设备会在设备页/侧栏出现，后台继续识别；请产品确认 |
| §5.4 设备名称（官方/自定义） | ✅ | D1：自定义名 ≤24、留空恢复官方；卡片/侧栏/标题栏/详情/设备库/搜索一致；身份/兼容性不变；`catalog:ui-smoke`+persist 通过；QA 侧栏 CDP 仅显示各设备（主区正确） |
| §5.5 设备分组（CRUD/拖动/图标/颜色/折叠/排序） | ✅/🟡 | 分组 CRUD、10 图标/8 颜色、≤16 字、唯一、≤30 组；设备单归属；拖拽排序/移动；折叠覆盖；删除移至未分组；UI smoke/persist；**真实鼠标拖拽未自动化**（lead 手工验证/用户清单 C5） |
| §5.6 搜索（名称/分组/品牌/型号）+ 定位设置 | ✅ | 搜索全部字段；结果无重复列表；分组命中列出分组+设备；autoExpand 默认开、autoOpen 默认关、设置页可调并持久化；定位/高亮/自动打开详情；`catalog:ui-smoke` 通过 |
| §6.1 每设备独立配置 | ✅ | `ProfileService/ProfileStore` 按 deviceKey；每设备独立档案；当前仅 RS7 已验证能力 |
| §6.2 档案管理（CRUD/默认/关联/导入导出/数量上限） | ⚠️/🔄 | 新建/重命名/复制/删除/设为默认/应用/导入导出/校验全实现+测试；配置数量上限与调整未实现（F4，P2） |
| §6.3 游戏/应用前台自动切换 | ✅/🟡 | `AutomationRuntime`+状态机；真实 RS7+Notepad 验证：app-linked 2000、self 跳过、未关联/任务栏 exit-desktop 1000、手动覆盖保持/释放、关闭停轮询、重启持久化、--hidden 生效；失败回退/10s 冷却/keep/restore 由单测；仅 RS7 真机、安装版未复验 |
| §6.4 桌面默认/退出策略/手动切换 | ✅/🟡 | 桌面默认配置可选；`desktop` 真实验证；`keep`/`restore` 状态机单测（用户清单 J14/J15 可手工）；手动应用保持到前台变化；手动切换产生 1 次更改备份；自动切换不产生备份 |
| §6.5 导入导出校验 | ✅/🟡 | 格式/版本/型号/能力/取值校验；≤256KB、≤50 字段；导出不含 HID 原始报文/路径/序列号；默认目录“文档”（代码+文档；真实文件对话框人工路径未由 QA 确认） |
| §6.6 备份（更改/定期、保留 7 可调、恢复确认） | ✅/🟡 | 更改/定时备份；保留 1–50 显式保存；列表默认 5 条+展开；恢复确认/取消；恢复前自动备份；F16 已修+3 回归测试+store 测试，QA 临时目录 A–E 通过；整库恢复、间隔仅 15/30/60、达上限时旧目标文件被新恢复前备份替换但内存恢复成功（按保留策略） |
| §6.7 不跨电脑同步、不上传个人配置 | ✅ | 仅本地 `userData`；无上传/无 GitHub 登录/Token；导出/导入需用户选文件；卸载保留数据 |
| §7.1 自动保存 + 自动写入 | ✅（RS7 回报率） | `profile:smoke` 真机通过；自动切换写入经 `activateForAutomation` 回读确认 |
| §7.2 写入安全（身份/型号/适配器/能力/权限） | ✅/⚠️ | 主进程重新解析身份；能力/型号门禁；回读；失败恢复/回退；适配器授权不影响写入；F12 `writeAllowed` 型号级但无绕过路径（能力级门禁在各写入口生效） |
| §7.3 离线修改/待同步/重连写入/失败保留 | ✅/🟡 | 服务+单测覆盖（pending/failed/重连自动写/失败保留/重试）；真实断连手工步骤见清单 D8/F23；自动切换离线本地切换由单测 |
| §7.4 配置状态区分 | ✅/🟡 | 已应用/等待同步/同步失败/仅本机（非当前/空）；`syncing` 持久状态已移除；写操作期间详情显示“同步中…”；断连文案按 pending/failed 分态（F9/F10 关闭） |
| §8 适配器系统（导入确认/长期授权/撤销/网页分析） | ✅（最小）/❌ | 声明式 JSON manifest（≤64KB、未知字段/verified/非内置 driver 拒绝、内置 driver 白名单）、预览确认、长期授权、撤销/重授权、权限/哈希变化需确认、更新/回滚（单测）、持久化；**网页 Hub 分析自动生成适配器暂缓（X1）**；不执行第三方代码；示例模板不匹配真实设备 |
| §9 GitHub 资源中心（清单/校验/缓存/离线） | ✅/🟡 | `resources/index.json`（raw.githubusercontent.com，备 jsdelivr）；sha256/大小校验；`userData/resource-cache` 持久缓存（current/previous、64MB、损坏回退）；真实 raw 200 且 sha 一致；真实断网/大文件/代理未测；TOFU（索引与文件同源、无签名）；`resources[]` 未被客户端消费；`adapters/releases` 当前为空 |
| §10 更新系统（适配器自动；主程序确认） | ⚠️/🟡 | 主程序：自动检查（8s+6h）、下载需显式点击、打开需二次确认；无真实发布包，未端到端验证；**适配器更新：启动/手动检查；下载/安装需用户点击（非自动下载/自动安装，与 §10.1 确认策略有差距，G3）；无数字签名/公钥（仅 sha256+权限确认+回滚），TOFU 风险** |
| §11 离线能力 | ✅/🟡 | 发现/身份/配置/备份/导入导出/已验证设备写入/自动切换离线可用；资源中心缓存与离线回退（单测）；真实断网未实测；官方 Hub 页面与产品图（内存缓存）依赖网络；离线重启产品图可能占位（F5） |
| §12.1 多语言（zh-Hans/zh-Hant/en/ja） | ✅/🟡 | 503 键四语言字典，全部页面接线；语言选择器即时切换+持久化；QA CDP 四语言实测；允许残留项见 §3.2；主进程消息仍 zh-Hans（渲染层映射，未知回退原文）；托盘菜单语言代码/单测（真实点击未验） |
| §12.2 主题（浅/深/跟随系统） | ✅ | `theme.tsx` localStorage + prefers-color-scheme + class dark；截图/实测通过 |
| §12.3 开机自启动（默认关闭） | ✅/⚠️ | 默认关；设置页真实开关；安装版 Run 项 `electron.app.KM Hub` + `--hidden` 开→有/关→无；启动同步；**开启自启动时卸载 Run 清理：修复已实测通过（G1 关闭，§6.2：卸载后 Run 无 KM、数据保留、重装再注册）**；**真实登录后自启未测试** |
| §12.4 系统托盘/关闭最小化 | ✅/🟡 | TrayController 创建成功、四语言菜单、失败降级；关闭→隐藏到托盘（4 进程存活）/第二实例恢复/`--hidden`/`closeToTray=false` 真退出；单实例锁；**托盘菜单真实点击/图标位置未验证（BitDock 接管通知区域）** |
| §12.5 后台运行（监测/更新检查） | ✅/🟡 | 关闭到托盘/`--hidden` 后 HID 监测、自动切换继续；8s 启动自动检查实跑；6h 周期未实跑；退出（closeToTray=false 或托盘退出）停止；托盘菜单“退出”真实点击未验（等价路径已验） |
| §13 UI/UX | ✅/⚠️ | 简洁文案规范；短状态标签/无实现说明；演示数据标注；重复入口/品牌/版本行/自动切换文案/备份噪声/标签精简已修；F9/F10 关闭；仍有少量已知限制（F4/F5等为功能缺口，非文案） |
| §14 技术架构（分层/协议与 UI 分离/typed IPC） | ✅ | main/preload/renderer 分层；Zod strict IPC；Renderer 不 import Node/electron/node-hid（ESLint）；适配器/资源/更新/自动化/i18n 模块化；无第三方代码执行 |
| §15 测试要求 | 🟡 | 313 单测/40 文件 + smoke/CLI（routes/keyboard/catalog×2/resources×2/check/hub/profile/probes，全部通过；G2 修复后 `resources:ui-smoke` 14/14）；无组件 RTL/Playwright E2E；拖拽/文件对话框/托盘点击/真实登录自启未自动化；真机记录在本地 HARDWARE-TEST-LOG/BUILD-RELEASE |
| §16 阶段与交付/安装包 | ✅/⚠️ | S0–S9 主要交付；最终 NSIS 包已重打（11:17，`72344fb5…`）；f4a438e 包安装/卸载/探针/托盘/自启动实测（researcher §6.8），8605d38 最终包待验收回填；**干净机器/全新用户/交互式向导/升级/降级/per-machine/portable 未验证；未签名；Web Hub 分析暂缓；仅 ATK RS7 回报率真实可写** |

## 5. 已修复项复核

### 5.1 已关闭/已解决（含证据）

| 项 | 复核结果 | 证据 |
| --- | --- | --- |
| **F1** 4000/8000 未验证却开放 | **已关闭（已解决）** | lead 2026-12-19 实机 `--s6-keyboard-verify=4000/8000 --confirm-write` 两次 `verified=true`（写→回读→关重开接口重读→恢复 1000→回读 1000），probe 1000；`COMPATIBILITY.md` 已写“E4 通过（四档）…§7.2.1”；证据文档 §7.2.1 已补；QA 复跑 1000/2000；QA 未独立复跑 4000/8000 |
| **F16** 备份达上限恢复最旧失败/目标被删 | **已关闭（已解决）** | `profile/service.ts` restore 改为 `readBackup()`（校验/读入内存，失败即抛、不改状态）→ `createBackup('manual')` → `applyBackup(payload)`；`store.readBackup/applyBackup` 新增；`profile-service.test.ts` 新增 3 项回归（retain=2 满、retain=1 唯一、目标不存在列表不变）+ `profile-store.test.ts` 的 readBackup/applyBackup 校验；QA 早前临时目录 A–E 复核通过；本轮 `pnpm test` 313/313 含这些用例 |
| **F2** 设备库隐藏未知/歧义 | **已关闭** | 设备库全量真实 HID（不再按 kind 过滤），未知/未登记/其他类别在“其他 HID”折叠区；搜索/筛选自动展开；标签 `支持已登记/支持未确认`；歧义“选择型号”/已识别“确认型号”入口可达；`catalog:ui-smoke` `library all devices + support labels` ok；未知设备无候选只读（规则不命中） |
| **F9** 断连状态文案 | **已关闭** | `device-detail.tsx`：未连接时 pending→`等待设备连接`；failed→`同步失败`；其余→`未连接`（不再把已应用配置误报等待）；用户清单 D8/D9 |
| **F10** `syncing` 未展示 | **已关闭** | `profileStatusSchema` 移除 `syncing`；`profiles.tsx` 不再显示“同步中”标签；写操作期间详情内联“同步中…”保留（瞬时反馈） |
| **F11** 导入无大小/字段限制 | **已关闭** | `profile/store.ts`：>256KB → `配置文件过大（上限 256 KB）`；>50 字段 → `配置字段过多（上限 50 项）`；`profile-store.test.ts` 覆盖；错误码/提示走渲染层映射 |
| preload zod-JIT 吞事件 | **已修复并验证** | `electron/shared/contracts.ts` 创建 schema 前 `z.config({ jitless: true })`；`shared/event-parse.ts` 统一解析；QA CDP 四语言 `updateSettings` 即时切换（`onSettingsChanged` 不丢）；平台/目录 UI 开关刷新依赖事件已通过 smoke |
| 路由动画阻塞 | **已修复并验证** | `App.tsx` 去掉 `AnimatePresence` 退出等待，仅保留 keyed `motion.div` 入场；QA 逐页/侧栏点击即时渲染；`ui:routes-smoke` 9 路由通过 |
| D1 搜索重复列表 | **已修复并验证** | `devices.tsx` 有搜索词时只渲染结果区（不渲染分组列表），清空恢复；`catalog:ui-smoke` `search results`/`locate device`/`search auto-open detail` ok |
| 设备库全量 HID + 其他 HID 折叠 | **已修复并验证** | 见 F2；`library.tsx` 键鼠优先、其余 HID 折叠区（搜索/筛选自动展开）；`catalog:ui-smoke` `library all devices + support labels` ok |
| 灯光原始值标注 | **已修复并验证** | 卡片 `灯光（原始值）`，字段 `模式/速度/亮度（原始值）`；`keyboard:ui-smoke` 文本与 `catalog:ui-smoke` `detail dedupe + verified rates + raw lighting` 通过 |
| 重复“打开原厂 Hub” | **已修复并验证** | 首页页头移除按钮（卡片保留）；详情页仅卡片内 1 个（页头只“返回”）；QA 侧栏 CDP 主区仅 1 个“打开原厂 Hub”；`catalog:ui-smoke` detail dedupe 通过 |
| 侧栏品牌重复 | **已修复并验证** | 侧栏副行仅分组名/未分组时 Hub 名，tooltip 仅名称+状态，不前置品牌；`catalog:ui-smoke`/persist `sidebarDup=false` |
| 备份列表噪声/保留份数保存/标签精简 | **已修复并验证（代码+测试）** | `profiles.tsx`：列表默认 5 条+“展开全部（n）/收起”；保留份数显式「保存」（未改禁用/非法提示/还原）；当前=“当前”+状态（最多 2 标签）、非当前仅“默认”（无“仅本机”同步标签）；`pnpm test` 通过；用户清单 F12–F17 手工验证 |
| 资源卡重复“已是最新”/版本行/文案用户化 | **已修复并验证（产品+测试）** | `resource-panel.tsx` 仅“最近检查/状态”行；版本在“关于”；不追加重复 notice；解释“检查新版本；下载与安装前需确认”；实际设置页文本无“当前版本”“已是最新”重复；lead 修正 `resources-card-fields` 陈旧断言（产品未变）后 QA 复跑 **14/14 exit 0**；`resources-smoke-verify` ok |
| 自动切换文案（auto 文案） | **已修复并验证** | `automation-panel.tsx` 移除全局/设备卡重复的“自动切换”标题与状态徽标，设备卡改“自动切换规则”；`f4a438e` 提交；设置页文本“自动切换 / 前台应用自动切换配置”无重复（resources smoke 设置页文本） |
| 侧栏设备项进入各自设备页 | **已修复并验证（QA CDP）** | `App.tsx` 详情设备统一取 HubStore `activeDeviceKey`；`sidebar.tsx` 点击设备项 `onNavigate('device')`；`8605d38`；QA 隐藏窗口 CDP：键盘项→仅 RS7 详情（含 1000 Hz、无鼠标名）；鼠标项→仅 Mouse 8K Dongle（无 RS7/无写入）；返回→我的设备 |
| NSIS 卸载清理自启动 Run 项 | **已关闭（已修复并实测）** | `packaging/installer.nsh` `customUnInstall` 删除 `HKCU\...\Run\electron.app.KM Hub`；`electron-builder.yml` `nsis.include`；`8605d38`；最终包 11:17 重打（`72344fb5…`）；researcher §6.9 实测：自启动开启时 `/S /currentuser` 卸载 → Run 无 `electron.app.KM Hub`（其他 Run 项未动）、目录/快捷方式/卸载项移除、`%APPDATA%\KM Hub` 保留且哈希一致；重装+启动按保留 autoStart:true 再注册；最终卸载后无 KM Run 项；**G1 关闭** |
| G2 资源 UI smoke 陈旧断言 | **已关闭（已修复并复跑）** | `electron/main/index.ts` `resources-card-fields` 改为校验 `最近检查/尚未检查/检查更新`（产品代码未变，位置 ~1457）；lead 修复后 QA 重建复跑 `--resources-ui-smoke --data-dir=<临时>` → **14/14、exit 0、consoleErrors=[]**；`--resources-smoke-verify` exit 0；`resources:check` 正常 |

### 5.2 仍开放 / 部分解决（分级）

| 编号 | 级别 | 项 | 现状与建议 |
| --- | --- | --- | --- |
| G3 | P2（需求差距） | 适配器更新未“自动下载/自动安装”，且无数字签名 | §10.1 已确认适配器自动检查/下载/安装；当前自动检查（8s/6h `checkAll`）已接线，下载/安装为显式用户点击（`applyAdapterUpdate`），权限变化需确认；仅 sha256 校验，无公钥/Ed25519 签名（TOFU）；建议产品决策：接受“显式确认+sha256+回滚”为安全优先策略并文档化，或补自动策略与签名 |
| G4 | P3 | `resources[]` 未被客户端消费、适配器多版本/第三方更新未真实验证 | 线上 `adapters/releases` 为空；真实第三方 manifest/更新/权限变化/回滚仅单测/fake fetch；首次 TOFU；建议发布流程与真实演练 |
| G5 | P3 | 真实断网/超时/代理/重定向、大安装包下载/打开、6h 周期未测 | 仅在线 raw 200 与单测覆盖；建议断网与发布演练 |
| F3（部分） | P3 | 首页未登记键鼠不显示 | 设备库已全量（其他 HID 折叠，只读）；首页仍注册表已登记型号；DEVICE-MANAGEMENT §5 已说明；与 §5.1 字面有差距，建议产品确认 |
| F4 | P2 | 配置档案数量上限与调整 | 未实现；仅名称≤24/至少 1 个；建议实现默认上限+设置，或文档明确推迟 |
| F5 | P3 | 官方产品图/Logo 离线缓存仍为内存 | `hub/asset-service.ts` 仍 Map 缓存；资源中心缓存已持久化但仅覆盖 GitHub 资源；离线重启可能占位；建议持久化官方图片或文档说明 |
| F8 | P3 | 备份间隔 15/30/60 三档；导出仅当前；恢复整库 | 已修复列表/保留保存；剩余为功能粒度限制；已文档化 |
| F12 | P3 | `writeAllowed` 型号级语义 | 能力级门禁在各写入口生效，无绕过；建议文档/类型强调能力级；`identity:map` 可补已验证能力说明 |
| F13 | P3 | 新设备自动进入页面（§5.3） | 未实现；新设备出现在侧栏/设备页但不会自动进详情；建议实现或文档标注偏差 |
| F14 | P3 | 断开后首页保留卡片（§5.2 字面） | 保留卡片+“未连接/休眠”，资料/配置/关联保留；更符合管理型产品；建议产品确认并在 README/STATUS 说明取舍 |
| F15 | P3 | 组件/E2E/自动化缺口 | 无 RTL/Playwright；HTML5 拖拽、文件对话框、托盘菜单点击、真实登录自启、安装版自动切换未自动化/未验证；`hub:open-smoke` 依赖网络；建议发布后补 E2E |
| G6 | P3 | 托盘菜单真实点击/图标位置（BitDock）、Win+D 被 BitDock 接管 | 托盘创建/图标加载/菜单模板/回调单测通过；显示窗口由第二实例等价验证、退出由 `closeToTray=false` 等价验证；真实点击未验证；建议无 BitDock 机器验收 |
| G7 | P3 | 自动切换仅 RS7 真机；失败冷却/`keep`/`restore` 仅单测；安装版未复验 | 真实 Notepad 切换/自跳/桌面/手动/关闭/重启已验证；建议用户清单 J14/J15/J20 手工确认，安装版复验 |
| G8 | P3 | 真实登录自启未测；自启动仅开发模式+安装版 Run 项验证（未重启登录） | 安装版 Run 项与启动同步已验证（§6.9 重装后 AUTOstart_SYNC ok）；G1 卸载清理已实测通过；建议用户注销/重启确认真实登录自启 |
| G9 | P3 | 真实文件对话框默认“文档”未人工目视；安装/升级/干净机器/新用户/per-machine/portable 未验证；未签名 | 代码已设 documents；`dialog` 人工路径由用户清单 J10/F19/L8 确认；安装向导/升级未验证；未签名 SmartScreen 风险；Windows 10/ARM64 未测 |
| G10 | P3 | i18n 已知限制 | 主进程消息 zh-Hans（渲染层映射，未知回退原文）；官方名/连接描述/真实 HID 产品名/语言原生名不翻译；日期/数字仅单测/Intl 未目视；托盘菜单真实点击未验；不影响主要页面四语言 |
| G11 | P3 | 卸载保留用户数据为设计（无一键清空） | 明确文档；用户手动清理；建议交付说明突出 |

## 6. 最终安装包验收（HEAD `8605d38`；researcher `BUILD-RELEASE.md` §6.9，已实测通过）

### 6.1 最终交付产物（QA 核对）

- `release/KM-Hub-Setup-0.1.0.exe`：129,851,192 B，sha256 `72344fb59b25bf9ac0ab0fcb44b9780a5b3394da312e3ecc7505a17e5d17d9aa`，mtime 11:17:50；未签名（QA `Get-AuthenticodeSignature` = NotSigned）；NSIS x64 per-user；HEAD `8605d38`；旧 `ef154f2c…`（spike）、`e24b64cc…`（§6.8）不再引用。
- `release/KM-Hub-Setup-0.1.0.exe.blockmap`：135,998 B，sha256 `71b1bffcd17a6f7ac8b70d780513311503f142f77248f372f06bea0c11dbb5f9`；`release/KM-Hub-0.1.0-portable.exe`：115,299,441 B，sha256 `3825cf2fcc2b78df843eefb7e7c1c9b7bc003bed2dddfeb995a4f79c87e87070`（**运行时未验证，不纳入验收**）；`release/win-unpacked` 为 portable 构建重建版（非最终 NSIS 输入）。
- QA 核对产物存在/大小/sha256/签名；当前机器状态：安装版已卸载干净、无 KM Hub/electron 进程、Run 无 KM Hub 项（researcher §6.9；QA 查询一致）。QA 未独立重装/卸载（researcher 验收期间避免并发）；安装/卸载结论引用 §6.9（证据日志 `_toolchain/packaging-logs/final-r2/`）。

### 6.2 最终包（`8605d38`）实测（researcher §6.9，2026-12-20 11:15–11:25）

| 项 | 结果 |
| --- | --- |
| 构建/门禁 | HEAD 8605d38 干净；typecheck/lint/test 313/40/build 通过；NSIS exit 0；安装包 mtime 11:17:50；out 11:16:59（`index-KcV3GdG3.js`） |
| 静默安装（1st） | `/S` exit 0，8,110 ms；`%LOCALAPPDATA%\Programs\KM Hub`（`KM Hub.exe` 250,847,232 B；`Uninstall KM Hub.exe` 264,546 B；resources/locales）；桌面+开始菜单快捷方式；卸载项；Run 无新增 |
| 安装版只读探针（临时 `--data-dir`） | `--smoke` exit 0 `SMOKE_OK`；`--hid-discover` 6 设备/23 接口 readOnly；`--s6-keyboard-probe` 1000 Hz、effect=4/speed=127/RGB 255,0,0/brightness=100、adapterReportRate=1000；**三次 stderr 均为空** |
| 安装版 UI 修复 | 侧栏 `ATK RS7` → 仅 RS7 详情（回报率 1000 Hz/灯光原始值/设备信息）；`ATK Mouse 8K Dongle` → 仅鼠标详情；设置页含 资源与更新/适配器/导入适配器/暂无适配器/检查更新/最近检查/状态 已是最新/版本 0.1.0；8s 自动检查真实网络：`lastIndexOk=true`、`lastIndexSha256=874d410e…`、`up-to-date`；无自动下载/授权 |
| 自启动开（设置页真实点击） | 开关 false→true；`AUTOSTART_APPLY={enabled:true,ok:true,openAtLogin:true}`；Run 项 `electron.app.KM Hub = "C:\Users\…\KM Hub.exe" --hidden`；`app-settings.json` autoStart:true；`TRAY_CREATED.created=true` |
| **卸载（自启动开启，关键回归）** | `/S /currentuser` exit 0，4,073 ms；安装目录/快捷方式/卸载项移除；**Run 无 `electron.app.KM Hub`**（仅剩 AMDNoiseSuppression/Weixin/GameViewer/BitDock，其他项未动）；`%APPDATA%\KM Hub` 保留且卸载前后哈希一致（profiles/identity/device-presence/app-settings `autoStart:true`/backups 4）→ **修复生效（G1 关闭）** |
| 重装（2nd）+启动 | 安装 exit 0，7,108 ms；启动 `AUTOSTART_SYNC={ok:true,openAtLogin:true}`（按保留的 autoStart:true 再注册 Run 项）；设置页自动启动=开；随后设置页关闭 → Run 项清除、`autoStart:false` |
| 最终卸载（自启动关闭） | `/S /currentuser` exit 0，4,087 ms；安装目录/快捷方式/卸载项/无 KM Run 项；`%APPDATA%\KM Hub` 保留（app-settings 默认 autoStart:false）；最终机器已卸载、无进程、Run 无 KM 项 |
| stderr 说明 | 11:18:57 首轮默认 data-dir 启动出现 15 行 Chromium cache 0x5（同秒有并发 out 重建/实例占用真实 userData，未复现）；11:22:22 重装启动 0 行；探针 stderr 为空 → 判定瞬时并发，非本包问题 |
| 仍限制/未验证 | 值名绑定 app.name=`electron.app.KM Hub`（改 productName/app.name 需同步 `installer.nsh`）；卸载保留 app-settings（autoStart:true 时重装启动会再注册；用户数据保留设计）；未验证：干净机器/新用户、交互式向导/改目录、升级/降级、多用户/per-machine、SmartScreen/杀软、portable 运行、托盘菜单真实点击、自动切换安装版复验、`--hidden`/关闭到托盘本轮重跑（§6.8 同逻辑已验，本轮 HEAD 仅侧栏/路由/NSIS 钩子变化）、真实登录自启 |

### 6.3 上一包 `f4a438e`（§6.8，缺陷发现记录；已被取代）

| 项 | 结果 |
| --- | --- |
| 安装/只读探针/托盘/关闭到托盘/第二实例/`--hidden`/`closeToTray=false`/自启动开→关 | 通过（旧包） |
| 卸载（自启动关） | exit 0；目录/快捷方式/卸载项移除；Run 无 KM；`%APPDATA%\KM Hub` 保留哈希一致 |
| 卸载（自启动开） | **缺陷**：Run 项残留；由 `8605d38` `installer.nsh` 修复；§6.9 已实测通过 |

## 7. 风险与未验证项（发布视角，按重要性）

1. **发布说明/接受项**：最终安装包（`72344fb5…`）验收已通过（§6）；`resources:ui-smoke` 已修绿（14/14，G2 关闭）。仍需负责人确认/书面接受：托盘菜单真实点击/图标位置（BitDock 限制；等价路径已验）、真实登录自启、安装版自动切换未复验、`--hidden`/关闭到托盘未在最终包重跑、干净机器/交互式向导/升级/降级/per-machine/portable、真实断网/发布更新/大安装包、未签名 SmartScreen——若无法在本机验证，按已知限制处理。
2. **需求差距（P2）**：G3 适配器自动下载/自动安装与数字签名未按 §10.1 实现（当前显式确认+sha256+回滚）；F4 配置数量上限；F3 首页未登记键鼠；F5 官方图片离线持久缓存。
3. **真实设备限制**：仅 RS7 回报率可写（四档）；鼠标 Z1 离线未验证；灯光写入/`onboard_saved` 未验证；其它品牌/普通键鼠/DPI/按键映射/磁轴参数未实现；自动切换仅 RS7 真机，失败冷却/keep/restore 仅单测；Win+D 被 BitDock 接管。
4. **安装/分发**：未签名（SmartScreen/杀软风险）；`CompanyName` 默认/无 author（外观）；干净机器/交互式向导/升级/降级/多用户/portable 未验证；Windows 10/ARM64 未测。
5. **网络/更新**：真实断网/代理/超时未测；线上无 release/adapters → 真实下载/更新/权限变化未走通；TOFU 无公钥；`resources[]` 未被消费；6h 周期未实跑；大安装包（~130MB）下载/打开未实测。
6. **测试覆盖**：无组件/RTL/Playwright E2E；真实拖拽/文件对话框/托盘点击/安装版自动切换未自动化；`hub:open-smoke` 依赖网络；资源 UI smoke 断言已修复并复跑通过（G2 关闭）。
7. **产品语义待确认**：F14 断开后首页保留卡片（设计保留+状态）；F13 新设备自动进入页面未实现；F3 首页仅注册表型号；F8 备份间隔/导出粒度/整库恢复；F12 `writeAllowed` 型号级；卸载保留用户数据。
8. **i18n 限制**：主进程消息 zh-Hans + 渲染层映射（未知回退原文）；不翻译项（官方名/连接描述/真实 HID 名/语言原生名）；日期/数字本地化未目视；托盘菜单真实点击未验。

## 8. 验收结论与评分

### 8.1 评分（相对总提示词全部要求；100 分制）

| 维度 | 权重 | 得分 | 说明 |
| --- | --- | --- | --- |
| 需求对照/范围与诚实声明 | 8 | 7.2 | 已实现/未实现/未验证区分清楚；未实现项已列明 |
| 设备发现与身份（只读） | 8 | 6.8 | 全量 HID 可见（设备库/其他 HID）；首页未登记键鼠未显示 |
| 真实设备控制 | 18 | 16.2 | RS7 回报率四档真机 E4；灯光只读；无其它真机能力；断电保持未验 |
| 配置档案/同步/备份/导入导出 | 14 | 12.6 | F16 修复+回归；F4 数量上限未做；F8 粒度限制 |
| 设备管理（名称/分组/排序/搜索） | 9 | 7.6 | 全栈实现+smoke+persist；真实拖拽人工；首页限制 |
| 平台基础与自动切换 | 12 | 9.4 | 托盘/关闭/单实例/自启动/自动切换真实验证（除托盘菜单点击/BitDock）；安装版未复验；登录自启未测 |
| 多语言与 UI 简洁性 | 8 | 7.4 | 四语言 CDP 实测；文案清理；允许残留/主进程映射限制 |
| 适配器/资源中心/更新 | 9 | 6.5 | 最小声明式适配器/缓存/更新接线；无网页分析；无自动下载安装/签名；线上无真实条目 |
| 安全/权限/离线 | 7 | 5.6 | 能力级门禁/隔离 Hub/无上传；真实断网未测；官方图缓存未持久；未签名 |
| 测试与发布/安装 | 7 | 5.9 | 313 测试+多 smoke（9 路由/键盘/catalog×2/resources×2/check/hub）；最终包验收通过（§6.9）；资源 smoke 断言修复复跑 14/14；无 E2E/组件测试 |
| **合计** | **100** | **85.2 → 85** | |

### 8.2 最终验收结论：**通过（附已知限制与未验证项；发布说明须列明）**

**依据**：全部门禁通过（`typecheck`/`lint`/`test` 313/313/`build`/`smoke`/9 路由/键盘/catalog×2/resources×2/check/hub，0 error/0 consoleErrors）；最终安装包（`8605d38`，`72344fb5…`）已由 researcher 实测安装/只读探针/UI 修复/自启动开→关/**卸载（自启动开）Run 清理**/数据保留/重装再注册/最终卸载通过（§6）；真机 `profile:smoke` 1000→2000→1000 通过并 probe 复核 1000 Hz；F1（四档 E4）、F16（备份恢复）、G1（卸载 Run 清理）、G2（资源 UI smoke 断言）全部关闭；侧栏设备项与四语言切换经 QA CDP 实测通过。

**发布前需负责人确认/排期（非阻断，须写入交付说明）：**
1. **已知限制接受**：G3（适配器更新为显式确认、非自动下载/安装；仅 sha256、无数字签名/TOFU）、F3 首页未登记键鼠不显示（设备库已全量）、F4 配置数量上限、F5 官方图片离线持久缓存、F8 备份粒度、F12 型号级 `writeAllowed`、F13 新设备自动进入页面、F14 断开后首页保留卡片（设计取舍）、`resources[]` 未消费、卸载保留用户数据。
2. **未验证项接受或补验**：托盘菜单真实点击/图标位置（BitDock 限制；等价路径已验）、真实登录自启、安装版自动切换复验、最终包 `--hidden`/关闭到托盘重跑、干净机器/新用户、交互式向导/改目录、升级/降级/覆盖安装、多用户/per-machine、SmartScreen/杀软实际提示、portable 运行时、真实断网/代理、真实发布 release/adapters 的下载/更新/权限变化、大安装包下载/打开、Windows 10/ARM64；i18n 已知限制（主进程消息渲染层映射/未知回退原文、官方名/连接描述/真实 HID 名/语言原生名不翻译、日期/数字未目视、托盘菜单点击未验）。
3. **测试与发布建议**：后续补组件/RTL 与 Playwright E2E、真实拖拽/文件对话框/托盘点击自动化；无 BitDock 机器补托盘交互与真实登录自启；发布流程演练真实 release/adapters；如改 productName/app.name 同步 `packaging/installer.nsh` 值名；固定安装包哈希与 `docs/BUILD-RELEASE.md`。

**结论：本版本在已交付范围内验收通过；上述已知限制/未验证项经负责人确认并在发布说明中列明后即可交付。**

## 9. 交付物与操作记录

- 本报告 `docs/QA-REPORT.md` 与清单 `docs/TEST-CHECKLIST.md` 为 QA 更新（终版 v1.0）；未改源码、未提交/推送；lead 已修 `electron/main/index.ts` 的资源 smoke 断言并将提交（产品代码与 `8605d38` 一致）；`docs/BUILD-RELEASE.md` 由 researcher 更新（§6.9）。
- 本轮 QA 实跑均使用临时 `--data-dir`（`%TEMP%\kmhub-qa-final\…`）；隐藏实例（CDP 9333/9455）测试后结束并清理 QA 进程；临时目录/脚本已清理；未触及 `%APPDATA%\KM Hub` 真实数据；`profile:smoke` 写入 2000 并恢复 1000，probe 复核 1000 Hz。
- 安装包：QA 核验最终 `release/KM-Hub-Setup-0.1.0.exe` 存在、大小/sha256/NotSigned；安装/卸载/自启动清理验收引用 researcher `BUILD-RELEASE.md` §6.9（已实测通过）；QA 未独立重装/卸载。
- 未由 QA 独立执行：最终包安装/卸载（researcher 已执行并记录）、真实登录自启、托盘菜单点击/图标位置（BitDock 限制）、干净机器/交互式安装、真实断网、真实发布更新下载；已在清单标注。
