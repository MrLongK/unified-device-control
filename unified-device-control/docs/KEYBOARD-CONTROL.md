# 键盘统一能力模型、注册门禁与改键/磁轴接入（KEYBOARD-CONTROL）

> 日期：2026-12-20 · 负责人：exec-platform（task-12 架构与能力注册）· 状态：**草案 + 已落实现状**（改键 app 层 E4 已通过并登记 verified；磁轴后端/E4 与重连自动恢复接线进行中）
> 关联：协议证据 [S6 键盘灯光/回报率协议](s6-evidence/keyboard-hid-lighting-protocol.md)、[改键/磁轴协议记录](s6-evidence/keyboard-remap-magnetic-protocol.md)；实现：`electron/main/adapters/atk/rs7-keymap-protocol.ts`、`electron/main/control/keymap-controller.ts`、`electron/main/control/keyboard-control.ts`、`electron/main/keymap/store.ts`、`electron/main/profile/capabilities.ts`；独立只读复核：`tools/atk-verify/README.md`。

## 1. 结论摘要（当前状态）

| 能力 | capability id | 形态 | 读 | 写 | 验证等级（RS7） | 实现/证据 |
| --- | --- | --- | --- | --- | --- | --- |
| 回报率 | `keyboard.polling_rate` | scalar（标量档案） | ✓ | ✓ | **verified** | S6-R1 E4 四档；`VERIFIED_CAPABILITIES` |
| 改键 | `keyboard.keymap` | matrix（整层矩阵） | ✓ | ✓ | **verified**（2026-12-20） | 只读复核 + app 层 E4（F12，force 与 no-force 均通过）；`--keymap-e4 --confirm-write [--e4-no-force]`；`CAPABILITY_VERIFICATION` |
| 触发行程 travel | `keyboard.actuation` | feature（单键/全部键数值） | ✓ | ✓ | **verified**（2026-12-20） | app 层磁轴 E4：F12 1.50→2.00→1.50（verified）；`MagneticController` |
| 快速触发 RT | `keyboard.rapid_trigger` | feature | ✓ | ✓ | **verified**（2026-12-20） | app 层磁轴 E4：F12 0.50/0.50→0.60/0.60→0.50/0.50（verified） |
| 死区 | `keyboard.deadband` | feature（全局） | ✓ | ✓ | **verified**（2026-12-20） | app 层磁轴 E4：0.16/0.16→0.20/0.20→0.16/0.16（verified）；已列入 `capabilityIdSchema`（exec-devices 加） |
| DKS / SOCD | `keyboard.dks` / `keyboard.socd` | feature | ✗ | ✗ | unverified | schema 已预留 id；RS7 仅只读识别高级槽/管理键（SOCD 槽管理键跳过/拒绝写），**不开放写入** |
| MT / TGL / RS / OKS / AKS | `keyboard.mt` / `keyboard.tgl` / `keyboard.rs` / `keyboard.oks` / `keyboard.aks` | feature | ✗ | ✗ | unverified | 未研究、未入 schema（RS/OKS/AKS 仅经高级槽只读登记模式名），不开放 |

- 改键 E4（app 层）：**通过**（force：1675ms；no-force 门禁复核：1638ms；仅 F12/F11，已恢复；最终整层与初始快照 diff=[]；详情 `13.2`）。
- 磁轴 E4（app 层）：**通过**（force：2627ms；no-force 门禁复核：2327ms；仅 F12 travel/RT + 全局 deadband，已恢复；全量 diff=[]；详情 `13.3`）。
- 重连/启动自动恢复：**已接线**（`reapplyKeymapsForDevices`；启动路径 A/B/无 active 真机验证；HID 物理拔插未验；详情 `9`）。
- 自动切换（P1/C2）：**暂不写 keymap**（边界见 `8`）；磁轴同样不进入自动切换。

## 2. 统一键盘能力模型

### 2.1 capability ids 与语义

`electron/shared/contracts.ts` 的 `capabilityIdSchema` 为 IPC/契约层的唯一 id 枚举（当前含 `mouse.dpi`、`mouse.polling_rate`、`mouse.button_mapping`、`keyboard.polling_rate`、`keyboard.actuation`、`keyboard.rapid_trigger`、`keyboard.dks`、`keyboard.socd`、`keyboard.keymap`）。未列入 schema 的能力（deadband、mt/tgl/rs/oks/aks）仅作能力模型登记，**不能经能力通道传输**；开放时由维护者同步 schema（exec-devices/lead）。

`electron/main/profile/capabilities.ts` 的 `KEYBOARD_CAPABILITY_SPECS` 是**跨型号语义目录**（id/label/形态/当前读/写/inSchema/说明），`CAPABILITY_VERIFICATION` 是**型号级验证等级登记**（唯一事实处；E4 通过后更新）。`capabilityVerificationOf(modelId, id)` / `isCapabilityVerified(modelId, id)` 供服务/测试/文档引用；未登记/未知型号一律返回 `unverified`（保守拒绝）。

### 2.2 两种注册表（标量档案 vs 能力验证）——重要区别

| | Profile 标量能力 `VERIFIED_CAPABILITIES` | 能力验证登记 `CAPABILITY_VERIFICATION` + `KEYBOARD_CAPABILITY_SPECS` |
| --- | --- | --- |
| 用途 | ProfileService 的**单值档位/布尔**配置（进入配置档案、自动切换、备份恢复） | 记录所有键盘能力（含矩阵/设备级特性）的语义、开放读写与真机验证等级 |
| 数据形态 | `options: number[]` 枚举（如回报率 4 档）；可存 `profiles.json`、可写回设备 | 矩阵（96 键×层）、单键/整机数值（travel/RT/deadband）、开关 |
| 当前 RS7 | 仅 `keyboard.polling_rate` | polling_rate=verified；keymap=verified；actuation/rapid_trigger/deadband=verified（2026-12-20 app E4）；dks/socd/mt/tgl/rs/oks/aks=unverified |
| 写入路径 | `ProfileService.syncActive` → `KeyboardControlService.writeReportRate` | `KeymapController`（keymap sets/单键改键）；`MagneticController`（travel/RT/deadband） |
| 自动切换 | 参与（按 profile 的桌面默认/关联应用切换） | **不参与**；自动切换暂不写 keymap（`8`） |

