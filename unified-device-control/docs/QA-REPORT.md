# QA 报告（终版）：KM Hub 最终验收（含 RS7 改键与磁轴）

> 版本：**终版 v2.0** · 2026-12-20 16:30（Asia/Shanghai）· 审查人：`qa`（品保）
> 代码基线：**HEAD `291d55abf25f157976e0292bf5b686bbb2dc1684`**（`origin/main` 同值；工树干净，含 RS7 改键/磁轴全部代码与文档）。QA 仅在 `docs/QA-REPORT.md`、`docs/TEST-CHECKLIST.md` 与本地 `tools/review/qa-*` 写入，**未改源码、未提交/推送**。
> 真机/数据说明：**RS7 当前回报率 2000 Hz 是用户本人在真实安装版里设置的默认值（`%APPDATA%\KM Hub/profiles.json` 默认配置 `keyboard.polling_rate`，appliedAt 2026-12-20T04:27:34Z），不是测试遗留；本轮全程未改回报率/灯光，测试结束保持 2000 Hz。** 用户本机运行的真实安装版 `E:\Apps\KM HUB\KM Hub.exe` 未被干扰/终止；QA 的隐藏窗口与写入全部使用本工作区 Electron + 临时 `--data-dir`。未触碰 `%APPDATA%\KM Hub` 真实数据。
> 最终安装包：`release/KM-Hub-Setup-0.1.0.exe`（HEAD `291d55a`，含键盘改键/磁轴）**129,895,676 B**、sha256 `68ed315702e292041ea24591dc50140221fd0cdeb6aa77de134cb73bdd4e0fb9`、mtime 15:30:00、未签名；`docs/BUILD-RELEASE.md` **§6.10** 已记录 researcher 对**同源 `win-unpacked`（app.asar 64,961,022 B sha256 `da988484…`）**的打包版验证：只读探针（2000 Hz/6 设备 23 接口/stderr 空）、打包版 `--keymap-e4`/`--magnetic-e4`（8/8、finalDiff=[]、恢复）、E4 后基线复核、UI 只读 CDP；**新包静默安装/升级/卸载/自启动清理本轮未执行**（用户生产安装 `E:\Apps\KM HUB` 运行中、真实数据需保护；安装器脚本/配置与 §6.9 相同，§6.9 安装/卸载/自启动清理验证保留）→ 见 §6.1 与 §8.2 条件 1。

## 1. 结论摘要

- **门禁全部通过（HEAD `291d55a`，2026-12-20 15:34–15:40 QA 实跑）**：`typecheck` 0 error、`lint` 0 error、`test` **413/413（46 文件）**、`build` 通过、`smoke` `SMOKE_OK`、`ui:routes-smoke` 10 项 ok + `consoleErrors: []`、`keyboard:ui-smoke` ok（真实读 2000 Hz / 灯光原始值）、`catalog:ui-smoke` 21 true/0 false、`catalog:persist-check` ok、`resources:ui-smoke` 15 true/0 false、`resources-smoke-verify` ok、`resources:check` ok（`已是最新`、online=true、indexSha `874d410e…`、updateCheck ok）。
- **新增 RS7 改键与磁轴（2026-12-20）验证通过**：只读基线（F11=`00 44`/F12=`00 45`、travel F12 1.50/A、D 0.30/LCtrl 0.80/其它 1.50、RT F12/A/D on 50/50、LCtrl 80/80、Q/E/LShift/Z off 50/50、deadband 16/16、SOCD 槽 0/1/2、layerCount 4、rate 2000）；CLI E4 两轮均 **ok=true、8/8 步骤 verified、finalDiff=[]**（改键 1649 ms；磁轴 2622 ms；跑前/跑后只读探针全量一致）；受控写入回归（服务层 F12→F11→reset-key、F12 travel 2.00→1.50）逐步外部探针确认并恢复；最终基线全量 diff=0、rate 仍 2000。
- **键盘 UI 复核通过（QA 隐藏窗口 CDP + 引用 exec-ui 13 步写入证据）**：`getKeyboardFeatureSupport` 全 true；改键 4 层、80 物理键格、层 2/4 继承默认 61/53 格与只读层数据一致、层 3 替代键位（F12=音量+）、弹层/恢复本层默认确认/保存-重命名-删除 sets；磁轴实际值、SOCD 角标与“由 SOCD 设置管理”单键不可改、SOCD 只读 3 槽短标签（平衡/最后优先，不显示 `SOCD_BALANCE`）、全局/各键不同、恢复基线确认；四语言 en/ja/zh-Hant/zh-Hans 在 1440/1280/960 无横向溢出，en 仅 `USB 有线` 允许残留；`consoleErrors=[]`。
- **模型/注册正确**：`CAPABILITY_VERIFICATION`：RS7 `keyboard.polling_rate`/`keyboard.keymap`/`keyboard.actuation`/`keyboard.rapid_trigger`/`keyboard.deadband` = **verified**；`dks/socd/mt/tgl/rs/oks/aks` = unverified（不开放写入）；`VERIFIED_CAPABILITIES`（标量档案）仍仅 `keyboard.polling_rate`；`keyboard.keymap`（矩阵）不进标量档案/自动切换/备份（设计）。
- **已关闭/保持关闭**：F1（四档 E4）、F16（备份上限恢复）、G1（卸载清理自启动 Run 项）、G2（资源 UI smoke 陈旧断言）；D1/平台波次二/i18n/资源/适配器/更新/侧栏设备项等上一轮结论保持。
- **新发现（均为 P3 限制/观察，无阻断）**：见 §5.3：层 2/4 继承默认以弱化样式+悬停提示（非常显文案）；`禁用此键`/更换/交换立即写入（无二次确认弹层）；高亮/选中状态在窗口隐藏时不做像素级目视（DOM 断言通过）；物理 2u 布局/keyClass 82/120/126 名称未全确认；断电持久化/批量写/SOCD 等写入未开放。
- **最终包（§6.10）**：打包版（同源 app.asar）只读探针 `--smoke` OK、`--hid-discover` 6/23、`--s6-keyboard-probe` **2000 Hz**/灯光 4-127-255,0,0-100；`--keymap-e4`/`--magnetic-e4 --confirm-write --e4-no-force` 均 exit 0、8/8、finalDiff=[]（1607 ms / 2328 ms）；E4 后基线复核一致（F11/F12 44/45、A/D 0.30、LCtrl 0.80、F12 1.50、RT/死区/SOCD 原样、rate 2000）；打包版 UI 只读 CDP：改键/磁轴页签、SOCD 3 槽、A/D 标“由 SOCD 设置管理”、Ctrl 0.80、F12 1.50、consoleErrors=[]；**新包安装/升级/卸载/自启动清理未实机重跑**（用户生产安装运行中；安装器同 §6.9，已验）→ §6.1/§8.2。
- **评分：86/100**（较 v1.0 的 85 上调 1 分：改键/磁轴真机 E4 + UI/四语言 + 413 测试）。**验收结论：通过（附已知限制/未验证项；新包未实机安装/升级/卸载作为已知限制，须负责人确认接受并写入发布说明）**。无未关闭的阻断缺陷。
- 用户手工测试清单（终版 v2.0）：`docs/TEST-CHECKLIST.md`（A–R 共 **186 项**，新增 §13 Q 改键 22 项、§14 R 磁轴与高级 21 项；6 列表格，实际结果/通过栏留空）。

## 2. 最终门禁结果（HEAD `291d55a`；2026-12-20 15:34–15:40 实跑）

