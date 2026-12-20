# KM Hub 问题整合整改报告（2026-12-20 晚）

> 范围：跨电脑显示错误设备（P0）→ 页面架构与独立功能页（P1/P2）→ 其他页面视觉与数据一致性（P3）→ 回归验证（P4）。
> 代码提交：`d6df615`（fix(device+ui)，干净工作树）；新安装包见本文件 §5.4 与 `docs/BUILD-RELEASE.md §6.11`。
> 证据目录（本地、已 gitignore）：`_toolchain/remediation-2026-12-20/`（16 张截图 + 全部 smoke 日志）；截图亦可用 `--capture` 重新生成。

---

## 0. 结论摘要

| 项 | 结果 |
| --- | --- |
| P0 根因 | **不是安装包打包了开发机 userData**；是首页展示派生以静态型号注册表为“设备目录”遍历，无设备也输出 ATK 型号卡片；另有配置档案无条件播种 RS7 默认档案、演示 Mock 页正式版默认可见两条同类泄漏 |
| P0 修复 | 首页/侧栏/标题栏/设备详情只输出**本机当前 HID 枚举并解析出的在连鼠标/键盘**；配置档案只对“当前连接或本地已有档案”型号展示/建默认档案；Mock/演示默认隐藏（开发构建或用户主动演示模式） |
| P1–P3 | 设备详情只留概览+功能入口+原厂 Hub 入口；改键/磁轴/回报率/灯光/设备信息拆为独立路由页面；统一 `PageShell`+`SectionCard`+`FeaturePage` 与设计 token；四语言文案同步；旧 in-detail 堆叠与演示页默认入口移除 |
| 已真机回归 | 回报率**真实写入**：2000→1000→回读 1000→恢复 2000→回读 2000（`--profile-smoke` git 轨道）；改键 E4：8/8、`finalDiff=[]`；磁轴 E4：8/8、`finalDiff=[]`；设备状态全部恢复 |
| 自动化 | typecheck 0 error、lint 0 error、vitest **416/416（46 文件）**、`electron-vite build` 通过 |
| 真实 UI（只读） | `--ui-routes-smoke`：14 路由 + 演示模式开关，`consoleErrors=[]`；`--keyboard-ui-smoke`：详情 6 个功能入口、回报率页读取 `2000 Hz` 成功、灯光页只读原值 4/127/255,0,0/100 |
| 新安装包 | `release/KM-Hub-Setup-0.1.0.exe`：129,899,525 B，sha256 `2825cf9f8caae662ec9a7f3f85eb556fcb6a76a2aa20aff2e18e053de39d113a`（HEAD `d6df615`，干净树）；`app.asar` 64,992,942 B sha256 `5b9dd7db…` |
| 未完成真实验收 | **第二台电脑/无 ATK 设备真机**（本机 RS7+Z1 在连，空列表场景由单测与逻辑覆盖）；全新安装/升级/卸载/自启动清理（用户生产安装运行中，未覆盖）；portable 运行时 |

---

## 1. 问题一：跨电脑安装后显示错误设备

### 1.1 根本原因（三条独立泄漏，主因是第 1 条）

**根因 1（主因）：首页“设备列表”把静态型号注册表当成了设备来源。**

- 修复前 `electron/main/hub/showcase.ts` 的 `deriveShowcaseEntries()` 遍历 `input.hubs`（`HUB_ENTRIES` 静态注册表：RS7 / 烈空 Z1 / Horizon），对每个键鼠型号无条件 `entries.push(...)`，只在 `connection` 字段上反映是否连接（`connected / sleeping / disconnected`）。
- 渲染层 `hub-store.showcase` → 设备页、侧栏、标题栏、设备详情全部直接消费 showcase，**没有按 connected 过滤**；`hub-store` 还会把 `activeDeviceKey` 默认选到第一张 disconnected 卡片；设备详情 `devices[0]` 回落会显示该型号。
- 结果：全新电脑（`identities=[]`、`device-presence.json` 为空）启动后，会生成 **2 张 ATK 卡片**（`atk.aero-rs7-rgb`、`atk.mouse-liekong-z1`，均“未连接”；`atk.horizon` 为 `kind:'other'` 被排除），侧栏/标题栏/详情同步出现 —— 即用户看到的“开发机的设备”。`presence` 只改变状态文案，不决定去留。
- 旧安装包 `release/KM-Hub-Setup-0.1.0.exe`（sha `68ed3157…`，15:30 构建）内 `out/main/index.js` 为上述旧逻辑，故安装后必现。