结论：**keymap（矩阵）虽已验证，也不加入 `VERIFIED_CAPABILITIES`**；它进入 `CAPABILITY_VERIFICATION` 的 verified 并开放服务写路径。lead 已确认此登记方案（2026-12-20）。

### 2.3 验证等级定义

- `verified`：真实设备 **E4** 通过 = 写入 → 回读一致 → 恢复原值（或持久化重读/重开接口）→ 最终状态校验；才允许 `write=true` 并登记。
- `read-only`：仅读取路径有真机证据（本表当前未单独使用；读写分离由 `read/write` 表达）。
- `researched`：源码/静态与只读探测有证据，**尚未** E4 写入；保持只读或不开放。
- `unverified`：未研究/无证据；不开放。

## 3. 能力注册与写入门禁（多层，不可绕过）

写入路径必须同时满足（从外到内）：

1. **契约层**（`contracts.ts`）：IPC 入参 Zod strict；`capabilityIdSchema` 限定可传输能力 id；keymap 输入 (`keyboardKeymapChangeInputSchema`) 只接受 `set/swap/disable/reset-key/reset-all/apply-set`、目标坐标 `row 0–5 / col 0–15`、`keyAction { keyClass: 0–255, keyId: 0–255 }`。
2. **IPC/服务层**：`KeyboardControlService` 的 `requireVerifiedKeyboard`（仅 `VERIFIED_KEYBOARD_MODELS` = {`atk.aero-rs7-rgb`}；身份由主进程 `IdentityService.resolveOne` 重新解析，不由 Renderer 指定）；不满足抛 `DEVICE_NOT_VERIFIED` / `DEVICE_NOT_FOUND`。
3. **E4 门禁（服务内部）**：`KeymapController` 的 `KEYMAP_WRITE_E4_VERIFIED`（改键）与 `MAGNETIC_WRITE_E4_VERIFIED`（磁轴）初始 false；在 `false && !force` 时 `changeKeymap`/`applyKeymapSet`/`reapplyActiveKeymap` 返回 `{ ok:false, status:'rejected', code:'KEYMAP_UNSUPPORTED', message:'改键写入尚未通过真机验证，暂不可用' }`，`changeMagnetic` 返回 `MAGNETIC_UNSUPPORTED`；**读取/列表不受门禁**。`force` 仅 CLI E4 harness（`--keymap-e4`/`--magnetic-e4`，见 index.ts `createRuntime`）传入；**IPC handler 永不传 force**。2026-12-20 两轮 app 层 E4 通过后，exec-devices 已将两常量置 **true**；`index.ts` 另加 `--e4-no-force`（不给服务传 force），用于复核“门禁已开、不经 force”也通过（`--keymap-e4` 与 `--magnetic-e4` 均已复核，见 `13.2C`/`13.3B`）。`getKeyboardFeatureSupport` 的 `keymapWrite`/`magneticWrite` 由门禁决定（`force` 时用于 E4 harness）。
4. **协议帧白名单**（`rs7-keymap-protocol.ts`）：`RS7_ALLOWED_KEY_CLASSES = [0, 64, 65, 66, 67, 82, 86, 87, 112, 113, 114, 116, 119, 120, 124, 126]`；`keyClass=0` 时 `keyId ≤ 0xE7`（0xE8+ 保留/厂商扩展拒绝）；`assertTarget` 坐标范围；`buildGet/SetBufferReport` 限制 offset 偶、len 2–28、总 ≤768、写入帧长度与数据严格对齐。写帧只有 `0x05`（单键）与 `0x13`（批量；当前阶段 1 未启用，仅保留测试；0x06 reset-all 整机 reset 不直接使用）。
5. **事务/回读/恢复**（`KeymapController` / `MagneticController`，详见 `6`/`7`）：只写 diff 单元；每键 ACK 全回显匹配；写后重开接口回读整层比较；不一致/失败 → 写回快照并回读确认；记录 `before/readback/restored`；失败返回 `mismatch/error`，不让 UI 假成功。
6. **持久化边界**：keymap sets 与层 1–3 基线只写本地 `userData`（`keymaps.json`、`keymap-baseline.json`）；不承载未验证能力；不写设备出厂默认（0x1e 不支持）。
7. **自动恢复**（`9`）：仅在 `getKeyboardFeatureSupport` 报告 `keymapWrite=true`（即 E4 门禁开）且存在 active set 时触发；否则跳过。

错误码（`keyboardKeymapErrorCodeSchema`，磁轴沿用并新增）：`KEYMAP_INVALID` / `MAGNETIC_INVALID` / `DEVICE_NOT_FOUND` / `DEVICE_AMBIGUOUS` / `DEVICE_NOT_VERIFIED` / `INTERFACE_BUSY` / `PROTOCOL_TIMEOUT` / `WRITE_REJECTED` / `KEYMAP_UNSUPPORTED` / `MAGNETIC_UNSUPPORTED` / `READBACK_MISMATCH` / `RESTORE_FAILED` / `SET_NOT_FOUND` / `SET_NAME_INVALID` / `SET_NAME_DUPLICATE` / `SET_LIMIT` / `STORE_FAILED` / `BASELINE_MISSING`。

