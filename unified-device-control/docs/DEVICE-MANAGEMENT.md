# D1 设备管理：自定义名称、分组、排序、折叠、搜索定位

> 日期：2026-12-19/20 · 实现：exec-devices · 状态：已完成（待 lead 复核后提交）
> 范围：catalog 本地存储、分组 CRUD/排序/折叠、自定义设备名、设备移动、全局搜索与定位、设备页分组 UI 与拖拽、设置页搜索开关、侧栏/标题栏/详情/设备库自定义名称。

## 1. 数据与存储

- 文件：`userData/catalog.json`（原子写入：临时文件 + rename；损坏文件自动改名为 `.corrupt-<ts>` 后回退空状态）。
- 设备目录以 **modelId** 为稳定关联键（首页展示与设备卡片按型号聚合；设备连接时记录 `deviceKey` 用于身份关联）。**首页/侧栏/标题栏只展示本机当前 HID 枚举到的在连设备**（见 §6）；离线/休眠型号不在首页出现，其自定义名称、分组与配置档案仍保留在本地，设备重新连接后恢复显示，不删除任何历史资料。
- `groups[]`：`id / name(≤16) / icon / color / collapsed / createdAt / updatedAt`；`collapsed=null` 表示自动（空分组折叠、非空分组展开），`true/false` 为用户手动覆盖。
- `devices[]`：`modelId / deviceKey / customName(≤24，可空) / groupId(可空) / order / updatedAt`。
- `ungroupedCollapsed`：「未分组」区域的折叠覆盖（`null` 自动）；`search: { autoExpand, autoOpen }`（默认 `true / false`）。
- 规则：分组名称唯一（大小写不敏感）、上限 30 组；设备只能属于一个分组（`groupId=null` 即未分组）；删除分组时组内设备移至未分组，名称与顺序保留；未登记/未分配设备自动进入「未分组」。
- 只保存用户管理数据，不保存设备原始报文；不改变设备身份识别。

## 2. 功能与交互

| 功能 | 行为 |
| --- | --- |
| 自定义名称 | 设备卡片「重命名」；留空恢复官方名称；卡片显示自定义名并保留官方名小字；侧栏、标题栏、设备详情、设备库、搜索均优先显示自定义名 |
| 分组 | 新建分组（名称 + 10 种图标 + 8 种颜色）；编辑名称/图标/颜色；删除（确认弹窗，设备移至未分组）；空分组默认折叠并显示「拖入设备到此分组」占位 |
| 分组排序 | 拖拽分组标题（Grip 手柄）到另一分组位置；顺序持久化 |
| 设备移动 | 卡片「移动到分组」弹窗选择分组/未分组；或直接拖拽卡片到分组区域（追加到末尾）或另一张卡片上（插入到该卡片之前，跨组即移动+插入） |
| 组内排序 | 同组卡片间拖拽按落点重排；顺序持久化 |
| 折叠 | 点击分组标题展开/收起；手动覆盖持久化；空组默认折叠、非空组默认展开 |
| 搜索 | 设备页页头搜索框；匹配设备名称（自定义/官方）、品牌、型号、分组名称；分组命中同时列出分组与组内设备 |
| 搜索定位 | 点击设备结果：按设置自动展开所属分组；`autoOpen` 开启时直接进入设备详情，否则滚动到卡片并高亮 2.6s；点击分组结果：展开并滚动到分组 |
| 搜索设置 | 设置 → 设备：「搜索时展开分组」（默认开）、「搜索时打开设备页」（默认关），即时保存并跨页生效 |
| 首页页头 | 移除重复的「打开原厂 Hub」按钮（卡片内保留）；「新建分组」与搜索框保留 |
| 侧栏设备项 | 「键鼠设备」下的每个设备项是**该设备的快捷入口**：点击进入该设备自己的页面（键盘项只显示键盘设备、鼠标项只显示鼠标设备），不再回到混合的「我的设备」列表；设备详情页的当前设备统一由 HubStore.activeDeviceKey 决定（侧栏 / 卡片 / 搜索定位同一来源）；「返回」回到「我的设备」列表 |
| 设备库 | 展示全部真实 HID 设备（含未识别/未登记/其他类别，只读、无 Hub）；支持标签改为「支持已登记 / 支持未确认」，避免与「已确认」并排时的语义冲突 |