**根因 2（同源泄漏）：配置档案页无条件播种 RS7 默认档案。**

- `ProfileService.snapshot()` 调用 `ensureDefaults()`，对所有 `profileDeviceDefs()`（已验证能力的 RS7）执行 `store.ensureDefault(RS7_KEY, RS7_MODEL)` 并落盘 `profiles.json`。
- 全新电脑即使没有任何设备，配置中心页也会出现 `ATK RS7 RGB / 未连接` 卡片，且把开发机型号的 deviceKey 写入用户目录。

**根因 3（同类污染，非 ATK 来源）：演示/Mock 数据在正式版默认可见。**

- `sidebar` 无条件渲染 `legacy` 分组（“功能演示”→ 鼠标控制 / 磁轴键盘），`mouse.tsx`/`keyboard.tsx` 展示虚构 Nova/Aero 演示设备并带“演示数据”；诊断页「演示控制」也直接可见。

**其它已清理的硬编码**：`device-detail.tsx` 的 `item.deviceKey ?? RS7_DEVICE_KEY` 兜底、已删除的 `keyboard-section.tsx` 的同名兜底；详情页 `devices[0]` 回落（改为只按 `activeDeviceKey` 精确取，找不到显示“设备已断开”空态）。

### 1.2 数据链路（修复后）

```
本机 HID 枚举（node-hid devicesAsync，只读）
  → groupInterfaces / baseDeviceKey（hid:vid:pid:product-slug）
  → HidWatcher 快照（4s 轮询 + 插拔差集事件）
  → IdentityService.map()（MODEL_RULES 只读匹配 → identified/confirmed/ambiguous/unknown）
  → HubShowcaseService.list() / deriveShowcaseEntries()
       · 只遍历 identities：不在本机结果里的型号不进入
       · 仅输出 kind=mouse|keyboard 且能匹配已登记 Hub 型号的身份结果
       · connection 恒为 connected（未连接/断开即不存在）
       · 静态资料（品牌/型号/Logo/产品图/显示名）来自 Hub 注册表 + 官方资源清单，仅作身份解析后的补充
  → DeviceShowcaseItem[]（key: hubId:modelId[#n]；deviceKey 为本机真实 deviceKey）
  → Renderer HubStore（单一 activeDeviceKey）→ 首页/侧栏/标题栏/设备详情/功能页
```

- 启动时序：`HidWatcher.start()` 先 `scanNow()`；`showcase.list()` 内部 `identity.map()` 再次 `scanNow()`（并发去重），保证首页渲染前完成本机枚举；HID 差集事件 → `refreshIdentity` → 列表实时刷新。
- 断开/重新插拔：设备不在 identities → 从 showcase 消失；`hub-store` 把失效的 `activeDeviceKey` 清空或切到仍在连的设备；重新插入 → 重新出现。已验证的本地配置与档案不删除（见 1.3）。
- 两台电脑/两台不同设备：互不共享任何设备事实；安装包不包含 userData 种子（`electron-builder.yml` 仅 `out/**`、`package.json`、`resources/**`；旧包 asar 文件清单取证也确认无 `profiles/device-presence/identity-selections/catalog/keymaps` 等 JSON）。
- GitHub 资源/原厂 Hub 仅提供设备静态数据库/图片/适配器/更新包，不提供其他用户的实际连接列表；`library`/`diagnostics` 只展示本机 HID 枚举结果（含未识别/未登记设备，只读）。

### 1.3 修复内容

