# S6-R1 计划：解冻 S6，恢复自研统一控制（选项 B）

> 状态：**已执行并完成（2026-12-19）**。实际结果见文末“执行结果”；证据记录见 `docs/s6-evidence/keyboard-hid-lighting-protocol.md` §7。
> 依据：v1 说明书、v2 实施方案 §7/§10/§11、用户 2026-12-19 选项 B。

## 1. 目标

恢复“自研统一控制”主线：以真实样机为对象，按“证据 → 协议模块与测试向量 → 只读验证（E3）→ 最小可恢复写入与回读（E4）→ 断连/重连验证”的顺序，让 **ATK RS7 RGB 键盘的回报率**成为第一个经本产品完整验证的能力。未通过验证前 `writeAllowed=false` 与能力 `verified=false` 保持不变。

## 2. 范围与非目标

**本轮范围内**
- 新增 RS7 RGB 键盘 32 字节 HID 报告协议模块（灯光 GET/SET、回报率 GET/SET）与纯函数测试向量。
- 新增键盘只读探测 CLI（只发 Get 报告）与受控写入验证 CLI（显式 `--confirm-write`）。
- 依据实机结果更新证据记录与硬件日志，按能力逐项升级状态。

**非目标（本轮不做）**
- 不做灯光 effect 名称映射的猜测；不改未知量纲字段；不写固件/Bootloader；不做宏、动态键位、磁轴参数。
- 不接入 Renderer IPC/UI，不改变安全边界；不在 S6 验证完成前把任何型号标为可写。
- 不在鼠标休眠时反复试写；不修改鼠标现有 COMPX 协议实现（仅在其唤醒后按其既有受控入口继续）。

## 3. 样机与证据基线（已确认，不再求证）

| 项 | 内容 | 来源 |
| --- | --- | --- |
| 键盘样机 | ATK RS7 RGB，VID 0x373B / PID 0x1044，USB 有线 | 用户确认（2026-12-16）+ 只读枚举 |
| 键盘协议 HID 集合 | usagePage 0xFF60（65376）/ usage 0x61（97），interface 1（只读枚举快照） | docs/reference/s4-hid-discovery.json |
| 键盘证据 | E1 静态 + E2 抓包：32B 报告；灯光 SET `07 41 <effect> 00 <speed> <r g b> <brightness> ...`、GET `08 41 ...`；回报率 SET `03 96 22 <code>`、GET `02 96 22`；code 1/2/4/8 = 1000/2000/4000/8000 Hz | docs/s6-evidence/keyboard-hid-lighting-protocol.md |
| 鼠标样机 | ATK 烈空 Z1，经 ATK Mouse 8K Dongle（VID 0x373B / PID 0x101B），2.4G 无线 | 用户确认（2026-12-16） |

**2026-12-19 实测**：鼠标 `online=false`，配置块查询超时 → 鼠标 E3/E4 暂不可执行；键盘回报率与灯光的 E3 需先做只读读取。

## 4. 实施步骤

1. **协议模块（先测后写）**：解析/编码 32B 报告；固定向量取自抓包帧（`07 41 13 00 7f ff 00 00 64 ...`、`08 41 17 ...`、回报率 GET/SET 帧）；对长度、字段范围（effect/speed/brightness 0–255；回报率仅 1/2/4/8）与非法值单测。
2. **HID 传输**：仅选中 `usagePage 0xFF60 / usage 0x61` 集合，非独占打开；发送后等待对应命令的 IN 报告，超时/并发响应有界。先用诊断/只读验证报告 ID 与写接口形态（`sendReport(0, 32B)` 与 `write` 的差异），以设备响应为准。
3. **只读探测（E3）**：发送回报率 GET 与灯光 GET，记录原始帧并按协议解析；与当前设备行为对照（例如临时在厂商 HUB 观察/切换后回读，或与已有抓包值对照）。若读取失败或解析不一致，停止并仅记录结果，不进入写入。
4. **受控写入（E4，需单独确认）**：读取当前回报率 → 选择与当前不同的合法档位（建议 1000↔2000 最小变更）→ 写入 → 回读 → 关闭并重新打开接口后重读 → 恢复原值 → 再回读；任一步失败则不宣称验证通过，并优先恢复原值。灯光写入在 effect 名称与量纲确认前不做。
5. **证据固化**：结果写入 keyboard-hid-lighting-protocol.md（新增“本产品 E3/E4 记录”一节）与 HARDWARE-TEST-LOG.md；只有回报率完整通过后，才把该能力的 `verified` 与型号证据状态按实际结果调整，并明确“仅此能力已验证”。
6. **门禁与提交**：typecheck / lint / test / build / smoke 通过；文档与代码一致；提交并推送（普通快进，不重写历史）。

## 5. 计划新增/修改文件