## 4. 分层架构

```text
Renderer (device-detail 键盘区 / 磁轴区；只读 featureSupport 决定显隐；不直接碰 HID)
  ↓ window.deviceAPI（typed preload，固定方法）
IPC handlers（Zod strict；keymap:* / keyboard:* 通道；永不传 force）
  ↓
Main 服务层
  ├─ KeyboardControlService（单一入口；exclusive 串行队列；未验证型号拒绝；featureSupport 只读）
  │    ├─ 回报率/灯光：KeyboardRate/Adapter（S6-R1，既有）
  │    ├─ KeymapController（改键/多套按键配置：事务/回读/恢复/基线）
  │    └─ MagneticController/服务方法（磁轴：待实现；同一 exclusive）
  ├─ ProfileService（标量档案：polling rate 等；仅 VERIFIED_CAPABILITIES；自动切换应用）
  └─ KeymapSetStore / KeymapBaselineStore（userData/keymaps.json、keymap-baseline.json）
  ↓
Protocol 层（纯函数，无 node-hid/Electron）
  ├─ adapters/atk/rs7-keyboard-protocol.ts（回报率/灯光帧）
  ├─ adapters/atk/rs7-keymap-protocol.ts（keymap GET/SET/ACK、层/默认/批量帧）
  └─ adapters/atk/rs7-magnetic-protocol.ts（磁轴 travel/RT/deadband 帧；待落地）
  ↓
Transport 层（node-hid）
  └─ Rs7KeyboardHidTransport（nonExclusive；write 33B=[0x00,...32]；read 归一化；exchange/exchangeMatch：发送前 drain 陈旧帧 + 严格匹配；重开 settle）
```

文件职责：`adapters/atk` 只做编解码/通信；`control` 做门禁/事务/串行/恢复；`profile` 做标量档案；`keymap/store` 做本地按键配置与基线；`ipc/preload` 只暴露契约；renderer 只消费 ViewModel。**协议事实只在 adapters 内**（UI/文档不依赖）；**验证等级只在 capabilities.ts**；**写入门禁在 control**（三处同步更新）。

## 5. RS7 协议事实（2026-12-20 独立只读复核；只读，未发 SET）

> 脚本与原始输出：`tools/atk-verify/rs7-readonly-probe{,2,3}.mjs` + `tools/atk-verify/out/*.json`；帧为 32B 载荷（node-hid 输出首字节 Report ID 0 由传输层加/剥）。写入帧顺序由 `tools/useDevice.js`（ATK HUB 3.2.35）的类静态核对，**未发送**。

| 功能 | 请求 | 响应 | 说明 |
| --- | --- | --- | --- |
| 回报率 GET | `02 96 22` | `02 96 22 <code> 04` | code raw[3]：1/2/4/8=1000/2000/4000/8000；raw[4] 附加字段未用；当前 2000 |
| 协议版本 | `01` | `01 00 09` | VIA data[1]（raw[2]）=9；版本不是 raw[1] |
| 层数 | `11` | `11 04` | 4 层 |
| GET keycode | `04 <layer> <row> <col>` | `04 layer row col keyClass keyId` | 例：`04 00 00 0e`→`00 45`(F12)；`04 00 05 0b`→`52 21` |
| GET buffer | `12 <off_hi> <off_lo> <len>` | `12 off_hi off_lo len data` | offset **大端** u16、len 字节数（偶数 2–28）；data=14×[keyClass,keyId]；每层 6×16×2=192B，4 层 768B；层 1 起全 `00 01`(TRNS) |
| GET default buffer | `1e ...` | `ff ...` | **不支持**（`ff`=未处理回显）；默认矩阵内置到 `rs7-keymap-defaults.ts` |
| SET keycode | `05 <layer> <row> <col> <keyClass> <keyId>` | 同帧 ACK | E4 验证（`05` 写入即时生效，无重枚举；无需 save） |
| SET buffer | `13 <off_hi> <off_lo> <len> data` | 同帧 ACK | 阶段 1 未启用（未 E4）；offset 大端；data 同 GET |
| travel 单项 | `02 96 03 <row> <col>` | `02 96 03 row col apc_hi apc_lo` | apc = raw 150（×0.01mm=1.50mm） |
| travel 批量 | `02 96 0d 00 00 <off_hi> <off_lo> <size>` | 同 echo + size×2B | **off/size 是键序号**；数据 raw[8..]；大小上限 size≤12（24B）；当前全部 150 |
| RT 单项 | `02 96 07 <row> <col>` | `02 96 07 row col on rel_hi rel_lo press_hi press_lo` | raw 50/50（0.50mm）；on=1 |
| RT 批量 | `02 96 0e 00 00 <off_hi> <off_lo> <size>` | 同 echo + size×5B | 每键 [on, release_hi, release_lo, press_hi, press_lo]；上限 size≤4（20B）；当前全 `01 00 32 00 32` |
| deadband | `02 96 0b` | `02 96 0b top_hi top_lo bottom_hi bottom_lo` | raw 16/16（0.16mm） |
| layer | `02 96 13` | `02 96 13 01 ...` | raw[3]=1；ATK JS layerMap {1:0,2:0,4:2,8:2}→0；语义待确认，勿当“当前层”直接展示 |
| feature | `02 96 11` | `02 96 11 00 00 00 00 01 00` | Gx 字段：rgbArea=raw[3]=0, wasdSwitch=raw[4]=0, macSwitch=raw[5]=0, winLock=raw[6]=0, sixKeyNoPunch=raw[7]=1, keyMode=raw[8]=0 |
| preset | `02 96 2a` | `02 96 2a 00 ...` | value raw[3]=0 |
| 轴列表 | `02 96 10 00 00 08` | `02 96 10 00 00 08 00 ...` | count=raw[6]=0（空） |

