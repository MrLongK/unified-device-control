# 兼容性矩阵（COMPATIBILITY）

> 依据 v2 实施方案 §10.1 维护。只记录已验证事实与证据等级；未验证一律标“未确认”。更新日期：2026-12-20（S6-R1 + 平台波次二）。

## 状态升级规则

discovered → identified → connected → readable → writable → readback_verified → onboard_saved。**每一能力独立判定**；某能力通过不代表同型号其他能力或同品牌其他型号可写。

## 当前真实型号

| 型号 | 身份状态 | 连接方式 | 已验证能力 | 读取（本产品） | 写入/回读/重连（本产品） | 证据 | 未确认项 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ATK RS7 RGB（VID 0x373B / PID 0x1044） | identified（confidence=medium；用户确认为键盘样机） | USB 有线（PnP 无蓝牙条目） | **keyboard.polling_rate（回报率）：readback_verified（写入→回读→关闭重开接口重读→恢复原值）** | E3 通过：GET 回报率 1000 Hz；GET 主灯光只读（effect=4, speed=127, RGB=255,0,0, brightness=100；设备详情页“灯光”只读卡片） | E4 通过（四档）：1000→2000→4000→8000 逐档写入、回读、关闭重开接口重读、恢复 1000 并回读（1000→2000 见 §7.2；4000/8000 见 §7.2.1）；`writeAllowed=true`（仅该能力） | E1 静态 + E2 抓包 + E3/E4 本产品实测（docs/s6-evidence/keyboard-hid-lighting-protocol.md §7）；配置档案自动写入实测（docs/C1-PROFILES.md） | 灯光写未做；effect 名称映射、speed/brightness 量纲、boxLight 灯区；断电重连保留（onboard_saved）；固件版本；前台应用自动切换已实现（见平台波次二） |
| ATK 烈空 Z1（经 ATK Mouse 8K Dongle；VID 0x373B / PID 0x101B） | identified（confidence=low；用户确认为鼠标样机） | 2.4G 无线 | 无（`mouse.polling_rate` `verified=false`） | 2026-12-19 只读探测：查询通道可通（GetWirelessMouseOnline 有响应，online=false）；配置块/版本/CID 超时 | 未做（`writeAllowed=false`） | E1 静态 + E2 抓包：COMPX Report 8 查询/响应与协议定义（docs/s6-evidence/mouse-polling-experiment.md） | 鼠标唤醒/在线后 E3/E4；DPI/回报率数值映射对照；EEPROM 写入样本；固件版本 |
| ATK Horizon（VID 0x373B / PID 0x120C） | identified（confidence=low） | 未确认 | 无 | 未开始 | 未做（`writeAllowed=false`） | 仅本地只读枚举（S0） | 设备类别与能力未验证 |

## 说明

- 枚举到的 Redmi 电脑音箱、HID VHF Driver、AURA LED Controller 不属于键鼠支持范围，不列入兼容性声明。
- `identity/evidence.ts`：RS7 为 `verified`（仅回报率能力）；Z1 为 `intake`，Horizon 为 `missing`；`writeAllowed` 仅对已通过能力验证的型号为 true。
- 应用层：设备详情页对 RS7 开放真实回报率读取/写入（经 `keyboard:rate-read` / `keyboard:rate-write`）与主灯光只读（`keyboard:lighting-read`）；设备详情选择回报率档位会写入当前配置档案并自动写入设备（`profile:set-value`，回读确认）；写入后自动回读，不一致/失败尝试恢复原值；未验证设备/能力保持只读，无绕过路径。
- 配置档案：仅已验证能力可进入档案（当前 RS7 回报率）；每设备独立；同步状态（已应用/等待同步/同步中/同步失败/仅本机）；自动/定期备份（默认保留 7 份）、恢复、导入导出。前台应用自动切换已实现（P1/C2 波次二）：按关联应用/桌面默认/退出策略自动切换活动配置，仅写入已验证能力（当前 RS7 回报率），自动切换不生成更改备份；手动应用在当前前台不变期间保持、切窗后恢复自动；自身窗口不触发切换；详见 `docs/PLATFORM-AUTOMATION.md`。单配置恢复未实现（备份为整库快照恢复）。
- 本表不构成任何真实写入声明；Mock 数据与协议固定向量不计入已验证能力。

## 平台波次二（2026-12-20）

- 自动切换真机（RS7 1000↔2000）：Notepad 关联→「竞技」2000 写入并回读 applied；切到 KM Hub 自身→不切换不写入；切到未关联应用/任务栏→按退出策略回「默认配置」1000 applied；自动切换期间备份份数不变；手动应用保持（manual-override）且切窗释放。
- 自动切换当前仅对已验证能力生效（RS7 回报率）；未验证设备（鼠标 Z1 离线等）不进入档案、不参与自动切换；系统托盘/自启动/关闭到托盘为平台功能，不改变兼容性声明。
- 详见 `docs/PLATFORM-AUTOMATION.md`。