| 命令/项 | 结果 | 性质/备注 |
| --- | --- | --- |
| `pnpm typecheck` | 通过（0 error） | 静态 |
| `pnpm lint` | 通过（0 error） | 静态 |
| `pnpm test` | **413/413 通过，46 个测试文件** | 较上一轮 313/40 增加 100 项：keymap/magnetic/协议/能力注册/重连/UI 辅助等 |
| `pnpm build` | 通过；renderer `index-Cz-5U0fV.js` 1,905.43 kB | 构建 |
| `pnpm smoke` | `SMOKE_OK`，crashed=false | Electron 启动自检 |
| `pnpm ui:routes-smoke` | 10 项 ok（含顶层）；`consoleErrors: []`；exit 0 | 9 路由 + 汇总 |
| `pnpm keyboard:ui-smoke` | ok=true；真实读到 **2000 Hz**（用户当前默认）；灯光（原始值）4/127/255,0,0/100 | 真实设备只读 + 真实 IPC；注意 `s6:keyboard-probe` 文本仍用 1000 说明示例值 |
| `catalog:ui-smoke --data-dir=<临时>` | exit 0；21 个 `ok:true`、0 `ok:false`（20 项检查全过） | 真实窗口 + 临时数据；D1 全流程 |
| `catalog:persist-check --data-dir=<同>` | exit 0；`ok=true`；分组「竞技」/「我的 RS7」/autoExpand=false/autoOpen=true/折叠/归属/sidebarDup=false | 重启持久化 |
| `resources:ui-smoke --data-dir=<临时>` | exit 0；15 个 `ok:true`、0 `ok:false`（14 项检查全过）；`consoleErrors: []` | 资源卡 + 适配器导入/确认/撤销/重确认 |
| `resources-smoke-verify --data-dir=<同>` | exit 0；`ok=true`；`atk.example-adapter` 重启后 authorized/effective | 重启持久化 |
| `resources:check --data-dir=<临时>`（真实网络） | exit 0；`ok=true`、`已是最新`、online=true、cached=false、indexSha256 `874d410e…`、adaptersAvailable=0、updates=up-to-date、**updateCheck `{ok:true,message:已是最新,status:up-to-date}`** | 真实 raw 可达 |
| `--keymap-e4 --confirm-write --e4-no-force --data-dir=<临时>` | exit 0；**ok=true**；8/8 步骤 ok；`finalDiff=[]`；elapsed 1649 ms | 改键 app 层 E4（F12↔F11 set/reset、set 保存/应用/删除、整层 diff=0） |
| `--magnetic-e4 --confirm-write --e4-no-force --data-dir=<临时>` | exit 0；**ok=true**；8/8 步骤 ok；`finalDiff=[]`；elapsed 2622 ms | 磁轴 app 层 E4（F12 travel 1.50↔2.00、RT 0.50↔0.60、deadband 0.16↔0.20） |
| `hid:discover` / `identity:map` / `s6:keyboard-probe` | 6 设备/23 接口只读；仅 RS7 writeAllowed=true；probe 回报率 **2000 Hz**、灯光 4-127-255,0,0-100 | 真实设备只读（本轮未改 rate） |
| 最终安装包 | `release/KM-Hub-Setup-0.1.0.exe` = 129,895,676 B、sha256 `68ed3157…`、mtime 15:30:00、未签名；`BUILD-RELEASE.md` §6.10：打包版（同源 app.asar `da988484…`）探针/E4/UI 只读/基线复核通过；**新包未实机安装/升级/卸载**（安装器同 §6.9 已验；用户生产安装运行中） | QA 核对产物存在/大小/哈希/签名；安装器与 §6.9 引用 |

> 说明：上一轮（`8605d38` + 资源 smoke 断言修正，2026-12-20 11:18–11:40）实测 typecheck/lint 0、test 313/313（40 文件）、build 通过、smoke OK、9 路由 ok、keyboard:ui-smoke 1000 Hz、catalog 20/20+persist ok、resources 14/14+verify ok、resources:check ok、profile:smoke 1000→2000→1000 通过、hub:open-smoke ok、侧栏设备项 CDP 与四语言切换通过；本轮 HEAD 在保留上述能力的基础上增加键盘改键/磁轴并重跑全部命令，结果如上。

## 3. 真机、键盘与 i18n 验证记录

### 3.1 真实设备（既有能力；本轮只读复核为主）

| 项 | 结果 |
| --- | --- |
| ATK RS7 RGB 回报率（四档） | 1000/2000：2026-12-20 11:xx `profile:smoke` 真机写入 2000→恢复 1000 并通过 probe；4000/8000：lead 2026-12-19 用 `--s6-keyboard-verify=4000/8000 --confirm-write` 实测 `verified=true`（写→回读→关重开接口重读→恢复 1000→回读 1000）；证据与 `COMPATIBILITY.md` 已同步四档；本轮 QA 未再写 rate，probe 读到 **2000 Hz**（用户真实默认） |
| 灯光 | 只读：模式 4、速度 127、RGB 255,0,0、亮度 100（probe 与 UI 一致）；无写入 |
| 鼠标 Z1 | 离线（`online=false`），E3/E4 未做；只读展示；无写入 |
| 其它 HID | 6 设备/23 接口；仅 RS7 `writeAllowed=true` |
| 本轮真机写入 | 仅 3.4/3.5 所述改键与磁轴受控写入（全部恢复）；**未改回报率/灯光/SOCD 槽/层 1–3/用户数据** |
| 断电保持/灯光写入 | 未验证；文档/清单已列明 |

### 3.2 i18n（四语言；上一轮全页复核 + 本轮键盘页复核）

- 上一轮（`f4a438e` 构建，QA CDP 实测）：`updateSettings({language})` 依次 en→ja→zh-Hant→zh-Hans 即时切换（`window.__qaMarker` 不丢失、无重载）；`html lang` 正确；en 全页仅允许官方名/连接描述/真实 HID 产品名/语言原生名残留；切回 zh-Hans 持久化。
- 本轮键盘页（`291d55a`，1440/1280/960 三档，隐藏窗口 CDP）：四语言下 `改键/磁轴`、`键 1–4`、`Remap keys/Magnetic/Layer 1–4`、`キー割り当て/磁気軸/レイヤー 1–4`、`改鍵/磁軸/層 1–4` 正常；**en 键盘页 CJK 仅 `USB 有线`（2 字符，允许的官方连接描述）**；ja/zh-Hant 整页为目标语言；`main.scrollWidth == clientWidth`（无横向溢出）三档均通过；`consoleErrors=[]`。
- 未由 QA 目视：日期/数字本地化（单测/Intl 覆盖）、托盘菜单真实点击（BitDock 限制）、真实 2u 键位视觉（按 6×16 网格呈现）。

### 3.3 改键/磁轴只读基线（`tools/review/qa-keyboard-readonly.mjs`；52 帧 GET，无 SET）

