# S6-E（初步）· 鼠标设置写报文动态证据（v6）

- 捕获时间：2026-12-16 20:18:56 – 20:21:28（本地）
- 捕获工具：USBPcapCMD 1.5.4.0（`E:\Apps\USBPcap`），输出目录无空格
- 目标：`hub2`（`\\.\USBPcap2`，`-A` 全设备）
- 文件：`tools/atk-probe/capture/v6-hub2.pcapng`（5,939,284 字节）
- 证据等级：**E2（动态证据）**：捕获到真实 HID 控制写入，但尚未完成读取对照（E3）

## 1. 设备身份（本次捕获内）

| 设备地址 | 身份 | 依据 |
| --- | --- | --- |
| 2.16.0 | ATK RS7 RGB（PID 0x1044） | 设备描述符 `0x373B/0x1044` |
| 2.6.0 | **ATK Mouse 8K Dongle** | UTF-16LE 产品字符串 "ATK Mouse 8K Dongle"（tshark `strings -e l`） |

## 2. 捕获到的设置写报文

全部为 HID `SET_REPORT`（`bmRequestType=0x21`, `bRequest=0x09`），目标均为 **2.6.0（鼠标接收器）**：

| 时间（相对） | wValue | wLength | 数据（hex） | 备注 |
| --- | --- | --- | --- | --- |
| 13.48 s | 0x0208 | 17 | `08 10 00 00 00 00 00 00 00 00 00 00 00 00 00 00 3D` | Report ID 0x08，值 0x10，尾字节 0x3D |
| 16.49 s | 0x0208 | 17 | `08 10 ... 3D` | 同值重复 |
| 19.49 s | 0x0208 | 17 | `08 10 ... 3D` | 同值重复 |
| 22.49 s | 0x0208 | 17 | `08 10 ... 3D` | 同值重复 |
| 25.18 s | 0x0208 | 17 | `08 10 ... 3D` | — |
| 25.50 s | 0x0208 | 17 | `08 12 00 ... 00 3B` | 值 0x10 → **0x12**，尾字节 0x3D → 0x3B |
| 28.18 / 28.51 s | 0x0208 | 17 | 0x10 → 0x12 | 循环切换 |
| 31.19 / 31.58 s | 0x0208 | 17 | 0x10 → 0x12 | 循环切换 |
| 34.20 / 34.58 s | 0x0208 | 17 | 0x10 → 0x12 | 循环切换 |
| 37.58 s | 0x0208 | 17 | `08 03 00 ... 00 4A` | 值 **0x03**，尾字节 0x4A |
| 40.22–46.22 s | 0x0208 | 17 | `08 12 ... 3B` | 保持 0x12 |
| 13.23 s | 0x0200 | 1 | `01` | Feature Report ID 0，单字节 |
| 114.08 / 115.30 / 124.79 / 125.26 s | 0x0200 | 1 | `03` / `01` 交替 | Report ID 0 切换 |

**可确认**：
1. 浏览器/网页 Hub 不可能产生这些报文；这是本机 USB HID 写入。
2. 目标设备是 **ATK Mouse 8K Dongle**（不是键盘）。
3. 报文为 HID Feature Report（wValue 高字节 0x02 = Feature，低字节 = Report ID）。
4. Report ID **0x08**，长度 **17 字节**，首字节即 Report ID；尾部 1 字节随参数变化（疑似校验/摘要，未证实算法）。
5. 参数值至少出现 **0x10 / 0x12 / 0x03** 三种；用户当时在 ATK HUB 切换回报率/DPI，具体哪个参数对应哪个值**尚未确认**。

**尚未确认**：
- 尾字节 0x3D/0x3B/0x4A 是校验、序号还是参数编码的一部分；
- 0x10/0x12/0x03 与回报率数值（如 1000/8000Hz）的映射；
- Report ID 0/长度 1 的 `01/03` 含义（可能是 profile/灯光/连接模式）；
- 写入后设备的**读取值**（E3 需要）。

## 3. 同批捕获中的键盘（设备 2.16.0）

- 仅捕获到 `SET_IDLE`（bRequest 0x0a）与描述符类请求，**未捕获到任何键盘设置写入**。
- 结论：本次窗口内用户对键盘灯光的操作没有产生本机 USB 写入报文（或操作未在窗口内发生）。需独立实验（S6-D）确认键盘灯光通道。

## 4. 复现命令

```
USBPcapCMD.exe -d "\\.\USBPcap2" -o "%LOCALAPPDATA%\Temp\kmhub-usb\v6-hub2.pcapng" -A
tshark -r v6-hub2.pcapng -Y "usb.bmRequestType==0x21 && usb.setup.bRequest==9" -T fields -e frame.time_relative -e usb.device_address -e usb.setup.wValue -e usb.setup.wLength -e usb.data_fragment
```

## 5. 结论

- **已突破**：抓包链路恢复，且拿到了鼠标接收器的真实 HID Feature Report 写入样本（E2）。
- 下一步：用相同方法捕获**读取**（GET_REPORT，wValue 0x02xx）以完成 E3 对照；并单独做键盘灯光实验。