写 SET 帧静态（未发送）：
- travel 单项：`03 96 03 row col apc_hi apc_lo`；RT 单项：`03 96 07 row col on rel_hi rel_lo press_hi press_lo`；deadband：`03 96 0b top_hi top_lo bottom_hi bottom_lo`；
- travel 批量：`03 96 0d 00 00 off_hi off_lo size <2B×size>`；RT 批量：`03 96 0e 00 00 off_hi off_lo size <5B×size>`。

关键陷阱（已写入代码/测试）：
1. **offset 大端**（`12`/`13` 与 `0d/0e` 缓冲的 off 均大端；小端会读回错位/全零）。
2. **单位**：lead/researcher 定案 **raw×0.01 mm**（150→1.50、50→0.50、16→0.16；范围 0.10–3.40、步进 0.02）；ATK JS 类公式是 ×0.001（0.150/0.050/0.016），存在差异——文本/UI 以 ×0.01 为准并注明依据（范围/步进与物理行程）；不得混用。
3. **并发读**：接口被多读者共享（ATK HUB、KM Hub 主窗口、独立探测）；实测出现延迟/交错响应（并发 `04`、迟到响应）。Transport 发送前排空陈旧帧 + 响应严格回显匹配（`0x04` 匹配 layer/row/col；`0x05` 全 6 字节；`0x12` 匹配命令+offset+**len**；`0x11`/`0x02 96 sub` 匹配命令/子命令）；服务内部 `exclusive` 串行。跨进程竞争无法完全消除（ATK HUB 并行），故匹配必须严格、失败重试。
4. **row5 特殊键**：`52 21`（keyClass=82/keyId=33，ATK `layer` 键类）等；解析/比较/写回必须保留 (keyClass,keyId) 对，不能只存 keyId。
5. `ff` = 未处理命令回显（`ff + 请求[1..]`）；不能用 `ff` 当成功。
6. 回报率 GET 的 `raw[4]=04` 为附加字段（已存在解析只取 raw[3]）；E4 CLI/回归以 `02 96 22 02 04` 为 2000 的标准响应。

## 6. 改键（keymap）实现

- **数据模型**：4 层 × 6 行 × 16 列 = 96 键/层；每键 2B `[keyClass, keyId]`；层 0 = 基础层；层 1–3 默认 TRNS（`00 01`）。层 0 默认来自内置 `rs7-keymap-defaults.ts`（0x1e 不支持）；层 1–3 默认来自 `KeymapBaselineStore`（首次读取该层时采集并保存；`reset-key/reset-all` 在层 1–3 需基线，缺失返回 `BASELINE_MISSING`）。
- **多套按键配置**：`KeymapSetStore`（`userData/keymaps.json`）：`sets[]`（id/name/layer/keys/时间；名称 ≤24、最多 20 套、重名校验）、`activeSetId`（每型号）。`saveKeymapSet({deviceKey,name,layer?})` 保存**设备当前层快照**（无 keys 入参）；`applyKeymapSet({deviceKey,setId})` 把 set 写到其 layer（仅写 diff）；成功才更新 `activeSetId`；`deleteKeymapSet` 清理。`listKeymapSets` 只读（不受 E4 门禁）。
- **操作**（`changeKeymap`）：`set`（写一键）、`swap`（两键互换）、`disable`（写 `00 00`=NO）、`reset-key`（写该键默认：层 0 内置 / 层 1–3 基线）、`reset-all`（整层写默认/基线，仅写与当前不同的键）、`apply-set`（由 applyKeymapSet 走同一事务）。
- **事务**（`runTransaction`）：写前读当前整层（`readLayerWithSettle`：7 分块 = 6×28B+24B，重开重试至 4s）→ diff 计算（相同则不写，返回 `verified + 未发送写入` 文案）→ `writeKeyActions`（每键 `0x05` + ACK 全回显匹配，1500ms；首开 settle；不重试避免重复写）→ 重开接口回读整层（settle 至 `settleTimeoutMs=12s`，因设备可能重枚举；实测改键无重枚举）→ 与期望逐键比较（含非目标键变化检测）→ 一致 → `verified`；不一致/失败 → `restoreToBefore`（只写与快照不同单元；写回失败则读一次确认）→ 回读确认 → `mismatch/error` + `restored` 布尔；`READBACK_MISMATCH` / `RESTORE_FAILED`。
- **回读等待**：写后不依赖固定等待，而是重开接口读整层并比较（settle 重试）；读超时按错误处理并尝试恢复。
- **性能**：`reset-all` 逐键写 96 次（每键 ACK）；实测 E4 全部步骤 1675ms（含 save/apply/多次整层回读），reset-key 单键很快；如后续实测 reset-all 阻塞明显，可考虑 `0x13` 批量（须先 E4）或限制；文档记录该风险。
- **E4 记录**：见 `13.2`；researcher 原始 E4（F11/F12 交换/恢复、HID 重开保持、无 save、无重枚举）+ 本代理 app 层 E4（服务路径，F12，force 1675ms / no-force 门禁复核 1638ms）均通过。断电持久化未验证（researcher 记录）。

## 7. 磁轴（travel / RT / deadband）

