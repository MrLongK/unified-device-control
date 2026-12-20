# 设备详情页 UI 与信息架构重构（2026-12-20 晚）

> 范围：仅设备详情页（`device-detail.tsx`）+ 设备信息二级页（`device-info.tsx`）+ 相关四语言文案与 smoke 断言；未修改设备协议、写入链路、路由 id 与功能页。
> 证据目录（本地、gitignore）：`_toolchain/device-detail-redesign-2026-12-20/`（`before/` 6 张、`after/` 12 张、`logs/` 6 份）。

## 1. 修改前问题（截图证据 `before/`）

| 问题 | 现象（修改前） |
| --- | --- |
| 信息卡孤立 | 右下角「设备信息」独立卡片与上方「功能」卡片无视觉关联，像是后期补丁；1440×900 下该卡下半部分被折叠到首屏外 |
| 左右不平衡 | 左侧设备展示卡高约 640px，右侧「功能」卡 535px + 「设备信息」卡 280px，视觉重心偏向右下方；1280×800 下信息卡整张在首屏外 |
| 层级混乱 | 设备基础信息（品牌/类型/连接方式/分组）与功能入口处于同一页面层级，重复展示（品牌同时出现在展示卡右下、信息卡） |
| 留白/堆叠 | 左侧展示卡下方大量空白，右侧卡片堆叠；960×640 单列时信息卡被推到页面最底部 |

截图：`before/960x640-{dark,light}-device.png`、`before/1280x800-{dark,light}-device.png`、`before/1440x900-{dark,light}-device.png`。

## 2. 重构方案

### 2.1 左侧：设备展示 + 设备概况（同一张卡片）

- **上半部分**：设备名称（卡片标题） + 类型徽标 + 品牌 Logo（左）+ 原厂 Hub 名称（右）+ 产品图片（240px 展示区）+ 连接状态（左侧圆点+文案）与「打开原厂 Hub」按钮（右侧同一行）。
- **下半部分**（分隔线内）：「设备概况」标题 + 右侧「更多设备参数 ›」入口；两列紧凑字段：**品牌 / 设备类型 / 连接方式 / 分组**（标签 11px 在上的紧凑结构，替换原独立信息卡的 5 行大卡）。
- 原「设备信息」独立卡片删除；重复的右下角品牌角标移除；原厂 Hub 名称仅作小字辅助（主入口仍是「打开原厂 Hub」按钮）。

### 2.2 右侧：设备功能（单独一张卡）

- 标题改为「设备功能」/“Device features”；只列当前设备实际可用的入口，顺序：键盘改键、磁轴设置、回报率、灯光（原始值）、配置中心、设备信息（鼠标在演示模式下另有「鼠标控制」入口）。
- 入口门控保持原逻辑：改键/磁轴来自后端 `getKeyboardFeatureSupport(deviceKey)` 的 `keymapRead` / `magneticRead`（支持探测完成后才出现）；回报率/灯光仅已验证的 RS7 型号；不支持不出现；键盘且非 RS7 显示“当前设备尚未验证该功能，未开放控制”。
- 入口样式沿用既有 12px 圆角、36px 图标容器、橙色 hover 强调。

### 2.3 完整设备信息改二级页面（`deviceInfo`）

- 入口：左侧「更多设备参数 ›」与右侧「设备信息」功能项（同一路由 `deviceInfo`）。
- 页面沿用 `FeaturePage`（标题 + 设备上下文条 + 返回），内容分为两张卡：
  - **设备识别**：名称、官方名称（有自定义名时）、品牌、设备类型、型号 ID、分组。
  - **连接信息**：状态（圆点+文案）、连接方式、原厂 Hub、上次发现。
- 只展示现有真实数据，不新增/伪造固件、VID/PID 等未在产品数据中的硬件字段。

### 2.4 布局与响应式

- 网格：`grid items-start gap-5 lg:grid-cols-[minmax(0,1.18fr)_minmax(340px,0.82fr)] xl:gap-6`（`lg`=1024px）。
  - ≥1024px：左右两栏，左栏设备模块、右栏功能卡；两卡高度相近（1440×900：左约 550px、右约 525px；1280×800 同比例），顶对齐、不强行等高，避免功能少的设备（鼠标/未验证键盘）出现大块空白。
  - <1024px（含 960×640 最小窗口）：单列，先设备模块后功能卡；页面纵向滚动，不横向溢出。
  - 1440 以上受 `PageShell max-w-[1440px]` 约束，1920 宽度保持同比例居中。
