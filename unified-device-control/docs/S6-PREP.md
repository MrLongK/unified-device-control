# S6 前置：样机与协议证据（当前阻塞）

> 依据 v2.0 §7.3 单型号协议适配流程、§10 S6、§12.1 停止条件。

## 1. 已确认信息

| 项 | 内容 | 来源 |
| --- | --- | --- |
| 鼠标样机 | **ATK 烈空 Z1**（经 8K 无线接收器，设备键 `hid:373b:101b:atk-mouse-8k-dongle`） | 用户确认（2026-12-16） |
| 键盘样机 | **ATK RS7 RGB**（`hid:373b:1044:atk-rs7-rgb`） | 用户确认（2026-12-16）+ 只读枚举 |
| 固件版本 | 未确认 | — |
| 连接方式 | 鼠标 **2.4G**（经 8K 无线接收器） | 用户确认（2026-12-16） |
| 协议证据 | **已有（E1+E2）**：鼠标 COMPX Output Report 8 协议（`docs/s6-evidence/mouse-polling-experiment.md`）与键盘灯光/回报率 32B 报告（`docs/s6-evidence/keyboard-hid-lighting-protocol.md`）；E3/E4 本产品主动验证待做 | ATK HUB 3.2.35 静态 + USBPcap 抓包 |

## 2. 当前状态（诚实口径）

- 身份：烈空 Z1 以 `confidence=low` 登记，证据含「用户确认」+「本地只读枚举」，不构成协议支持。
- 能力注册：真实型号 `capabilities = []`（无握手/抓包证据不声明任何参数）。
- 写入门禁：[evidence.ts](unified-device-control/electron/main/identity/evidence.ts) 中所有真实型号 `status='missing'` → `writeAllowed=false`，**不存在任何真实设备写入路径**。
- 工程侧：仍未 open 任何设备接口，未发送 Feature/Output Report。

## 3. 进入 S6 所需（缺一不可）

1. 键盘样机确认（是否 RS7 RGB）+ 两款设备的固件版本与连接方式。
2. 协议来源（任一）：
   - 厂商官方文档/协议说明；
   - 可复现的可审计抓包（推荐 USBPcap + Wireshark：由你在原厂软件里执行一次参数修改，同时抓包；我不会自行探测设备）；
   - 原厂网页 Hub 的公开行为记录（需人工核验域名与授权）。
3. 报文要素与测试向量（Report ID/长度/偏移/端序/校验/范围）。
4. 写入范围、回读判据与失败恢复方案。

## 4. 拿到证据后的实施顺序（S6）

1. 写 Parser/Encoder + 固定测试向量（先测后写）。
2. 只读实现并与原厂 UI 数值对照。
3. 最小写入（可恢复），写入后回读目标值；必要时断连/重连验证。
4. 记录到 `docs/HARDWARE-TEST-LOG.md`，状态才可从 `writable` 升到 `readback_verified`。

## 5. 证据获取可行性调查（2026-12-16，实测）

用户授权我自行安装工具获取证据。调查结果：

| 途径 | 实测结论 |
| --- | --- |
| 内核级 USB 抓包（USBPcap + Wireshark） | **不可行**：当前会话非管理员（`net session` 失败、无 SeLoadDriverPrivilege），USBPcap 驱动与 Npcap 安装均需管理员；无法在无授权弹窗环境下完成 |
| Windows 内置 USB ETW | **不可行**：启动内核 ETW 会话需管理员 |
| 官方网页 Hub（hub.atk.pro）WebHID | **不适用**：抓取其公开 JS（`index-CAQSEL5o.js` 1.28MB、`vendor-CZquTPFW.js` 2.12MB）后检索 `navigator.hid / sendReport / HIDDevice` **0 命中**；页面通过 `ipcrenderer-util` 检测 Electron 环境并走厂商桌面壳 IPC，网页环境本身不直连 HID |
| 本机厂商软件 ATK HUB（Electron） | 已安装：`E:\Apps\ATK HUB`（ATK HUB.exe 186MB，`resources/app.asar` 46MB、`resources/main/app.asar` 65MB、`resources/service/atk-hub-service.exe` 563KB）。只读解包 `app.asar`（3630 条目，用 header 内 SHA256 校验数据起点通过）确认：设备通信在 `dist-electron/threads/HidDevice.worker.js`（依赖 `node-hid` + `usb`，**在工作线程内完成 HID I/O**），协议逻辑位于 `dist-electron/main/index.js`（含 `sendFeatureReport/getFeatureReport`、`command(61)`、`writeConfig`、VID 14139 与 usagePage 65376 等片段） |
| 对厂商桌面端动态取证（`--inspect` 注入/patch node-hid） | **技术上可能但未执行**：协议在 worker 线程，需改写/调试厂商进程；属对第三方软件的侵入式取证 |

## 6. 阻塞点：需要负责人授权（合同 §12.1）

合同要求：协议来源须为官方资料、可审计抓包或受控对比实验，并且「第三方代码许可证/厂商素材授权不明确时必须停止并询问」。当前：

1. 无管理员权限 → 无法产生内核级抓包；
2. 网页 Hub 不是 WebHID 客户端 → 无可注入的公开协议面；
3. 唯一可得的协议事实来源是**厂商桌面软件的专有实现**（静态反编译或动态打补丁）。

因此 S6 停在只读，未向任何真实设备发送报文。请在以下选项中给出授权：