- 探针：`tools/review/qa-keyboard-readonly.mjs`（`04`/`11`/`12`/`02 96 0d/0e/0b/20/22`，排空队列+完整回显匹配；结果为 `tools/review/qa-kbd-out/*.json`）。
- 基线（`e4-pre-…`、`final-baseline-…` 一致）：`rateHz=2000`、`layerCount=4`、F11=`00 44`、F12=`00 45`；keymap 4 层全 96 格读取（层 1 61 格 TRNS、层 2 替代键位、层 3 53 格 TRNS）；travel F12=150(1.50)、A=30(0.30)、D=30(0.30)、LCtrl=80(0.80)、Q/E/LShift/Z=150(1.50)；RT F12/A/D `on/50/50`、LCtrl `on/80/80`、Q/E/LShift/Z `off/50/50`；deadband 16/16；SOCD slot0 mode=5(id0, point30, rt1, key1=D(3,3), key2=A(3,1))、slot1 mode=2(id1, point150, rt0, LShift(4,0)+Z(4,2))、slot2 mode=2(id2, point150, rt0, Q(2,1)+E(2,3))，layer=0。
- 过程观察：14:43 首次探针捕获到 F12 travel=2.00（raw 200），14:57 捕获到 F12/LCtrl RT 60/60——与 exec-ui 正在进行的 UI 写入测试时间吻合；15:02 起已恢复；15:18 起 `e4-pre` 为基线（F12 1.50/RT 50/50/LCtrl 80/80）。说明并发测试期间可读到中间态，结束后恢复，非缺陷。

### 3.4 CLI E4（lead GO；`--confirm-write --e4-no-force`；临时 `--data-dir`）

| 项 | 改键 `--keymap-e4` | 磁轴 `--magnetic-e4` |
| --- | --- | --- |
| 结果/耗时 | **ok=true、exit 0、8/8 步骤 ok、finalDiff=[]、1649 ms** | **ok=true、exit 0、8/8 步骤 ok、finalDiff=[]、2622 ms** |
| 步骤 | snapshot-layer0（4 层/96 键；F11=44/F12=45）→ set-f12-to-f11（verified，回读 68）→ reset-key-f12（verified，回读 69）→ save-set-e4-test（保存 `e4-test`）→ change-after-save（verified）→ apply-set-e4-test（verified，回读 F12=69，activeSetId）→ cleanup-e4-set（删除、active=null）→ final-layer-identical（diffCount=0） | snapshot-magnetic（F12 1.50/RT on 0.50/0.50/deadband 0.16/0.16；96 键+3 槽）→ travel-f12-to-2.00（verified）→ restore-travel-f12（1.50）→ rt-f12-to-0.60（verified，0.60/0.60）→ restore-rt-f12（0.50/0.50）→ deadband-to-0.20（verified，0.20/0.20）→ restore-deadband（0.16/0.16）→ final-magnetic-identical（diffCount=0） |
| 结果文件 | `tools/atk-verify/out/keymap-e4-result-2026-12-20T07-18-42-010Z.json`（初始快照 `keymap-e4-before-2026-12-20T07-18-42-010Z.json`） | `tools/atk-verify/out/magnetic-e4-result-2026-12-20T07-19-04-913Z.json`（初始快照 `magnetic-e4-before-…`） |
| 跑前/跑后只读对比 | `e4-pre`→`e4-post-keymap`：keymap/travel/rt/deadband/socd **全部相等**；rate=2000、F11=44/F12=45 | `e4-post-keymap`→`e4-post-magnetic`：全部相等；rate=2000、F11=44/F12=45 |

> 注：`--e4-no-force` 证明服务常量门禁 `KEYMAP_WRITE_E4_VERIFIED`/`MAGNETIC_WRITE_E4_VERIFIED` 已置 true（非 force 路径）；IPC handler 永不传 force。

### 3.5 受控写入回归（服务层 + 逐步骤只读探针；全部恢复）

| 步骤 | 操作 | 读回/外部探针 | 结论 |
| --- | --- | --- | --- |
| 1 | `changeKeyboardKeymap(set, F12→F11)` | 回读 F12=`{keyClass:0,keyId:68}`、F11=68；外部探针 F12=`00 44`、F11=`00 44`（`write-p1-keymap-set-…json`） | 写入生效+回读一致 |
| 2 | `changeKeyboardKeymap(reset-key, F12)` | 回读 F12=69；外部探针 F12=`00 45`、F11=`00 44`（`write-p2-travel2-…json`） | 恢复默认键 |
| 3 | `changeKeyboardMagnetic(travel-key, F12=2.00)` | 回读 F12 point=2.0；外部探针 F12 travel=**2.00**、A/D 0.30、LCtrl 0.80、deadband 16/16 | 写入生效+回读一致 |
| 4 | `changeKeyboardMagnetic(travel-key, F12=1.50)` | 回读 F12 point=1.5；外部探针 `final-baseline-…json` 与 `e4-pre` **全量相等**（keymap/travel/rt/deadband/socd） | 恢复基线；rate 仍 2000 |

- **范围说明**：按 lead 15:27 指示（避免与 exec-ui 重复写入）QA 停止后续写入，仅恢复已改的 F12 travel；RT 0.60→恢复、deadband 0.20→恢复、全局触发点 1.60→恢复基线 3 项由 **exec-ui 13 步 UI 写入**与 **CLI 磁轴 E4** 覆盖，并由 QA 只读探针在 14:57/15:02/15:18 观察到中间态与恢复后的基线（`e4-pre`/`check2`/`final-baseline` 一致）。
- **收尾复核（15:58，`final-check-2026-12-20T07-58-37-317Z.json`）**：与 `e4-pre` 全量相等（keymap/travel/rt/deadband/socd Equal=true），rate=2000、F11=`00 44`、F12=`00 45`、layer 4；测试结束时设备为目标基线，无 QA 残留进程（用户实例 6 进程未动）。
- **未改**：SOCD 槽、层 1–3、回报率（保持 2000）、灯光、用户真实数据；`E:\Apps\KM HUB` 实例未动。

### 3.6 键盘 UI 只读验收（QA 隐藏窗口 + 临时 `--data-dir`，CDP 9470/9471，1440/1280/960）