| 文件 | 改动 |
| --- | --- |
| `electron/main/hub/showcase.ts` | `deriveShowcaseEntries` 改为**只从 identities 派生**在连鼠标/键盘；移除 `presence` 入参（不再用发现历史“复活”或休眠卡片）；保持注册表型号顺序（键盘在前），同型号多台按 deviceKey 稳定排序；同型号多台 key 加 `#2` 后缀；`presence.record(seen)` 仍记录发现历史 |
| `src/renderer/src/state/hub-store.tsx` | 移除 `if (devices.length === 0) return`；无设备时 `activeDeviceKey` 置 null |
| `electron/main/profile/service.ts` | 新增 `visibleDefs()`/`ensureDefaultsFor()`：只对“当前连接”或“本地已有档案（profilesFor>0）”的型号建默认档案/展示；`snapshot()` 只输出这些设备；`restore()` 同步该规则；`baselineMissing` 复用已取连接映射；**不删除已有档案/配置** |
| `src/renderer/src/pages/device-detail.tsx` | 只按 `activeDeviceKey` 取设备，移除 `devices[0]` 回落与 RS7 deviceKey 兜底；未找到显示断开空态 |
| `src/renderer/src/lib/demo-mode.ts` + `sidebar.tsx`/`App.tsx`/`settings.tsx`/`diagnostics.tsx` | 演示模式开关：开发构建默认开；正式构建默认关（`localStorage kmhub.demo-mode`）；“功能演示”分组/演示路由/诊断演示控制只在演示模式可见；演示路由在未开启时回落到设备首页；设置页新增「演示模式」开关 |
| `src/renderer/src/pages/device-detail.tsx` + 删除 `keyboard-section.tsx` | 清理 `RS7_DEVICE_KEY` 硬编码兜底；旧卡内 tabs/RS7 回退组件移除 |
| `tests/device-showcase.test.ts`、`tests/profile-service.test.ts` | 更新为新语义：空 identities → 空列表（即使历史 presence 非空）；同型号多台；服务层空 HID 不调资源；全新离线 ProfileService → `devices=[]` 且不播种；已有档案断开后仍可见 |

**数据架构边界（代码事实）**：

- 当前电脑实际连接硬件：`HidWatcher` + `IdentityService` + `showcase`（唯一来源）。
- 设备静态资料：`hub/registry.ts`（型号/品牌/官方来源/证据）、`hub/asset-manifest.ts`（官方 Logo/产品图 URL/显示名）、`identity/rules.ts`（VID/PID/产品名规则）、`adapters/atk/*`（协议常量/能力登记）。
- 用户本机配置/改键方案：`userData/` 下 `profiles.json`、`profile-backups/`、`keymaps.json`、`keymap-baseline.json`、`magnetic-baseline.json`、`catalog.json`、`app-settings.json`、`identity-selections.json`（仅用户操作后生成）。
- 设备历史资料：`device-presence.json`（仅记录本机曾经在连的 lastSeenAt，供诊断/后续历史页；**不参与首页显示**）；已有历史保留不删。
- Mock 测试设备：`electron/main/mock/*`（Nova/Aero 虚构设备，供演示页/诊断演示）、`src/renderer/src/data/mock.ts`（演示档案/布局）、`lib/keyboard-mock.ts`（`localStorage kmhub.review.keyboard-mock=1` 的 UI 布局评审钩子）；正式版默认不可见，不参与真实设备列表。
- 安装/卸载：安装包不写 userData；卸载保留 `%APPDATA%/KM Hub`（既有配置与历史不丢）。

---

## 2. 页面架构（统一全局框架 + 独立功能页面）

### 2.1 全局框架（未改产品方向，保持原有控件）

- **顶部标题栏**：KM Hub 品牌（橙色闪电图标）+ 当前设备图标/名称/连接状态 + 原厂 Hub 状态胶囊 + 刷新/外部打开/主题/设置/窗口按钮。
- **左侧导航**：工作区（设备 / 设备库 / 原厂 Hub / 配置中心）；键鼠设备（仅本机在连设备，点击进入各自设备详情）；系统（设置 / 诊断）；演示分组仅演示模式显示。设备子页面（详情/信息/改键/磁轴/回报率/灯光）均高亮「设备」入口。
- **页面壳**：`PageShell`（标题 + 可选描述 + 右侧动作 + `max-w-[1440px] px-7 py-6`）；独立功能页额外用 `FeaturePage` 在顶部固定展示**当前操作设备上下文**（品牌 Logo + 名称 + 连接状态 + 返回按钮），不存在设备时显示“未找到设备/已断开”空态与返回。
- **单一设备状态源**：`HubStore.activeDeviceKey` 驱动详情与全部功能页；侧栏项、设备卡片、搜索定位、深链 `?device=` 都写同一状态；`useShowcaseItem` 精确匹配，不回退到其它设备。