- **实现**：`adapters/atk/rs7-magnetic-protocol.ts`（帧编解码、范围/步进校验、高级槽解析）+ `control/magnetic-controller.ts`（`readMagnetic`/`changeMagnetic` 事务、回读、恢复、基线 `userData/magnetic-baseline.json`）+ 服务 `KeyboardControlService.readMagnetic/changeMagnetic`（`exclusive` 串行）+ 契约/IPC/preload（`readKeyboardMagnetic`/`changeKeyboardMagnetic`，`KeyboardMagneticState`/`KeyboardMagneticChangeResult`）。
- **数据模型**：96 键（6×16，row-major）`{row,col,point,pressRt,releaseRt,rtOn}`（mm，2 位小数，`point`=触发点、`pressRt`/`releaseRt`=按下/释放 RT）；`deadband {top,bottom}` 为**全局**（非单键）；`ranges {travel, rt, deadband}`：travel 0.10–3.40、rt 0.02–3.40、deadband 0.02–0.50（step 0.02、unit mm）；`features {travel,rt,deadband,socd}`；`advancedSlots`（已配置槽；空槽省略；0x20 只读）；`defaults`（内置层 0 键位）；`baseline`（首次读取快照）。
- **操作**（`changeMagnetic`）：`travel-key`（单键触发点）/`travel-all`（全键，跳过 SOCD 管理键）/`rt-key`/`rt-all`/`deadband`（全局）/`reset-key`（单键回基线）/`reset-all`（全部回基线，管理键以读回为期望）。事务与 keymap 同构：读当前全量 → 期望=当前+目标变更 → diff（仅写有差异的帧；travel 单键 `03 96 03`、RT 单键 `03 96 07`、deadband `03 96 0b`；全键逐键写）→ 重开回读全量 → 比较（不一致/失败→写回 before 并回读）→ `verified/mismatch/error/rejected` + `before/readback/restored`。
- **SOCD / 高级槽规则**：SOCD 管理键由高级动作槽的 point/rt 决定；`travel-key`/`rt-key`/`reset-key` 对受管键 reject（`MAGNETIC_INVALID`，“该按键由 SOCD 设置管理”）；`travel-all`/`rt-all` 跳过受管键（只写其余键）；`reset-all` 管理键以当前读回值为期望（不写受管键）。当前设备存在 **3 个已配置高级槽**（`advancedSlots`，运行模式名 RA/… 以只读为准）；本次 E4 未触碰任何槽/非 F12 键。**RS/OKS/AKS/SOCD 等高级动作仅只读识别/边界保护，不开放写入**；未来开放须单独协议 E4 + 独立 capability/模型。
- **单位/范围**：raw×0.01mm（150=1.50、50=0.50、16=0.16）；范围由 `readMagnetic.ranges` 下发（与协议常量一致；E4 值 2.00/0.60/0.20 均在范围内且满足 0.02 步进）。ATK JS 类公式 ×0.001 与定案 ×0.01 的差异见 `5`/`11`。
- **E4（app 层，2026-12-20 通过）**：`--magnetic-e4 --confirm-write`（force，2627ms）与 `--magnetic-e4 --confirm-write --e4-no-force`（门禁开，2327ms）均 exit 0：F12 travel 1.50→2.00→1.50（verified）；RT 0.50/0.50→0.60/0.60→0.50/0.50（verified）；deadband 0.16/0.16→0.20/0.20→0.16/0.16（verified）；最终全量（96 键 travel/RT + deadband）diff=[]；未触发 `restored`。只读 sweep（`tools/atk-verify/rs7-magnetic-readonly-sweep.mjs`）复核 F12 raw 150 / RT on,50,50 / deadband 16,16 与初始一致。
- **基线/恢复**：`readMagnetic` 首次读取保存基线（`magnetic-baseline.json`）；`reset-all`/`reset-key` 用基线写回；`--magnetic-e4` 用初始快照（fresh data dir 下=基线）恢复 F12 travel/RT 与 deadband；失败时写回初始值并回读确认 `restored`。
- **边界**：磁轴能力不进入标量档案（`VERIFIED_CAPABILITIES`）；自动切换暂不写磁轴；基线/高级槽随型号扩展按 `12`。

## 8. 与 ProfileService / 自动切换的边界

1. **标量档案**：`ProfileService` 只处理 `VERIFIED_CAPABILITIES` 中的能力（当前仅回报率）；keymap sets / 磁轴不进入 `profiles.json`、不参与桌面默认/关联应用自动切换。
2. **自动切换暂不写 keymap**（lead 确认）：P1/C2 自动切换只调用 `ProfileService.activateForAutomation`（当前即回报率）；即使未来要按应用切 keymap set，也应通过 `KeyboardControlService` 的同一 `exclusive` 队列与独立 set 关联模型实现，不混入标量档案。当前不做。
3. **串行/冲突避免**：回报率写入（`writeReportRate`）、改键（`changeKeymap`/`applyKeymapSet`/`reapplyActiveKeymap`）、磁轴（后续）全部进 `KeyboardControlService.exclusive` 的同一 Promise 队列 → 同一时刻只有一个设备操作；自动切换的 `applyProfile` 与手动切换、keymap 操作不会并发写设备。
4. **状态/备份**：自动切换不生成更改备份；改键事务不生成备份（只写 keymap/本地 sets）；Profile 的备份只含标量档案。
5. **重连补同步**：`HidWatcher added` → `profiles.syncOnReconnect`（回报率 pending 补写）与 keymap 自动恢复（`9`）共用 `exclusive` 队列，顺序执行（先同步已注册的第一个回调；keymap 随后），不会互相覆盖。
6. **UI 门控**：设备详情键盘区/磁轴区只读 `getKeyboardFeatureSupport`（`keymapRead/keymapWrite/magneticRead/magneticWrite`）决定显隐；未验证型号全部 false（不显示假开关）；Mock/演示数据不进入真实能力路径。

## 9. 重连 / 启动自动恢复（已接线，2026-12-20）

