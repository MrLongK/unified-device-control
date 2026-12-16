# S6 现状与交接（2026-12-16，抓包实验暂停）

## 1. 已完成

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 抓包链路恢复 | **成功**。USBPcapCMD 1.5.4 在 `%LOCALAPPDATA%\Temp\kmhub-usb`（无空格路径）下产出可解析 classic pcap | v4：hub2 **13,662,426 B**；v6：hub2 **5,939,284 B**；v7：hub2 **14,486,846 B** |
| 历史 0 字节根因 | **高置信**：输出路径含空格（"Workspace-KM Hub"）导致 USBPcapCMD 写入失败（stderr `Thread started with invalid write handle`）；改为无空格临时目录后立即成功 | v1–v3 全 0 字节 vs v4 成功，仅路径与 `-I` 变化；尚未做单变量隔离 |
| 设备身份（捕获内） | ATK RS7 RGB = `0x373B/0x1044`（v6 设备 2.16.0 / v7 设备 2.17.0）；ATK Mouse 8K Dongle = 设备 2.6.0（UTF-16 产品字符串确认） | tshark 描述符与字符串 |
| 鼠标接收器写入报文（E2） | HID `SET_REPORT`（`bmRequestType=0x21 / bRequest=0x09`）：Feature Report ID **0x08**，长度 **17**，数据 `08 <value> 00…00 <tail>`；观察到 value `0x10 / 0x12 / 0x03`，tail `0x3D / 0x3B / 0x4A` | `docs/s6-evidence/mouse-polling-experiment.md` |
| 其它写入 | Feature Report ID 0，长度 1，数据 `01 / 03` 交替（含义未确认） | 同上 |
| 键盘设置写入 | **未捕获**：RS7 设备只有 `SET_IDLE` 与描述符请求；v6/v7 各 150/120 秒窗口内均无 class SET_REPORT | v6/v7 捕获 |
| 既有门禁 | 真实设备仍 `writeAllowed=false`；未修改任何写入门禁 | identity evidence |

## 2. 尚未完成 / 阻塞原因

1. **键盘灯光协议未取到**：用户为远程环境，未能确认 HUB 内灯光切换是否落在抓包窗口内，也未捕获到任何键盘 SET_REPORT；需要一次可控的、由单人盯屏操作（HUB 软件内切换灯光）的窗口。
2. **鼠标 DPI/回报率与 Report 8 的数值映射未确认**（`0x10/0x12/0x03` 与 1000/8000Hz、DPI 档位对应关系）——需要原厂 HUB 显示值作为对照（E3）。
3. **E3 读取验证 / E4 写入验证均未做**：远程环境无法完成物理鼠标操作对照；用户已明确暂停实验。
4. 抓包输出到 `%LOCALAPPDATA%\Temp\kmhub-usb` 时文件 ACL 属管理员，非管理员进程不可读；由脚本负责复制回工作区（已验证成功）。

## 3. 环境事实（复现所需）

- Windows 11 10.0.26300.10075
- USBPcap **1.5.4.0**（`E:\Apps\USBPcap\USBPcapCMD.exe`，服务 RUNNING），Wireshark **4.6.10**（tshark 可只读解析，无需 Npcap），PowerShell 7.7.1
- 抓包需管理员：DSH 运行时（Electron utility）为 Medium IL；通过 `Start-Process -Verb RunAs` + UAC 获得管理员窗口
- 复现命令：
  ```
  USBPcapCMD.exe -d "\\.\USBPcap2" -o "C:\Users\<user>\AppData\Local\Temp\kmhub-usb\out.pcapng" -A
  tshark -r out.pcapng -Y "usb.bmRequestType==0x21 && usb.setup.bRequest==9" -T fields -e frame.time_relative -e usb.device_address -e usb.setup.wValue -e usb.setup.wLength -e usb.data_fragment
  ```

## 4. 恢复实验所需的最小条件

1. 用户在电脑前（非远程）——能真实操作鼠标（用于 DPI/回报率 E3 对照），并能确认 HUB 软件操作。
2. 一次 120–150 秒双 hub 抓包窗口（脚本 `tools/b-capture/capture-v7.ps1`，无倒计时版）。
3. 操作顺序记录：先灯光 N 次，后 DPI 两个值；回报率两个值。
4. 之后才允许推进 E4（写入 + 回读 + 重连验证），并维持 `writeAllowed=false` 直到每项参数单独通过。

## 5. 结论

- S6 的**取证链路已打通**，且取得鼠标接收器的**真实 HID 写入样本（E2）**；
- 键盘协议与参数语义、E3/E4 验证因远程环境暂停；
- 未对真实设备做任何本产品发起的写入（写报文均来自厂商 HUB 软件自身）。