### 2.2 路由表（`src/renderer/src/app/routes.ts`）

| RouteId | 页面 | 侧栏分组 | 说明 |
| --- | --- | --- | --- |
| `devices` | 我的设备 | workspace | 本机在连设备卡片（分组/搜索/拖拽/重命名/移动） |
| `device` | 设备详情（概览） | hidden（高亮设备） | 图片/品牌型号/连接状态/打开原厂 Hub/功能入口/基础信息摘要 |
| `deviceInfo` | 设备信息 | hidden | 名称/官方名/品牌/类型/状态/连接方式/分组/原厂 Hub/型号 ID/上次发现 |
| `keymap` | 键盘改键 | hidden | 仅改键：层/键盘布局/按键映射弹窗/按键配置 sets 保存应用重命名删除 |
| `magnetic` | 磁轴设置 | hidden | 触发点/快速触发/死区（全局+单键）/恢复基线/SOCD 只读槽 |
| `rate` | 回报率 | hidden | 当前值/档位设置/刷新/状态；写后回读确认；断线保存待同步 |
| `lighting` | 键盘灯光 | hidden | 原始值只读（模式/速度/颜色/亮度） |
| `profiles` | 配置中心 | workspace | 每设备配置档案 + 自动切换 |
| `library` | 设备库 | workspace | 本机全部 HID（含未识别/未登记/其他类别，只读） |
| `hub` | 原厂 Hub | workspace | 原厂 Hub 独立打开入口（内嵌为独立 BaseWindow/外部浏览器；**不嵌入主界面**） |
| `settings` | 设置 | system | 外观/语言/设备搜索/启动/演示模式/自动切换/资源与更新/适配器/关于 |
| `diagnostics` | 诊断 | system | HID 扫描/诊断信息；演示控制仅演示模式 |
| `mouse`/`keyboard` | 演示页（Mock） | legacy（仅演示模式） | Nova/Aero 示例数据，默认隐藏 |

### 2.3 能力门控（不支持不伪装）

- **改键 / 磁轴**：入口与页面均调用后端 `getKeyboardFeatureSupport(deviceKey)`（只读身份解析，不打开设备）。仅 `keymapRead` / `magneticRead` 为 true 才出现入口并渲染面板；`keymapWrite` / `magneticWrite` 决定只读/可写（`readOnly`）。查询失败/方法缺失/未连接 → 不显示假开关，页面显示“未连接”或“当前设备尚未验证该功能”；RS7 返回 `keymapRead/Write=true, magneticRead/Write=true`（E4 门禁常量已开）。
- **回报率 / 灯光**：当前后端的 `KeyboardFeatureSupport` 尚未包含这两个字段，页面入口与面板沿用已验证型号 `atk.aero-rs7-rgb` 门控（静态型号常量；仅用于入口，不用于 deviceKey 兜底），未知/其他型号不显示入口。见 §6 风险。

---

## 3. 全局设计系统统一