- **接口**：`KeyboardControlService.reapplyActiveKeymap(deviceKey)` → `KeyboardKeymapSetApplyResult | null`：未验证/未知型号/写门禁关闭 → `{ok:false, status:'rejected', code}`（**不抛**）；无 active set → `null`；有 active → 事务应用（读当前层 → 与 set 比较 → 仅写 diff → 回读 → 失败写回 before 并回读；`restored` 回报）。不修改 set 内容、不生成更改时备份。
- **触发（`electron/main/index.ts` 的 `reapplyKeymapsForDevices(deviceKeys|null, trigger)`）**：
  1. **启动**：`runtime.hid.start()` → `profiles.syncAllConnected()`（回报率 pending 补写；异常另记 `PROFILE_RECONNECT_ERROR`，不阻断后续）→ `reapplyKeymapsForDevices(null,'startup')`（遍历当前 HID 设备快照）；
  2. **重连**：`HidWatcher` `added` 事件 → 先 `profiles.syncOnReconnect(deviceKeys)`，随后 `reapplyKeymapsForDevices(deviceKeys,'reconnect')`。
- **门禁/范围**：逐设备先 `getKeyboardFeatureSupport(deviceKey)`，仅 `keymapRead && keymapWrite`（E4 写入门禁开）才尝试；无 active set 静默跳过（`reapplyActiveKeymap` 返回 null，不写设备不刷日志）；不支持/未验证设备返回 `{ok:false}` → 短日志；逐设备 try/catch、`keymapReapplyInFlight` 防重入；**失败不阻塞启动/UI**。
- **串行（与自动切换/回报率写入不重叠）**：`reapplyActiveKeymap`、回报率写入（`writeReportRate`）、改键、磁轴全部进 `KeyboardControlService.exclusive` 的同一 Promise 队列 → 同一时刻只有一个设备操作；启动链先等 `syncAllConnected` 完成再 reapply；自动切换 `applyProfile` 走同一队列（回报率）→ 不会与 keymap 写入并发。
- **日志**（短）：`KEYMAP_AUTO_REAPPLY={trigger, deviceKey, ok, status, code, message, restored, elapsedMs}`；异常 `KEYMAP_AUTO_REAPPLY_ERROR={trigger, deviceKey, message}`；无 active/非 keymap 设备不刷日志。
- **真机验证（启动路径；临时 `--data-dir` 正常 GUI 启动）**：
  - active set A（F12→0x44）：`KEYMAP_AUTO_REAPPLY={"trigger":"startup","deviceKey":"hid:373b:1044:atk-rs7-rgb","ok":true,"status":"verified","message":"已应用按键配置「reapply-a」并回读一致","elapsedMs":377}`；
  - active set B（F12→0x45）：同 `verified`，`已应用按键配置「reapply-b」并回读一致`，293ms；只读复核 F12=0x45、F11=0x44、rate 2000；
  - 无 active（activeSetId=null）：无 `KEYMAP_AUTO_REAPPLY` 日志、无写入（只读复核不变）。
- **未验证边界**：**HID 物理拔插**触发的 `added` 重连事件路径未做真机拔插（与启动路径共用同一 `reapplyKeymapsForDevices` 与 `reapplyActiveKeymap` 事务；仅启动路径真机验证，拔插/重连留 UI/QA 真机验收）。无单独“自动恢复”用户设置：写门禁（E4 常量）即开关；如需 settings 开关另行设计。

## 10. Mock 与真实边界

- 真实 keymap/磁轴路径只对 `VERIFIED_KEYBOARD_MODELS`（RS7）开放；Mock 设备/其它型号 `getKeyboardFeatureSupport` 返回全 false、layers=0 → UI 不显示可写控件，只读/空态。
- 演示页（鼠标控制/磁轴键盘）为虚构示例，**不构成**真实支持声明；不得把 Mock 值写入真实档案/设备。
- 未验证能力（dks/socd/mt/tgl/rs/oks/aks、磁轴写）保持只读/不开放；不得以“UI 可点/已实现/静态证据”替代 E4。

## 11. 限制与风险（当前）

1. **断电持久化**：keymap 写入在 HID 重开保持（researcher E4）已验证；断电后是否保留**未验证**（磁轴同理）。
2. **层 1–3 基线**：首次读取即采集；若用户先用厂商软件改过该层，基线=当时状态（非出厂默认）；层 0 默认是内置表（与固件默认一致性仅在已知键上核对：F11=0x44、F12=0x45、Esc/数字行等只读复核一致）；磁轴基线同为首次读取快照（当前设备其它键的既有非默认值会进入基线）。
3. **0x1e 不支持**：不能从设备读“默认层”；重置依赖内置/基线。
4. **并发/延迟响应**：多读者共享接口；严格匹配 + drain + drain 后重试；ATK HUB 同时打开时可能偶发超时（返回错误并恢复/重试，不误报成功）。实测探测期间有延迟/交错响应；服务层已按审查建议加 len 校验与 drain（`rs7-keyboard-transport.ts`）。
5. **单位差异**：ATK JS 类公式 ×0.001 vs lead/researcher 定案 ×0.01（150=1.50mm 等）；以定案 ×0.01 为准（与范围/步进/物理行程一致），文档/代码注释/UI 需一致。
6. **reset-all / 全键写耗时**：keymap `reset-all` 与磁轴 `travel-all`/`rt-all` 逐键写（keymap 96 次、磁轴全键 96 次/带 SOCD 跳过）；在 exclusive 内会阻塞其它设备操作；单键 E4 正常，全键 E4 未做（耗时待测）。
7. **E4 flags**：`KEYMAP_WRITE_E4_VERIFIED` 与 `MAGNETIC_WRITE_E4_VERIFIED` 已由 exec-devices 置 **true**（依据 2026-12-20 app 层 E4；`--e4-no-force` 复核通过）；`force` 仅 CLI E4 harness；`getKeyboardFeatureSupport` 的 `keymapWrite`/`magneticWrite` 与之一致。
8. **未验证/未开放能力**：`keyboard.dks`/`keyboard.socd` 仅预留 id、不开放写入；`keyboard.mt/tgl/rs/oks/aks` 未入 schema、仅登记；RS/OKS/AKS 仅经高级槽只读模式名识别（不开放写入）。deadband 已入 `capabilityIdSchema`（exec-devices 加）且 app 层 E4 通过；deadband 为全局参数（非单键）。
9. **i18n/UI**：键盘/磁轴界面由 exec-ui 负责；文案/四语言与门禁显隐以 `keymapRead/keymapWrite/magneticRead/magneticWrite` 为准；本代理不改 renderer。
10. **多品牌**：当前仅 RS7 协议/默认表/基线；其它品牌/型号按 `12` 扩展，未验证前只读/不开放。
11. **HID 物理拔插**：重连自动恢复的 `added` 事件路径未做真机拔插（启动路径已验证；同一函数/事务）；拔插/重连待真机验收。
12. **当前设备其它键状态**：既有实验遗留非默认值（travel raw 30/80/150、部分 RT 80/on=false；3 个高级槽已配置），本代理 E4 仅改 F12 travel/RT 与全局 deadband 并恢复初始快照，未清理其它键——是否恢复出厂由 lead/QA 决定。
13. **高级槽/SOCD**：仅只读识别（3 个槽）；SOCD 管理键跳过/拒绝规则已实现并由单测覆盖（`tests/magnetic-controller.test.ts`），本代理 E4 未触碰受管键。