| 项 | 实测结果 |
| --- | --- |
| `getKeyboardFeatureSupport('hid:373b:1044:atk-rs7-rgb')` | `{modelId:'atk.aero-rs7-rgb', layers:4, keymapRead:true, keymapWrite:true, magneticRead:true, magneticWrite:true}`；非支持型号/无后端不显示（代码+单测） |
| 改键面板 | 2 个 tabs（改键/磁轴）+ 层 1–4；80 个物理键格（`button[data-key]`，空位不渲染）；层 1 无继承/无已修改；层 2 **61 格** `title` 含“继承默认”、层 4 **53 格**——与只读层数据 TRNS 计数 61/53 完全一致；层 3 为替代键位（F12=音量+，raw 00a9；Fn 保持 Fn），无继承；切换层无报错；`consoleErrors=[]` |
| 改键弹层（F12） | 标题 `编辑按键 · F12`；说明；当前键 F12 / 默认键 F12 / 层 1；`更换为`/`交换`；搜索框（aria 搜索按键）；分类 字母/数字与符号/功能键/编辑键/方向键/修饰键/媒体键/系统键（含 A–Z、数字、F1–F12、Esc/Tab/Caps/Bksp/Enter/Space/Ins/Del/Home/End/PgUp/PgDn/PrtSc/Pause/Menu、方向、左右 Shift/Ctrl/Alt/Win、媒体键、系统键 电源/睡眠/唤醒/邮件/计算器/我的电脑/搜索/浏览器主页/后退/前进/停止/刷新/收藏夹）；底部 `禁用此键/取消/应用`；未修改键无“恢复此键默认”按钮（预期：仅已修改/禁用时出现） |
| 恢复本层默认 | 弹层：`恢复本层默认 / 将「层 1」的全部按键恢复为默认，当前修改会丢失。 / 取消 / 恢复默认`；取消无写入 |
| sets 本地流程（不改设备） | 初始 `暂无配置` + 空态说明；`保存当前…`→名称输入（最多 24 字符）→`保存`→列表 `QA-TEST · 层 1`、状态 `已保存`（同时 controller 做一次 GET 读取）；选中后 `重命名`→`已重命名`、`QA-RENAMED · 层 1`；`删除`确认 `删除配置「QA-RENAMED」，不会更改设备当前按键。`→`已删除`、回到空态；`应用/重命名/删除` 无选中时禁用；**应用按钮写入设备（本轮未点，写入由 exec-ui/CLI 覆盖）** |
| 磁轴面板 | 数值：Esc/F1–F11/Del 等 1.50、A/D 0.30、Ctrl 0.80、Q/E/LShift/Z 1.50；A/D/Q/E/Shift/Z 带 `SOCD` 角标；图例 `已开启快速触发`、`SOCD 由 SOCD 设置管理`、`数值单位 mm`；`读取成功`；全局 `各键不同`、提示 `SOCD 管理的按键由 SOCD 设置控制，统一应用时会跳过。`；全局 触发点 1.50 mm/应用、快速触发/应用、按下灵敏度 0.50 mm、抬起灵敏度 0.50 mm、顶部死区 0.16 mm、底部死区 0.16 mm/应用死区 |
| 磁轴单键 | 选 F12：`所选按键 F12`、触发点 当前 1.50 mm（滑块+应用）、快速触发（开关+应用）、按/抬灵敏度 0.50、`恢复此键基线`；选 A（SOCD）：`所选按键 SOCD A 由 SOCD 设置管理 当前 0.30 mm · 快速触发 开启`，无写入控件（不可单改）；全局汇总排除 SOCD 键 |
| SOCD 只读块 | 徽标 `只读`；`A + D / 平衡 / 基准触发点 0.30 mm / 快速触发 开启`；`Shift + Z / 最后优先 / 基准触发点 1.50 mm / 快速触发 关闭`；`Q + E / 最后优先 / 基准触发点 1.50 mm / 快速触发 关闭`；**短标签（平衡/最后优先），无 `SOCD_BALANCE`/`SOCD` 原始枚举名**；无编辑控件 |
| 恢复基线弹窗 | `恢复基线 / 将全部按键的触发点、快速触发与死区恢复为首次读取的基线，当前修改会丢失。 / 取消 / 恢复基线`；取消无写入；确认写入由 exec-ui/CLI 覆盖（最终基线恢复已探针确认） |
| 多语言/尺寸 | 1440/1280/960：en/ja/zh-Hant/zh-Hans 切换正常、`html lang` 正确；键盘页四语言无横向溢出（`scrollW == clientW`：1214/1054/734）；en 仅 `USB 有线` 允许残留；`consoleErrors=[]` |
| 只读/不支持 | 非支持型号/未验证：`getKeyboardFeatureSupport` 全 false → 不显示键盘卡；`readOnly` 时弹层仅“关闭”及只读提示；设备断开显示 `设备未连接`（代码+单测；本轮 RS7 在线） |

### 3.7 exec-ui UI 写入证据（引用；QA 未重复写入）

- 截图目录 `tools/review/keymap-shots/`（22 张，含 `20-keymap-set-F11-1440.png`、`21-keymap-reset-F12-1440.png`、`30-magnetic-travel-F12-2.00-1440.png`、`32-magnetic-rt-F12-0.60-1440.png`、`33-magnetic-deadband-0.20-1440.png`、`34-magnetic-global-travel-1.60-1440.png`、`35-magnetic-baseline-restored-1440.png`、`36-magnetic-global-rt-0.60-1440.png`、`37-final-magnetic-baseline-1440.png`、`40-en/41-ja/42-hant-magnetic-1440.png`、`44-magnetic-960.png`、`08-keymap-dialog-1440.png`、`09-layer2-fn-1440.png`、`10-layer3-alt-1440.png`、`11-magnetic-real-1440.png`）。
- exec-ui 13 步写入覆盖：改键 F12→F11→恢复默认；磁轴 F12 travel 2.00→恢复、RT 0.60→恢复、deadband 0.20→恢复、全局触发点 1.60→恢复基线、全局 RT 0.60→恢复；每步读回/截图；最终基线恢复。QA 只读探针观察到的中间态（F12 travel 2.00、RT 60/60）与恢复后的 `e4-pre`/`final-baseline` 一致，交叉印证写入生效与恢复完成。

### 3.8 键盘功能未验证/限制

- **未验证**：断电/重启持久化（仅 HID 重开保持）；磁轴批量写协议（`0d`/`0e` SET，实现为逐键写）；全键 `travel-all`/`rt-all` E4（UI 全局触发点 + 恢复基线由 exec-ui 执行，CLI 磁轴 E4 仅单键 F12+deadband）；SOCD 管理键直接写 travel/RT 优先级（服务已拒绝单键/全键跳过）；物理 HID 拔插重连自动恢复（启动路径真机 A/B/无 active 验证 + 代码共用函数；物理拔插未验）；自动切换与 keymap/磁轴写入并发真机；打包版 UI 写入点击（§6.10 仅只读 UI + app 层 E4）；新包实机安装/升级/卸载；真实 2u 布局目视；keyClass 82/120/126 名称全覆盖。
- **未开放**：SOCD/RS/OKS/AKS/MT/TGL/DKS 写入；SOCD 槽编辑；磁轴批量写；键盘灯光写入；按键映射仅 RS7 层 0/1–3 矩阵（其它品牌/键盘、鼠标按键映射未做）；宏不开放（符合要求）。
- **设计边界**：`keyboard.keymap`（矩阵）不进入标量档案、自动切换、备份；`VERIFIED_CAPABILITIES` 仍仅 `keyboard.polling_rate`；层 1–3 “默认”=首次读取基线（非出厂）；层 0 默认=内置表（`0x1e` 不支持）；磁轴基线=首次读取快照（当前设备其它键既有值会进入基线）。

## 4. 需求对照矩阵（总提示词 / 已确认基线，`291d55a`）

状态：✅ 已实现且已验证；🟡 已实现但部分未真机/待手工；⚠️ 有缺口/需注意；❌ 未实现。

