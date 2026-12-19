# S6-E · 设备 17 的 32 字节帧查清：RS7 键盘灯光走中断 OUT 报告（已解码）

- 日期：2026-12-16（补充分析）
- 样机：ATK RS7 RGB（VID 0x373B / PID 0x1044）
- 数据：只读解析已有抓包 `tools/atk-probe/capture/v7-hub2.pcapng`、`v8-hub2.pcapng`、`v9-hub2.pcapng`，以及本机 ATK HUB 3.2.35 已解包静态代码
- 证据等级：**E1 静态协议定义 + E2 动态抓包（含状态回读交叉验证）**；未做 E3/E4 主动验证，未向设备发送任何字节

## 1. 结论摘要

1. **v8 中地址 17 就是 ATK RS7 RGB 键盘**（重新枚举前的实例）。它是 HUB 触发的重枚举：地址 17 消失 → 地址 18 枚举出 `0x373B/0x1044 "ATK RS7 RGB"`，随后 19/20/21 是同一键盘的连续重枚举。
2. 地址 17 的 32 字节中断 OUT 帧：
   ```
   07 41 13 00 7f ff 00 00 64 00 ... (32 bytes)
   ```
   **不是未知厂商帧，也不是鼠标帧，而是键盘主灯光的 `id_lighting_set_value` HID 输出报告**。
3. 该报告在 `ATK HUB 3.2.35` 的渲染层 bundle（`resources/main/app.asar!static/useDevice-DfJPRhcq.js`）里有完整构造类 `PK`：
   - 32 字节定长报告（`qB.SIZE = 32`，`baseOffset = 1`）
   - `07 41 13 00 7f ff 00 00 64 ...` 的字段映射：
     | 偏移 | 样例值 | 字段（静态定义） |
     | --- | --- | --- |
     | 0 | `0x07` | `GB.id_lighting_set_value`（数值 7，与 `id_custom_set_value` 同值） |
     | 1 | `0x41` | `XB.lightInfo`（65） |
     | 2 | `0x13` | `PK.effect`（灯光模式编号，`baseOffset+1`） |
     | 3 | `0x00` | 未使用/保留（`PK.create` 不写该字节） |
     | 4 | `0x7f` | `PK.speed`（`baseOffset+3`） |
     | 5–7 | `ff 00 00` | `PK.color` RGB（`baseOffset+4/+5/+6`） |
     | 8 | `0x64` | `PK.brightness`（`baseOffset+7`） |
     | 9–31 | `00` | 零填充 |
4. **动态交叉验证**：对同一灯效的 GET 回读（`08 41 ...`，由键盘经中断 IN 端点 `0x82` 返回）与上一次 SET 的 `effect` 完全一致，且跨重枚举保持：
   - 地址 17 最后一条 SET 是 `effect=0x17` → 重枚举为地址 18 后 GET 返回 `08 41 17 00 7f ff 00 00 64 ...`（effect = `0x17`）
   - 地址 19 最后一条 SET 是 `effect=0x13` → 地址 20 的 GET 返回 `effect=0x13`
   - 地址 20 最后一条 SET 是 `effect=0x04` → 地址 21 的 GET 返回 `effect=0x04`
5. 同一批抓包里还解出键盘的其它同通道命令，例如 `03 96 22 xx` 是**键盘回报率设置**（`1/2/4/8` 对应 1000/2000/4000/8000 Hz），说明 v8/v9 窗口内实际也有回报率写入，不是“纯灯光/纯鼠标”窗口。
6. **旧文档 `keyboard-lighting-negative-result.md` 中“键盘没有任何 HID 写入”的结论作废**：写入走的是中断 OUT 端点 `0x03` 的 32 字节 HID 输出报告，不是控制传输 `SET_REPORT (0x21/0x09)`，之前漏查了。

## 2. 设备 17 身份归属（动态证据链）

### 2.1 v8 时间线（`v8-hub2.pcapng`，20:33:21–20:34:49）