- 基准：`src/renderer/src/styles/main.css` 语义 token（浅/深两套）——`bg/bg-deep/surface/surface-2/surface-3/line/line-strong/ink/ink-2/ink-3/accent(#ff5a1f)/success/warning/danger`、圆角 `radius-control 11 / card 17 / panel 22 / pill`、字号 `caption 11 / body 13 / title 15 / display 26`、阴影 `shadow-card/float`；深色默认、橙色强调。
- 公共组件（复用，不复制新体系）：`PageShell`、`SectionCard`（→`Card/CardHeader/CardTitle/CardBody`）、`ParameterRow`、`StatTile`、`WriteBar`、`DeviceBrandLogo/DeviceProductVisual`、`Button`、`Badge/StatusDot`、`Input`、`Select`、`Slider`、`Switch`、`Tabs/Segmented`、`Dialog`、`Tooltip`、`IconButton`、`KeyboardGrid`、`KeymapKeyDialog`。
- 新增的公共层：`components/app/feature-page.tsx`（统一功能页外壳：`PageShell` + 设备上下文卡 + 空态）、`lib/use-showcase-item.ts`、`lib/use-keyboard-support.ts`、`lib/demo-mode.ts`。
- 统一项：页头标题/字号/间距、页面背景（沿用 body 渐变 + `bg`）、卡片 `rounded-card border-line bg-surface shadow-card`、功能页设备上下文卡、按钮/输入/分段控件沿用 ui 原语、状态反馈沿用既有 `role="status"` 条与 tone token、四语言文案（新增 26+ 键，四语言集合/占位符一致由 i18n 测试保证）。
- 未做无理由重写：`KeymapPanel`、`MagneticPanel`、`KeymapKeyDialog`、`KeyboardGrid` 逻辑与配色基本原样保留（审计确认无硬编码 hex/rgb，全部语义 token），只更换承载页面与外壳；`keyboard.tsx` 演示页仅保留在演示模式。

---

## 4. 键盘改键页及其它页面处理

### 4.1 键盘改键页（整改重点）

- **之前**：设备详情页把“回报率”“灯光（原始值）”“键盘（改键/磁轴 tabs）”全部堆在一起；改键与磁轴还被塞进同一张卡内 tabs；侧栏“磁轴键盘”实际是 Mock 演示页，导致真实改键与演示页两套观感。
- **现在**：`pages/feature-keymap.tsx` 独立路由 `keymap`：`FeaturePage`（标题“键盘改键” + 设备上下文条 + 返回）→ `SectionCard`（“键盘布局与按键配置”）→ `KeymapPanel`（层 1–4、键盘网格、按键编辑弹窗、按键配置 sets、刷新/恢复本层默认、只读/未验证/未连接门控）。页面不混入回报率/灯光/设备信息/磁轴控件。
- 磁轴同理：`pages/feature-magnetic.tsx` 独立路由 `magnetic`，`FeaturePage` + `SectionCard`（“磁轴参数”）+ `MagneticPanel`。
- 职责与状态：切换页面不改动设备上下文（`activeDeviceKey` 持久于 HubStore）；返回按当前设备回到详情；断连后页面空态；配置/按键方案仍在本地 `userData`，不因页面切换丢失。
- 截图：`_toolchain/remediation-2026-12-20/shots/1440x900-{dark,light}-{device,keymap,magnetic,rate,lighting,deviceInfo,profiles,dashboard}.png`（1440×900，双主题；设备/功能页截图以 RS7 为当前设备）。

### 4.2 其它存在同类问题的页面

| 页面 | 问题 | 处理 |
| --- | --- | --- |
| 配置中心 `profiles.tsx` | 无设备也显示 RS7“未连接”档案卡（无条件播种） | `ProfileService` 只展示“已连接或已有档案”型号；全新电脑空态（文案改为“当前没有已连接或已保存配置档案的设备。”四语言同步）；已有档案断开后仍可管理 |
| 首页/侧栏/标题栏/设备详情 | 展示注册表全量型号（假卡片） | 统一改为 connected-only showcase；详情不再回落到首项 |
| 诊断 `diagnostics.tsx` | “演示控制”与 Mock 开关默认可见 | 仅演示模式显示；HID 扫描/诊断信息保持只读 |
| 设备库 `library.tsx` | 无同类割裂（已用 PageShell/SectionCard） | 保留全部本机 HID 只读展示；无设备时仅显示扫描结果 |
| 设置 `settings.tsx` | 无同类割裂 | 增加「演示模式」开关卡片（说明“使用示例数据”），其余沿用原卡片/参数行 |
| 原厂 Hub `hub.tsx` | 保持独立打开入口，不嵌入主界面；详情页“打开原厂 Hub”保留 | 未改交互；仅入口仍在详情概览卡 |
| 演示页 `mouse.tsx`/`keyboard.tsx`/`keyboard-layout.tsx` | 与原生界面两套观感、默认可见 | 正式版默认隐藏（演示模式开启后才出现，仍有“示例数据/演示数据”标记）；未删除代码，保留供 UI 演示/评审 |
| 鼠标真实功能页 | 无已验证的鼠标控制能力（Z1 休眠/离线），当前只有演示页 | 未新增假页面；详情页“鼠标控制”入口仅在演示模式出现并标注“演示数据”；真实鼠标功能待协议验证后另立任务 |

