# 设备详情页 UI 与信息架构重构（2026-12-20 晚）

> 范围：仅设备详情页（`device-detail.tsx`）+ 设备信息二级页（`device-info.tsx`）+ 相关四语言文案、连接方式文案与 smoke/截图工具；未修改设备协议、写入链路、路由 id 与功能页。
> 版本：v2（在 v1 重构基础上按反馈收紧为**左右两卡等宽等高**，鼠标等入口少的设备也保持同尺寸；连接方式移除开发态 VID/PID 后缀）。
> 证据目录（本地、gitignore）：`_toolchain/device-detail-redesign-2026-12-20/`（`before/` 6 张、`after/` 12 张 = RS7、`after-mouse/` 12 张 = 鼠标、`logs/` 15 份）。

## 1. 修改前问题（截图证据 `before/`）

| 问题 | 现象（修改前） |
| --- | --- |
| 信息卡孤立 | 右下角「设备信息」独立卡片与上方「功能」卡片无视觉关联，像是后期补丁；1440×900 下该卡下半部分被折叠到首屏外 |
| 左右不平衡 | 左侧设备展示卡高约 640px，右侧「功能」卡 535px + 「设备信息」卡 280px，视觉重心偏向右下方；1280×800 下信息卡整张在首屏外 |
| 层级混乱 | 设备基础信息（品牌/类型/连接方式/分组）与功能入口处于同一页面层级，重复展示（品牌同时出现在展示卡右下、信息卡） |
| 留白/堆叠 | 左侧展示卡下方大量空白，右侧卡片堆叠；960×640 单列时信息卡被推到页面最底部 |
| 框大小不一致（v1 遗留） | v1 改为左右两卡后，左卡（展示+概况）约 553px 高，右卡（设备功能）在鼠标设备仅 2 个入口时约 280px 高，右框明显短一截、下方大片空黑，仍不协调 |

截图：`before/960x640-{dark,light}-device.png`、`before/1280x800-{dark,light}-device.png`、`before/1440x900-{dark,light}-device.png`；鼠标「右框短一截」见用户反馈截图（v1 现象）与 `after-mouse/` 对照。

## 2. 重构方案

### 2.1 左侧：设备展示 + 设备概况（同一张卡片）

- **上半部分**：设备名称（卡片标题） + 类型徽标 + 品牌 Logo（左）+ 原厂 Hub 名称（右）+ 产品图片（240px 展示区）+ 连接状态（左侧圆点+文案）与「打开原厂 Hub」按钮（右侧同一行）。
- **下半部分**（分隔线内）：「设备概况」标题 + 右侧「更多设备参数 ›」入口；两列紧凑字段：**品牌 / 设备类型 / 连接方式 / 分组**（标签 11px 在上的紧凑结构，替换原独立信息卡的 5 行大卡）。
- 原「设备信息」独立卡片删除；重复的右下角品牌角标移除；原厂 Hub 名称仅作小字辅助（主入口仍是「打开原厂 Hub」按钮）。

### 2.2 右侧：设备功能（单独一张卡，与左卡等宽等高）

- 标题「设备功能」/“Device features”；只列当前设备实际可用的入口，顺序：键盘改键、磁轴设置、回报率、灯光（原始值）、配置中心、设备信息（鼠标在演示模式下另有「鼠标控制」入口）。
- 入口门控保持原逻辑：改键/磁轴来自后端 `getKeyboardFeatureSupport(deviceKey)` 的 `keymapRead` / `magneticRead`（支持探测完成后才出现）；回报率/灯光仅已验证的 RS7 型号；不支持不出现；键盘且非 RS7 显示“当前设备尚未验证该功能，未开放控制”。
- 入口样式沿用既有 12px 圆角、36px 图标容器、橙色 hover 强调。
- **等高适配**：右卡 `flex flex-col`、卡片体 `flex flex-1 flex-col`，入口列表在剩余高度内垂直居中（`my-auto`，内容超出时自动回顶不裁切），因此 6 个入口（RS7）自然铺满、2–3 个入口（鼠标/未验证键盘）居中显示、不再贴顶留大片底部空白。
- **内容较少时**：入口数 ≤3 且没有“未验证键盘”提示时，卡片底部固定一行 `detail-verified-only-note` 说明「仅显示当前设备已验证可用的功能。」（带顶部分隔线；4 语言）。不添加禁用/假入口，避免“伪装可用”，也不让右卡显得空。