## 12. 未来品牌 / 能力扩展步骤（不改 UI）

1. **协议/传输**：新增 `adapters/<brand>/<model>-protocol.ts`（纯函数帧/解析，含 GET/SET/ACK、边界校验）与 transport（如复用 RS7 transport 则复用 `exchangeMatch`）；把帧事实写入 `docs/s6-evidence` 或新证据文件（E1/E2/E3 记录）。
2. **能力声明**：在 `contracts.capabilityIdSchema` 增加/复用 id（若新 id）；在 `profile/capabilities.ts` 的 `KEYBOARD_CAPABILITY_SPECS` 登记语义（形态/读写/inSchema/说明），并在 `CAPABILITY_VERIFICATION` 为新型号加条目（初始 `unverified`/只读）。
3. **适配器/服务**：在 `KEYBOARD_MODEL_ADAPTERS` 或等效表注册型号 → 能力实现（keymap/magnetic/rate）；`VERIFIED_KEYBOARD_MODELS` 只在 E4 后加入；写入门禁常量按能力/型号独立（如 `MAGNETIC_WRITE_E4_VERIFIED`）。
4. **默认/基线**：为新型号内置默认层表（若 default buffer 不可用）或启用基线路由；层几何（rows/cols/layers）由协议常量提供，不硬编码到 UI。
5. **E4 证据**：只读复核 → 写入 → 回读 → 恢复/持久化 → 记录（命令、帧、结果 JSON、恢复确认）；通过后把 `CAPABILITY_VERIFICATION` 升 `verified`、`write=true`、`VERIFIED_KEYBOARD_MODELS` 加入；更新文档 `1`/`13`。
6. **UI**：只依赖 `getKeyboardFeatureSupport` 与通用契约（`KeyboardKeymap` 等）；新品牌不改 UI（仅按能力显隐/布局由几何字段驱动）；i18n 文案随通用键。
7. **测试**：协议纯函数单测（帧/边界/错误）、控制器单测（伪 transport：ACK/超时/不一致/恢复/门禁）、capabilities 注册一致性测试、E4 CLI；不动 UI 测试的既有断言（新增能力需按 `1` 更新 `profile-capabilities.test.ts`）。
8. **文档**：`KEYBOARD-CONTROL.md` `1`/`13` 更新；兼容性矩阵/状态页同步（lead/QA 统筹）。

## 13. 验证记录与证据

### 13.1 独立只读复核（exec-platform，2026-12-20；工具 `tools/atk-verify`）

见 `5` 表与 `tools/atk-verify/README.md`；原始 JSON：`tools/atk-verify/out/readonly-probe{,2,3}-*.json`、`magnetic-sweep-*.json`。
- 设备在线 2000 Hz；只读后仍 2000；未发任何 SET。
- 结论：与 researcher/lead 的帧/offset/数据**一致**；补充确认：默认层 `1e` 不支持、版本在 raw[2]、row5 特殊键、travel/RT/deadband/feature/preset/mixAxle 值、并发读交错现象、写帧顺序（`05`/`13`/`03 96 03`/`07`/`0b`）。
- 磁轴 sweep（只读，`rs7-magnetic-readonly-sweep.mjs`）：F12 travel raw 150（1.50mm）、RT raw on=1/50/50（0.50/0.50）、deadband raw 16/16（0.16/0.16）；其它键含既有非默认值（travel raw 30/80/150，部分 RT 80/on=false），来自此前实验，未由本代理改动。

### 13.2 改键 E4

**A. researcher 原始 E4（协议级，来自 researcher/lead 消息）**：F11/F12 交换/恢复；写即时生效、ACK 回显、GET 读回一致、HID 重开保持、无需 save、无重枚举；断电持久化未验证。