- **A**：授权我对本机已安装的 ATK HUB 做只读静态分析（不修改、不运行篡改版本），并允许以厂商自身 UI 做受控对比实验；产出以文件路径 + sha256 + 代码片段为证据，先解析器/向量、后最小可恢复写入。
- **B**：提供官方协议文档/可审计抓包（或在有管理员权限的会话中装 USBPcap 抓一次）。
- **C**：暂缓 S6，保持只读现状。

> 说明：无论哪种选项，都不会改变「未知设备不写入、写入必须回读、不可逆操作不做」的边界。

## 7. A 路径执行进展（只读静态分析，2026-12-16）

负责人授权 A 后执行，全程未运行/修改厂商程序，未向设备发送任何报文。

| 项 | 结果 |
| --- | --- |
| 解包 | `resources/app.asar` → 3630 条目；用 asar header 内嵌 SHA256 逐文件校验 **3464/3464 全部一致**（另有 unpacked/空文件跳过），确认提取内容真实 |
| 应用形态 | ATK HUB 3.2.35（Electron；package.json 标注 MIT，但产品源码授权仍以 EULA 为准，不作为已授权依据） |
| HID I/O | `dist-electron/threads/HidDevice.worker.js`：worker 线程内使用 `node-hid 3.1.2` + `usb 2.9.0`（设备打开/读写都在 worker） |
| 协议位置 | `dist-electron/main/index.js`（压缩 bundle，可见 `sendFeatureReport/getFeatureReport`、`command(...)`、`writeConfig(...)`、`HIDAsync.open`、`devicesAsync(vid,pid)` 等调用与按 usagePage/usage 过滤逻辑） |
| 原生模块 | `node_modules/atk-mouse-system-api` 为 NAPI-RS 生成的 `.node`（Rust），鼠标系统级 API 可能在其中；协议细节需进一步二进制分析 |
| 未完成 | 具体 Report ID / 长度 / 偏移 / 校验 / 参数字段尚未完成逐项取证（压缩 bundle 与二进制均需继续分析） |

## 8. B 路径尝试结果（内核抓包，2026-12-16）

| 步骤 | 实测结果 |
| --- | --- |
| 下载 USBPcap 1.5.4.0 | 官网页面列出文件名但无直链；GitHub Releases 直连 **connection reset / 0 字节**（与本机 electron 下载同源问题） |
| 静默安装 | 无法进行：安装包未落地；即使落地，USBPcap 内核驱动安装需要管理员，本会话非管理员（`net session` 失败） |
| Windows USB ETW | `wpr -start USB` 返回 0x80070002（Profile 不存在） | 
| 结论 | **B 在本会话不可执行**；需在管理员权限会话中安装驱动后抓包，或使用另一台可安装驱动的机器 |

## 9. 后续（待负责人确认下一步）

1. **继续 A（推荐）**：先把压缩 main bundle 中的命令构造函数、报文长度与字段逐条提取成证据文档 + 解析/编码测试向量；原生 `.node` 仅在其承担协议编解码时才做二进制分析。
2. **B 替代**：在管理员会话里装 USBPcap 抓一次「厂商 UI 改 DPI」的包（最硬证据）。
3. 两者都不改变边界：先只读校验 → 再最小可恢复写入 → 回读/重连验证。

## 10. 当前 S6 状态（2026-12-16 更新）

- **已解除“无协议证据”阻塞**：
  - 鼠标（ATK Mouse 8K Dongle，PID 0x101B）：从 `resources/main/app.asar!static/filter-ede1uxOO.js` 还原 COMPX Output Report 8 协议（17 字节 wire、校验 `85 - sum`、`Pe` 命令、`tt` 配置块、`Re.ReportRate`），与 v6 抓包查询帧/响应逐字节一致；实现于 `electron/main/adapters/atk/compx-mouse-*.ts`，固定向量单测 13 项。
  - 键盘（RS7 RGB，PID 0x1044）：灯光/回报率 32 字节中断 OUT 报告已解出并有跨重枚举回读验证（`keyboard-hid-lighting-protocol.md`），待 S7 实现。
- **新增只读探测 CLI**：`pnpm s6:mouse-probe`（只发 Get* 查询）；受控 E4 入口 `--s6-mouse-verify=<hz> --confirm-write`（读完整配置块→仅改 reportRate→写→回读→close/reopen 重读→恢复原值；未加 `--confirm-write` 拒绝执行）。
- **当前真实阻塞**：无线鼠标休眠/离线。实机只读探测得到 `GetWirelessMouseOnline → online=false, rfId=(3c,92,22)`；`GetMouseCIDMID` / `GetMouseVersion` / `GetEEPROM(0,10)` 超时；`GetDongleVersion` 返回 Fail。因此 E3 读取对照 / E4 写入回读重连**尚未执行**。
- **门禁**：`PROTOCOL_EVIDENCE` 两型号状态为 `intake`（非 `verified`），`writeAllowed=false` 保持；能力 `mouse.polling_rate` 为 `verified=false`；本产品未发送任何 Set* 写入命令。
- **下一步**：唤醒/打开无线鼠标后：
  1. `pnpm s6:mouse-probe` 读取配置块并核对回报率；
  2. 选择与当前不同的合法档位执行 `electron . --s6-mouse-verify=<hz> --confirm-write` 完成写入→回读→重开→恢复原值；
  3. 将实测结果写入 `HARDWARE-TEST-LOG.md`，再把能力/证据状态升为 `verified` 并回归全部门禁后，才进入 S7。