### 2.3 完整设备信息改二级页面（`deviceInfo`）

- 入口：左侧「更多设备参数 ›」与右侧「设备信息」功能项（同一路由 `deviceInfo`）。
- 页面沿用 `FeaturePage`（标题 + 设备上下文条 + 返回），内容分为两张卡：
  - **设备识别**：名称、官方名称（有自定义名时）、品牌、设备类型、型号 ID、分组。
  - **连接信息**：状态（圆点+文案）、连接方式、原厂 Hub、上次发现。
- 只展示现有真实数据，不新增/伪造固件、VID/PID 等未在产品数据中的硬件字段。

### 2.4 布局与响应式（左右两卡等宽 + 等高）

- 网格：`grid items-stretch gap-5 lg:grid-cols-2 xl:gap-6`（`lg`=1024px）。
  - ≥1024px：左右两栏**等宽**（`1fr:1fr`），两卡作为同一网格行项目被拉伸为**等高**（同顶同底）；实测 1440×900：RS7 左/右均为 **646×553**、鼠标左/右均为 **651×553**（宽、高差均为 0；RS7 有 10px 纵向滚动条故 646，鼠标页面无滚动条故 651，单页内左右仍完全相等）。
  - <1024px（含 960×640 最小窗口）：单列，先设备模块后功能卡；两卡同宽、各自自然高度；页面纵向滚动，不横向溢出。
  - 1440 以上受 `PageShell max-w-[1440px]` 约束，1920 宽度保持同比例居中。
- 左卡内部纵向顺序固定（名称/Logo → 图片 → 状态+按钮 → 概况）；右卡入口列表在卡内垂直居中，底部说明贴底；两卡上下边缘对齐，视觉重心居中。
- 沿用同一套 token：`bg/surface/surface-2/line/ink/accent`、`rounded-card`、`shadow-card`、`text-caption/body/title`；无新增硬编码颜色/新样式体系。
- 连接方式文案：`2.4G 无线（经 8K 接收器 0x101B）` → `2.4G 无线（经 8K 接收器）`（普通界面不显示 VID/PID 开发信息；审计证据字段保留在 registry evidence 中不变）。

## 3. 代码改动

| 文件 | 改动 |
| --- | --- |
| `src/renderer/src/pages/device-detail.tsx` | 重写布局：左侧设备模块（展示+概况）单卡；右侧「设备功能」单卡；删除右下「设备信息」卡与 `InfoRow`；移除重复品牌角标；新增 `OverviewField`、`data-testid="detail-overview" / "detail-columns" / "detail-more-params" / "detail-features-body" / "detail-verified-only-note"`；网格 `lg:grid-cols-2 + items-stretch`；右卡 `flex flex-col` + 列表 `my-auto` 居中 + 入口少时底部说明；`SectionCard`、`DeviceBrandLogo`、`DeviceProductVisual`、`FeatureEntry` 复用 |
| `src/renderer/src/pages/device-info.tsx` | 二级页改为「设备识别」+「连接信息」两张卡；`InfoRow` 加行分隔线；保留全部既有字段（名称/官方名/品牌/设备类型/型号 ID/分组/状态/连接方式/原厂 Hub/上次发现） |
| `src/renderer/src/i18n/dictionaries/{zh-Hans,zh-Hant,en,ja}.ts` | 新增 `detail.overviewTitle`、`detail.moreParams`、`detail.identitySection`、`detail.connectionSection`、`detail.verifiedOnlyNote`；`detail.featuresTitle` 改为“设备功能/Device features/裝置功能/デバイス機能”；`detail.kind` 改为“设备类型/Device type/裝置類型/デバイスタイプ”；`detail.feature.info` 描述改为“查看完整设备识别、硬件与连接信息” |
| `electron/main/hub/registry.ts` | 鼠标连接方式可见文案去掉 ` 0x101B`（仅 `connection` 字段；evidence/过滤配置/协议资料不变） |
| `electron/main/index.ts` | `--capture` 增加 960×640 尺寸与 `--device=<showcaseKey>` 覆盖（默认 RS7；可截鼠标）；`--keyboard-ui-smoke` 增加断言：详情页仅 2 张 `h3` 卡片、无独立「设备信息」卡、概况字段、**左右卡等宽等高（差 ≤1px）**、「更多设备参数」→二级页设备识别/连接信息、返回后 6 功能入口、回报率/灯光只读；并新增**鼠标场景**断言（2 入口 + 底部说明 + 等宽等高 + 无「设备信息」卡） |
| `README.md` | 页面说明补充「设备详情（设备展示+设备概况+功能入口；完整参数在二级设备信息页）」 |