## 3. 验证结果（2026-12-19/20 实测）

| 命令/项 | 结果 |
| --- | --- |
| `pnpm typecheck` / `pnpm lint` | 通过（0 error） |
| `pnpm test` | **204/204 通过（27 文件）**（含 catalog-store 9 项、device-catalog 5 项；其余为既有 + 平台模块测试） |
| `pnpm build` / `pnpm smoke` | 通过；`SMOKE_OK`，crashed=false |
| `pnpm ui:routes-smoke` | 9 页加载通过、0 控制台错误 |
| `pnpm keyboard:ui-smoke` | 通过（灯光卡片显示「灯光（原始值）」；四档 1000/2000/4000/8000；回报率 1000 Hz 读取成功） |
| `catalog:ui-smoke`（`electron . --catalog-ui-smoke`） | **18 项全部通过**：初始未分组 2 卡；分组/名称/移动/顺序持久化；自定义名在卡片/标题栏/侧栏生效且无品牌重复（`ATK ATK` 不出现）；搜索分组+设备与定位高亮；折叠/展开 UI 点击与跨重载持久化；空分组展开/持久化；删除分组确认与持久化；搜索自动打开详情；详情仅 1 个「打开原厂 Hub」+ 四档；设置开关回显与切换持久化；设备库显示未识别/支持标签/自定义名 |
| 重启后持久化（`--catalog-persist-check`） | **ok=true**：同一 `--data-dir` 下再次启动新进程，分组「竞技」、折叠覆盖（展开）、RS7 自定义名「我的 RS7」、归属与顺序、搜索设置（autoExpand=false / autoOpen=true）、未分组 1 卡、侧栏无品牌重复全部保持 |
| 目录数据位置 | 仅写入 `userData/catalog.json`；测试用临时目录见下 |

### 3.1 测试用临时数据目录（不污染真实 `%APPDATA%/KM Hub`）

`--data-dir=<绝对路径>` 已生效：在 `app.whenReady` 开始时应用为 `userData`（普通启动与 `--*-smoke`、`--profile-smoke` 等 CLI 模式均适用）。

```bash
# 目录 UI 回归（默认自动使用系统临时目录并在结束时清理；也可显式指定目录）
pnpm exec electron . --catalog-ui-smoke --data-dir="E:/Data/DSH-Work/Workspace-KM Hub/tools/d1-tmp/data"
# 重启后只读复核（同一目录，不修改数据）
pnpm exec electron . --catalog-persist-check --data-dir="E:/Data/DSH-Work/Workspace-KM Hub/tools/d1-tmp/data"
# 普通启动使用独立数据目录（不读写真实 APPDATA 数据）
pnpm exec electron . --data-dir="E:/Data/DSH-Work/Workspace-KM Hub/tools/d1-tmp/data"
```

注意：`catalog:ui-smoke` 假定目录为空（新建分组名称需唯一）；重复运行前先清空该目录。`--data-dir` 目前仅用于目录/档案/设置等 `userData` 数据，不影响 HID 发现与真实设备只读/已验证写入行为。

## 4. 修改文件

**新增**
- `electron/main/catalog/store.ts`：目录存储（分组/设备/折叠/排序/搜索偏好、校验、损坏回退）。
- `electron/main/catalog/service.ts`：目录服务（操作结果 `{ ok, message, snapshot }` + 变更广播）。
- `src/renderer/src/lib/device-catalog.ts`：名称/分组/排序/折叠/搜索纯函数。
- `tests/catalog-store.test.ts`、`tests/device-catalog.test.ts`。
- `docs/DEVICE-MANAGEMENT.md`（本文）。