- 沿用同一套 token：`bg/surface/surface-2/line/ink/accent`、`rounded-card`、`shadow-card`、`text-caption/body/title`；无新增硬编码颜色/新样式体系。

## 3. 代码改动

| 文件 | 改动 |
| --- | --- |
| `src/renderer/src/pages/device-detail.tsx` | 重写布局：左侧设备模块（展示+概况）单卡；右侧「设备功能」单卡；删除右下「设备信息」卡与 `InfoRow`；移除重复品牌角标；新增 `OverviewField`、`data-testid="detail-overview"` / `detail-more-params`；`SectionCard` 仍复用；`DeviceBrandLogo/DeviceProductVisual/FeatureEntry` 复用 |
| `src/renderer/src/pages/device-info.tsx` | 二级页改为「设备识别」+「连接信息」两张卡；`InfoRow` 加行分隔线；保留全部既有字段（名称/官方名/品牌/类型/型号 ID/分组/状态/连接方式/原厂 Hub/上次发现） |
| `src/renderer/src/i18n/dictionaries/{zh-Hans,zh-Hant,en,ja}.ts` | 新增 `detail.overviewTitle`、`detail.moreParams`、`detail.identitySection`、`detail.connectionSection`；`detail.featuresTitle` 改为“设备功能/Device features/裝置功能/デバイス機能”；`detail.kind` 改为“设备类型/Device type/裝置類型/デバイスタイプ”；`detail.feature.info` 描述改为“查看完整设备识别、硬件与连接信息” |
| `electron/main/index.ts` | `--capture` 增加 960×640 尺寸；`--keyboard-ui-smoke` 增加新信息架构断言：详情页仅 2 张 `h3` 卡片（设备名 + 设备功能）、无「设备信息」卡、设备概况含 设备概况/品牌/设备类型/连接方式/分组/更多设备参数；点击「更多设备参数」进入二级页并验证“设备识别/连接信息/型号 ID/原厂 Hub/上次发现”；随后返回继续原回报率/灯光只读验证 |
| `README.md` | 页面说明补充「设备详情（展示+概况+功能入口）」/二级设备信息 |

未改动：`showcase`/身份解析/连接状态/路由 id/功能页组件/回报率与灯光 API/原厂 Hub 启动流程/演示模式门控/配置档案逻辑。

## 4. 验收结果

### 4.1 自动化门禁（新 HEAD）

| 项 | 结果 |
| --- | --- |
| `tsc --noEmit` | 0 error |
| `eslint .` | 0 error |
| `vitest run` | **416/416 通过（46 文件）**（含 i18n 四语言键集合/占位符一致性） |
| `electron-vite build` | 通过（main/preload/renderer） |

### 4.2 真实 UI 回归（临时 `--data-dir`，真机 RS7 只读）

| 项 | 结果 |
| --- | --- |
| `--keyboard-ui-smoke`（新增布局断言） | `ok=true`，`flags` 全 true：`opened / entriesOk / layoutOk / infoOk / backFromInfo / rateOk / lightingOk`。`layout.h3 = ["ATK RS7","设备功能"]`（仅 2 张卡）；`overviewText` 含 设备概况/更多设备参数/品牌/设备类型/连接方式/分组；「更多设备参数」→ 二级页 `sections = ["设备识别","连接信息"]`，文本含 型号 ID/品牌/连接方式/原厂 Hub/上次发现；返回后 6 个功能入口齐全（含 键盘改键/磁轴设置/回报率/灯光（原始值）/配置中心/设备信息）；回报率页读取 `2000 Hz` 成功、灯光页原值 4/127/255,0,0/100 只读成功 |
| `--ui-routes-smoke` | `ok=true`：14 路由全部加载、演示模式开关生效、`consoleErrors=[]`（含 `device`/`deviceInfo` 页） |
| 截图 | `_toolchain/device-detail-redesign-2026-12-20/after/` 12 张：device + deviceInfo × 960×640 / 1280×800 / 1440×900 × 深/浅主题；`before/` 6 张对照 |
| 日志 | `_toolchain/device-detail-redesign-2026-12-20/logs/`（`ps-detail-kb3.out`、`ps-detail-routes.out`、`ps-detail-after2.out` 等） |

### 4.3 验收标准对照