未改动：`showcase`/身份解析/连接状态/路由 id/功能页组件/回报率与灯光 API/原厂 Hub 启动流程/演示模式门控/配置档案逻辑。

## 4. 验收结果

### 4.1 自动化门禁（HEAD `ddac0e9`）

| 项 | 结果 |
| --- | --- |
| `tsc --noEmit` | 0 error |
| `eslint .` | 0 error |
| `vitest run` | **416/416 通过（46 文件）**（含 i18n 四语言键集合/占位符一致性） |
| `electron-vite build` | 通过（main/preload/renderer） |

### 4.2 真实 UI 回归（开发版与打包版；临时 `--data-dir`；真机 RS7 + 鼠标接收器只读）

| 项 | 结果 |
| --- | --- |
| `--keyboard-ui-smoke`（布局/等尺寸/二级页/鼠标断言） | 开发版 `ok=true`、**打包版** `ok=true`，`flags` 全 true：`opened / entriesOk / layoutOk / equalSizeOk / infoOk / backFromInfo / rateOk / lightingOk / mouseLayoutOk`。RS7：`h3=["ATK RS7","设备功能"]`、左右卡 **646×553 = 646×553**；鼠标：`h3=["ATK Mouse 8K Dongle","设备功能"]`、2 入口（配置中心/设备信息）、底部说明命中、左右卡 **651×553 = 651×553**；概况含 设备概况/品牌/设备类型/连接方式/分组；「更多设备参数」→ `sections=["设备识别","连接信息"]` 且含 型号 ID/原厂 Hub/上次发现；返回后 6 入口；回报率页读取 `2000 Hz`、灯光只读 4/127/255,0,0/100 |
| `--ui-routes-smoke` | 开发版与打包版均 `ok=true`：14 路由全部加载、演示模式开关生效、`consoleErrors=[]`（含 `device`/`deviceInfo` 页） |
| 截图（1440×900 深色对照） | RS7：见 `after/`（12 张）；鼠标：见 `after-mouse/`（12 张）；含 960×640 / 1280×800 / 1440×900 × 深/浅主题；`before/` 6 张对照 |
| 日志 | `_toolchain/device-detail-redesign-2026-12-20/logs/`（`ps-eq-kb2.out`、`ps-final-rs7.out`、`ps-final-mouse.out`、`pkg3-*.out`、`ps-detail-routes.out` 等） |

### 4.3 验收标准对照

| 验收标准 | 结果 |
| --- | --- |
| 设备信息不再以突兀独立卡片出现在右下方 | 通过：右下独立信息卡已删除；基础信息并入左侧设备模块「设备概况」 |
| 左侧设备展示与基础信息形成完整模块 | 通过：单张 SectionCard 内依次为 名称/Logo/图片/连接状态/原厂 Hub/设备概况；截图对照 |
| 右侧功能入口独立、清晰 | 通过：单张「设备功能」卡，仅列支持项；能力门控保持 |
| **左框和右框大小相同、保持一致** | 通过：`lg` 起等宽 `1fr:1fr` + 同行拉伸等高；实测 RS7 646×553/646×553、鼠标 651×553/651×553；960 单列时两卡仍同宽；自动化断言差值 ≤1px |
| 整体视觉重心平衡 / 美观 | 通过：两卡同顶同底；入口少时列表居中 + 底部说明贴底，不再“右卡短一截+下方空黑”；RS7 6 入口自然铺满；深/浅主题一致 |
| 无意义留白/卡片堆叠/拥挤 | 通过：卡片 2 张（原 3 张）；等尺寸布局；960 单列无横向溢出；未新增假功能/禁用入口 |
| 原有业务功能全部正常 | 通过：设备卡片点击进入详情、6 个功能入口跳转（keyboard-ui-smoke 实测回报率/灯光路由；routes-smoke 加载全部功能页）、原厂 Hub 按钮保留、返回、能力门控、连接状态均正常 |

