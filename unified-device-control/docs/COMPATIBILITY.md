# 兼容性矩阵（COMPATIBILITY）

> 依据 v2 实施方案 §10.1 维护。只记录已验证事实与证据等级；未验证一律标“未确认”。更新日期：2026-12-19。

## 状态升级规则

discovered → identified → connected → readable → writable → readback_verified → onboard_saved。每一能力独立判定；某能力通过不代表同型号其他能力或同品牌其他型号可写。

## 当前真实型号

| 型号 | 身份状态 | 连接方式 | 发现的已验证能力 | 读取（本产品） | 写入/回读/重连（本产品） | 证据 | 未确认项 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ATK RS7 RGB（VID 0x373B / PID 0x1044） | identified（confidence=medium；用户确认为键盘样机） | USB 有线（PnP 无蓝牙条目） | 无（capabilities=[]；协议证据 E1+E2） | 未开始（E3 待做） | 未做（E4 待做；`writeAllowed=false`） | E1 静态 + E2 抓包：32B 中断 OUT 报告灯光/回报率（docs/s6-evidence/keyboard-hid-lighting-protocol.md） | effect 名称映射、speed/brightness 量纲、boxLight 灯区、设置后重枚举机制、固件版本 |
| ATK 烈空 Z1（经 ATK Mouse 8K Dongle；VID 0x373B / PID 0x101B） | identified（confidence=low；用户确认为鼠标样机） | 2.4G 无线 | 无（`mouse.polling_rate` `verified=false`） | 查询通道可通（GetWirelessMouseOnline 有响应）；配置块读取未成功（鼠标 online=false 超时） | 未做（`writeAllowed=false`） | E1 静态 + E2 抓包：COMPX Report 8 查询/响应与协议定义（docs/s6-evidence/mouse-polling-experiment.md） | DPI/回报率数值映射对照、EEPROM 写入样本、固件版本 |
| ATK Horizon（VID 0x373B / PID 0x120C） | identified（confidence=low） | 未确认 | 无 | 未开始 | 未做（`writeAllowed=false`） | 仅本地只读枚举（S0） | 设备类别与能力未验证 |

## 说明

- 枚举到的 Redmi 电脑音箱、HID VHF Driver、AURA LED Controller 不属于键鼠支持范围，不列入兼容性声明。
- `identity/evidence.ts`：RS7 与 Z1 为 `intake`，Horizon 为 `missing`；`writeAllowed=false` 未变。
- 本表不构成任何真实写入声明；Mock 数据与协议固定向量不计入已验证能力。