| 本地时间 | 帧号 | 证据 |
| --- | --- | --- |
| 20:33:21.838–23.799 | f1, f7, f13, f19, f25, f31 | 地址 17，端点 `0x03` OUT，6 条 32 字节灯光 SET：`effect = 0x13 / 0x19 / 0x1e / 0x1a / 0x1c / 0x17`，其余字段均为 `speed=0x7f, rgb=ff0000, brightness=0x64` |
| 20:33:25.390 | f37 | 地址 17，`03 96 22 02` = 设置键盘回报率 2000 Hz |
| 20:33:25.962 | f157–f160 等 | 地址 17 的端点 `0x81/0x82/0x84/0x03` 依次 `ABORT_PIPE`（设备复位/重新枚举） |
| 20:33:26.480 | f302 | 地址 18 设备描述符：`idVendor=0x373B`，`idProduct=0x1044` |
| 20:33:26.523 | f382 | 地址 18 字符串描述符：`ATK RS7 RGB` |
| 20:33:29.032 | f1021 | 地址 18 灯光 GET 回读：`08 41 17 00 7f ff 00 00 64 ...`，`effect=0x17`，与地址 17 最后一条 SET 一致 |
| 20:33:32.7 / 20:33:52.6 / 20:34:02.0 | — | 地址 19 / 20 / 21 依次枚举，描述符均为 `0x373B/0x1044`，端点集合与流量模式完全一致；每次生命周期都重复相同初始化序列（63×`02`、13×`08`、28×`12`、`0d`、`0e`） |
| 20:33:38.4 / 56.8 / 20:34:03.0 | f3789 / f8399 / f10007 | 地址 19 / 20 / 21 的 GET 回读 effect 依次为 `0x17 / 0x13 / 0x04`，分别等于上一实例最后一次 SET 的 effect |

说明：v8 中地址 17 本身是在抓包开始前枚举的，抓包内没有它的描述符（抓包首帧 20:33:21.838 已是地址 17 的 OUT 报告）。身份归属依据：

- 端点拓扑一致：地址 17 使用 `0x03` OUT + `0x81/0x82/0x84` IN，与地址 18–21（描述符已确认 `0x373B/0x1044`）相同；
- 时间连续：地址 17 在 25.962 s 被 ABORT，随后 26.480 s 地址 18 以 `0x373B/0x1044 ATK RS7 RGB` 枚举；
- 协议指纹一致：地址 17 的 `07 41 ...` 与地址 18–21 生命周期内的灯光 SET/GET 格式一致，且 effect 状态跨重枚举保持（`0x17` 回读）；
- v7 复现：`v7-hub2.pcapng` 中地址 16 有相同的初始化/`GET 0841`/`03 96 22 01` 序列（20:25:26.9–28.9），随后地址 17 枚举为 `0x373B/0x1044 "ATK RS7 RGB"`（帧 f10018，20:25:30.067）。

因此“地址 17 = RS7 RGB 重枚举前实例”为**高置信 E2 推断**（地址 17 自身描述符未在 v8 抓包中出现，这一点如实保留）。

## 3. 静态协议定义（ATK HUB 3.2.35）

来源文件：`E:\Apps\ATK HUB\resources\main\app.asar` 内 `static/useDevice-DfJPRhcq.js`（6,218,214 字节；只读解包到临时目录分析，因体积/版权未复制进仓库）。文件为压缩后的单行 JS，以下偏移为解包文本中的近似字符偏移，符号名稳定可检索。

关键定义：

```js
// qB 基类（约 offset 704501）
u(qB, "SIZE", 32);
u(qB, "baseOffset", 1);
// commandId = raw.getUint8(0)，即 32 字节输出的第 0 字节是命令号

// GB 命令枚举（约 offset 705644）
id_get_keyboard_value = 2,
id_set_keyboard_value = 3,
id_custom_set_value = 7,   id_lighting_set_value = 7,
id_custom_get_value = 8,   id_lighting_get_value = 8,
id_custom_save = 9,        id_lighting_save = 9,
// 还有 12=macro_get_buffer_size, 13=dynamic_keymap_macro_get_buffer_size(=0x0d),
// 14=dynamic_keymap_macro_get_buffer(=0x0e), 18=dynamic_keymap_get_buffer(=0x12) 等

// XB 自定义子命令枚举（约 offset 707611–708609）
customId = 150,      // 0x96
lightInfo = 65,      // 0x41
boxLight = 33,       // 0x21
reportRate = 34,     // 0x22
getCustomLamplight = 69,  // 0x45
setCustomLamplight = 66,  // 0x42
saveLamplight = 18,  // 0x12

// PK 类：主灯光 GET/SET（约 offset 7266xx）
class PK extends qB {
  get effect()    { return this.raw.getUint8(this.baseOffset + 1) } // 输出下标 2
  // speed: baseOffset + 3（下标 4）
  // color: baseOffset + 4/5/6（下标 5/6/7）
  // brightness: baseOffset + 7（下标 8）
  static get() {
    const t = new PK(this.getData(), GB.id_lighting_get_value);   // 0x08
    t.raw.setUint8(this.baseOffset, XB.lightInfo);                 // 0x41
    return t;
  }
  static create(t) {
    const a = new PK(this.getData(), GB.id_lighting_set_value);    // 0x07
    a.raw.setUint8(this.baseOffset, XB.lightInfo);                 // 0x41
    a.effect = t.effect; a.speed = t.speed;
    a.color = t.color; a.brightness = t.brightness;
    return a;
  }
}

// 控制器 kU（ATK RS7 使用它）的 setLightConfig（约 offset 756954）
async setLightConfig(e) {
  const [t, a, n] = e.color;
  return await this.transferForResult(
    PK.create({ effect: e.mode, brightness: e.brightness, speed: e.speed, color: { r: t, g: a, b: n } })
  ), this.result();
}

// 设备注册表（约 offset 772584/772901）
xU = { name: "ATK RS7", title: "ATK RS7", ... };
AU = [{ controller: kU, meta: { deviceType: KEYBOARD, solutionProvider: DUCKBREAD },
        filters: [{ vendorId: 14139, productId: 4164, usagePage: 65376, usage: 97, ... }] }];
// vendorId 14139 = 0x373B；productId 4164 = 0x1044
```