| 需求 | 状态 | 证据/说明 |
| --- | --- | --- |
| §3.1 设备能力真实性 | ✅/⚠️ | 真实写入：RS7 `keyboard.polling_rate` 四档 + `keyboard.keymap`（整层矩阵）+ `keyboard.actuation`/`rapid_trigger`/`deadband`（E4 verified）；灯光/鼠标/其它只读；适配器授权≠写入；F1 关闭；F12 型号级 `writeAllowed` 语义仍为 P3（能力级门禁在各写入口生效） |
| §3.2 自动化优先 + 用户自定义 | ✅/🟡 | 自动保存/自动写入/自动备份/重连同步/前台自动切换/启动自动检查/改键 sets 启动重连自动恢复均已接线；可关闭/自定义项同前；失败冷却仅单测 |
| §3.3 原厂 Hub 作为补充 | ✅ | 独立窗口+隔离 Session+来源/VID 白名单；`hub:open-smoke` 通过 |
| §4.1 键盘（回报率/灯光/映射/磁轴/固件/宏） | ✅/🟡 | RS7：回报率四档 E4；**改键**（F12↔F11 set/reset、sets、层 0 默认+层 1–3 基线、4 层 80 物理键）；**磁轴**（travel/RT/deadband 单键 E4 + 全局/死区 真机，SOCD 只读）；灯光只读；固件信息/按键宏/其它键盘/无线键盘未实现；断电保持未验；宏按需求不开放 |
| §4.2 鼠标（DPI/档位/回报率/映射/滚轮测试） | ⚠️/❌ | Z1 身份与协议代码存在；鼠标离线，E3/E4 未做；DPI/映射/滚轮测试未实现；其它品牌未支持；演示页仅虚构数据 |
| §4.3 按键映射（键鼠重分配、系统/媒体键） | 🟡 | **键盘（RS7）改键已实现**：单键更换/交换/禁用/恢复默认/恢复本层默认；键表含字母/数字/符号/功能/编辑/方向/修饰/媒体/系统键；sets 保存/应用/重命名/删除；鼠标按键映射与跨设备重分配未实现 |
| §4.4 宏 | ✅（不开放） | 无宏编辑器/录制/执行入口，符合当前版本要求 |
| §5.1 自动检测/发现/首页展示 | ✅/⚠️ | 同前（4s 轮询；首页已登记；设备库全量 HID） |
| §5.2 断开移除/保留资料/重连关联 | 🟡/⚠️ | 同前；**新增**：改键 active set 启动/重连自动恢复（启动路径真机验证；物理拔插未验） |
| §5.3 新设备连接页面切换 | ❌ | 未实现自动进入新设备页面（F13）；请产品确认 |
| §5.4 设备名称（官方/自定义） | ✅ | 同前（D1 UI smoke+persist） |
| §5.5 设备分组（CRUD/拖动/图标/颜色/折叠/排序） | ✅/🟡 | 同前（真实拖拽未自动化） |
| §5.6 搜索（名称/分组/品牌/型号）+ 定位设置 | ✅ | 同前 |
| §6.1 每设备独立配置 | ✅ | 同前；改键矩阵/磁轴不进标量档案（边界清晰） |
| §6.2 档案管理（CRUD/默认/关联/导入导出/数量上限） | ⚠️ | 同前；F4 数量上限未实现 |
| §6.3 游戏/应用前台自动切换 | ✅/🟡 | 同前；**新增边界**：自动切换不写 keymap/磁轴（只写标量档案能力）；自动恢复与自动切换并发仅单测 |
| §6.4 桌面默认/退出策略/手动切换 | ✅/🟡 | 同前 |
| §6.5 导入导出校验 | ✅/🟡 | 同前（改键/磁轴不参与档案导入导出） |
| §6.6 备份（更改/定期、保留 7 可调、恢复确认） | ✅/🟡 | 同前（F16 已修+回归；改键 sets 与磁轴基线独立存储，不进档案备份） |
| §6.7 不跨电脑同步、不上传个人配置 | ✅ | 同前；改键 sets/基线仅本地 `userData/keymaps.json`、`keymap-baseline.json`、`magnetic-baseline.json` 之类（本地） |
| §7.1 自动保存 + 自动写入 | ✅（RS7 回报率/改键/磁轴） | 回报率 `profile:smoke`；改键/磁轴写入自动回读（E4/受控写入）；改键 sets 应用回读一致 |
| §7.2 写入安全（身份/型号/适配器/能力/权限） | ✅ | 主进程重新解析身份；型号/能力门禁；写入门禁常量（E4 后置 true，`--e4-no-force` 复核；IPC 永不 force）；事务回读/失败恢复；SOCD 管理键保护；适配器授权不增加写入；无绕过路径 |
| §7.3 离线修改/待同步/重连写入/失败保留 | ✅/🟡 | 标量档案同前；改键/磁轴为设备直写（离线拒绝/失败恢复，单测）；改键 active set 启动/重连自动恢复（启动真机；物理拔插未验） |
| §7.4 配置状态区分 | ✅/🟡 | 同前（F9/F10 关闭） |
| §8 适配器系统（导入确认/长期授权/撤销/网页分析） | ✅（最小）/❌ | 同前；网页 Hub 自动生成适配器暂缓 |
| §9 GitHub 资源中心（清单/校验/缓存/离线） | ✅/🟡 | 同前；真实 raw 200 且 sha 一致；断网/大文件未测 |
| §10 更新系统（适配器自动；主程序确认） | ⚠️/🟡 | 同前（G3：适配器更新显式确认、无签名） |
| §11 离线能力 | ✅/🟡 | 同前；键盘功能本地设备直写（不依赖网络）；离线重启官方图占位（F5） |
| §12.1 多语言（zh-Hans/zh-Hant/en/ja） | ✅/🟡 | 503+ 键四语言；**键盘/磁轴界面四语言已接线**并在 1440/1280/960 实测；en 仅 `USB 有线` 允许残留；主进程消息仍 zh-Hans（渲染层映射/未知回退）；托盘菜单真实点击未验 |
| §12.2 主题（浅/深/跟随系统） | ✅ | 同前 |
| §12.3 开机自启动（默认关闭） | ✅/⚠️ | 同前（G1 关闭；真实登录自启未测） |
| §12.4 系统托盘/关闭最小化 | ✅/🟡 | 同前（托盘菜单真实点击/BitDock 限制） |
| §12.5 后台运行（监测/更新检查） | ✅/🟡 | 同前 |
| §13 UI/UX | ✅/⚠️ | 键盘/磁轴界面按设计体系：只显示设备/功能/参数/当前值/状态；短标签（平衡/最后优先）；SOCD 只读/受管提示；恢复确认弹层；无 HID/协议/枚举名泄露；**发现的小优化项见 §5.3**（继承默认仅悬停提示、禁用/更换即时写入无二次确认） |
| §14 技术架构（分层/协议与 UI 分离/typed IPC） | ✅ | 新增 `rs7-keymap-protocol`/`rs7-magnetic-protocol`/`keymap-controller`/`magnetic-controller`/`keymap/store`/`keyboard-control`；契约/IPC/preload；renderer 不 import Node/electron/node-hid；协议与 UI 分离；无第三方代码执行 |
| §15 测试要求 | 🟡/✅ | **413 单测/46 文件** + 多 smoke/CLI（routes/keyboard/catalog×2/resources×2/check/hub/profile/probes + keymap/magnetic E4）；真机 E4 + UI 证据；无组件 RTL/Playwright E2E；真实拖拽/文件对话框/托盘点击/安装版键盘未自动化 |
| §16 阶段与交付/安装包 | ✅/⚠️ | 新最终包已重打（15:30，`68ed3157…`，129,895,676 B）；**§6.10：同源 app.asar 打包版探针/E4/UI 只读/基线通过**；**新包安装/升级/卸载/自启动清理未实机**（安装器同 §6.9 已验；用户生产安装运行中）；新包未签名；干净机器/交互式向导/升级/降级/per-machine/portable 未验证；真实控制覆盖 RS7 回报率/改键/磁轴，其它鼠标/键盘功能未实现；Web Hub 分析暂缓 |

## 5. 已修复项复核与新发现

### 5.1 已关闭/已解决（上一轮结论保持）

| 项 | 结果 | 证据 |
| --- | --- | --- |
| **F1** 4000/8000 未验证却开放 | **已关闭** | lead 实机 `--s6-keyboard-verify=4000/8000 --confirm-write` 两次 verified；证据 §7.2.1/COMPATIBILITY 同步；QA 复跑 1000/2000；本轮键盘/磁轴 E4 补充验证门禁 |
| **F16** 备份达上限恢复最旧失败/目标被删 | **已关闭** | 先 `readBackup`→`createBackup('manual')`→`applyBackup`；3 回归测试+store 测试；QA 临时目录 A–E 通过；`test` 413 项含这些用例 |
| **F2** 设备库隐藏未知/歧义 | **已关闭** | 设备库全量 HID+其他 HID 折叠+支持标签；`catalog:ui-smoke` ok |
| **F9** / **F10** / **F11** | **已关闭** | 断连文案分态 / 移除 `syncing` / 导入 ≤256KB、≤50 字段；本轮 `test` 通过 |
| preload zod-JIT 吞事件 / 路由动画阻塞 / D1 搜索重复 / 灯光原始值 / 重复 Hub 按钮 / 侧栏品牌重复 / 备份列表与标签 / 资源卡去重与文案 / auto 文案 / 侧栏设备项进入各自设备页 | **已修复并验证** | 上一轮 QA 实测（CDP/smoke/单测）；本轮回归 `ui:routes-smoke`/`catalog`/`resources`/`keyboard:ui-smoke` 继续通过 |
| NSIS 卸载清理自启动 Run 项（G1） / 资源 UI smoke 断言（G2） | **已关闭** | researcher §6.9 实测卸载清理；lead 修断言后 QA 复跑 14/14 |

