# S6-D · 键盘灯光实验（阴性结果记录）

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

| 抓包 | 时长 | 键盘（0x1044）收到的 HID 设置写入 | 说明 |
| --- | --- | --- | --- |
| v4 | 180s | 0 | 仅枚举/轮询 |
| v6 | 150s | 0 | 用户在该窗口操作灯光/回报率，仍 0 |
| v8 | 90s | 0 | 用户仅操作键盘灯光，仍 0 |
| v9 | 120s | 0 | 用户按 1k/2k/4k/8k/1k 操作，键盘仍 0 |

键盘设备在窗口内只出现：`GET_DESCRIPTOR`、`SET_CONFIGURATION`、`SET_IDLE`、中断 IN 轮询。**没有任何 class `SET_REPORT`（0x21/0x09）**，也没有厂商自定义控制请求（0x40/0xC0 为 0 条）。

同窗口内**鼠标接收器（设备 6，ATK Mouse 8K Dongle）**持续收到 HID `SET_REPORT`（Feature Report 0x08，17 字节），值为 0x10/0x12/0x03——属于 HUB 周期同步/接收器配置，**不能作为鼠标用户操作的证据**（鼠标处于休眠，HUB 界面显示"休眠"）。

## 3. 结论

1. 键盘连接为 USB（已核实），但 **ATK HUB 的灯光"立即生效"在 USB 总线上没有产生任何键盘 HID 写入**。
2. 可能原因（均未确认）：
   - HUB 的灯光切换只是本地/云端预览，设备端效果来自先前写入的板载配置；
   - HUB 通过 `atk-hub-service.exe` 或其它非 HID 通道下发，而该通道未被 USBPcap 捕获（理论上 USB 上应可见，故存疑）；
   - 用户实际操作的控件未触发"应用"发送（已告知用户为即时生效，故存疑）。
3. **因此无法从现有抓包建立键盘灯光协议**；继续抓屏（重复同一窗口）预计仍是阴性，不再重复。

## 4. 后续可行动作（无需用户操作）

1. 静态分析 HUB 主 bundle，定位键盘灯光命令构造与发送通道（`sendFeatureReport` / Worker API / `atk-hub-service` IPC）。
2. 检查 `atk-hub-service.exe` 的 IPC/日志（`%APPDATA%\ATK-HUB`、服务日志）是否记录灯光命令。
3. 若确认走 USB HID，再设计一次性定向抓包；否则键盘协议需走厂商服务/官方文档。