字段校验（与抓包逐字节对照）：

`07 41 13 00 7f ff 00 00 64 00 ...`
- `0x07` = `GB.id_lighting_set_value`
- `0x41` = `XB.lightInfo`
- `0x13` = `PK.effect`
- `0x7f` = `PK.speed`（127）、`ff 00 00` = RGB 红、`0x64` = `PK.brightness`（100）
- 未在 `PK.create` 中设置的字节 3、9–31 均为 0

### 3.1 观察到的 effect 值（v8）

- 地址 17：`0x13, 0x19, 0x1e, 0x1a, 0x1c, 0x17`
- 地址 19：`0x07, 0x0d, 0x17, 0x09, 0x13`
- 地址 20：`0x17, 0x04`
- 地址 21：`0x0d, 0x05, 0x02, 0x0d, 0x0b, 0x09, 0x13, 0x17, 0x19, 0x0d, 0x0b, 0x09, 0x06, 0x07, 0x08, 0x05, 0x04, 0x03, 0x0d`

所有 SET 帧的 `speed=0x7f (127)`、`rgb=(255,0,0)`、`brightness=0x64 (100)` 相同，只有 `effect` 在变；这符合“用户在 HUB 灯光页逐个切换灯效模式”的操作场景。**effect 编号 ↔ UI 灯效名称的映射尚未在代码中定位，未确认**。

### 3.2 同一通道解出的其它命令（静态 + 动态）

| 载荷前缀 | 静态含义 | 抓包佐证 |
| --- | --- | --- |
| `07 41 ...` / `08 41 ...` | 主灯光 SET / GET（`PK`） | 地址 17–21，见上 |
| `03 96 22 xx` | 键盘回报率 SET（`zK`，`reportRateMap`：`1=1000Hz, 2=2000Hz, 4=4000Hz, 8=8000Hz`） | v8：地址 17→`02`、18→`01`、19→`02`、20→`04`；v9：地址 21→`01`、22→`02`、23→`04`、24→`08`、25→`01`（与 1k/2k/4k/8k 顺序吻合） |
| `02 96 22 ...` | 键盘回报率 GET（`zK.get`） | 初始化序列中多次出现 |
| `03 96 21 ...` | `boxLight`（33）SET，字段：mode/colorful/brightness/speed/color | v8 地址 21 有 3 条：`03 96 21 04/02/03 01 a0 28 7a 00 ff`（按类字段为 mode=4/2/3, colorful=1, brightness=0xa0, speed=0x28, rgb=(0x7a,0x00,0xff)） |
| `08 45 ...` | `getCustomLamplight`?（`0x45`=69） | 初始化序列中出现 13 条左右（未逐字段解码） |
| `02/03 96 <其它>`、`08/0d/0e/12 ...` | 键盘配置/宏/动态键位缓冲区读写（部分对应 `GB` 枚举的 13/14/18 等） | 每次重枚举后固定出现：63×`02`、13×`08`、28×`12`、1×`0d`、1×`0e`；未逐字段解码 |