---

## 5. 验证结果

### 5.1 自动化门禁（2026-12-20 18:20–18:40，HEAD `d6df615`）

| 命令 | 结果 |
| --- | --- |
| `tsc --noEmit` | 0 error |
| `eslint .` | 0 error |
| `vitest run` | **416/416 通过（46 文件）**（原 413 + 新增 3：showcase 空列表/多台、profile 不播种/已有档案保留等） |
| `electron-vite build` | 通过（main/preload/renderer 产物生成） |

### 5.2 真实 UI 与真机只读回归（开发构建，临时 `--data-dir`，不污染真实 `%APPDATA%\KM Hub`）

| 项 | 结果 |
| --- | --- |
| `--ui-routes-smoke` | `ok=true`：14 路由（devices/device/deviceInfo/keymap/magnetic/rate/lighting/library/hub/settings/diagnostics/profiles/mouse/keyboard）全部加载；默认 `mouse/keyboard` 路由回到设备首页；开启 `kmhub.demo-mode=1` 后鼠标/磁轴键盘演示页可正常渲染；`consoleErrors=[]` |
| `--keyboard-ui-smoke`（改写的独立页版） | `ok=true`：首页点击 RS7 卡片 → 详情出现 6 个功能入口（键盘改键/磁轴设置/回报率/灯光（原始值）/配置中心/设备信息）→ 点击回报率入口进入独立页：`读取成功`、当前 `2000 Hz`、四档按钮、2000 选中 → 返回 → 点击灯光入口：`读取成功`、模式 4 / 速度 127 / 颜色 255,0,0 / 亮度 100、只读徽标。**只读 GET，未触发任何写入** |
| 路由 smoke 中的 keymap/magnetic | 默认当前设备为 RS7，keymap/magnetic 页真实调用了 `readKeyboardKeymap` / `readKeyboardMagnetic` 并渲染（页面文本含“读取成功”/磁轴参数），确认拆分后读取链路与真实设备正常 |
| 打包版（`release/win-unpacked/KM Hub.exe`，与 NSIS 同源） | `--smoke`：`SMOKE_OK`，`crashed=false`；`--ui-routes-smoke`：`ok=true`、14 路由、演示开关生效、`consoleErrors=[]`；`--keyboard-ui-smoke`：`ok=true`、6 入口、回报率 `2000 Hz` 读取成功、灯光只读成功 → 证明新包内 node-hid 正常加载（读到了真实 RS7）且新页面已进包 |

### 5.3 真机写入回归（使用标准 smoke；临时 `--data-dir`；设备状态已恢复）

| 项 | 结果 |
| --- | --- |
| 回报率真实写入 `--profile-smoke` | `ok=true`：`before=2000` → 写 `1000` → 回读 `1000`（`verified`）→ 恢复 `2000` → 回读 `2000`（`verified`）；最终设备回读 `2000`；档案状态 `applied`；备份 2 份（临时目录） |
| 改键 E4 `--keymap-e4 --confirm-write --e4-no-force` | `ok=true`，8/8 步骤：snapshot-layer0、set-f12-to-f11、reset-key-f12、save/change/apply set、cleanup、final-layer-identical；`finalDiff=[]`（F11/F12 恢复原值）；elapsed 1,631 ms |
| 磁轴 E4 `--magnetic-e4 --confirm-write --e4-no-force` | `ok=true`，8/8 步骤：F12 travel 1.50↔2.00、RT 0.50↔0.60、deadband 0.16↔0.20 全部回读一致并恢复；`final-magnetic-identical` `diff=[]`；`finalDiff=[]`；elapsed 2,607 ms |
| 用户真实设置 | 用户默认回报率 `2000 Hz` 保持；真实 `%APPDATA%\KM Hub` 未被 smoke 写入（smoke 均用临时 data-dir）；设备物理状态恢复（F11/F12 原键码、F12 travel/RT、deadband 原值） |

