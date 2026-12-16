# S6-D · 键盘灯光实验（阴性结果记录）

> **⚠ 重要更正（2026-12-16 补充分析后）**
> 本文“键盘在 USB 上没有任何 HID 写入”的结论**已作废**。后续分析发现 RS7 的灯光/配置写入走**中断 OUT 端点 `0x03` 的 32 字节 HID 输出报告**（不是控制传输 `SET_REPORT`），并已从静态代码 + 跨重枚举回读解出灯光 SET 帧 `07 41 <effect> 00 7f ff 00 00 64 ...`；v8 地址 17 就是重枚举前的 RS7 键盘。详见 `keyboard-hid-lighting-protocol.md`。
> 本文保留原始记录，仅将“无控制传输 SET_REPORT / 有线连接 / 无蓝牙”等仍然成立的事实作为历史证据；下方表格中的“0”仅指控制传输 `SET_REPORT (0x21/0x09)` 为 0，不代表没有中断 OUT 写入。

- 日期：2026-12-16 20:33–20:41（本地）
- 样机：ATK RS7 RGB（USB 有线，VID 0x373B / PID 0x1044）
- 工具：USBPcapCMD 1.5.4.0 + tshark 4.6.10；捕获文件 v8/v9（含 v4/v6/v7 对照组）
- 证据等级：**E2 级实验已完成，但未捕获到键盘设置写入 → 阴性结果**

## 1. 连接方式核实（PnP）

`Get-PnpDevice` 中与 0x373B 相关的条目均为 USB/HID：

- `USB\VID_373B&PID_1044\ATK_RS_HE`（USB Composite Device）
- `HID\VID_373B&PID_1044&MI_00`、`MI_02&COL04`（HID Keyboard Device）
- `USB\VID_373B&PID_101B&MI_02`（鼠标接收器）
- **没有任何 BTHENUM* 的 ATK 条目** → 键盘不是蓝牙连接

## 2. 实测结果

| 抓包 | 时长 | 控制传输 `SET_REPORT`（0x21/0x09） | 说明（更正后） |
| --- | --- | --- | --- |
| v4 | 180s | 0 | 未统计中断 OUT 报告 |
| v6 | 150s | 0 | 未统计中断 OUT 报告 |
| v8 | 90s | 0 | **实际有大量中断 OUT 报告**：地址 17–21 共 36 条灯光 SET/GET 输出报告（含地址 17 的 6 条 `07 41 ...`）及 4 条回报率 SET |
| v9 | 120s | 0 | **实际有 5 条回报率 SET**（1k→2k→4k→8k→1k）与各地址灯光 GET |

键盘设备在控制管道上没有 class `SET_REPORT`（0x21/0x09），也没有厂商自定义控制请求（0x40/0xC0 为 0 条）；但中断 OUT 端点 `0x03` 上有 32 字节 HID 输出报告（此前被漏查，见 `keyboard-hid-lighting-protocol.md`）。

同窗口内**鼠标接收器（设备 6，ATK Mouse 8K Dongle）**持续收到 HID `SET_REPORT`（Feature Report 0x08，17 字节），值为 0x10/0x12/0x03——属于 HUB 周期同步/接收器配置，**不能作为鼠标用户操作的证据**（鼠标处于休眠，HUB 界面显示"休眠"）。

## 3. 结论

1. ~~键盘连接为 USB（已核实），但 ATK HUB 的灯光"立即生效"在 USB 总线上没有产生任何键盘 HID 写入~~ → **更正**：有写入，走中断 OUT 端点 `0x03` 的 32 字节 HID 输出报告（`07 41 ...` 灯光 SET），见 `keyboard-hid-lighting-protocol.md`。
2. 原列的三种猜测均不再需要：灯光命令由 HUB 渲染层经 WebHID `sendReport(0, 32B)` 直接下发到键盘。
3. 原始阴性结果中仍有效的部分：控制管道 `SET_REPORT` 为 0、PnP 证实 USB 有线、无 BTHENUM 蓝牙条目。

## 4. 后续可行动作（无需用户操作）

1. ✅ 已静态定位：`useDevice-DfJPRhcq.js` 的 `PK` / `zK` / `kU` 类，灯光与回报率协议均已还原到 E1 + E2（见 `keyboard-hid-lighting-protocol.md`）。
2. 待做：effect 编号 ↔ UI 名称映射、brightness/speed 量纲；E3/E4 需另行授权。