### 5.2 键盘/磁轴开发过程中已处理的问题与定案（非 QA 新发现，供追溯）

| 项 | 处理/定案 | 证据/说明 |
| --- | --- | --- |
| SOCD/高级槽原始枚举名泄露风险（如 `SOCD_BALANCE`、`SOCD_KEY1/KEY2`） | UI 使用短标签（平衡/最后优先等），不显示原始枚举名；只读块 3 槽 | §3.6 实测 `平衡/最后优先`；`docs/KEYBOARD-CONTROL.md`、`keyboard-advanced-actions.md` |
| 磁轴特殊值来源不明（A/D=0.30、LCtrl=0.80、Q/E/LShift/Z RT off 等） | 定案：A/D、LShift/Z、Q/E 的 travel/RT 由 SOCD 槽 point/rt 决定（slot0/1/2），LCtrl(5,0) 独立值无槽解释；UI 单键不可改、全局跳过、全局汇总排除；文档写明 | E4 因果确认（`keyboard-advanced-actions.md` §1/§4.3）；UI `由 SOCD 设置管理`、`SOCD 跳过`、只读 3 槽 |
| 磁轴单位冲突（ATK JS ×0.001 vs 实测范围/步进/默认值） | 定案 **×0.01 mm**：150=1.50mm、50=0.50mm、16=0.16mm；范围 travel 0.10–3.40 step 0.02、RT 0.02–3.40、deadband 0.02–0.50（保守）；写入 raw=round(mm×100) | `docs/KEYBOARD-CONTROL.md` §5/§7、协议证据 §1；E4 往返成功；UI 显示 1.50/0.50/0.16 |
| `0x1E get_default_buffer` 不支持 → 层默认值来源 | 层 0 默认=内置观测矩阵（80 物理键，与 F11/F12/Esc 等只读核对）；层 1–3 “恢复”用首次读取基线；UI 对继承键显示基名+悬停“继承默认”，层 1–3 修改标记/恢复以基线为准 | §3.6 层 2/4 继承 61/53 与 raw 一致；§3.3 只读 |
| 改键 `keyboard.keymap` 是否进入配置档案/自动切换 | 定案：`keyboard.keymap` 仅矩阵能力；`VERIFIED_CAPABILITIES`（标量档案）仍仅 `keyboard.polling_rate`；keymap/磁轴不进档案/备份/自动切换；自动切换不写 keymap/磁轴 | `docs/KEYBOARD-CONTROL.md` §2.2/§8；`tests/profile-capabilities.test.ts` 5 项；本轮矩阵 §4 |
| 并发读交错/延迟响应（多读者共享接口） | 服务层排空队列+严格回显匹配+串行化+len 校验；ATK HUB 同时打开可能偶发超时（返回错误/重试，不误报成功） | `rs7-keyboard-transport.ts`；只读探针 14:43/14:57 捕获中间态、15:02 后恢复；`check2` 与 `final-baseline` 全量一致 |
| 写入门禁（避免“UI 可点即声明可写”） | `KEYMAP_WRITE_E4_VERIFIED`/`MAGNETIC_WRITE_E4_VERIFIED` E4 后置 true；`--e4-no-force` 复核；IPC 永不传 force；`getKeyboardFeatureSupport` 与门禁一致 | §3.4 CLI E4 8/8；`keyboard:ui-smoke`/UI features 全 true |
| 重连/启动自动恢复 active set | `reapplyKeymapsForDevices` 已接线；启动路径 A/B/无 active 真机验证；物理拔插 `added` 复用同一函数（未真机拔插） | `docs/KEYBOARD-CONTROL.md` §9/§14；待办清单 X21 |

### 5.3 仍开放 / 新发现（分级）

| 编号 | 级别 | 项 | 现状与建议 |
| --- | --- | --- | --- |
| K1（新，P3） | P3（UI 观察） | 层 2/4 继承默认不以常显文字标注（仅弱化样式+悬停 `继承默认`）；`禁用此键`/更换/交换点击后立即写入设备（无二次确认弹层，禁用/应用在弹层内 | 不阻断；建议后续在继承键加小角标/在选择后加“将写入设备”确认，或文档说明；用户清单 Q/R 已写明操作会立即生效 |
| K2（新，P3） | P3（未验证） | 断电/重启持久化未验（仅 HID 重开保持）；磁轴批量写协议 `0d/0e` 未验（实现为逐键写）；全键 `travel-all`/`rt-all` 无 CLI E4（UI 全局触发点+恢复基线由 exec-ui 执行）；物理拔插重连自动恢复未真机；自动切换与 keymap/磁轴并发未真机 | 已在 §3.8/清单 X17–X22 列明；建议后续专项验证 |
| K3（新，P3） | P3（设计边界） | 层 1–3 默认=首次读取基线（非出厂）；层 0 默认=内置表（0x1E 不支持）；磁轴基线=首次读取快照（当前设备既有非默认值会进入基线）；当前设备既有 LCtrl 0.80/A/D 0.30 等来自 SOCD 槽/既有状态，非测试遗留 | 文档写明；未做恢复出厂/清槽；用户按需自行决定 |
| K4（新，P3） | P3（覆盖） | **新包未实机安装/升级/卸载**（§6.10 以同源 app.asar 打包版验证探针/E4/UI 只读/基线；用户生产安装运行中；安装器同 §6.9 已验）；打包版 UI 写入点击未验证；真实 2u 布局、keyClass 82/120/126 名称未全确认；无组件/RTL/Playwright E2E；托盘菜单真实点击未验 | 负责人确认接受；条件允许时实机补验安装/升级/卸载；后续无 BitDock 机器+E2E 补齐 |
| G3 | P2（需求差距） | 适配器更新未“自动下载/自动安装”，且无数字签名 | 同前（显式确认+sha256+回滚；TOFU） |
| G4/G5 | P3 | `resources[]` 未消费、真实第三方更新/断网/大包未验 | 同前 |
| F3（部分） | P3 | 首页未登记键鼠不显示 | 设备库已全量；与 §5.1 字面差距，建议产品确认 |
| F4 | P2 | 配置档案数量上限与调整 | 未实现；建议上限+设置或明确推迟 |
| F5 | P3 | 官方产品图/Logo 离线缓存仍为内存 | 同前 |
| F8 | P3 | 备份间隔 15/30/60；导出仅当前；恢复整库 | 同前（文档化） |
| F12 | P3 | `writeAllowed` 型号级语义 | 能力级门禁在写入口生效；本轮新增强调（E4 常量+能力注册） |
| F13 | P3 | 新设备自动进入页面 | 未实现 |
| F14 | P3 | 断开后首页保留卡片 | 设计取舍，待产品确认 |
| F15 | P3 | 组件/E2E/自动化缺口 | 同前；键盘 UI 证据为截图+D2 DOM 断言，非自动化 E2E |
| G6/G7/G8/G9/G10/G11 | P3 | 托盘菜单真实点击(BitDock)、自动切换仅 RS7 真机/keep/restore 单测、真实登录自启、文件对话框/安装升级/未签名、i18n 限制、卸载保留数据 | 同前；详见 §7 |