> 说明：E4 写入属既有受控验证命令（写后回读+恢复）；本次未改动任何 RS7 协议/写入门禁/回读恢复代码，只重整了页面承载。UI 的写入按钮点击交互（改键弹窗保存、磁轴滑块应用）本次仍只做只读 UI + app 层 E4，未做 UI 点击写入（与既有验收口径一致）。

### 5.4 生产构建与安装包

| 产物 | 大小 | sha256 | 说明 |
| --- | --- | --- | --- |
| `release/KM-Hub-Setup-0.1.0.exe` | **129,899,525 B** | `2825cf9f8caae662ec9a7f3f85eb556fcb6a76a2aa20aff2e18e053de39d113a` | 未签名；x64；per-user；NSIS + `packaging/installer.nsh`；mtime 18:34:59；由 HEAD `d6df615` 干净树构建 |
| `release/KM-Hub-Setup-0.1.0.exe.blockmap` | 135,845 B | `e79f05f4908425a1cb0175e34746ee5fe9f4276c74a76e19ff47fed8839a58e5` | 自动生成 |
| `release/win-unpacked/resources/app.asar` | 64,992,942 B | `5b9dd7dbd219c2916c33ab134765aa434b04363479913a586cb5d570387af4d6` | 含 `kmhub.demo-mode`、`detail-feature-entry`、新 i18n 键与新 showcase 逻辑；与 NSIS 同源 |
| `release/win-unpacked/KM Hub.exe` | 250,847,232 B | `1ee0df4588fd62737fce04280686b8e1d6a8379b1dac2d6136dc705809a1e6a1` | 内层可执行 |
| `release/KM-Hub-0.1.0-portable.exe` | 115,348,885 B | `c451e6185bf0bbbff82d5a0c25a3d5a84d1828cee13beecef88402d34da5780e` | 从同一 `out/` 重建；**运行时未验证**（不纳入验收） |

- 构建命令：`pnpm run dist:nsis`（tsc + electron-vite build + electron-builder --win nsis --x64）exit 0；随后 `electron-builder --win portable --x64` 重建 portable。
- 构建日志出现一次 `pnpm list --prod` 警告：electron-builder 的 pnpm 探测在子进程找不到裸 `pnpm` 命令 → 回退为手动遍历 `node_modules`；“node module collection failed” 警告不影响打包结果，已用打包版 smoke 实测 node-hid 加载与真实设备读取通过。
- 旧安装包（sha `68ed3157…`，含旧 showcase/默认演示页）**已被新包取代，不再交付**。

### 5.5 截图（本地证据）

- 位置：`_toolchain/remediation-2026-12-20/shots/`（16 张，1440×900 双主题）。
- 页面：dashboard(我的设备)、device(设备详情)、deviceInfo、keymap、magnetic、rate、lighting、profiles。
- 生成方式：`electron . --capture --pages=... --sizes=1440x900`，设备功能页通过 `?device=atk-hub:atk.aero-rs7-rgb` 绑定 RS7（截图模式新增的可选 query 参数，也便于深链/测试；不传时行为不变）。
- 观察：设备详情与改键/磁轴/回报率/灯光页共用深/浅主题 token、同一 PageShell 页头、同一设备上下文卡、同一 17px 卡片/11px 控件/橙色选中态；改键页面与原厂 Hub 的独立控制面板观感已消除。

---

## 6. 尚未解决的问题与风险