**B. app 层 E4（exec-platform，2026-12-20，服务路径）**：命令 `electron . --keymap-e4 --confirm-write --data-dir="<临时目录>"`（force）→ `ok:true`、exit 0、耗时 `1675ms`；结果 `keymap-e4-result-2026-12-20T05-36-46-913Z.json`、初始快照 `keymap-e4-before-2026-12-20T05-36-46-913Z.json`。步骤：snapshot-layer0（4 层/96 键；F11=0x44、F12=0x45）→ set-f12-to-f11（verified；回读 F12=0x44、F11 不变）→ reset-key-f12（verified；回读 F12=0x45）→ save-set-e4-test → change-after-save（F12=0x44，verified）→ apply-set-e4-test（verified；回读 F12=0x45；activeSetId 更新）→ cleanup-e4-set（删除；activeSetId=null）→ final-layer-identical（diff=0）。之后只读：`04 00 00 0d`=`00 44`、`04 00 00 0e`=`00 45`、`04 00 00 0f`=`00 4c`；`02 96 22`=`02 96 22 02 04`（2000 Hz）。

**C. 门禁复核（不经 force）**：exec-devices 置 `KEYMAP_WRITE_E4_VERIFIED=true` 后，`electron . --keymap-e4 --confirm-write --e4-no-force --data-dir="<临时目录>"` → exit 0、`ok:true`、全部步骤 verified、finalDiff=0、耗时 `1638ms`（结果 `keymap-e4-result-2026-12-20T05-47-18-696Z.json`）→ 证明服务门禁已开。

### 13.3 磁轴 E4

**A. 只读复核**：见 `5`/13.1（独立 sweep；与 researcher 一致）。

**B. app 层 E4（exec-platform，2026-12-20，服务路径；仅 F12 travel/RT + 全局 deadband）**：
- force：`electron . --magnetic-e4 --confirm-write --data-dir="<临时目录>"` → `ok:true`、exit 0、耗时 `2627ms`；日志 `_toolchain/keymap-e4-logs/magnetic-e4.log`（本地辅助）；结果/初始快照 `tools/atk-verify/out/magnetic-e4-{result,before}-*.json`。
- initial：F12 travel 1.50、RT on=true/0.50/0.50；deadband 0.16/0.16；96 键全量 + 3 个已配置高级槽（未触碰）。
- 步骤（全部 verified）：travel-f12-to-2.00（回读 2.00）→ restore-travel-f12（1.50）→ rt-f12-to-0.60（回读 0.60/0.60）→ restore-rt-f12（0.50/0.50）→ deadband-to-0.20（回读 0.20/0.20）→ restore-deadband（0.16/0.16）→ final-magnetic-identical（diffCount=0）。
- 门禁复核（不经 force）：`--magnetic-e4 --confirm-write --e4-no-force`（`MAGNETIC_WRITE_E4_VERIFIED=true` 后）→ exit 0、全部步骤 verified、finalDiff=0、耗时 `2327ms`；日志 `_toolchain/keymap-e4-logs/magnetic-e4-noforce.log`。
- E4 后 sweep（只读）：F12 raw 150 / RT on,50,50 / deadband 16,16；其它键（travel 30/80 等）保持原样（未触碰）。

**C. 未做**：全键 `travel-all`/`rt-all` E4（仅单键 F12 + deadband 已 E4）；断电持久化；RS/OKS/AKS/SOCD 高级动作写入（不开放）。

### 13.4 测试/门禁（当前真实结果，2026-12-20）

- 本代理相关：`tests/profile-capabilities.test.ts` 5 项通过（验证等级：polling_rate/keymap/actuation/rapid_trigger/deadband = verified；dks/socd/mt/tgl/rs/oks/aks = unverified；deadband `inSchema=true`）；`tests/profile-store.test.ts` 9 项通过；重连/自动切换/设置等既有平台测试通过。
- 全仓（exec-devices/exec-ui 收口后复跑）：`pnpm typecheck` **0 error**；`pnpm lint` **0 error**；`pnpm test` **46 文件 / 413 项全部通过**；`electron-vite build` 成功；`electron . --smoke` → `SMOKE_OK`。
- 说明：此前偶发 typecheck/lint/test 失败均来自并行改动，已收口；本代理改动文件保持 0 error。

## 14. 待办 / 未验证

- [x] keymap E4（researcher 原始 + app 层 force/no-force）→ 登记 `keyboard.keymap` verified。
- [x] 磁轴 app 层 E4（force + no-force）→ 登记 `keyboard.actuation`/`keyboard.rapid_trigger`/`keyboard.deadband` verified；`capabilityIdSchema` 已含 `keyboard.deadband`（exec-devices 加）。
- [x] index.ts 重连/启动自动恢复接线（启动路径真机 A/B/无 active 验证；`KEYMAP_AUTO_REAPPLY` 日志；HID `added` 路径同函数、未物理拔插验证）。
- [x] `--keymap-e4 --e4-no-force` / `--magnetic-e4 --e4-no-force` 门禁复核；`--keymap-e4` / `--magnetic-e4` 无 `--confirm-write` 为只读干跑（dryRun:true，不发 SET）。
- [x] 全仓门禁：typecheck 0 / lint 0 / test 46 文件 413 项 / build 0 / smoke OK（exec-devices/exec-ui 收口后复跑）。
- [ ] HID 物理拔插重连真机验收（拔插 RS7 → `added` → 自动恢复；当前仅启动路径实测 + 代码审查；与启动路径共用同一函数/事务）。
- [ ] 全键 `travel-all`/`rt-all` 磁轴 E4（当前仅单键 F12 + deadband）。
- [ ] 断电持久化验证（keymap/磁轴；如用户需要）。
- [ ] 自动恢复与自动切换/回报率写入并发场景真机（现有 `exclusive` 串行 + 单测；留 QA 回归）。
- [ ] 当前设备既有非默认键值/3 个高级槽的清理或恢复出厂（由 lead/QA 决定；非本代理 E4 改动）。
- [ ] UI/QA 真机验收与 lead 复核提交（exec-ui/lead；本代理不 commit/push）。