## 6. 最终安装包验收

### 6.1 本轮新最终包（HEAD `291d55a`；`BUILD-RELEASE.md` §6.10 已记录）

- **产物（QA 核对）**：`release/KM-Hub-Setup-0.1.0.exe` **129,895,676 B**、sha256 `68ed315702e292041ea24591dc50140221fd0cdeb6aa77de134cb73bdd4e0fb9`、mtime **15:30:00**、未签名（NSIS x64 per-user）；`blockmap` 135,956 B sha256 `4c5792d1e84e272b4f01efedbd5b57b0c4587f9a646468f9673c8a3a4a511400`；portable `115,348,016 B` sha256 `548544e40e774f55288e6d364283348fbf81d2a5255d64807481518262a33a7c`（运行时未验证，不纳入验收）；`release/win-unpacked` 为 portable 重建版（`resources/app.asar` 64,961,022 B sha256 `da98848425e8e2deb22e54a53f7064c58e7f86ca6e81ddf760593e291398782b`，与 NSIS 包内 app.asar 同构建同哈希）。旧 `ef154f2c…`/`e24b64cc…`/`72344fb5…` 不再引用。构建日志 `_toolchain/packaging-logs/final-r3/`。
- **打包版验证（researcher §6.10；`win-unpacked/KM Hub.exe`，临时 `--data-dir`，与 NSIS 同源 app.asar）**：
  - 只读探针：`--smoke` OK/crashed=false、`--hid-discover` 6 设备 23 接口 readOnly、`--s6-keyboard-probe` **2000 Hz**/灯光 4/127/255,0,0/100/adapterReportRate 2000；stderr 空。
  - 打包版 E4：`--keymap-e4 --confirm-write --e4-no-force` exit 0、ok=true、8/8、finalDiff=[]（1,607 ms）；`--magnetic-e4 --confirm-write --e4-no-force` exit 0、ok=true、8/8、finalDiff=[]（2,328 ms）；E4 后只读基线复核一致（F11=00 44/F12=00 45、A/D 0.30、LCtrl 0.80、F12 1.50、RT/死区/SOCD 槽原样、rate 2000、layer 4）。
  - 打包版 UI 只读 CDP：设备详情含 `改键`/`磁轴` 页签、当前 2000 Hz/写入已验证/灯光 4/127/255,0,0/100；磁轴页全局/死区/触发点/RT/SOCD 只读 3 槽（`A + D 平衡 基准触发点 0.30 mm 快速触发 开启`、`Shift + Z 最后优先 1.50/关闭`、`Q + E 最后优先 1.50/关闭`）；网格 title `A/D · 0.30 · 由 SOCD 设置管理`、`Ctrl · 0.80`、`F12 · 1.50`；选 A 显示由 SOCD 管理、选 Ctrl 可编辑；改键页 4 层/网格/恢复本层默认/暂无配置；`consoleErrors=[]`；**未点任何写入/保存/应用/恢复按钮**。
  - 用户环境未动：`E:\Apps\KM HUB` 6 进程未杀/未覆盖；`%APPDATA%\KM Hub` 关键文件 mtime 未变（profiles 12:27:34、app-settings 12:27:26、autoStart:false）；无新增 keymap/magnetic 文件；打包实例已停、临时目录已清理。
- **未执行（重要，见 §8.2）**：**新包静默安装/升级/卸载/自启动清理未在 291d55a 包上重跑**——用户生产安装 `E:\Apps\KM HUB` 运行中、旧卸载项存在、真实 userData 在 `%APPDATA%\KM Hub`，按 lead 指示避免覆盖/干扰；安装器脚本/配置（`packaging/installer.nsh`、`electron-builder.yml` nsis 段）与 `8605d38` §6.9 **完全相同，仅 app.asar 变化**，§6.9 的安装/卸载/自启动开→关/重装再注册/数据保留验证仍具参考效力。**用户升级路径**：退出旧版（托盘退出/结束进程）→ 运行新 `KM-Hub-Setup-0.1.0.exe`（per-user、可改目录；若旧版装在 `E:\Apps\KM HUB`，向导选同目录或按向导覆盖；`%APPDATA%\KM Hub` 保留）。
- **已知记录**：含空格 `--data-dir` 经 PowerShell `Start-Process` 会被拆参（data-dir 失效 → 回退真实 userData → 与用户实例单实例锁冲突退出；未写用户数据）；请用无空格临时目录或自行加引号。

### 6.2 上一包 `8605d38`（§6.9，安装/卸载/自启动清理已验证；包已被 15:30 新包取代）

| 项 | 结果 |
| --- | --- |
| 静默安装 / 探针 | `/S` exit 0，8,110 ms；只读探针 SMOKE_OK/6 设备 23 接口/1000 Hz/stderr 空 |
| UI/设置/自启动/卸载 | 侧栏设备项、设置资源卡、8s 自动检查、自启动 `electron.app.KM Hub` 开→关、卸载（自启动开）Run 清除、数据保留哈希一致、重装再注册、最终卸载通过 |
| 未验证 | 干净机器/向导/升级/per-machine/portable/托盘点击/自动切换安装版/真实登录自启/`--hidden` 与关闭到托盘本轮重跑 |

### 6.3 更早包（§6.8 `f4a438e`）

旧包 `e24b64cc…` 为“自启动开启卸载残留 Run 项”缺陷发现记录，已由 §6.9 修复并实测；不再引用。

## 7. 风险与未验证项（发布视角）

1. **发布说明/接受项（新包）**：`68ed3157…` 打包版同源验证已通过（§6.10：探针/E4/UI 只读/基线复核）；**新包未实机安装/升级/卸载/自启动清理**（用户生产安装运行中；安装器同 §6.9 已验）。须负责人确认接受该限制并写入发布说明；用户升级按 §6.1 路径（退出旧版→运行新包→数据保留）。若后续能实机安装，建议补验再升级/卸载。
2. **键盘/磁轴未验证项**：断电持久化；批量写 `0d/0e`；全键 travel-all/rt-all CLI E4；物理拔插重连自动恢复；自动切换与 keymap/磁轴并发；安装版键盘功能；真实 2u 布局/keyClass 82/120/126 名称；SOCD 直接写优先级（已拒绝，未测设备行为）。
3. **需求差距（P2）**：G3 适配器自动下载/安装与签名；F4 配置数量上限；F3 首页未登记键鼠；F5 官方图片离线缓存。
4. **真实设备限制**：RS7 可写=回报率四档+改键+磁轴；灯光只读；鼠标 Z1 离线未验证；其它品牌/键盘/鼠标 DPI/映射/滚轮测试未实现；自动切换仅 RS7 真机；Win+D 被 BitDock 接管。
5. **安装/分发**：未签名（SmartScreen/杀软）；干净机器/交互式向导/升级/降级/多用户/per-machine/portable 未验证；Windows 10/ARM64 未测；`CompanyName` 默认外观。
6. **网络/更新**：真实断网/代理/超时未测；线上无 release/adapters；TOFU 无公钥；`resources[]` 未被消费；6h 周期未实跑；大安装包下载/打开未实测。
7. **测试覆盖**：无组件/RTL/Playwright E2E；真实拖拽/文件对话框/托盘点击/安装版键盘与自动切换未自动化；键盘 UI 证据为截图+D2 DOM 断言；`hub:open-smoke` 依赖网络。
8. **产品语义待确认**：F14 断开后首页保留卡片；F13 新设备自动进入页面；F3 首页仅注册表型号；F8 备份粒度；F12 型号级 `writeAllowed`；卸载保留用户数据；改键“禁用/更换即时写入”与继承默认提示方式（K1）。
9. **i18n 限制**：主进程消息 zh-Hans（渲染层映射/未知回退原文）；官方名/连接描述/真实 HID 名/语言原生名不翻译；日期/数字本地化未目视；托盘菜单真实点击未验。

