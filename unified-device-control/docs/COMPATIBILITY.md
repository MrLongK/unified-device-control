# 兼容性矩阵（COMPATIBILITY）

> 依据 v2 实施方案 §10.1 维护。只记录已验证事实与证据等级；未验证一律标“未确认”。更新日期：2026-12-20（S6-R1 + 平台波次二 + **键盘改键与磁轴**）。

## 状态升级规则

discovered → identified → connected → readable → writable → readback_verified → onboard_saved。**每一能力独立判定**；某能力通过不代表同型号其他能力或同品牌其他型号可写。

## 当前真实型号

| 型号 | 身份状态 | 连接方式 | 已验证能力 | 读取（本产品） | 写入/回读/重连（本产品） | 证据 | 未确认项 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ATK RS7 RGB（VID 0x373B / PID 0x1044） | identified（confidence=medium；用户确认为键盘样机） | USB 有线（PnP 无蓝牙条目） | **keyboard.polling_rate（回报率）：readback_verified**（四档 1000/2000/4000/8000）；**keymap（改键）：readback_verified**（单键映射/交换/禁用/恢复、层 0 默认+层 1–3 基线、多套配置 sets 保存/应用/重命名/删除）；**actuation（触发点）：readback_verified**（单键/全键、0.10–3.40 mm）；**rapid_trigger（快速触发）：readback_verified**（单键/全键、按下/抬起 0.02–3.40 mm）；**deadband（死区）：readback_verified**（0.02–0.50 mm）；SOCD 仅只读展示（3 槽） | E3 通过：GET 回报率、灯光只读、4 层 keymap 全量（`12`/`04`/`11`）、磁轴 travel/RT/deadband/高级槽（`02 96 0d/0e/0b/20`）；GET 主灯光只读（effect=4, speed=127, RGB=255,0,0, brightness=100）；设备详情页灯光只读卡片 | E4 通过：回报率四档；**改键** `05` 单键写入 F12↔F11/交换/禁用/恢复（researcher 原始 E4 + app 层 `--keymap-e4`，整层 diff=0）；**磁轴** F12 travel 1.50→2.00→1.50、RT 0.50→0.60→0.50、deadband 0.16→0.20→0.16（researcher 原始 E4 + app 层 `--magnetic-e4`，全量 diff=0）；**SOCD 槽** point 30→40 / rt 1→0 并联动 A/D travel/RT（researcher E4，恢复）；均无重枚举、无需 save、HID 重开保持；`writeAllowed=true`（模型级历史语义，实际写入门禁为能力级，见 KEYBOARD-CONTROL.md） | E1 静态 + E2 抓包 + E3/E4 本产品实测（`docs/s6-evidence/keyboard-hid-lighting-protocol.md` §7、`keyboard-remap-magnetic-protocol.md`、`keyboard-advanced-actions.md`、`docs/KEYBOARD-CONTROL.md` §13）；配置档案自动写入实测（`docs/C1-PROFILES.md`） | 灯光写未做（effect 名称映射/speed/brightness 量纲/boxLight）；**断电/重启持久化未验证**（仅 HID 重开保持）；磁轴批量写（0d/0e）、keymap 批量 0x13/reset 0x06 未验证；SOCD/RS/OKS/AKS/MT/TGL/DKS **写入未开放**（仅 GET 研究/只读槽展示）；SOCD 键（A/D/Q/E/LShift/Z）独立写 travel/RT 优先级未确认（当前拒绝/跳过）；keyClass 82/120/126 keyId 名称、物理 2u 布局、LCtrl 0.80mm 来源未确认；固件版本；前台应用自动切换已实现（仅回报率，不含 keymap/磁轴）；重连自动恢复仅启动路径真机验证（物理拔插未验） |
| ATK 烈空 Z1（经 ATK Mouse 8K Dongle；VID 0x373B / PID 0x101B） | identified（confidence=low；用户确认为鼠标样机） | 2.4G 无线 | 无（`mouse.polling_rate` `verified=false`） | 2026-12-19 只读探测：查询通道可通（GetWirelessMouseOnline 有响应，online=false）；配置块/版本/CID 超时 | 未做（`writeAllowed=false`） | E1 静态 + E2 抓包：COMPX Report 8 查询/响应与协议定义（docs/s6-evidence/mouse-polling-experiment.md） | 鼠标唤醒/在线后 E3/E4；DPI/回报率数值映射对照；EEPROM 写入样本；固件版本 |
| ATK Horizon（VID 0x373B / PID 0x120C） | identified（confidence=low） | 未确认 | 无 | 未开始 | 未做（`writeAllowed=false`） | 仅本地只读枚举（S0） | 设备类别与能力未验证 |

