# S6-E（初步，已更正）· 鼠标接收器 HID 报文与 COMPX 协议（v6 抓包 + 静态还原）

- 捕获时间：2026-12-16 20:18:56 – 20:21:28（本地）
- 捕获工具：USBPcapCMD 1.5.4.0（`E:\Apps\USBPcap`），输出目录无空格
- 目标：`hub2`（`\\.\USBPcap2`，`-A` 全设备）
- 文件：`tools/atk-probe/capture/v6-hub2.pcapng`（5,939,284 字节）
- 证据等级：**E1 静态协议定义 + E2 抓包查询帧/响应**

> **⚠ 重要更正（2026-12-16 静态还原后）**
> 1. 抓包里的 `08 10 / 08 12 / 08 03 ...` 不是 DPI/回报率参数，而是 **COMPX 协议只读查询命令**：
>    - `0x10` = `GetMouseCIDMID`（查询鼠标 CID/MID）
>    - `0x12` = `GetMouseVersion`（查询鼠标版本）
>    - `0x03` = `GetWirelessMouseOnline`（查询无线鼠标在线状态）
>    这些是 ATK HUB 每约 3 秒的周期状态轮询，**不是用户操作触发的配置写入**。
> 2. 首字节 `0x08` 是 **Report ID 8**（Output 报告，`wValue=0x0208` 高字节 0x02 = Output，不是 Feature）；
>    最后 1 字节不是未知摘要，而是校验：`checksum = 85 - sum([8, frame[0..14]]) & 0xff`（静态 `Ge.toUint8Array`）。
> 3. 真正配置读写走 `SetEEPROM(7)` / `GetEEPROM(8)` 命令 + EEPROM 地址；报告率位于地址 0 的 `tt` 配置块，编码表 `Re.ReportRate`：
>    `1=1000Hz, 2=500Hz, 4=250Hz, 8=125Hz, 16=2000Hz, 32=4000Hz, 64=8000Hz`。
> 4. 早先“用户当时在 ATK HUB 切换回报率/DPI，所以参数对应 0x10/0x12/0x03”的推断作废；本次抓包没有用户配置写入样本。

## 1. 设备身份（本次捕获内）

| 设备地址 | 身份 | 依据 |
| --- | --- | --- |
| 2.16.0 | ATK RS7 RGB（PID 0x1044） | 设备描述符 `0x373B/0x1044` |
| 2.6.0 | **ATK Mouse 8K Dongle** | UTF-16LE 产品字符串 "ATK Mouse 8K Dongle" |

## 2. 抓包中实际出现的帧（均为查询）

全部为控制管道 class `SET_REPORT`（`bmRequestType=0x21`, `bRequest=0x09`, `wIndex=1`），目标是 **2.6.0（鼠标接收器）**。USB HID 中 `wValue=0x02xx` 表示 Output Report（高字节=类型 2，低字节=Report ID）。

| 时间（相对） | wValue | wLength | 数据（hex） | 更正后含义 |
| --- | --- | --- | --- | --- |
| 13.48 s | 0x0208 | 17 | `08 10 00...00 3D` | `GetMouseCIDMID` 查询（0x10），校验 0x3D |
| 16.49/19.49/22.49/25.18 s | 0x0208 | 17 | `08 10 ... 3D` | 同查询周期重复 |
| 25.50 s 起 | 0x0208 | 17 | `08 12 00...00 3B` | `GetMouseVersion` 查询（0x12），校验 0x3B |
| 37.58 s | 0x0208 | 17 | `08 03 00...00 4A` | `GetWirelessMouseOnline` 查询（0x03），校验 0x4A；**随即在 2.6.0 端点 0x82 收到响应** `08 03 00 00 00 01 00 3c 92 22 00 00 00 00 00 00 59`（commandStatus=0，mouseStatus=0 离线/休眠，rfId=3c 92 22） |
| 13.23 / 114.08–125.26 s | 0x0200 | 1 | `01` / `03` 交替 | Report ID 0 单字节（静态 `compId`? 尚未静态定位，含义未确认） |

