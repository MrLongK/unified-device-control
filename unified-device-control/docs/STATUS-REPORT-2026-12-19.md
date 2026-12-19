# KM Hub 项目现状报告（2026-12-19）

> 性质：事实记录与方向确认，不含代码改动。依据 [v1 说明书](reference/v1-spec.txt)、[v2 实施方案](reference/v2-plan.txt)、仓库文档与本次实测。

## 1. 方向决定（2026-12-19）

负责人在现状报告后选择 **选项 B：恢复“自研统一控制”，S6 解冻**。

- 主线恢复为 v1/v2 手册目标：统一 UI + 设备能力模型 + 逐型号协议适配器；真实设备经证据验证后逐能力开放读取/写入/回读。
- 原厂 Hub（[ROUTE-A](ROUTE-A.md) 的隔离窗口成果）保留为**补充与回退入口**，不再作为第一阶段“参数调整交给原厂 Hub”的产品定位。
- 写入门禁不因解冻而放宽：`identity/evidence.ts` 中真实型号仍为 `intake`/`missing`，`writeAllowed=false` 保持不变；每个能力需单独通过读取、写入、回读、重连验证后才能升级状态。
- S6 冻结说明 [FROZEN.md](s6-evidence/FROZEN.md) 自本日起标注为“原冻结决定已被 2026-12-19 选项 B 取代”。

## 2. 已核对的项目现状

### 2.1 工程与技术栈

- 仓库：工作区根单 Git 仓库；`unified-device-control` 为工程目录；`origin/main` = 本地 HEAD = `ab3df7539a9212058acdc7c2f01f80bced64367c`（2026-12-19 实测），跟踪文件 119 个。
- 技术栈：Electron 45.7 + electron-vite 6 + React 19.3 + TypeScript 5.9 + Tailwind 4 + Radix 定制组件 + Zod 4 + node-hid 3.4；测试 Vitest 5。
- 分层：`electron/main`（主进程服务、协议适配器、HID 发现、Hub 管理）、`electron/preload`（typed API）、`electron/shared`（Zod 契约）、`src/renderer`（自绘 React 主界面，41 个文件）。Renderer 不直接访问 Node/HID。

### 2.2 阶段状态（以仓库文档 + 本次实测为准）

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| S0 骨架与只读枚举 | 完成 | 构建、启动自检通过；HID 只读枚举 23 接口 |
| S1 设计系统 | 完成 | 深浅语义 token、定制 UI 原语、主题切换 |
| S2 高保真 Mock UI | 完成 | 7 页、26 张双主题截图（本地 docs/screenshots，不入公开库） |
| S3 Mock 服务与 IPC | 完成 | typed preload + Zod IPC + Mock 写入事务/回读/失败/锁测试 |
| S4 真实 HID 只读发现 | 完成 | 6 物理设备 / 23 接口，4s 轮询差集，只读 |
| S5 型号身份与能力注册 | 完成 | 3 条规则；3 identified + 3 unknown；全部只读 |
| S6 真实设备协议 | **已解冻（2026-12-19）** | 证据 E1+E2 已有；本产品尚未完成任何 E3/E4；`writeAllowed=false` |
| S7（路线 A） | 完成但定位调整 | Hub 隔离窗口、注册表、策略、回归保留为回退入口能力 |
| 首页键鼠卡片、UI 纠偏 | 完成 | 官方资源图/名 + HID 连接状态；主界面自绘，原厂 Hub 独立窗口 |

### 2.3 真实设备样本与证据（已确认事实，不再重复求证）

| 设备 | 身份 | 连接方式 | 已有证据 |
| --- | --- | --- | --- |
| 键盘 ATK RS7 RGB | VID 0x373B / PID 0x1044 | USB 有线（PnP 无 BTHENUM） | E1 静态 + E2 抓包：32 字节中断 OUT 报告；灯光 SET `07 41 <effect> 00 7f ff 00 00 64` / GET `08 41 ...`；回报率 SET `03 96 22 xx`（1/2/4/8 = 1000/2000/4000/8000 Hz）、GET `02 96 22`；effect 名称映射、speed/brightness 量纲未确认 |
| 鼠标 ATK 烈空 Z1（经 8K 无线接收器） | VID 0x373B / PID 0x101B（product “ATK Mouse 8K Dongle”） | 2.4G 无线 | E1 静态 + E2 抓包：COMPX Output Report 8（17B wire，校验 `85 - sum([8, frame[0..14]])`，SetEEPROM(7)/GetEEPROM(8)，地址 0 的 10B 配置块，含 reportRate/maxDpi/currentDpi/bhop/buttonOperationMode）；已实现协议/适配器/传输；E3/E4 未完成 |