## 说明

- 枚举到的 Redmi 电脑音箱、HID VHF Driver、AURA LED Controller 不属于键鼠支持范围，不列入兼容性声明。
- `identity/evidence.ts`：RS7 为 `verified`（历史语义为回报率能力）；Z1 为 `intake`，Horizon 为 `missing`；`writeAllowed` 仅对已通过能力验证的型号为 true。**2026-12-20 起改键/磁轴的实际写入门禁是能力级**：`KeyboardControlService`/`keymap-controller`/`magnetic-controller` 的 `KEYMAP_WRITE_E4_VERIFIED`/`MAGNETIC_WRITE_E4_VERIFIED`（均 true，E4 后置位）+ 型号验证 + `capabilityIdSchema`/`CAPABILITY_VERIFICATION`（见 `docs/KEYBOARD-CONTROL.md`）；`--e4-no-force` 仅调试门禁用；IPC handler 永不传 force。
- 应用层：设备详情页对 RS7 开放真实回报率读取/写入（`keyboard:rate-read`/`keyboard:rate-write`）、主灯光只读（`keyboard:lighting-read`）、**改键**（`keyboard:keymap-*`、`keyboard:keymap-set-*`）与**磁轴**（`keyboard:magnetic-read`/`keyboard:magnetic-write`）；设备详情选择回报率档位会写入当前配置档案并自动写入设备（`profile:set-value`，回读确认）；改键/磁轴每次写入都经事务（快照→写→回读→比较→失败恢复），不一致/失败尝试恢复原值；未验证设备/能力保持只读，无绕过路径。`getKeyboardFeatureSupport` 非 RS7/未识别返回全 false。
- 配置档案：仅已验证能力可进入档案（当前 RS7 回报率）；每设备独立；同步状态（已应用/等待同步/同步中/同步失败/仅本机）；自动/定期备份（默认保留 7 份）、恢复、导入导出。前台应用自动切换已实现（P1/C2 波次二）：按关联应用/桌面默认/退出策略自动切换活动配置，仅写入已验证能力（当前 RS7 回报率），自动切换不生成更改备份；手动应用在当前前台不变期间保持、切窗后恢复自动；自身窗口不触发切换；详见 `docs/PLATFORM-AUTOMATION.md`。单配置恢复未实现（备份为整库快照恢复）。
- 本表不构成任何真实写入声明；Mock 数据与协议固定向量不计入已验证能力。

## 键盘改键与磁轴（2026-12-20）