**校验验证**：
- `08 10`：`85 - (8 + 0x10) = 0x3D` ✓
- `08 12`：`85 - (8 + 0x12) = 0x3B` ✓
- `08 03`：`85 - (8 + 0x03) = 0x4A` ✓
- 响应 `08 03 ... 59`：`85 - (8 + 0x03 + 0x01 + 0x3c + 0x92 + 0x22) mod 256 = 0x59` ✓

## 3. 静态协议还原（ATK HUB 3.2.35）

来源：`E:\Apps\ATK HUB\resources\main\app.asar!static/filter-ede1uxOO.js`，COMPX 控制器 `rs`（`es.transferForResult(..., reportId=8)`）。

| 项 | 定义 |
| --- | --- |
| 基础包 | `Ge.SIZE=16`（不含 Report ID）；传输前缀 Report ID `8` → wire 17 字节 |
| 包布局 | `frame[0]=commandId`，`frame[1]=commandStatus`（0 Success/1 Fail/2 EEPROMError/255 NotSupport），`frame[2..3]=eepromAddress(LE)`，`frame[4]=dataValidLen`，`frame[5..14]=payload 10 字节`，`frame[15]=checksum` |
| 校验 | `checksum = 85 - (sum([8, frame[0..14]]) & 0xff) & 0xff`（`Ge.toUint8Array`） |
| 命令枚举 `Pe` | 3=GetWirelessMouseOnline, 4=GetBatteryLevel, 7=SetEEPROM, 8=GetEEPROM, 14/15=Get/SetCurrentConfig, 16=GetMouseCIDMID, 18=GetMouseVersion, 29=GetDongleVersion 等 |
| 配置块 `tt` | `eepromAddress=0`，`dataValidLen=10`，payload：`[reportRate, 85-reportRate, maxDpi(=dpiTotal), 85-maxDpi, currentDpi(=dpiLevel), 85-currentDpi, bhop, 85-bhop, buttonOperationMode, 85-buttonOperationMode]` |
| 报告率编码 `Re.ReportRate` | `1000→1, 500→2, 250→4, 125→8, 2000→16, 4000→32, 8000→64` |

> 说明：单个字段的 CRC 为 `85 - value & 0xff`（无额外 report id）；整帧 checksum 额外把 Report ID 8 计入。两者在静态代码中分别出现。

## 4. 实机只读探测（2026-12-16）

通过 `node-hid` 打开 **usagePage 0xFF02 / usage 2**（MI_01 Col05，Input=17/Output=17；注意不是静态 filter 里 0xFF04 的 receiver 识别集合，该集合只有 Feature=8）：
- `GetWirelessMouseOnline` → `08 03 00 00 00 01 00 3c 92 22 ... 59`，解析 `online=false`，rfId=`3c 92 22`；
- `GetDongleVersion(29)` → `08 1d 01 ... 2f`，commandStatus=1（Fail）；
- `GetMouseCIDMID(16)` / `GetBatteryLevel(4)` / `GetEEPROM(0,10)` → 超时无响应（无线鼠标当前休眠/离线，RF 查询无回包）。

未发送任何 Set* 写入命令；`writeAllowed=false` 未改。

## 5. 同批捕获中的键盘（设备 2.16.0）

- 控制管道未见键盘设置写入；后续 v8 分析已确认键盘写入走中断 OUT 端点 `0x03` 的 32 字节报告（`07 41 ...` 灯光 / `03 96 22` 回报率），见 `keyboard-hid-lighting-protocol.md`。

## 6. 复现命令

```
USBPcapCMD.exe -d "\\.\USBPcap2" -o "%LOCALAPPDATA%\Temp\kmhub-usb\v6-hub2.pcapng" -A
tshark -r v6-hub2.pcapng -Y "usb.bmRequestType==0x21 && usb.setup.bRequest==9" -T fields -e frame.time_relative -e usb.device_address -e usb.setup.wValue -e usb.setup.wLength -e usb.data_fragment
```

## 7. 结论

- 抓包链路有效；v6 样本主要证明 COMPX 查询帧与校验/响应格式（与 E1 静态定义逐字节吻合）。
- 鼠标的**真实配置读写样本尚未捕获**；E3 读取对照/E4 写入回读需要鼠标唤醒后由本产品协议层执行（实现与固定测试向量见 `tests/compx-mouse-protocol.test.ts`）。