| 文件 | 变更 | 作用 |
| --- | --- | --- |
| `electron/main/adapters/atk/rs7-keyboard-protocol.ts` | 新增 | 32B 报告编解码（灯光/回报率 GET/SET）、校验、错误类型；纯函数，无 Node/Electron 依赖 |
| `electron/main/adapters/atk/rs7-keyboard-transport.ts` | 新增 | node-hid 传输：选正确 HID 集合、非独占打开、发送并等待匹配 IN 报告 |
| `electron/main/adapters/atk/rs7-keyboard-adapter.ts` | 新增 | 读取回报率/灯光；仅修改目标字段的受控写入；能力声明保持 `verified=false` |
| `electron/main/index.ts` | 修改 | 新增 CLI 入口 `--s6-keyboard-probe`（只读）与 `--s6-keyboard-verify=<hz> --confirm-write`（受控写入→回读→重开→恢复） |
| `package.json` | 修改 | 增加 `s6:keyboard-probe` 脚本（写入验证用直接 CLI 或同风格脚本） |
| `tests/rs7-keyboard-protocol.test.ts` | 新增 | 固定向量的编解码/校验/拒绝路径测试 |
| `docs/s6-evidence/keyboard-hid-lighting-protocol.md` | 修改 | 追加本产品 E3/E4 记录（只写实测，不写预期） |
| `docs/HARDWARE-TEST-LOG.md` | 修改（本地不公开） | 追加 S6-R1 实测记录 |
| `electron/main/identity/evidence.ts` | 修改（仅在验证通过后） | 按能力更新证据状态/说明；未通过则不改 `status` |
| `docs/STATUS.md`、`docs/S6-R1-PLAN.md`、`README.md` | 修改 | 阶段状态与方向记录 |

## 6. 验收标准

| 项 | 判据 |
| --- | --- |
| 协议正确性 | 单测全部通过；抓包固定向量逐字节编码一致；非法长度/字段被拒绝 |
| 只读读取（E3） | 本产品发出的 Get 请求收到设备响应并解析出与设备行为一致的回报率；记录原始帧（本地日志） |
| 写入验证（E4） | 写入响应被接受；回读等于目标值；关闭/重开接口后仍为目标值；恢复原值成功且再回读等于初始值；全步骤记录 |
| 边界 | 未验证的能力、型号仍 `writeAllowed=false`/`verified=false`；不把 Mock/向量测试表述为真实写入；每次实机写入前有用户明确授权 |
| 门禁 | typecheck/lint/test/build/smoke 通过；文档与代码、实测一致 |
| 可回滚 | 写入前保存初始值；失败时优先恢复；记录每次写入前后的值 |

## 7. 风险与停止条件

- 设备端在设置后可能重枚举或短暂断开：传输层需处理接口失效、重开与超时；未知行为只记录，不重复试写。
- 报告 ID / 写接口形态（`sendReport(0, 32B)` 与 `write`）为待实测确认项；若 E3 无法得到响应或响应不可解析，**停止**并只报告原因，不进入写入。
- effect 名称、speed/brightness 量纲、boxLight 灯区未确认 → 不做灯光写入。
- 鼠标无线休眠时不做配置写入；等待鼠标在线。

## 8. 需要负责人确认的事项

1. 是否同意按本计划开始 **键盘回报率的协议模块 + 只读探测（E3）**（不写入设备）。
2. 在 E3 通过后，是否授权一次 **可恢复的键盘回报率写入验证**（写入→回读→重开→恢复原值，使用 `--confirm-write`）。该步骤会真实修改设备回报率并在验证后恢复，期间可能触发键盘重枚举。
3. 是否需要在执行实机步骤时由你在电脑旁确认（尤其 E3 对照与 E4 恢复结果）。

**当前状态：已执行（见下）。**

## 9. 执行结果（2026-12-19）

| 步骤 | 结果 |
| --- | --- |
| 协议模块 + 单测 | `rs7-keyboard-protocol.ts` 与 10 项固定向量测试通过；编码与抓包帧逐字节一致 |
| 只读探测 E3 | `pnpm s6:keyboard-probe`：回报率 GET = 1000 Hz；灯光 GET = effect 4 / speed 127 / RGB(255,0,0) / brightness 100 |
| 受控写入 E4 | `electron . --s6-keyboard-verify=2000 --confirm-write`：1000 → 写入 2000 → 回读 2000 → 关闭并重开接口重读 2000 → 恢复 1000 → 回读 1000；`verified=true` |
| 重枚举处理 | 首版恢复后立即回读遇 `WriteFile 0x1B1`（设备重枚举中）；改为回读自动重开重试并延迟后复跑通过；恢复后探测确认 1000 Hz |
| 接入应用 | `KeyboardControlService` + IPC `keyboard:rate-read`/`keyboard:rate-write`/`keyboard:lighting-read` + preload + 设备详情页“回报率（真实设备）”与“灯光状态（只读）”卡片；未验证型号/能力仍拒绝 |
| 界面回归 | `pnpm keyboard:ui-smoke` ok=true（真实读到回报率 1000 Hz、灯光 0x04/0x7f/255,0,0/0x64；档位按钮/状态/选中态正确） |
| 门禁 | typecheck/lint/build/smoke 通过；`pnpm test` 96/96（16 文件）；`hid:discover` 6 设备/23 接口只读 |
| 边界 | 仅回报率能力升级；灯光写、断电阻留、4000/8000 逐档、鼠标、其它型号未验证 |

## 10. 后续（未在本轮）

- 鼠标 Z1 唤醒后执行 E3/E4（既有 COMPX 受控入口与适配器）。
- 键盘灯光写入需先确认 effect 名称映射与量纲。
- 配置档案、自动保存/同步状态、适配器体系、GitHub 资源中心、更新、托盘/自启动/多语言、打包。

**验收结论：S6-R1 通过（回报率）。**