### 4.4 新安装包与打包版验证（HEAD `ddac0e9`，干净工作树）

| 产物 | 大小 | sha256 | 说明 |
| --- | --- | --- | --- |
| `release/KM-Hub-Setup-0.1.0.exe` | **129,900,585 B** | `af5627edb6218b47afd06697d424c5236019db82b86980eac8a2a586541afe55` | 未签名；x64；NSIS；mtime 20:39:11；由 HEAD `ddac0e9` 构建 |
| `release/KM-Hub-Setup-0.1.0.exe.blockmap` | 135,960 B | `17118d94186bf75fb6882fd35b532418191c5fbe24dd21f8eb4cbd2c20759676` | 自动生成 |
| `release/win-unpacked/resources/app.asar` | 65,002,255 B | `db800be5029394619554c8bdacf9205fcea7e7043b333744d898d749b7c92928` | 含 `detail-columns`/`detail-verified-only-note` 等新逻辑（已 grep 核验）；与 NSIS 同源 |
| `release/win-unpacked/KM Hub.exe` | 250,847,232 B | `4f711b62533f3c5d264c5da7c0c3a6b8888284eb7ebf67d695ec018f57e2aa9d` | 内层可执行 |
| `release/KM-Hub-0.1.0-portable.exe` | 115,349,303 B | `854057fe39e373b9cbcc0ed1b8bec801173d080ee0c0c8d8e964bdf5c2b961e4` | 同源重建（mtime 20:44:37）；运行时未验证 |

**打包版 smoke（`release/win-unpacked/KM Hub.exe`，临时 `--data-dir`；日志 `logs/pkg3-*`）**

- `--ui-routes-smoke`：`ok=true`；14 路由全部通过；演示模式开关生效；`consoleErrors=[]`。
- `--keyboard-ui-smoke`：`ok=true`，`flags` 全 true；RS7 左右卡 646×553 / 646×553；鼠标左右卡 651×553 / 651×553；鼠标底部说明命中；二级页设备识别/连接信息命中；回报率读 `2000 Hz`、灯光只读原值成功。证明等尺寸布局与鼠标适配已进包，且 node-hid 正常读取真实设备。
- 包版本链：`68ed3157…`（§6.10，291d55a）→ `2825cf9f…`（§6.11，d6df615 跨电脑隔离+独立功能页）→ `4be0f669…`（§6.12，61ea212 详情页 v1）→ **`af5627ed…`（§6.13，ddac0e9 详情页 v2 等尺寸）**。§6.12 已被 §6.13 取代。

## 5. 未验证 / 限制

- 960×640 最小窗口下详情页为单列：设备模块完整展示，功能卡在首屏下方需滚动；两卡同宽但各自自然高度（非同行无法等高）；已检查无横向溢出，未做 960 以下（窗口 minWidth=960）。
- 鼠标场景已用真实在连接收器（ATK Mouse 8K Dongle）截图 + smoke 验证；但鼠标专属功能页仍未实现（Z1 无已验证控制能力），右栏只列「配置中心/设备信息」+ 底部说明，符合“不支持不伪装”。
- 回报率/灯光仍沿用已验证 RS7 型号门控（后端 `KeyboardFeatureSupport` 尚无这两项能力字段，属既有遗留，非本次新增）。
- 设备信息页只展示现有真实字段（无固件/VID-PID 数据，不伪造）；连接方式中的 VID/PID 后缀已从普通界面移除。
- 新包覆盖安装/第二台电脑真机验收同 `docs/REMEDIATION-2026-12-20.md §6`：仍未执行；portable 运行时未验证。