**修改**
- 契约与接线：`electron/shared/contracts.ts`（catalog 契约与 `catalog:*` 通道）、`electron/main/ipc.ts`（catalog 处理器 + 广播）、`electron/preload/index.ts`（catalog API）、`electron/main/index.ts`（catalog 运行时、`--catalog-ui-smoke`、`--catalog-persist-check`、`--data-dir`）。
- 渲染层：`src/renderer/src/state/hub-store.tsx`（catalog 状态与同步）、`src/renderer/src/pages/devices.tsx`（分组/搜索/拖拽/弹窗）、`src/renderer/src/components/app/device-card.tsx`（自定义名/官方名/重命名/移动/拖拽手柄）、`src/renderer/src/pages/settings.tsx`（搜索开关，共享 catalog 状态）、`src/renderer/src/app/sidebar.tsx`、`src/renderer/src/app/titlebar.tsx`、`src/renderer/src/pages/device-detail.tsx`（自定义名称/官方名称/分组、去重 Hub 按钮、灯光原始值、断开文案）、`src/renderer/src/pages/library.tsx`（全部 HID + 自定义名 + 搜索）、`src/renderer/src/lib/hub-view.ts`（支持标签）。
- 测试：`tests/hub-view.test.ts`、`tests/keyboard-control.test.ts` 等按文案/验证结果更新。
- 文档：`README.md`、`docs/STATUS.md`、`docs/FIXES-2026-12-19.md`。

## 5. 已知限制 / 未包含

- 首页卡片以**本机 HID 当前在连 + 身份可解析到已登记 Hub 型号**为前提（不再以注册表全量为目录；见 §6）；未登记品牌/型号只在设备库与诊断页可见（只读）；未登记键鼠进入首页需扩展注册表/展示模型，未在本轮实现。
- 未知设备（无候选规则）在设备库只读展示；因规则不命中，暂无可选候选；歧义设备可选择、已识别设备可确认。
- 目录以 modelId 关联自定义名称/分组；同一型号多台物理设备同时连接时，首页按 `deviceKey` 逐台输出（`key` 以 `#2` 等后缀区分），但自定义名称/分组/档案仍按 modelId 共享。
- 拖拽排序/移动的自动化仅由 API 与 DOM 折叠/删除/搜索点击覆盖；真实鼠标拖拽未自动化（HTML5 DnD），已由 lead 手工实测分组拖拽/移动。
- 应用/游戏前台自动切换、托盘、开机自启动、多语言等属其他任务（exec-platform / 后续波次），不在 D1 范围。

## 6. 跨电脑设备隔离整改（2026-12-20）

> 背景：用户把 KM Hub 装到朋友电脑上，首次启动却显示开发机（ATK RS7 等）型号。详见 `docs/REMEDIATION-2026-12-20.md`。

- **根因**：首页展示派生 `electron/main/hub/showcase.ts` 原实现以 `HUB_ENTRIES` 静态注册表为卡片目录遍历，把「未连接」也输出为卡片（仅 connection 字段变化），首页/侧栏/设备页/标题栏均不过滤；`profiles` 侧另有无条件为已验证型号播种默认档案的路径。
- **现行规则**：`deriveShowcaseEntries` 只遍历本次 HID 身份结果（`identities`），只输出当前在连且可解析到已登记 Hub 的鼠标/键盘；连接状态恒为 connected，断开即从首页/侧栏/标题栏/设备页移除。`DevicePresenceStore` 仍记录本机发现历史（lastSeenAt）但不再用于在首页“复活”设备。
- **排序**：保持注册表型号顺序（同一设备上键盘在前），同型号多台按 deviceKey 稳定排序；首页默认当前设备仍优先键盘。
- **历史资料**：`profiles.json` / `catalog.json` / `presence` 中已有数据不删除；配置档案仅在「当前连接」或「本地已有档案」时展示并补默认档案（全新电脑不再凭空出现 RS7 档案）。
- **Mock/演示**：正式构建默认隐藏「功能演示」分组、演示页与诊断页演示控制；仅在开发构建或用户在「设置 → 演示模式」主动开启后可用（`localStorage kmhub.demo-mode`）。诊断/演示数据不参与首页真实设备列表。