- **能力与注册**：新增 `KEYBOARD_CAPABILITY_SPECS`/`CAPABILITY_VERIFICATION`（`profile/capabilities.ts`）：`keyboard.keymap`、`keyboard.actuation`、`keyboard.rapid_trigger`、`keyboard.deadband` 为 **verified（2026-12-20 E4）**；`keyboard.dks`/`socd`/`mt`/`tgl`/`rs`/`oks`/`aks` 为 **unverified**。`VERIFIED_CAPABILITIES`（标量档案表）保持仅 `keyboard.polling_rate`——keymap 为矩阵能力、磁轴为 feature 能力，不进入标量 options 模型；自动切换/配置档案暂不写 keymap/磁轴。
- **改键（已验证）**：4 层 × 6 行 × 16 列（层 192B、共 768B；5 个空位与 `borrowLayout` 一致，有效键 91）；层 0 默认=内置矩阵（`GET_DEFAULT_BUFFER 0x1E` RS7 不支持，默认来自 E3 层 0 观测，非设备读回）；层 1–3 的恢复用本地基线快照（`keymap-baseline.json`，首读采集；`reset-key`/`reset-all` 不跨层、无基线拒绝、绝不把层 0 默认写入层 1–3）；多套按键配置 `keymaps.json`（上限 20、名 1–24、重名拒绝）；`apply` 仅写差异键并回读；`activeSetId` 仅成功后更新；启动/重连自动恢复（`reapplyKeymapsForDevices`，仅 `keymapWrite=true` 与 active set；启动路径真机验证；物理拔插未验）；写入 `05 layer row col keyClass keyId`，ACK 回显，无需 save，HID 重开保持，**断电持久化未验**。
- **磁轴（已验证）**：单位 0.01 mm（raw=mm×100）；travel 0.10–3.40 mm（步进 0.02）、RT 0.02–3.40 mm（步进 0.02）、deadband 0.02–0.50 mm（观测 0.16，范围按 HUB/保守值，E4 0.20 可写）；范围来自 HUB 静态 `TRAVEL_INFO_MAP["ATK RS7"]`（设备 `0x24` 不支持，非设备读回）；写入用单键帧 `03 96 03`（travel）/`03 96 07`（RT）/`03 96 0b`（deadband）；全键统一触发点/RT 用逐键写并跳过 SOCD 管理键；事务+回读+失败恢复；**磁轴“恢复基线”=首读快照**（当前设备含既有 SOCD/LCtrl 非默认值：A/D travel 0.30、Q/E/LShift/Z RT 关、LCtrl 0.80/RT 0.80）；`magnetic-baseline.json` 持久化。
- **SOCD/高级动作（只读）**：20 槽（`02 96 20 00 00 01 <index>`，GET 可达）；当前 slot0=SOCD_BALANCE（D+A，point 0.30mm，rt 开）、slot1=SOCD（LShift+Z，1.50，rt 关）、slot2=SOCD（Q+E，1.50，rt 关）；E4 已证槽 `point`↔键 travel、槽 `rt`↔键 RT on；SOCD 管理键（A/D/Q/E/LShift/Z）单键编辑拒绝、全键应用跳过；UI 只读展示 3 槽（模式名映射为“平衡/最后优先/优先键”等短标签，行为未人工实测）；**SOCD/RS/OKS/AKS/MT/TGL/DKS 写入未开放**；MT/TGL/DKS 空槽、键位绑定规则已研究（`keyboard-advanced-actions.md`）。
- **限制/未验证**：磁轴批量写（`03 96 0d/0e`）与 keymap 批量 `0x13`/reset `0x06` 未验证；断电/重启持久化未验证；SOCD 键直接写优先级未确认（当前拒绝/跳过）；RS/OKS/AKS 中文名与行为未确认；LCtrl 0.80mm 来源未确认；物理 2u 布局/keyClass 82/120/126 keyId 名称未确认；模拟输入/校准未实现；自动切换/配置档案不含 keymap/磁轴。详见 `docs/KEYBOARD-CONTROL.md`、`docs/s6-evidence/keyboard-remap-magnetic-protocol.md`、`docs/s6-evidence/keyboard-advanced-actions.md`。

## 平台波次二（2026-12-20）

- 自动切换真机（RS7 1000↔2000）：Notepad 关联→「竞技」2000 写入并回读 applied；切到 KM Hub 自身→不切换不写入；切到未关联应用/任务栏→按退出策略回「默认配置」1000 applied；自动切换期间备份份数不变；手动应用保持（manual-override）且切窗释放。
- 自动切换当前仅对已验证能力生效（RS7 回报率）；未验证设备（鼠标 Z1 离线等）不进入档案、不参与自动切换；系统托盘/自启动/关闭到托盘为平台功能，不改变兼容性声明。
- 详见 `docs/PLATFORM-AUTOMATION.md`。