注意：`03 96 22 xx` 是**回报率**写入，不是灯光。v8 的提示语要求“仅切灯光、不要改回报率”，但总线事实上出现了 2k→1k→2k→4k 的回报率设置；v9 的“鼠标回报率”窗口里实际也记录到键盘回报率 1k→2k→4k→8k→1k 的写入。这说明 v8/v9 窗口并不“纯净”，解释旧结论时不要依赖窗口操作假设。

## 4. 对旧文档的更正

`keyboard-lighting-negative-result.md`（以及 `s6-status-and-handover.md` 对应行）原结论“键盘设备只有枚举/轮询，没有任何 HID 写入”**不成立**，原因与更正：

1. 旧分析只筛了控制传输 `SET_REPORT`（`usb.bmRequestType==0x21 && usb.setup.bRequest==9`）。RS7 的灯光/配置写入走**中断 OUT 端点 `0x03`** 的 32 字节 HID 输出报告（HID Data），不在控制管道上。
2. 旧分析用 `usbhid.data` 字段抓载荷，但 USBPcap 在设备重枚举完成前把同一载荷放在 `usb.capdata`（显示为 `Leftover Capture Data`），导致 v8 地址 17 的 6 条灯光 SET 全部漏掉；重枚举后的地址 18–21 虽在 `usbhid.data` 中，但旧统计按端点/方向汇总时没有把偶发的 `0x03` OUT 报告（每地址 2–20 条）纳入结论。
3. 旧分析把地址 17 当成“VID/PID 未确认的未知设备”。实际它是 RS7 重枚举前实例（见 §2），且 v7 中同类地址 16→17 的切换进一步佐证。

依然成立的阴性事实：
- 键盘的控制端点确实没有 `SET_REPORT (0x21/0x09)` 灯光写入（v8/v9 的该类请求全部属于设备 6 的鼠标接收器）；
- 键盘不是蓝牙连接（PnP 无 BTHENUM 条目）。

## 5. 仍未确认 / 边界

- `effect` 编号与 HUB UI 灯效名称的对应关系（需在 UI bundle/i18n 里继续定位，未做）。
- `brightness` 的量纲（抓包值 0x64=100；是百分比还是 0–255 比例，静态代码只透传，未验证）；`speed` 的方向/量纲同理。
- `boxLight`（0x21）等其它灯光区域与具体硬件灯区的对应（如侧灯/Logo 灯）。
- 每次灯光/回报率设置后 HUB 触发 USB 重枚举的具体机制（观察到 ABORT_PIPE + 新地址，未确认是设备复位还是 HUB 主动重开）。
- ~~尚无本产品发起的 E3 读取验证 / E4 写入验证~~ → **2026-12-19 已由本产品完成回报率 E3/E4**（见 §7）；灯光写入仍未做；仅回报率能力升级，其它能力仍未验证。

## 6. 复现（只读）

```powershell
# 汇总端点 0x03 的键盘输出报告，并解码 07/08 41 灯光帧与 03 96 22 回报率帧
pwsh -File tools/b-capture/analyze-keyboard-hid.ps1 -Pcap tools/atk-probe/capture/v8-hub2.pcapng

# 关键底层查询（同时取 usb.capdata 与 usbhid.data，避免重枚举前漏数据）
tshark -r tools/atk-probe/capture/v8-hub2.pcapng `
  -Y 'usb.transfer_type==0x01 && usb.endpoint_address==0x03 && (usbhid.data || usb.capdata)' `
  -T fields -e frame.number -e frame.time_epoch -e usb.device_address -e usb.capdata -e usbhid.data
```

静态代码定位：从 `E:\Apps\ATK HUB\resources\main\app.asar` 只读提取 `static/useDevice-DfJPRhcq.js`，搜索 `GB.id_lighting_set_value`、`XB.lightInfo`、`PK=class`、`setLightConfig(e){const[t,a,n]=e.color`、`reportRateMap`、`productId:4164`。
## 7. 本产品 E3/E4 记录（S6-R1，2026-12-19）

> 工具版本：Electron 45.7.0 / node-hid 3.4.0；样机：ATK RS7 RGB（VID 0x373B / PID 0x1044，USB 有线）；协议集合 usagePage 0xFF60 / usage 0x61。证据等级：**E3 读取 + E4 写入/回读/重开接口/恢复**，均由本产品发起。

### 7.1 E3 只读探测（`pnpm s6:keyboard-probe`，仅发送 GET 报告）