1. **第二台电脑 / 无 ATK 设备真机未验证（未完成真实验收）**：本机仍有 RS7 与 Z1 接收器在连，无法物理模拟“朋友的空电脑”。空列表场景由 `deriveShowcaseEntries`/`HubShowcaseService` 单测（identities=[] → []、不调用资源）、`ProfileService` 单测（离线全新 → []、不播种、不写 profiles.json）、`hub-store` 清空 `activeDeviceKey` 与既有空态 UI 代码覆盖。**真机验收步骤建议**：在无 ATK 设备的电脑运行新包 → 首页提示“未发现设备”、侧栏“暂无鼠标或键盘设备”、无 ATK 卡片、标题栏无活动设备、配置中心空态、`%APPDATA%\KM Hub` 无 RS7 档案/无 ATK presence；再插入受支持设备 → 出现且功能页可用。
2. **新包安装/升级/卸载/自启动清理未重跑**：用户生产安装 `E:\Apps\KM HUB` 运行中，本轮未覆盖安装。升级路径：先退出旧版（托盘退出/结束进程），运行新 `KM-Hub-Setup-0.1.0.exe`（per-user，可改安装目录；如旧版装在 `E:\Apps\KM HUB` 需在向导选同目录覆盖），`%APPDATA%\KM Hub` 数据保留。NSIS 脚本/配置未变，仅 app.asar 变化，§6.9/§6.10 的安装器机制结论沿用。
3. **旧版残留风险**：旧安装包/便携版内是旧逻辑；必须卸载/覆盖安装新包（`2825cf9f…`）。旧 `portable` 若被复制出去需替换为新重建版本（运行未验证）。
4. **回报率/灯光门控仍按型号**：`KeyboardFeatureSupport` 无 `pollingRateRead/Write`、`lightingRead` 字段，渲染层以 `modelId === 'atk.aero-rs7-rgb'` 决定入口；这是既有静态能力登记（不是 deviceKey 兜底），但未做到“完全由后端能力字段决定”。后续可扩展契约；后端写入链路/协议/门禁本次未改。
5. **无线休眠设备消失**：按“断开后从当前设备列表移除”的既有需求，Z1 等无线设备不在连时从首页消失（不再显示“休眠/上次发现”）；`device-presence.json` 仍记录历史。若产品需要“最近见过的设备”入口，应放在独立页/设备库，不能混回首页。属于行为变更，已在 DEVICE-MANAGEMENT §6 记录。
6. **鼠标真实功能未实现**：Z1 无已验证控制能力；当前只有演示页（演示模式）。真实鼠标 DPI/按键映射/回报率等页面待协议验证后另立任务；详情页鼠标条目仅在演示模式出现。
7. **同型号多台设备**：首页可按 deviceKey 多台展示（#2），但自定义名称/分组/配置档案仍按 modelId 关联；两台同型号的档案与自动切换会共享（既有设计限制）。
8. **Mock 残留（默认不可见）**：`MockTransport`/`DeviceRegistry`（Nova/Aero）仍在运行时构造，供诊断/演示页与能力 IPC 使用；`localStorage kmhub.review.keyboard-mock=1` 评审钩子仍存在（需手工设置 localStorage，无 UI 入口）。正式版首页/侧栏/档案/详情不受影响；若要求安装包彻底不含 Mock 代码，可后续按构建环境 tree-shake/剥离。
9. **UI 写入点击未回归**：本次 UI 回归为只读（详情/改键/磁轴/回报率/灯光展示与读取）+ app 层真机写入 E4/档案 smoke；改键弹窗/磁轴应用的按钮点击写入未做自动化点击（代码未改，风险低但未验证）。
10. **portable 构建为同源重建但未运行验证**；`win-unpacked` 验证已通过。
11. **i18n 新页面四语言未逐语言截图**：新增键四语言集合/占位符测试通过；中文/英文页面文本经 smoke 检查；日文/繁体新页面未逐页截图验收。
12. **真实设备并发/用户操作**：E4 与 profile-smoke 期间用户可能正在使用 RS7（共享接口）；本轮读数成功且恢复，未见异常；若用户同时按键/改设可能干扰读数。

---

## 7. 交付判定

- P0（跨电脑错误设备）：**代码修复 + 单测 + 新包构建完成**；第二台电脑真机验收**未完成**（§6.1）。
- P1–P3（独立功能页 / 视觉统一 / 其他页面）：**完成**（截图与 UI smoke 证据；旧演示页默认入口已移除）。
- P4（回归）：回报率真机读取+写入恢复、改键/磁轴 E4 写后恢复、设备发现与页面切换均为**真实设备实测通过**；UI 写入点击未覆盖。
- 总体：**有条件通过**（需在目标电脑安装新包完成 §6.1 真机确认，并退出旧版完成覆盖安装）。