## 8. 验收结论与评分

### 8.1 评分（相对总提示词全部要求；100 分制）

| 维度 | 权重 | 得分 | 说明 |
| --- | --- | --- | --- |
| 需求对照/范围与诚实声明 | 8 | 7.3 | 已实现/未实现/未验证区分清楚；改键/磁轴能力与边界文档完整 |
| 设备发现与身份（只读） | 8 | 6.8 | 全量 HID 可见；首页未登记键鼠未显示 |
| 真实设备控制 | 18 | 17.0 | RS7：回报率四档 + 改键（E4/sets/4 层/80 键）+ 磁轴（travel/RT/deadband E4，全局/恢复基线真机，SOCD 只读）；灯光只读；鼠标离线；断电保持未验 |
| 配置档案/同步/备份/导入导出 | 14 | 12.6 | F16 修复+回归；F4 未做；F8 粒度限制；改键/磁轴不进档案为设计 |
| 设备管理（名称/分组/排序/搜索） | 9 | 7.6 | 全栈+smoke+persist；真实拖拽人工；首页限制 |
| 平台基础与自动切换 | 12 | 9.4 | 托盘/关闭/单实例/自启动/自动切换真实验证；安装版/登录自启/托盘点击未验 |
| 多语言与 UI 简洁性 | 8 | 7.5 | 四语言 CDP（含键盘页 1440/1280/960 无溢出）；文案清理；允许残留/主进程映射限制；K1 小优化项 |
| 适配器/资源中心/更新 | 9 | 6.5 | 最小声明式适配器/缓存/更新；无网页分析/自动下载安装/签名；线上无真实条目 |
| 安全/权限/离线 | 7 | 5.6 | 能力级门禁+写入门禁常量+无绕过；隔离 Hub/无上传；真实断网未测；官方图缓存未持久；未签名 |
| 测试与发布/安装 | 7 | 6.0 | 413 测试+多 smoke/CLI+两轮 E4+受控写入+UI 证据；打包版同源验证通过（§6.10）；新包安装/升级/卸载未实机（已知限制）；无 E2E/组件测试 |
| **合计** | **100** | **86.3 → 86** | |

### 8.2 最终验收结论：**通过（附已知限制/未验证项；新包未实机安装/升级/卸载为已接受限制）**

**依据**：HEAD `291d55a` 全门禁通过（typecheck/lint/test 413/413/build/smoke/9 路由/键盘/catalog×2/resources×2/check）；改键与磁轴只读基线、CLI E4（两轮 8/8、finalDiff=0）、受控写入回归（逐步外部探针确认并恢复）、UI 只读走查（4 层/弹层/磁轴/SOCD/四语言/无溢出）均通过；打包版（同源 app.asar）只读探针/两轮 E4/基线复核/UI 只读 CDP 通过（§6.10）；最终设备基线全量 diff=0 且 **rate 保持用户默认 2000 Hz**；F1/F16/G1/G2 关闭；无未关闭阻断缺陷。

**发布前须确认（非阻断，须写入交付说明）：**
1. **新最终包（已同源验证；安装/卸载未实机）**：`release/KM-Hub-Setup-0.1.0.exe`（`291d55a`，`68ed3157…`，15:30，129,895,676 B）已由 researcher 以同源 `win-unpacked` 验证探针/E4/UI 只读/基线（§6.10）；**静默安装/升级/卸载/自启动清理未在新包实机执行**（用户生产安装运行中；安装器与 §6.9 相同）。须负责人确认接受并写入发布说明；后续如条件允许，建议实机补验安装/升级/卸载；用户升级路径见 §6.1。
2. **已知限制接受**：G3（适配器更新显式确认、无签名/TOFU）；F3 首页未登记键鼠；F4 配置数量上限；F5 官方图片离线缓存；F8 备份粒度；F12 型号级 `writeAllowed`；F13 新设备自动进入页面；F14 断开保留卡片；`resources[]` 未消费；卸载保留用户数据；K1（继承默认提示/即时写入）；K3 基线语义。
3. **未验证项接受或补验**：键盘/磁轴断电持久化、批量写、全键 travel-all/rt-all CLI E4、物理拔插重连、自动切换与 keymap/磁轴并发、安装版键盘功能；托盘菜单真实点击/图标（BitDock）；真实登录自启；安装版自动切换；`--hidden`/关闭到托盘（新包）；干净机器/新用户；交互式向导/改目录；升级/降级/覆盖；多用户/per-machine；SmartScreen/杀软；portable；真实断网/代理；真实发布 release/adapters 下载/更新/权限变化；大包下载；Windows 10/ARM64；i18n 已知限制。
4. **测试与发布建议**：后续补组件/RTL/E2E（键盘弹层/磁轴滑块/SOCD 只读）；无 BitDock 机器补托盘/登录自启；发布演练真实 release/adapters；改 productName 同步 `packaging/installer.nsh`；固定安装包哈希。

**结论：本版本在已交付范围内验收通过；上述新包安装/卸载未实机为已知限制（同源验证已过、安装器已验证），经负责人确认并写入发布说明后即可交付。**

## 9. 交付物与操作记录

- QA 更新：`docs/QA-REPORT.md`（v2.0）、`docs/TEST-CHECKLIST.md`（v2.0，新增 Q/R）；`docs/KEYBOARD-CONTROL.md`/`docs/s6-evidence/*`/`docs/COMPATIBILITY.md` 为开发/lead 文档；`docs/BUILD-RELEASE.md` §6.10 由 researcher 回填。QA 未改源码、未 commit/push。
- QA 产物（本地、gitignored）：`tools/review/qa-keyboard-readonly.mjs`、`tools/review/qa-kbd-out/*.json`（基线/E4 前后/受控写入/final-baseline 与 UI CDP 输出）、`qa-ui-*.js`、`qa-write-*.js`、`qa-list-procs.ps1`、`qa-stop-ui.ps1`；E4 结果 `tools/atk-verify/out/{keymap,magnetic}-e4-{before,result}-2026-12-20T07-*.json`；exec-ui 截图 `tools/review/keymap-shots/`；打包日志 `_toolchain/packaging-logs/final-r3/`。
- 本轮 QA 全部使用临时 `--data-dir`（`%TEMP%\kmhub-qa-kbd\…`）；隐藏实例（CDP 9470/9471）测试后结束并清理（`QA_REMAIN=0`）；用户实例 `KM Hub.exe` 6 进程保持运行未触碰；`%APPDATA%\KM Hub` 未改；设备恢复基线、rate 2000；当前无 QA 遗留 electron 进程。
- 未由 QA 执行：新包安装/卸载（§6.10 亦未执行：用户生产安装运行中；安装器同 §6.9 已验证）；物理拔插重连/断电持久化/批量写/全键磁轴 CLI E4；受控写入中的 RT 0.60/deadband 0.20/全局 1.60（exec-ui 13 步 + CLI E4 覆盖，QA 只读验证恢复）；真实登录自启/托盘菜单点击（BitDock）/干净机器/真实断网/真实发布更新；已列清单。