| 验收标准 | 结果 |
| --- | --- |
| 设备信息不再以突兀独立卡片出现在右下方 | 通过：右下独立信息卡已删除；基础信息并入左侧设备模块「设备概况」 |
| 左侧设备展示与基础信息形成完整模块 | 通过：单张 SectionCard 内依次为 名称/Logo/图片/连接状态/原厂 Hub/设备概况；截图对照 |
| 右侧功能入口独立、清晰 | 通过：单张「设备功能」卡，仅列支持项；能力门控保持 |
| 整体视觉重心平衡 | 通过：1440/1280 两栏左卡与右卡高度差约 20–30px、顶对齐；不再有右侧第二张卡拖低重心 |
| 无意义留白/卡片堆叠/拥挤 | 通过：卡片 2 张（原 3 张）；两栏比例 1.18:0.82；960 单列无横向溢出 |
| 原有业务功能全部正常 | 通过：设备卡片点击进入详情、6 个功能入口跳转（keyboard-ui-smoke 实测回报率/灯光路由；routes-smoke 加载全部功能页）、原厂 Hub 按钮保留、返回、能力门控、连接状态均正常 |

### 4.4 新安装包与打包版验证（HEAD `61ea212`，干净工作树）

| 产物 | 大小 | sha256 | 说明 |
| --- | --- | --- | --- |
| `release/KM-Hub-Setup-0.1.0.exe` | **129,900,201 B** | `4be0f6694270aa1ccf0bf655446659f6b656179c877558acd2aa38915d4ba904` | 未签名；x64；NSIS；mtime 19:29:31；由 HEAD `61ea212` 构建 |
| `release/KM-Hub-Setup-0.1.0.exe.blockmap` | 135,984 B | `c5e20cf2c58db925911699c5781981193ecd7c53cdb6a770ebb987e0fff83eca` | 自动生成 |
| `release/win-unpacked/resources/app.asar` | 64,997,797 B | `faf69141b823ded7e3c76ea56f7e8b147eab0cf7a6e00f5be6e3c625beee2fd5` | 含新详情页/设备信息页逻辑；与 NSIS 同源 |
| `release/win-unpacked/KM Hub.exe` | 250,847,232 B | `f7ddfbf10e29e3535b23d1f532510e83c69225195a5b2271b39aa0e9a7616fc1` | 内层可执行 |
| `release/KM-Hub-0.1.0-portable.exe` | 115,348,786 B | `28879c76f1759fce9f726b03e59965882c20b10fe8a01f80ad32204a86ece999` | 同源重建；运行时未验证 |

**打包版 smoke（`release/win-unpacked/KM Hub.exe`，临时 `--data-dir`；日志 `logs/pkg2-*`）**

- `--ui-routes-smoke`：`ok=true`；14 路由全部通过；演示模式开关生效；`consoleErrors=[]`。
- `--keyboard-ui-smoke`（新增布局/二级页断言）：`ok=true`，`flags` 全 true；`layout.h3=["ATK RS7","设备功能"]`（仅 2 张卡、无独立「设备信息」卡）；设备概况含 设备概况/品牌/设备类型/连接方式/分组；「更多设备参数」→ `infoPage.sections=["设备识别","连接信息"]`；返回后 6 个功能入口；回报率读 `2000 Hz`、灯光只读原值成功。证明新页面已进包且 node-hid 正常读取真实 RS7。
- 旧包 `2825cf9f…`（HEAD `d6df615`）与新包 `4be0f669…` 的差异仅本次设备详情页重构及文案；构建/验证记录见 `docs/BUILD-RELEASE.md` §6.12。

## 5. 未验证 / 限制

- 960×640 最小窗口下详情页为单列：设备模块完整展示，功能卡在首屏下方需滚动；已检查无横向溢出，未做 960 以下（窗口 minWidth=960）。
- 仅验证 RS7 键盘（在连）；鼠标/Z1 无已验证功能时右栏只出现「配置中心/设备信息」（演示模式另有鼠标演示入口）——按“不支持不伪装”保留，未在真机鼠标在线时截图验收。
- 回报率/灯光仍沿用已验证 RS7 型号门控（后端 `KeyboardFeatureSupport` 尚无这两项能力字段，属既有遗留，非本次新增）。
- 设备信息页只展示现有真实字段（无固件/VID-PID 数据，不伪造）。
- 新包覆盖安装/第二台电脑真机验收同 `docs/REMEDIATION-2026-12-20.md §6`：仍未执行。