| 项 | 发送报告 | 设备响应（32 字节原始帧） | 解析结果 |
| --- | --- | --- | --- |
| 回报率 | `02 96 22 00...` | `02 96 22 01 08 00 00 00 ... 00` | 1000 Hz |
| 主灯光 | `08 41 00...` | `08 41 04 00 7f ff 00 00 64 00 ... 00` | effect=0x04，speed=0x7f，RGB=(255,0,0)，brightness=0x64 |

- 报告长度与 E1 静态定义（qB.SIZE=32）一致；读回不带前导 Report ID 字节；node-hid 写接口使用 `[0x00, ...32B]`（无编号报告，Report ID 0）。
- 灯光响应与既有抓包字段偏移一致；effect 名称映射与 speed/brightness 量纲仍未确认。

### 7.2 E4 受控写入验证（`electron . --s6-keyboard-verify=2000 --confirm-write`）

流程：读取当前值 → 写入目标 → 等待并回读（设备设置后会重枚举，回读在限定时间内重开协议接口重试）→ 关闭并重开接口后重读 → 恢复原值 → 再回读。

| 步骤 | 结果 |
| --- | --- |
| 写入前读取 | 1000 Hz |
| 发送 `03 96 22 02 ...`（2000 Hz） | 报告发送成功 |
| 写入后回读 | 2000 Hz（设备在设置后短暂重枚举；重试重开接口后读到 2000） |
| 关闭并重开协议接口后重读 | 2000 Hz |
| 恢复原值：发送 `03 96 22 01 ...`（1000 Hz） | 报告发送成功 |
| 恢复后回读 | 1000 Hz |
| 判定 | `verified=true` |

- 复跑前一次失败记录：首版未对重枚举做自适应重试，恢复写入后立即回读遇到 `WriteFile 0x1B1`（设备重枚举中）导致 `restore.ok=false`；随后探测确认设备已回到 1000 Hz。加“回读自动重开重试 / 延迟 400ms”后复跑如上表通过。
- 验证完成后再次只读探测确认当前值为 1000 Hz。
- **未验证**：断电重启后设置是否保留（`onboard_saved` 未验证）；灯光写入未做（effect 名称映射与量纲未确认）。

### 7.2.1 其余档位 E4（4000 / 8000，2026-12-19 补充，由 lead 实测）

| 档位 | 命令 | 结果 |
| --- | --- | --- |
| 4000 Hz | `electron . --s6-keyboard-verify=4000 --confirm-write` | before=1000 → 写 `03 96 22 04` → 回读 4000 → 关闭重开接口重读 4000 → 恢复 1000 → 回读 1000；`verified=true` |
| 8000 Hz | `electron . --s6-keyboard-verify=8000 --confirm-write` | before=1000 → 写 `03 96 22 08` → 回读 8000 → 关闭重开接口重读 8000 → 恢复 1000 → 回读 1000；`verified=true` |

- 两次执行后 `s6:keyboard-probe` 复核当前值为 1000 Hz。完整输出日志：本地 `tools/review/e4-4000-8000.log`（不公开）。
- 至此 RS7 回报率四档（1000/2000/4000/8000）均完成本产品发起的 E4（写入→回读→重开→恢复）；仍在验证范围之外的是断电保留（onboard_saved）与灯光写入。

### 7.3 接入应用

- `KeyboardControlService`（`electron/main/control/keyboard-control.ts`）对 Renderer 提供回报率读取/写入：身份由主进程重新解析，仅 `atk.aero-rs7-rgb` + `keyboard.polling_rate` 开放；写入后自动回读；不一致/失败时尝试恢复原值（最多两次）。
- IPC：`keyboard:rate-read` / `keyboard:rate-write` / `keyboard:lighting-read`（Zod 校验）；preload 暴露 `readKeyboardReportRate` / `writeKeyboardReportRate` / `readKeyboardLighting`。
- 设备详情页 RS7 展示“回报率（真实设备）”卡片（当前回报率设备回读、档位 1000/2000/4000/8000、写入并回读、重新读取与状态提示）与“灯光状态（只读）”卡片（effect/speed/颜色/brightness 原始值与只读标注）。
- 界面回归：`pnpm keyboard:ui-smoke` 通过（显示隐藏窗口经真实 IPC/协议读到回报率 1000 Hz 与灯光 0x04/0x7f/255,0,0/0x64；检查卡片/档位/状态/选中态；只读，不写入）。