**本次只读探测（`pnpm s6:mouse-probe`，2026-12-19）**：`GetWirelessMouseOnline` 返回 `online=false`；`GetDongleVersion` 返回 `DEVICE_REJECTED (commandStatus=1)`；`GetMouseCIDMID` / `GetMouseVersion` / `GetEEPROM(0,10)` 超时。结论：接收器协议通道可通，无线鼠标当前休眠/离线，鼠标 E3/E4 仍阻塞于鼠标唤醒。

### 2.4 本次复跑门禁（2026-12-19，真实输出）

| 命令 | 结果 | 性质 |
| --- | --- | --- |
| `pnpm typecheck` | 通过，0 error | 静态 |
| `pnpm lint` | 通过，0 error | 静态 |
| `pnpm test` | 79/79 通过，14 文件 | Mock/协议单元测试 |
| `pnpm build` | 通过 | 构建 |
| `pnpm smoke` | SMOKE_OK，crashed=false | Electron 启动自检 |
| `pnpm hid:discover` | readOnly=true，6 设备 / 23 接口，warnings=[] | 真实设备只读 |
| `pnpm identity:map` | 6 项：3 identified + 3 unknown，全部 readOnly、writeAllowed=false | 真实设备只读 |
| `pnpm s6:mouse-probe` | 见 2.3，只发送 Get* 查询 | 真实设备只读 |

未复跑：`pnpm capture`、`pnpm hub:open-smoke`（需窗口与联网加载官方 Hub）。本次未打开键盘协议接口、未发送任何 Set* 写入、未改动任何代码。

## 3. 与总提示词要求的差距（按模块核对代码与文档）

| 要求 | 现状 | 差距 |
| --- | --- | --- |
| 真实设备读取/写入/回读（§3.1、§7、§14） | 仅只读发现与身份；鼠标协议代码存在但未做 E3/E4；键盘协议未实现 | **本轮主线核心差距** |
| 配置档案（§6：新建/重命名/复制/删除/默认/关联/导入导出/自动切换/备份） | 未实现；profiles 页属 S6 冻结 Mock | 全部待做 |
| 自动保存与同步状态（§7.1、§7.3、§7.4） | 仅 Mock 状态机 | 本地档案与真实同步状态待做 |
| 适配器系统（§8：导入确认、权限、长期授权、撤销、网页分析） | 仅代码内 ATK 协议实现与 Hub 注册表 | 待做 |
| GitHub 资源中心（§9） | 未实现；现有 HubAssetService 是厂商 CDN 图片内存缓存 | 待做 |
| 更新系统（§10） | 未实现（无 electron-updater） | 待做 |
| 离线（§11） | 只读发现可离线 | 资源缓存与离线使用待做 |
| 多语言（§12.1） | 仅简体中文 | zh-Hant / en / ja 待做 |
| 主题（§12.2） | 已实现浅/深/跟随系统 | — |
| 开机自启动、系统托盘、后台运行（§12.3–12.5） | 未实现 | 待做 |
| 打包安装（§16 阶段七） | 无 electron-builder 配置 | 待做 |
| 测试层次（§15.4） | 仅 Vitest 单元/集成 | 组件测试、E2E、真机记录待做 |

## 4. 已知问题

1. [STATUS.md](STATUS.md) 部分历史表仍写旧远端 `900fb8c`；[docs/COMPATIBILITY.md](COMPATIBILITY.md) 此前缺失（本次已补建）。
2. 键盘 effect 编号与 UI 灯效名、speed/brightness 量纲、boxLight 灯区对应未确认；每次设置后出现设备重枚举，机制未确认。
3. 鼠标无线休眠时 COMPX 配置查询超时；需鼠标在线/唤醒后才能继续。
4. 真实设备全部 `writeAllowed=false`；无任何本产品发起的真实写入。
5. 原厂 Hub 独立窗口首载较慢；ATK 桌面客户端自动拉起未实现（启动契约未确认）。
6. 桌面验收产物在本地 `tools/`，不入公开仓库；Windows-MCP 桌面桥未注册，靠 PowerShell 截屏脚本验收。

## 5. 下一步

按负责人选项 B，先执行 [S6-R1 计划](S6-R1-PLAN.md)：恢复自研统一控制主线，以 RS7 RGB 键盘的回报率为第一个走完“读取→写入→回读→重连→恢复”验证的能力；鼠标 Z1 待唤醒后按既有 COMPX 实现推进。详细范围、文件清单与验收标准见该文档，待负责人确认后开始编码。
