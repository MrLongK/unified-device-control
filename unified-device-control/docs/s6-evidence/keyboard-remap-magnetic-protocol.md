# ATK RS7 键盘改键与磁轴协议（E1 静态 + E3 只读真机 + 受控 E4）

- 日期：2026-12-20（Asia/Shanghai）· 设备：ATK RS7 RGB（VID 0x373B / PID 0x1044，协议接口 usagePage 0xFF60 / usage 0x61；Windows 路径 \\\\?\\HID#VID_373B&PID_1044&MI_01#...）
- 证据等级：**E1** = 解包 ATK HUB 3.2.35（tools/useDevice.js、tools/atk-research/static/*）静态协议定义；**E3** = 本机真实设备只读 GET；**E4** = 受控写入并回读（经 lead 明确批准，仅两次：keymap F11/F12；磁轴 F12 行程/RT + deadband）。全程未改回报率（实测 2000 Hz）；未发 0x06 reset、0x03 96 15 resetAll、0x13 set_buffer、批量 0x0d/0x0e SET。
- 适用范围：RS7 固件。bundle 内另有 "duck" 控制族（3 字节 keyAction、r1 buffer、vS 高级动作等），与 RS7 实测不符（见 §6），本文件以实测为准。
- 数据/脚本：tools/atk-research/（见 §10）；文中字节均为 32B 报告（已剥去 node-hid 写前导 0x00；读回通常 32B，若 33B 且首字节 0 则剥离）。

## 1. 结论摘要（先看这里）

| 问题 | 结论 | 证据 |
| --- | --- | --- |
| 帧格式 | 32B HID 报告；写 33B [0x00,...32]；读回 32B。raw[0]=命令；Si.baseOffset=1 | E3 |
| VIA 命令 | 0x01 protocol version（→ 01 00 09 = 版本 9）；0x04 get_keycode；0x05 set_keycode；0x11 layer_count（→ 11 04 = 4 层）；0x12 get_buffer；0x13 set_buffer（静态）；0x1E get_default_buffer 定义存在但**设备回 0xFF（不支持）**；0x06 reset（静态，未用） | E3/E1 |
| keymap 读 | 12 <off_hi> <off_lo> <len>（**offset 大端 uint16**，len≤28）→ 12 <off_hi> <off_lo> <len> <data...>；data=14×[keyClass,keyId]；RS7 每层 **192B（6×16×2）**、4 层共 768B；按层分 7 chunk（28×6+24） | E3 |
| keymap 写 | 05 <layer> <row> <col> <keyClass> <keyId>；**单键写入可用**（E4：F12→F11、交换、禁用→0x0000、恢复均通过）；设备回显 05 ... 作 ACK；**无需 save** 即可被 GET 读回；HID 关闭重开保持；写后无重枚举 | E4 |
| 默认键位 | 0x1E 不支持 → **默认矩阵 = E3 层 0 观测（91 有效键）+ 标定 keycode 表**；层 1–3 的“恢复”用本地基线快照 | E3 |
| RS7 布局 | 4 层 × 6 行 × 16 列；borrowLayout=["0,5","0,10","1,13","4,13","4,15"] = 5 个空位（实测均 00 00=NO）；有效键 91 | E3+E1 |
| keyClass / keyId | keyClass=0：keyId = QMK/HID 用法码（0x00=NO、0x01=TRNS、0x04..0xE7 见 tools/atk-research/keycode-hid-usage.json，217 项；QMK 媒体/系统 0xA5..0xAE 另列）；其他类实测出现 82(layer)、120(light)、126(kbAndUser)，其 keyId 语义未全确认（§3.5） | E3+E1 |
| 磁轴 GET | travel：02 96 0d 00 00 <off_hi> <off_lo> <size>（offset=**键序号**，响应 raw[5..6]=offset、raw[7]=size、data raw[8..] 每键 2B **BE**）；RT：02 96 0e ...（每键 5B：on+release2+press2 BE）；单键 02 96 03 <row> <col> / 02 96 07 <row> <col>；deadband 02 96 0b（raw[3..4]=top、raw[5..6]=bottom） | E3 |
| 磁轴单位 | **0.01 mm**：实测默认 travel=150→**1.50 mm**、RT=50→**0.50 mm**、deadband=16→**0.16 mm**；HUB 静态 TRAVEL_INFO_MAP["ATK RS7"]：travel **0.1–3.4 mm** step 0.02（extreme 0.01）、RT **0.02–3.4 mm** step 0.02（extreme 0.01）。BY 控制的 accuracy=0.001（0.15/0.05/0.016）与范围/默认值不自洽，判断不适用于 RS7。**写入编码建议 raw=round(mm×100)**（E4 单键 200→2.00mm、60→0.60mm 往返成功；批量写未验证） | E3+E1+E4 |
| 磁轴单键写 | 03 96 03 <row> <col> <apc_hi> <apc_lo>、03 96 07 <row> <col> <on> <rel_hi> <rel_lo> <press_hi> <press_lo>、03 96 0b <top_hi> <top_lo> <bot_hi> <bot_lo>；E4 全部通过并恢复；设备回显 TX + 主动推送 02 96 <sub> ... 新值 + 02 96 0d ... buffer 通知 | E4 |
| 批量磁轴写（未验证） | bufferTogTh chunk=22B(11 键, offset=键序号)；bufferRt chunk=20B(4 键)；flashOp：首 chunk erase=1、中间 normal=0、末 chunk write=2，首/末各 200 ms；SET 帧 raw[8]=flashOp、raw[9..]=data（与 GET 的 raw[8..] 差一字节，静态） | E1 |
| 高级动作 | 统一子命令 rs=0x20：GET 02 96 20 00 00 01 <index>、SET（静态）03 96 20 00 00 03 <index> ...；字段 vS：raw[5]=subField(1 get/3 set)、raw[6]=index、raw[7]=mode、raw[8]=id、raw[9..10]=point(BE, /100) …；真机索引 0–2 有配置（SOCD 等）、3/5/10 为空（mode=0,id=0xFF） | E3+E1 |
| 持久化 | 单键/磁轴写入后立即 GET 生效；关闭/重开 HID 保持；**未做断电/重启验证** | E4 |

## 2. VIA 命令（qa 枚举；E3 验证可达性）

| 命令 | 名称 | E3 实测/说明 |
| --- | --- | --- |
| 0x01 | protocol_version | 请求 01 → 01 00 09：version 在 raw[2]=0x09（raw[1]=0x00）；解析 data[1]/data[2] 需注意（exec-platform 复核一致） |
| 0x02 | get_keyboard_value | 厂商 GET 载体（§4/§5）；raw[1]=0x96 customId |
| 0x03 | set_keyboard_value | 厂商 SET 载体 |
| 0x04 | dynamic_keymap_get_keycode | 04 <layer> <row> <col> → 04 <layer> <row> <col> <keyClass> <keyId>（实测：0,0,0→00 29=Esc；0,0,5→00 00=NO；0,0,13→00 44=F11；0,0,14→00 45=F12；0,0,15→00 4c=DEL；0,5,11→52 21；0,5,12→00 50=LEFT；1,0,0→00 01=TRNS；3,5,15→00 01） |
| 0x05 | dynamic_keymap_set_keycode | 05 <layer> <row> <col> <keyClass> <keyId>；E4 通过（§3.3） |
| 0x06 | dynamic_keymap_reset | 静态（k4.getKeyAction()）；**未发送** |
| 0x07/08/09 | lighting set/get/save | 已有 keyboard-hid-lighting-protocol.md；本次未涉及 |
| 0x0c..0x10 | macro 相关 | 本次未涉及 |
| 0x11 | get_layer_count | 请求 11 → 11 04 00...：层数=raw[1]=4 |
| 0x12 | dynamic_keymap_get_buffer | 12 <off_hi> <off_lo> <len>；§3.1 |
| 0x13 | dynamic_keymap_set_buffer | 静态：13 <off_hi> <off_lo> <len> <data...>（offset 大端、len 字节数；z2.create）；**未发送** |
| 0x14..0x19 | macro 命令 | 未涉及 |
| 0x1E | dynamic_keymap_get_default_buffer（keymap chunk 定义=30） | 请求 1e 00 00 1c / 1e → ff 00 00 1c ...（raw[0]=0xFF unhandled）；**RS7 不支持**；0x20/0x21 同样回 ff |
| 0xFE/0xFF | vial_prefix/unhandled | — |

未处理命令响应形态：0xFF + 请求其余字节回显（如 1e 00 00 1c → ff 00 00 1c 00...），可用作“命令不支持”检测。

## 3. Keymap

### 3.1 GET_BUFFER（0x12）帧与分块（E3）

- 请求：12 <off_hi> <off_lo> <len>，**offset 为 uint16 大端**（z2.offset = raw.getUint16(baseOffset) 默认 BE），len 为字节数（≤28）。off=28 实测：BE 12 00 1c 1c 返回正确 chunk；LE 12 1c 00 1c 返回全 0。
- 响应：12 <off_hi> <off_lo> <len> <data...>；raw[4..] = len 字节（设备对 len=28 固定回 28 字节；请求 24 时 raw[3]=0x18，按请求长度解析）。
- 布局：每层 row*col*2 = 6*16*2 = 192 字节；层 0 = 偏移 0..191，层 1 = 192..383，层 2 = 384..575，层 3 = 576..767；总 768B。按层 7 chunk：base+0,28,56,84,112,140,168（末 chunk 24B；HUB 的 layer*row*col*2/28 = 27.43→28 chunk 会多读 8 键 padding，需按层裁剪）。
- 实测样例（层 0，off=0 请求 12 00 00 1c）：12 00 00 1c | 00 29 00 3a 00 3b 00 3c 00 3d 00 00 00 3e 00 3f 00 40 00 41 00 00 00 42 00 43 00 44 → 14 键：Esc,F1,F2,F3,F4,NO,F5,F6,F7,F8,NO,F9,F10,F11（每键 2B：keyClass,keyId）。
- off=168 的 28 字节中仅前 24B 属层 0，后 4B 为层 1 起始；off=784 起全 0（越界读回 0）。

### 3.2 GET_KEYCODE（0x04）——E3

04 <layer> <row> <col> → 04 <layer> <row> <col> <keyClass> <keyId>。

### 3.3 SET_KEYCODE（0x05）——E4 实测通过

- 写：05 <layer> <row> <col> <keyClass> <keyId>（_j.create：layer=raw[1], row=raw[2], col=raw[3], keyAction=raw[4..5]）。**只改目标键**。
- **ACK/响应形态**：设备**回显整条 TX**（如 TX 05 00 00 0e 00 44 → RX 05 00 00 0e 00 44 00...）；随后可能主动推送相关报告（E4 中观察到 02 96 03/07/0f/13 等按键/配置通知，不影响写读）。
- **E4 结果**（脚本 tools/atk-research/rs7-keymap-e4-test.mjs；结果 rs7-keymap-e4-result.json；初始快照 rs7-layer0-snapshot-before-e4.json；157 帧全记录）：

| 步骤 | 写入 | 读回/整层 diff | 恢复 | 恢复后 diff |
| --- | --- | --- | --- | --- |
| A | 05 00 00 0e 00 44（F12→F11） | get_keycode(0,0,14)=00 44；层 0 仅 byte29(key14 keyId) 69→68 | 05 00 00 0e 00 45 | [] |
| B | 05 00 00 0d 00 45 + 05 00 00 0e 00 44（交换 F11/F12） | 仅 byte27(68→69)+byte29(69→68) | 05 00 00 0d 00 44 + 05 00 00 0e 00 45 | [] |
| C | 05 00 00 0e 00 00（F12→NO） | 仅 byte29 69→0 | 05 00 00 0e 00 45 | [] |

- 关闭并重开 HID 接口后：层 0 与初始快照一致、F12=00 45；全程**无重枚举/无掉线**（REOPENS=0）；未发 save；**未做断电/重启持久化验证**（HID 重开保持 ≠ 掉电保持；下一阶段建议单独做一次受控重启验证）。

### 3.4 SET_BUFFER（0x13）与 RESET（0x06）——静态，未发送

- 13 <off_hi> <off_lo> <len> <len 字节 keyAction...>（z2.create：offset raw[1..2] BE、length raw[3]、data raw[4..]；每键 [keyClass,keyId]）。可按层 192B 批量写（每次 ≤28B），但**本次未验证**；建议先用单键 05 完成按需改键，批量写作为后续优化并单独 E4。
- 06（resetKeyMatrix）静态（k4.getKeyAction，单字节命令），会重置键矩阵；本次未发。
- 恢复默认：不依赖 0x1E；内置默认表 = 层 0 观测（rs7-keymatrix-observed.json 的 current[0]）+ keycode 表；层 1–3 用本地基线快照。

### 3.5 RS7 矩阵、布局与默认值（E3 + E1）

- 配置（useDevice.js @436050 附近）：kQ = { layer:4, row:6, col:16, connectType:2, name:"ATK RS7", title:"ATK RS7", firmwareMark:"duck", borrowLayout:["0,5","0,10","1,13","4,13","4,15"], skin:…, defaultKeyMatrix:[] }；filters productId 4164 / usagePage 65376 / usage 97。
- **层 0（E3 观测 = 内置默认键位表）**（键名 = KEY_* 去 KEY_；[空] = borrow/NO；CLS82:33 = [82,33]）：

~~~text
r0: ESC  F1   F2   F3   F4   [空] F5   F6   F7   F8   [空] F9   F10  F11  F12  DELETE
r1: GRAVE 1   2    3    4    5    6    7    8    9    0    MINUS EQUAL [空] BACKSPACE INSERT
r2: TAB  Q    W    E    R    T    Y    U    I    O    P    LBRACKET RBRACKET [空] BACKSLASH PAGE_UP
r3: CAPSLOCK A S  D    F    G    H    J    K    L    SEMICOLON QUOTE [空] [空] ENTER PAGE_DOWN
r4: LSHIFT [空] Z  X    C    V    B    N    M    COMMA DOT  SLASH RSHIFT [空] UP [空]
r5: LCTRL LGUI LALT [空] [空] [空] SPACE [空] [空] [空] RALT CLS82:33 LEFT [空] DOWN RIGHT
~~~

- borrowLayout 5 个位置与实测 NO 完全一致：物理无键位/借用键帽（HUB 布局渲染用），**不是可映射键**（矩阵保留 NO 槽位）。有效键 91。
- 层 1–3 完整值见 rs7-keymatrix-observed.json（4 层 × 6 行 × 16 列，每格 {c,keyClass,keyId}；current[0..3]）。要点：层 1/3 多数为 00 01=TRNS，含 [120,xx](light)、[126,xx](kbAndUser)、[82,33] 及 QMK 媒体码 0xA8..0xAE；层 2 为替代键位层（含 KEY_KP_*、灯效、层切换 [82,35]）。
- 物理排布：无静态 layouts 坐标（defaultKeyMatrix:[]，getDeviceInfo 对 RS7 未返回布局数据）；先按 6×16 网格 + 空位呈现；2u 键宽度由空位推断（未确认，见 §8 第 6 项）。

### 3.6 keyClass / keyId 编码

- keyClass 枚举（Yo）：general=0、lt0..lt3=64..67、layer=82、swap=86、tapDance=87、magic=112、midi=113、sequencer=114、programming=116、macro=119、light=120、system=124、kbAndUser=126。
- **keyClass=0（general）**：keyId = QMK/HID 键盘用法码（0x04..0xE7，与 keyboard.code-map 的 KEY_* 枚举一致）。**0x00=KC_NO（禁用）、0x01=KC_TRNS（透明）**（VIA N={NO:0,TRNS:1,...} 可证）；完整 217 项见 tools/atk-research/keycode-hid-usage.json（例：ESC=0x29(41)、F1=0x3A(58)、…、F12=0x45(69)、PrintScreen=70/0x46、ScrollLock=71、Pause=72、Insert=73、Home=74、PgUp=75、Delete=76/0x4C、End=77、PgDn=78、Right=79/0x4F、Left=80/0x50、Down=81、Up=82、NumLock=83、F13=104/0x68…、LCTRL=224…RGUI=231）。注意：demo 的 _getKeyLabel 70→F13/107→PrtSc 是错位映射，勿用。
- **QMK 扩展键（仍在 keyClass=0）**：165=PWR(0xA5)、166=SLEP、167=WAKE、168=MUTE(0xA8)、169=VOLU、170=VOLD、171=MNXT、172=MPRV、173=MSTP、174=MPLY(0xAE)（真机层 1/2/3 实测出现 0xA8..0xAE；via-BifL_p23.js 的 N 表可对）。
- **其他 keyClass（实测出现，语义待全确认）**：
  - 82（layer）：[82,33]（层 0 的 (5,11)）、[82,35]（层 2 的 (5,11)）→ 层切换/Fn 键；keyId 编码规则未拆（疑 32+layer 位/组合）。[82,33] 在层 0 出现；[82,35] 在层 2。
  - 120（light）：keyId 32..42 出现（层 1/2/3，如 32,33,34,39,40,41,42）→ 灯光控制键；名称未确认。
  - 126（kbAndUser）：keyId 0,1,2,3,4,26,27,30,31 出现；HUB getCurrentKeyMatrix 把 keyClass=126 且 keyId∈[5..24] 识别为 DKS（当前层未出现 5..24）；0..4/26..31 疑为 MT/TGL/RS/OKS/AKS/自定义等，**未确认**。
- 键码表落地文件：tools/atk-research/keycode-hid-usage.json（{count:217, keys:{"4":"KEY_A",…}}）。

## 4. 磁轴（travel / RT / deadband）


### 4.1 单位、范围与默认值（结论）

- **单位 = 0.01 mm（raw 值 = mm×100）**。依据：
  1. 真机默认：travel=**150**、RT release/press=**50/50**、deadband=**16/16** → 1.50 mm / 0.50 mm / 0.16 mm，均为合理磁轴默认值；若按 HUB BY 控制 ×0.001 则为 0.150/0.050/0.016（与磁轴物理量级和 HUB 范围不相容）。
  2. HUB 静态 TRAVEL_INFO_MAP["ATK RS7"]（useDevice.js @415871 附近）：normal {travelMax:3.4,travelMin:0.1,travelStep:0.02,rtMax:3.4,rtMin:0.02,rtStep:0.02}、extreme {travelMax:3.4,travelMin:0.1,travelStep:0.01,rtMax:3.4,rtMin:0.02,rtStep:0.01}；换算成 raw（×100）：travel/RT 范围 **10..340**、step 2（extreme 1）。
  3. duck 高级结构 vS.point = raw/100 亦为 0.01 mm 换算。
- 默认值（E3 全 96 键读取）：travel 多数 150；**特殊位**：index 49=(3,1)=**30**、index 51=(3,3)=**30**、index 80=(5,0)=**80**（其余 150）。RT：多数 1/50/50；**特殊位**：index 33=(2,1)、35=(2,3)、64=(4,0)、66=(4,2) 为 **on=0/50/50**（RT 关闭）；index 80=(5,0) 为 **1/80/80**。
  - **index 口径确认**：index = row*16 + col；已用单键 GET 交叉验证：oneTogTh(3,1)→00 1e=30、oneTogTh(5,0)→00 50=80、oneTogTh(3,3)→30；oneRt(3,1)→01 00 32 00 32、oneRt(5,0)→01 00 50 00 50、oneRt(2,1)/(2,3)/(4,0)/(4,2)→on=0。**特殊值确实存于这些 (row,col)**，不是 sweep 口径错误，也不是“物理键序与矩阵不同”。
  - 对应键（层 0）：(3,1)=**A** 0.30mm、(3,3)=**D** 0.30mm、(5,0)=**LCtrl** 0.80mm；RT 关闭：Q(2,1)、E(2,3)、LShift(4,0)、Z(4,2)；LCtrl RT=0.80mm。**当前值可能含用户既有设置**（此前在 HUB 设置/校准）；**A/D 与 Q/E/LShift/Z 的特殊值已由 E4 确认来自 SOCD 槽 0/1/2 的 point/rt 联动**（见 keyboard-advanced-actions.md §5； A/D=槽0 30/rt1；LShift/Z=槽1 150/rt0；Q/E=槽2 150/rt0）；**LCtrl 80/80 无槽解释，保留/未确认**；基线 = 首次读取的完整快照（见 §7）；UI 应逐键读取并保留，不应假设全键一致；“恢复默认”若要清除这些差异需用户明确确认（建议默认基线保留 E3 观测值或 HUB 默认，二者不同，待产品决策）。
- deadband：观测 top=bottom=16（0.16 mm）；范围/步进未确认（HUB 未见 deadband 范围表）；E4 验证 20/20（0.20mm）可写可读回。建议 UI 暂给 0.00–0.40 mm 或 0.05–0.50 候选并在报告标注“范围待确认”。
- 写入编码建议：travel/RT/deadband 均 raw = round(mm×100)；E4 已用 200（2.00mm）、60（0.60mm）、20（0.20mm）往返成功（读回 raw 一致）。

### 4.2 磁轴 GET 帧（E3）

| 名称 | 请求 | 响应（实测） | 字段 |
| --- | --- | --- | --- |
| travel buffer | 02 96 0d 00 00 <off_hi> <off_lo> <size> | 02 96 0d 00 00 <off_hi> <off_lo> <size> <size×2B> | raw[5..6]=offset(键序号 BE)、raw[7]=size(键数)、raw[8..]=每键 2B BE（raw 行程） |
| RT buffer | 02 96 0e 00 00 <off_hi> <off_lo> <size> | 02 96 0e 00 00 <off_hi> <off_lo> <size> <size×5B> | raw[8..]：每键 [on(1B), release(2B BE), press(2B BE)] |
| 单键 travel | 02 96 03 <row> <col> | 02 96 03 <row> <col> <apc_hi> <apc_lo> | raw[3]=row、raw[4]=col、raw[5..6]=apc BE（×0.01mm） |
| 单键 RT | 02 96 07 <row> <col> | 02 96 07 <row> <col> <on> <rel_hi> <rel_lo> <press_hi> <press_lo> | raw[5]=on、raw[6..7]=release、raw[8..9]=press |
| deadband | 02 96 0b | 02 96 0b <top_hi> <top_lo> <bottom_hi> <bottom_lo> | raw[3..4]=top BE、raw[5..6]=bottom BE |
| feature | 02 96 11 | 02 96 11 00 00 00 00 01 00 | 按 HUB（exec-platform 复核）：rgbArea=raw[3]=0、wasdSwitch=raw[4]=0、macSwitch=raw[5]=0、winLock=raw[6]=0、sixKeyNoPunch=raw[7]=1、keyMode=raw[8]=0 |
| layer | 02 96 13 | 02 96 13 01 | raw[3]=1；HUB layerMap {1:0,2:0,4:2,8:2} → 0；含义未完全确认，勿直接当“当前层” |
| preset | 02 96 2a | 02 96 2a 00 ... | raw[3]=0（含义未确认） |
| reportRate | 02 96 22 | 02 96 22 02 04 | raw[3]=code（1/2/4/8→1000/2000/4000/8000；实测 2000Hz）；raw[4]=04 未知附加字段（现有 parser 忽略即可） |
| 复合 0x0c | 02 96 0c | 02 96 0c 00 00 08 9d 04 bc 00 96 01 00 32 00 32 | 稳定返回；含 0x0096=150、0x0032/0x0032=50/50（与默认 travel/RT 一致）；其余 0x089d=2205、0x04bc=1212、0x0100=256 语义**未确认**（疑校准/默认组合；勿用于 UI） |
| 单键/坐标（0x10） | 02 96 10 <row> <col> 03 | 02 96 10 <row> <col> 03 <keyType> | GET_KEY；实测 (0,0)→03、(0,14)→03、(5,6)→03 → keyType=3（全部同类型） |
| 轴体类型 buffer（0x10） | 02 96 10 00 00 04 <off_hi> <off_lo> <size> | ... 04 <off_hi> <off_lo> <size> <size×1B> | GET_KEY_BUFFER；96 键全部 03（off=0/23/46/69/92 实测，off92 后 4 键=03 其余 0） |
| 不支持的 GET | 02 96 24(travelInfo) / 2a(preset 值) / 46 / 02 96 10 00 00 0a(GET_KEY_TRAVEL_LIST) / ...09(GET_SWITCH_TRAVEL_LIST) / ...08(GET_SUPPORT_SWITCH_ID_LIST) / 0f | 全 0（0x24/0x2a/0x46 全 0；0x10 各 subField 全 0） | RS7 固件未实现；**范围取 HUB 静态表**，不用设备值 |

- 边界：travel/RT off=96（超出 96 键）→ 全 0；off=0..95 有效。GET buffer 的 offset/size 均为**键序号**（不是字节偏移）。
- 0x10 多路帧（QK 基类，baseOffset=1）：raw[1]=0x96、raw[2]=0x10(mixAxle)、raw[3]=row、raw[4]=col、raw[5]=subField（qc：GET_KEY=3、GET_KEY_BUFFER=4、SET_KEY=5、SET_KEY_BUFFER=6、SET_KEY_ALL=7、GET_SUPPORT_SWITCH_ID_LIST=8、GET_SWITCH_TRAVEL_LIST=9、GET_KEY_TRAVEL_LIST=10、SET_UNIVERSAL_TRAVEL=12、SET_UNIVERSAL_TRAVEL_BUFFER=14）；GET_KEY_BUFFER 的 offset 在 raw[6..7] BE、size raw[8]、data raw[9..]。SET 对应 03 96 10 ...（静态）。

### 4.3 磁轴写入帧与 E4 结果

**单键写帧（E4 通过）**：

- travel（oneTogTh）：03 96 03 <row> <col> <apc_hi> <apc_lo>，apc = mm×100（BE），例：F12=(0,14) 2.00mm → 03 96 03 00 0e 00 c8；恢复 1.50mm → 03 96 03 00 0e 00 96。
- RT（oneRt）：03 96 07 <row> <col> <on> <rel_hi> <rel_lo> <press_hi> <press_lo>，例：F12 0.60mm → 03 96 07 00 0e 01 00 3c 00 3c；恢复 → 03 96 07 00 0e 01 00 32 00 32。
- deadband：03 96 0b <top_hi> <top_lo> <bot_hi> <bot_lo>，例 0.20mm → 03 96 0b 00 14 00 14；恢复 → 03 96 0b 00 10 00 10。

**ACK/推送形态（E4 实测）**：

- 设备先**回显 TX** 作为 ACK（如 TX 03 96 03 00 0e 00 c8 → RX 03 96 03 00 0e 00 c8 00...）；
- 随后主动推送更新后的值：02 96 03 00 0e 00 c8 ...（单键）或 02 96 07 ...、02 96 0b ...；并可能推送 buffer 通知 02 96 0d 00 00 00 00 0c <data>...（travel buffer 前 12 键）/ 02 96 0e ...（RT）。**读取方应以 GET 回读为准**（推送仅作事件提示）。

**E4 磁轴结果**（脚本 tools/atk-research/rs7-mag-e4-test.mjs；结果 rs7-mag-e4-result.json，290 帧；快照 rs7-mag-snapshot-before-e4.json）：

| 步骤 | 写入 | 读回 | 全量 buffer diff（vs 快照） | 恢复 | 恢复后 diff |
| --- | --- | --- | --- | --- | --- |
| A travel F12 150→200 | 03 96 03 00 0e 00 c8 | oneTogTh(0,14)=200 | 仅 {index:14, 150→200} | 03 96 03 00 0e 00 96 | [] |
| B RT F12 50/50→60/60 | 03 96 07 00 0e 01 00 3c 00 3c | oneRt(0,14)=1/60/60 | 仅 {index:14, 1/50/50→1/60/60} | 03 96 07 00 0e 01 00 32 00 32 | [] |
| C deadband 16/16→20/20 | 03 96 0b 00 14 00 14 | deadband=20/20 | — | 03 96 0b 00 10 00 10 | 16/16 |

- 关闭重开 HID 后：travel/RT buffer 与快照 diff=[]、deadband=16/16、F12 keycode 仍 00 45；全程无重枚举（REOPENS=0）；未发 save/bulk/0x13/reset；**未做断电/重启验证**。
- 结论：单键 travel/RT 与全局 deadband 写入可用、精确、可读回并恢复；单位 0.01mm 编码（×100）与 HUB 范围一致。

### 4.4 批量磁轴写（静态，未发送/未验证）

- bufferTogTh SET：03 96 0d <0> <0> <off_hi> <off_lo> <size> <flashOp> <size×2B data>；y4：offset raw[5..6] BE(键序号)、size raw[7]、flashOp raw[8]、data raw[9..]；每次 chunk size=11（22B）；setAllKeysTravel：chunk(r,22)，首 chunk flashOp=erase=1、末 chunk=write=2，首/末后各 200ms；中间 normal=0。
- bufferRt SET：03 96 0e <0> <0> <off_hi> <off_lo> <size> <flashOp> <size×5B data>；w4 同上；chunk size=4（20B）；首 erase / 末 write / 200ms；中间 normal。
- setAllKeySwitchType / setKeySwitch（Z2，0x10 多路）：03 96 10 <row> <col> <5/7> ...；本次未验证。
- 注意：**SET 帧比 GET 帧多一个 flashOp 字节（data 从 raw[9] 起）**；写批量前建议先读全量快照并逐键核对（本次 E4 仅单键/全局，未验证批量）。


## 5. 高级动作（SOCD / DKS / MT / TGL / RS / OKS / AKS）

> 扩展研究（映射/槽位/受控 E4 方案）见同目录 keyboard-advanced-actions.md；本文件结论不变。

- 统一通过 rs 子命令 0x20 读写（vS 类；_getAdvancedKeyAction/_setAdvancedKeyAction = vS.get(index) / vS.create(index, fields)）：
  - **GET 帧（E3 已验证可达）**：02 96 20 00 00 01 <index>（约 16 个槽位；实测 index 0..10 可读）。
  - **SET 帧（静态，未写）**：03 96 20 00 00 03 <index> <fields...>；vS.fieldName = [mode, point, withGlobal, rt, key1Row, key1Col, key2Row, key2Col, layer]。
  - 字段偏移（vS，baseOffset=1）：raw[1]=0x96、raw[2]=0x20(rs)、raw[3]=0、raw[4]=0、**raw[5]=subField**（KR：get=1 / getBuffer=2 / set=3 / setBuffer=4）、**raw[6]=index**、**raw[7]=mode**（yr：NONE=0、RS=1、SOCD=2、SOCD_KEY1=3、SOCD_KEY2=4、SOCD_BALANCE=5、OKS=6、AKS_KEY1=7、AKS_KEY2=8、AKS_BALANCE=9）、**raw[8]=id**（≥26 时 -26）、**raw[9..10]=point（BE；vS 为 /100 → 0.01mm）**、raw[11]=withGlobal、raw[12]=rt、raw[13]=key1Row、raw[14]=key1Col、raw[15]=key2Row、raw[16]=key2Col、raw[17]=layer。v5 同类但 point×0.001（另一族，RS7 用 vS）。
  - **E3 真机样例**：
    - index 0：02 96 20 00 00 01 00 05 00 00 1e 00 01 03 03 03 01 00 ... → subField=1、index=0、mode=5(SOCD_BALANCE)、id=0、point=0x001e=30→0.30mm、withGlobal=0、rt=1、key1=(3,3)、key2=(3,1)、layer=0。
    - index 1：... 01 01 02 01 00 96 00 00 04 00 04 02 00 ... → index=1、mode=2(SOCD)、id=1、point=150→1.50mm、withGlobal=0、rt=0、key1=(4,0)、key2=(4,2)、layer=0（对应 LShift/Z 的 SOCD？待确认）。
    - index 2：... 01 02 02 02 00 96 00 00 02 01 02 03 00 ... → index=2、mode=2、id=2、point=1.50mm、key1=(2,1)、key2=(2,3)（对应 Q/E）。
    - index 3/5/10：... 01 03 00 ff 00 96 01 00 ff ff ff ff 00 ... → mode=0、id=0xFF、key1/key2=-1 → **空槽**（默认占位）。
  - 结论：RS7 上已存在 3 个高级槽位配置（0: SOCD_BALANCE、1: SOCD、2: SOCD），其余空；**GET 只读可达**；SET/写入**未验证**（需下阶段批准）。Xy 类（subField/index/actions 16B=4×4B + top/bottom）为另一高级/多动作结构（静态，未用）。
- 键级映射：层 1/2/3 出现 [82,33]、[82,35]、[120,xx]、[126,xx] 等；HUB 规则：keyClass=87(tapDance)→MT/TGL、keyClass=126 且 keyId 5..24→DKS；当前读取中未出现 keyClass 87，DKS 槽位未见（可能未配置）；高级动作对键位的影响需通过 vS 槽位而非 keymap 字样判断。


## 6. RS7 控制器类 or 与通用基类 accuracy=0.001 的区别（E1）

- RS7 使用控制器类 **or**（useDevice.js @415648，or=class extends ef；构造：row/col/layer=4、deviceName、keyActionMatrix、keyboardFunction、TRAVEL_INFO_MAP["ATK RS7"]…；init(e) 设 deviceName）。
- **or 自己的 getAllKeysTravel / getAllKeysRt 用 *.01 换算**（类内 SCALE_REFS=["*.01","*.01","*.01"]），即 raw 150→1.50mm、RT 50→0.50mm、deadband 16→0.16mm；**不是**基类 ef 的 accuracy=0.001（0.150/0.050/0.016）。基类/通用类（useDevice.js ~100k–123k 区域）的 accuracy=0.001 及其 getAllKeysTravel/getAllKeysRt/getAllKeysSwitch/getKeySwitchInfo/getKeyMaxTravelList/getTravelInfo(Cj) 等服务于其他协议族/其他型号，**不可套到 RS7**；两者共用同一套 0x0d/0x0e/0x03/0x07/0x0b 命令帧，区别只在数值换算与部分能力。
- **or 类方法清单（静态，类内方法）**：getDongleVersion、init、getVersion、getLayer、getProfile、setProfile、getKeyboardFunction、setKeyboardFunction、setReportRate、getPhysicalKeyConfig、**getAllKeysRt、setAllKeysRt、getAllKeysTravel、setAllKeysTravel、getTravelInfo、getDeadZone、setDeadZone**、getLightConfig、setLightConfig、getLogoLight、setLogoLight、getAllKeysCustomLed、setAllKeysCustomLed、getMacro、setMacro、**getMt、setMt、getTgl、setTgl、getDks、setDks、getRs、setRs、getSocd、setSocd、getOks、setOks**、**getDefaultKeyMatrix、getCurrentKeyMatrix、setKey、resetKeyMatrix、resetDevice**、getInitCalibrationStatus、getCalibrationStatus、getDeviceData、setCustomConfig；高级动作内部走 _getAdvancedKeyAction/_setAdvancedKeyAction（vS 类）+ _processAdvancedKeyActions。继承/同族另有 getAllKeysSwitch、getKeySwitchInfo、getKeyMaxTravelList 等（基类实现，*.001，RS7 上未验证/未使用）。
- **or.getTravelInfo = _getTravelInfoByName(deviceName) 静态查表**（读 ck.get() 的 status，再按 TRAVEL_INFO_MAP[deviceName] 返回 normal/extreme）；RS7 的 0x24 GET 返回全 0（不支持）→ **范围来源为 HUB 静态表，不是设备读回**（travel 0.1–3.4mm step 0.02 / extreme 0.01；RT 0.02–3.4mm step 0.02 / extreme 0.01）。
- 默认键位同理：or.getDefaultKeyMatrix 走 0x1E（RS7 不支持）→ 内置默认 = E3 层 0 观测 + keycode 表；不是设备默认读回。

## 7. 特殊值的基线语义（重要）

> 更新（E4 后）：A/D 的 travel=30 与 RT on、Q/E/LShift/Z 的 RT on=0 已确认来自 SOCD 槽 0/1/2 的 point/rt 联动（扩展文档 keyboard-advanced-actions.md §5）；详见 §4.1/§8 第 7 项。

- **当前值可能包含用户既有设置**（此前在 HUB 里改过）：E3 首次全量读取得到 travel 特殊位 index 49=(3,1)=30、51=(3,3)=30、80=(5,0)=80；RT 特殊位 index 33=(2,1)、35=(2,3)、64=(4,0)、66=(4,2) 为 on=0/50/50，index 80=(5,0)=1/80/80；其余 travel=150、RT=1/50/50、deadband=16/16。**这些不是静态出厂默认值**（HUB TRAVEL_INFO_MAP 只给范围；无法从设备取“默认”）。
- **基线 = 首次读取的完整快照**；UI 的“恢复默认/恢复基线”应按首次读取基线回写（而非强制 150/50/16），若要“全部恢复 150/50/50/16”须作为单独动作并提示会覆盖既有自定义；本文件 E4 均以“首次读取基线（150/50/50/16 与特殊位）”为恢复目标，且本次只改 index 14（标准值），未触碰特殊位。
- 特殊位对应键（层 0）：(3,1)=A 0.30mm、(3,3)=D 0.30mm、(5,0)=LCtrl 0.80mm；RT 关闭：Q(2,1)、E(2,3)、LShift(4,0)、Z(4,2)；LCtrl RT=0.80mm。**已确认（E4，见 keyboard-advanced-actions.md §5）：A/D、LShift/Z、Q/E 的特殊值来自 SOCD 槽 0/1/2 的 point/rt（改槽 point→键 travel、改槽 rt→键 RT on，即时联动）；SOCD 管理键（A/D/LShift/Z/Q/E）的独立 travel/RT 写入优先级未确认 → 建议 UI/服务层跳过这些键的独立编辑，统一经槽编辑**；LCtrl 80/80 无槽解释（保留/未确认）；保留原值。

## 8. 未知项 / 未确认清单

1. **磁轴批量写**（0x0d/0x0e SET 序列、flashOp、200ms、chunk 边界）未真机验证；SET 编码单位（×100 vs ×1000）由 E4 单键间接支持，批量仍需一次受控验证。
2. **断电/重启持久化**：单键/磁轴写入在 HID 重开内保持；未做复位/断电验证（后续单独受控验证，并在 UI 标注“重启后确认”）。
3. **0x0c 复合值** 08 9d 04 bc 00 96 01 00 32 00 32 字段语义未确认（可能含默认 travel/RT 与校准值）；未用于 UI。
4. **高级动作 SET**（SOCD/DKS/MT/TGL/RS/OKS/AKS）未真机写；vS SET 字段顺序/id-26 规则/KR 子字段需一次受控 E4；Xy 未探测；高级槽位总数（约 16）未穷举。
5. **keyClass 82/120/126 的 keyId 名称**未全确认（HUB keymap chunk 的 UI 键值编码与 2B VIA 不一致，不能直接照抄；需以默认矩阵观测 + 功能测试标定）。
6. **物理布局**：无 layouts 坐标；2u 键宽度/位置仅由空位推断。
7. **特殊键值来源**（§7）：A/D、Q/E、LShift/Z 已确认来自 SOCD 槽（E4）；LCtrl 80/80 未确认；SOCD 键直接写 travel/RT 是否被槽覆盖未测试（建议跳过，见 keyboard-advanced-actions.md）。
8. **deadband 范围/步进**未确认（仅观测 16 与 E4 20）；feature 字段含义来自 HUB 字段名。
9. **层 1–3 默认矩阵**：因 0x1E 不支持，默认仅层 0；层 1–3 恢复用本地快照（用户从未备份则无“默认”可恢复）。
10. **layout/getDeviceInfo**：RS7 未返回布局数据；getKeyboardFunction 是否含布局未确认。
11. **0x13 批量 keymap 写、0x06 reset** 未验证；**0x22 raw[4]=04**、0x24/0x2a/0x46 全 0、0x10 其它 subField 不支持仅为实测归纳。
12. **0x10 GET_KEY_BUFFER 的 keyType=3 语义**（轴体类型编号）未确认；setAllKeySwitchType 未验证。

## 9. 实现建议（最小风险路径）

- 读：01/11 确认版本与层数（4）；按层 192B 分块读 12 全量 → 解码 keyClass/keyId；读 0d/0e 全 96 键 + 0b + 0f/0x10（可选）；首次读取存为基线快照（保留特殊值）。
- 写 keymap：**单键 05**；写前快照整层；写后 04 单键 + 整层 diff 校验；失败/不一致立即回写快照；提供撤销；不自动发 06/13。
- 写磁轴：单键 03（travel/RT）与 0b（deadband）已可用；批量 0d/0e 待验证；单位 raw=round(mm×100)；范围 0.10–3.40mm（travel/RT，step 0.02/normal、0.01/extreme）；deadband 暂以观测 0.16 为默认、范围标注“待确认”。
- 默认/恢复：内置本文件层 0 表（E3 观测；含特殊值）；“恢复基线”=首次读取快照；“恢复 HUB 标准值（150/50/50/16）”作为单独动作并需用户确认。
- 安全：写入前排他（设备锁）、显示“将改变按键/手感”确认；只读探针与写入分离；异常立即恢复快照值。
- UI 键名：keyClass=0 用 KEY_* 表；媒体/系统用 QMK 扩展名；非 0 类显示“功能键/灯光键/自定义键（待标定）”占位，不臆造名称。

## 10. 证据文件与复现

- 脚本（tools/atk-research/）：
  - slice.mjs、find.mjs：bundle 静态切片/检索；parse-code-map.mjs：生成 keycode 表。
  - rs7-get-probe.mjs：首轮 GET 探针（协议/层数/buffer/厂商）；rs7-decode.mjs：矩阵/厂商 GET 解码；rs7-matrix-probe.mjs：offset/keycode/default 探针；rs7-sweep.mjs：厂商 sub 0..80 sweep + travel/RT/one；rs7-sweep2.mjs / rs7-sweep3.mjs：0x10 多路/switch buffer；rs7-advanced-get.mjs：高级动作 GET；rs7-special-keys.mjs：特殊 index 交叉验证；rs7-get-suite.mjs：**一键只读全量采集**（写 rs7-get-observations.json）。
  - rs7-keymap-e4-test.mjs（受控 keymap 写，E4）；rs7-mag-e4-test.mjs（受控磁轴写，E4）。
  - static/ 为 HUB 解包 chunk（lead 提供）：keyboard.code-map-B2gNuznn.js、keymap-SOFQFUgO.js、via-BifL_p23.js、keyboard-info.util-* 等。
- 数据：keycode-hid-usage.json（217 项 keyClass=0 表）；rs7-keymatrix-observed.json（4 层×6×16 current；default 空）；rs7-get-observations.json（E3 全量：协议/层/矩阵/单键/厂商 sweep/travel 96/RT 96/switch buffer）；rs7-layer0-snapshot-before-e4.json、rs7-keymap-e4-result.json（157 帧）；rs7-mag-snapshot-before-e4.json、rs7-mag-e4-result.json（290 帧）。
- 复现：unset ELECTRON_RUN_AS_NODE; export PATH=...node/bin:$PATH; cd tools/atk-research; node rs7-get-suite.mjs（只读）。E4 脚本会真实写入（仅按快照恢复），**不要在未获批准/未确认设备空闲时运行**。
- 独立复核：exec-platform 只读结果与本文件一致（协议版本/层数/04/12/1e/travel/RT/deadband/feature/0x10 支持列表）；特殊位（A/D/LCtrl 30/30/80、RT 关闭 4 键、LCtrl 80/80）由本文件全量读数 + 单键交叉验证 + lead 复核确认（exec-platform 抽样未覆盖全部 96 键）。

## 11. 本轮写入边界（合规声明）

- 只读阶段（E3）：发送 01、02 96 ...（各 GET，含 sweep 0..80 / 0x10 subField）、04、11、12、1e、20/21；未发任何 SET/03/05/13。
- 受控写入（E4，均经 lead 批准）：keymap 仅 05 改 F11/F12（步骤 A/B/C，全部恢复）；磁轴仅 03 96 03/07/0b 改 F12 travel/RT 与 global deadband（全部恢复）；未发 06、03 96 15、13、0d/0e SET；未改回报率；未留任何非默认值（最终层 0/1–3 与初始快照一致；travel/RT 与快照 diff=[]；deadband=16/16；F11=00 44、F12=00 45）。
- 最终设备状态：ONLINE、2000 Hz、layer 0 基线；文档生成时间 2026-12-20 13:4x。
