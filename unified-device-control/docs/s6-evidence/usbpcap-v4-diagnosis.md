# S6-B · USBPcap v4 抓包诊断报告

- 采集日期：2026-12-16（本地时间 20:03:01 – 20:06:03）
- 主机：Windows 11 10.0.26300.10075（AMD64）
- USBPcap：**1.5.4.0**（安装于 `E:\Apps\USBPcap`，服务 `USBPcap` 状态 RUNNING）
- Wireshark：**4.6.10**（`C:\Program Files\Wireshark`，Npcap 未安装）
- DSH 运行时会话：**非管理员**（Medium Mandatory Level）；抓包脚本通过 UAC 以管理员运行（日志 `ADMIN=True`）

## 1. 命令与参数（capture-v4.ps1）

```
USBPcapCMD.exe -d "\\.\USBPcap1" -o "C:\Users\32302\AppData\Local\Temp\kmhub-usb\hub-1.pcapng" -A
USBPcapCMD.exe -d "\\.\USBPcap2" -o "C:\Users\32302\AppData\Local\Temp\kmhub-usb\hub-2.pcapng" -A
```

- 后台进程由脚本启动，持续 180 秒后 `Kill()`。
- 关键差异：输出目录为 **无空格路径**（`%LOCALAPPDATA%\Temp\kmhub-usb`），抓包完成后复制回工作区 `tools/atk-probe/capture/`。

## 2. 原始结果

| 项目 | 结果 |
| --- | --- |
| 脚本退出 | `CAPTURE_DONE_V4`（无异常） |
| stderr | 两个进程的 `.err` 均为 **0 字节** |
| hub-1 输出 | `hub-1.pcapng` = **2,039 字节** |
| hub-2 输出 | `hub-2.pcapng` = **13,662,426 字节** |
| 文件格式 | classic pcap（magic `0xa1b2c3d4`，linktype **249 / DLT_USBPCAP**） |
| 记录数（hub-2） | **12,960** 条 pcap 记录 |
| 解析工具 | `C:\Program Files\Wireshark\tshark.exe 4.6.10`（只读解析，不需要 Npcap） |

hub-2 传输类型分布（tshark 统计）：ISOCH `0x00` 11,992；INTERRUPT `0x01` 690；CONTROL `0x02` 264；其余 14。

hub-2 设备地址/端点（摘要）：

| 设备地址 | 主要端点 | 说明 |
| --- | --- | --- |
| 4 | 0x05 | 等时传输大流量（本机 Redmi 音箱，非 ATK） |
| **9** | 0x82/0x80/0x03/0x81/0x84 | **ATK RS7 RGB（VID 0x373B / PID 0x1044）**，描述符已确认 |
| 6 / 8 / 5 | HID IN 端点 | 其它 HID 设备 |

- hub-1 内容：仅 `1.2.0` 设备的字符串描述符请求/响应（36–72 字节），共 2,039 字节，无 HID 配置报文。
- **v4 期间未出现任何 HID `SET_REPORT`（bmRequestType 0x21 / bRequest 0x09）**；控制传输只有 GET_DESCRIPTOR（0x80/6）。
- 结论：v4 期间键盘灯光切换**未被捕获**（用户操作发生在抓包窗口之外，或该动作未走 USB 控制传输）。

## 3. 与历史 0 字节失败的对比

| 版本 | 输出路径 | 附加参数 | 结果 |
| --- | --- | --- | --- |
| v1/v2（19:42、19:55） | 工作区路径（**含空格** "Workspace-KM Hub"） | 无 / 多 hub | 0 字节；stderr `Thread started with invalid write handle` |
| v3（19:59） | 工作区路径（含空格），`-I` | 双 hub | 0 字节；stderr 空 |
| **v4（20:03）** | **无空格临时目录** | 双 hub，无 `-I` | **成功：2 KB + 13.6 MB** |

**已排除**：USBPcap 1.5.4 与 Windows 11 26100 的驱动不兼容、UAC 权限不足、服务未启动。
**当前判断（高置信）**：输出文件路径含空格导致参数被拆分/文件写入失败，是 0 字节的主因；v4 只改变路径与 `-I` 两个变量，尚未做单独隔离实验，故仍标注为"高置信、未完全隔离"。

## 4. 尚未确认

1. 空格路径导致失败的确切机制（`-o` 参数拆分 vs USBPcapCMD 内部写入失败）；
2. hub-1 上的 `1.2.0` 设备身份（未捕获设备描述符，VID/PID 未知）；
3. ATK 烈空 Z1（VID 0x373B / PID 0x101B）在本次抓包中的位置（未见其描述符）；
4. 键盘灯光切换是否通过 HID Feature/Output Report、或通过厂商服务/云端下发；
5. 需要一次"窗口内人为操作"的可重复实验（S6-D）。

## 5. 证据文件（本地，未公开）

| 文件 | 大小 | SHA256（计算后补充） |
| --- | --- | --- |
| `tools/atk-probe/capture/hub-1.pcapng` | 2,039 B | 见实验记录 |
| `tools/atk-probe/capture/hub-2.pcapng` | 13,662,426 B | 见实验记录 |
| `tools/atk-probe/b-run.log` | 完整时间线 | — |