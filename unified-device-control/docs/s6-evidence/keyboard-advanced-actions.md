# ATK RS7 高级动作（SOCD / RS / OKS / AKS / DKS / MT / TGL）可行性与协议

- 日期：2026-12-20 · 设备：ATK RS7 RGB（VID 0x373B / PID 0x1044）· 证据：E1 静态（tools/useDevice.js、static/*）+ E3 只读真机 + **E4 受控（经 lead 批准：仅 slot0 point 30→40、rt 1→0，均已恢复；未改 mode/id/key1/key2/layer、未改 keymap/其它键/未 reset）**。
- 关联：主协议文档 keyboard-remap-magnetic-protocol.md（keymap/磁轴/单位/or 类）；本文件只做高级动作扩展，不改主文档结论。
- 数据/脚本：tools/atk-research/rs7-advanced-extra.mjs、rs7-advanced-observations.json、rs7-advanced-e4.mjs（默认 plan 只读，--execute 才写）。

## 1. 结论摘要（可行性判断）

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 只读展示 SOCD 槽位 | **可立即实现**：GET 02 96 20 00 00 01 <idx> 真机可达；20 槽（0..19）；当前 0/1/2 已配置 SOCD/平衡，3..19 为空占位；字段完整可解码（mode/id/point/withGlobal/rt/key1/key2/layer） | E3 |
| 受控读写 SOCD 槽位 | **已通过 E4（2026-12-20 13:5x）**：SET `03 96 20 00 00 03 00 <mode> <id> <point_hi> <point_lo> <withGlobal> <rt> <key1Row> <key1Col> <key2Row> <key2Col> <layer>`（slot0 固定 00 05 00 ...）；ACK=**回显整条 TX** + 推送 `02 96 20 00 00 01 <新值>`；字段顺序与 vS.create 一致；写后立即 GET 生效；恢复/重开保持；**不改 keymap** | E4 |
| 槽位与键位绑定 | SOCD/RS/OKS/AKS **不通过 keymap keyClass 绑定**：槽位内 key1Row/Col、key2Row/Col 直接指物理键（层 0）；HUB 处理（_processAdvancedKeyActions）只在 UI 模型上给这些键叠加 keyType/functionIndex，**不改写 keymap**；实测层 0 这些键仍是普通键码（A=00 04、D=00 07、Q/E/LShift/Z 普通码） | E1+E3 |
| 特殊 travel/RT 值来源 | **已由 E4 因果确认**：改 slot0 point 30→40 → 仅 A(3,1)/D(3,3) travel 30→40（RT 不变、keymap 不变）；改 slot0 rt 1→0 → 仅 A/D RT on 1→0（travel 不变）；恢复后全回基线。即 **槽 point=该槽两键触发点（0.01mm raw）、槽 rt=该槽两键 RT 开关**；与槽 0/1/2 对应关系：slot0(A/D, 30, rt1)、slot1(LShift/Z, 150, rt0)、slot2(Q/E, 150, rt0)；空槽 withGlobal=1（默认/全局回退，语义未确认）。LCtrl(5,0)=80/80 无槽解释（保留/未确认） | E3+E4 |
| 其他高级类型 | DKS：GET 02 96 0f 00 00 01 <idx>（vS 同族 u1/Xy，20 槽）真机可达，当前全空；MT/TGL：GET FE 0D 01 <idx>（idx 0..19=MT、20..39=TGL）真机可达，当前全空（timer 默认 0x00C8=200）；keymap keyClass=87(tapDance) 绑定 MT/TGL、keyClass=126(kbAndUser)+keyId 5..24 绑定 DKS | E3+E1 |
| SOCD 键直接写 travel/RT 的优先级 | **未确认**：本轮只验证“槽→键”联动，未测试“直接对 SOCD 管理键写 travel/RT（03 96 03/07）是否会被槽覆盖或无效”，也未测试“直接改键 travel 是否回写槽 point”。**建议 UI/服务层跳过 SOCD 管理键的独立 travel/RT 写入**，统一经槽 point/rt 编辑（或写入后 GET 校验一致性） | 未测试 |
| 不能确认 | RS/OKS/AKS 的中文名/功能语义（HUB i18n 仅见键名 dks/tgl/rs/socd/oks，无释义文案）；point/rt 对 RS/OKS/AKS 是否同 SOCD 生效；清空槽位（mode=0/id=255）语义；withGlobal 精确语义（已配置槽均为 0、空槽为 1）；实际按键效果（需人工按键验证）；MT/TGL/DKS SET 未验证 | E1 缺口 |
| 风险 | slot0/1/2 当前生效（SOCD 绑定 A/D、LShift/Z、Q/E）；改 point/rt 会立即影响这些键的触发/RT（E4 实测即时生效，恢复即时）；SET 字段错位可能导致槽位异常 → 必须快照+回写+GET 校验；不改 key1/key2 绑定（换绑另批） | E4 实测 |

## 2. 协议帧（静态 + E3）

### 2.1 SOCD / RS / OKS / AKS 槽位（vS 类，useDevice.js @402239；rs 子命令 0x20）

- GET：02 96 20 00 00 01 <index>（raw[1]=0x96、raw[2]=0x20(rs)、raw[3]=0、raw[4]=0、raw[5]=subField(1)、raw[6]=index）。
- 响应布局（实测与类字段一致；baseOffset=1）：

| raw 偏移 | 字段 | 实测/说明 |
| --- | --- | --- |
| 0 | 命令 | 02（GET）/ 03（SET） |
| 1 | customId | 0x96 |
| 2 | subcommand | 0x20（rs） |
| 3 | 保留 | 00 |
| 4 | 保留 | 00 |
| 5 | subField | GET=01（get）、SET=03（set）（KR：get=1、getBuffer=2、set=3、setBuffer=4） |
| 6 | index | 槽位 0..19（20 槽；≥20 回零/越界） |
| 7 | mode | yr：NONE=0、RS=1、SOCD=2、SOCD_KEY1=3、SOCD_KEY2=4、SOCD_BALANCE=5、OKS=6、AKS_KEY1=7、AKS_KEY2=8、AKS_BALANCE=9 |
| 8 | id | 有效槽 id=index；空槽 0xFF(255)；set* API 用 id===255 表示 NONE（清空意图）；vS.set id：≥26 时减 26（用途未确认） |
| 9..10 | point | uint16 BE，vS 为 /100 → 0.01mm 单位（30=0.30mm、150=1.50mm）；SET 时 ×100 |
| 11 | withGlobal | 0/1；空槽=1；已配置槽 0/1/2=0（疑 1=使用全局设置、0=使用本槽 point/rt） |
| 12 | rt | 0/1；已配置槽 0=1、槽 1/2=0；空槽=0（疑 RT 开关） |
| 13 | key1Row | 物理键 row（层 0） |
| 14 | key1Col | 物理键 col |
| 15 | key2Row | 物理键 row |
| 16 | key2Col | 物理键 col |
| 17 | layer | 0（已配置槽均 0；HUB 仅对层 0 处理槽位） |
| 18..31 | 0 | 保留 |

- SET（静态，vS.create）：03 96 20 00 00 03 <index> <mode> <id> <point_hi> <point_lo> <withGlobal> <rt> <key1Row> <key1Col> <key2Row> <key2Col> <layer> + 零填充。create 设 index=e、id=e，再按 fieldName=[mode, point, withGlobal, rt, key1Row, key1Col, key2Row, key2Col, layer] 覆盖；id 不在 fieldName（故 id=index；需要清空时由 set* API 传 id=255 触发 mode=NONE，但 create 忽略 id 改写 → 清空语义未确认）。
- 槽位数：**20（0..19）**；20..31 GET 返回全 0（越界）。

### 2.2 DKS（u1/Xy 类；sub 0x0f=15；subField FR.get=1 / set=3）

- GET：02 96 0f 00 00 01 <index>（index 0..19）；响应回显头 + raw[7..22]=4×4B actions（每 4B：status(uint16 bit0..9 + keyClass/keyId? 按 pD/UD 类）、raw[23..24]=top、raw[25..26]=bottom（×0.001 mm，Xy 类；u1 同族））。**真机实测 0..19 全空（actions/top/bottom 全 0）**。
- SET（静态）：03 96 0f 00 00 03 <index> <actions 16B> <top...>；未验证。
- 绑定：keymap keyClass=126（kbAndUser）+ keyId 5..24 → DKS index = keyId-5（基类 @117360；HUB _getAdvancedKeyActions 用 Xy.get(keyId-5)）；当前层 0..3 未出现 5..24 → 无 DKS 生效。

### 2.3 MT / TGL（ih 类；VIA-prefix FE 命令；entryOp=0x0D）

- GET：FE 0D 01 <index>（不是 02 96 形式！）；index 0..19=MT、20..39=TGL。
- 响应：FE 0D 01 <index> <tapClass> <tapId> <holdClass> <holdId> <timer_hi> <timer_lo>（raw[4..5]=tap、raw[6..7]=hold、raw[8..9]=timer BE）。实测 0/1/20/21/39：tap=hold=00 00、timer=0x00C8=200 → **全部为空**（默认 timer 200）。
- SET（静态）：FE 0D 02 <index> <tap2B> <hold2B> <timer_hi> <timer_lo>（ih.create：tap/hold/timer；setMt 用 index，setTgl 用 index+20；hold 对 TGL 写 00 00）。
- 绑定：keymap keyClass=87（tapDance）keyId 0..19 → MT index=keyId；keyId 20..39 → TGL index=keyId-20；当前层 0..3 未出现 keyClass=87 → 无 MT/TGL 生效。

## 3. HUB 映射逻辑（E1；_processAdvancedKeyActions @432190 / 基类 @128098）

- 对层 0 每个键 f（含 keyType/functionIndex）：
  - TGL：functionIndex = keyId - 20；MT：functionIndex = keyId；DKS：functionIndex = keyId - 5。
  - RS/OKS/SOCD/AKS：由槽位生成 rsActions：20 槽中仅 type≠NONE 且 layer===0 的槽参与；以 (key1Row,key1Col) 与 (key2Row,key2Col) 定位层 0 两个物理键 → keyCode1/keyCode2 = 这两键当时的 keymap changeKey；按物理键位置匹配键 f → f.keyType=该槽类型、f.functionIndex=槽 index、挂 rsAction/oksAction/socdAction/aksAction。
  - **该处理仅生成 UI 数据模型，不写 keymap**：RS/OKS/SOCD/AKS 绑定的是“槽位 + 物理键位置”；MT/TGL/DKS 绑定的是 keymap 的 keyClass/keyId。
- _getAdvancedKeyActions：读取 MT/TGL（tapDance 0..39）、DKS（keyId 5..24 对应 0..19）、RS（槽 0..19）并组装；供设备页/设置展示。
- 因此“HUB UI 设置 SOCD 时是否同时改 keymap”：**不通过改 keymap 的 keyClass 表达 SOCD**；槽位本身就指定了物理键。HUB 是否在设置 SOCD 时额外写磁轴（point/rt 落到键）由固件完成或由 HUB 写 per-key 配置——E3 观测与槽位字段吻合（见 §4），待 E4 验证因果。
- 模式映射（基类 SOCD_MAP/AKS_MAP @96017）：Ko.Last→SOCD(2)、Ko.Key1→SOCD_KEY1(3)、Ko.Key2→SOCD_KEY2(4)、Ko.Nature→SOCD_BALANCE(5)；AKS：Hu.Balance→AKS_BALANCE(9)、Hu.Key1→AKS_KEY1(7)、Hu.Key2→AKS_KEY2(8)（无独立 AKS 值；AKS 类型在 ADVANCED_KEY_MAP 由 AKS_KEY1/2/BALANCE 归一为 Se.AKS）。
- RS：yr.RS=1；OKS=6；AKS=7/8/9；SOCD=2/3/4/5。功能语义（RS/OKS/AKS 中文名/行为）**未确认**：HUB 文案键仅 dks/tgl/rs/socd/oks（atk-index i18n 片段），图标有 advance-key/{aks,combine-key,dks,flame-key,mt,oks,rs,socd,tgl}；无可用释义文案。合理猜测（**未验证，不得当结论**）：RS=快速触发（Rapid Trigger/Reset?）、OKS/AKS=某种按键优先/防冲突或双键；需用户/产品确认。

## 4. 真机观测（E3，rs7-advanced-observations.json）

### 4.1 槽位 0..19（GET 02 96 20 00 00 01 idx；省略尾部零）

| 槽 | raw[5..17] 解码 | 说明 |
| --- | --- | --- |
| 0 | sub=1、idx=0、mode=05(SOCD_BALANCE)、id=00、point=0x001e=30(0.30mm)、withGlobal=0、rt=1、key1=(3,3)、key2=(3,1)、layer=0 | SOCD 平衡/优先类；键 D(3,3) 与 A(3,1) |
| 1 | mode=02(SOCD)、id=01、point=0x0096=150(1.50mm)、withGlobal=0、rt=0、key1=(4,0)、key2=(4,2)、layer=0 | SOCD；键 LShift(4,0) 与 Z(4,2) |
| 2 | mode=02(SOCD)、id=02、point=0x0096=150、withGlobal=0、rt=0、key1=(2,1)、key2=(2,3)、layer=0 | SOCD；键 Q(2,1) 与 E(2,3) |
| 3..19 | mode=00(NONE)、id=0xFF、point=150、withGlobal=1、rt=0、key1=key2=0xFF | 空占位 |
| 20..31 | 全 0（越界/未实现） | — |

- 原始帧样例：s0 = 02 96 20 00 00 01 00 05 00 00 1e 00 01 03 03 03 01 00...；s1 = 02 96 20 00 00 01 01 02 01 00 96 00 00 04 00 04 02 00...；s3 = 02 96 20 00 00 01 03 00 ff 00 96 01 00 ff ff ff ff 00...
- 当前已配置：**仅槽 0/1/2（3 个 SOCD）**；其余空。

### 4.2 DKS 与 MT/TGL

- DKS 0..19：全部为空（响应仅有头/索引，数据全 0）→ 无 DKS 配置。
- MT/TGL 0,1,20,21,39 抽样：tap=hold=00 00、timer=0x00C8(200) → 全空；无 MT/TGL 配置。

### 4.3 与磁轴特殊值的对应（强证据）

| 槽 | 键（层 0） | 槽 point/rt | 实测该键 travel | 实测该键 RT |
| --- | --- | --- | --- | --- |
| 0 | A(3,1)、D(3,3) | 30(0.30mm) / rt=1 | 30 / 30 | on=1、1/50/50 |
| 1 | LShift(4,0)、Z(4,2) | 150(1.50mm) / rt=0 | 150 / 150 | on=0、50/50 |
| 2 | Q(2,1)、E(2,3) | 150(1.50mm) / rt=0 | 150 / 150 | on=0、50/50 |
| 空 | — | point=150 / withGlobal=1 / rt=0 | 150 | 1/50/50（常规键） |
| 无槽 | LCtrl(5,0) | — | 80(0.80mm) | 1/80/80（独立设置，不由槽解释） |

结论（**已由 E4 因果验证**）：**槽位 point → 两键触发点（0.01mm）；槽位 rt → 两键 RT 开关**；withGlobal=0 用槽值、1 疑为全局回退（空槽 withGlobal=1）。这解释了主文档 §7 中 A/D/LShift/Z/Q/E 的“特殊值”不是随机用户设置，而是 SOCD 槽配置的结果。UI 展示/恢复基线时须同时考虑槽位与 travel/RT 的联动（避免只恢复 travel 而槽 point 不同步）；**SOCD 管理键（槽 0/1/2 的 6 个键：A/D/LShift/Z/Q/E）建议跳过独立 travel/RT 编辑**（优先级未确认，见 §1 表）。

## 5. 受控 E4：执行结果（**已获 lead 批准并执行；全部恢复**）

**结果（2026-12-20 13:5x）**：脚本 `rs7-advanced-e4.mjs --execute`，exit 0，**ALL_OK=true**；共 **500 帧**（TX/RX）；基线/结果：`rs7-advanced-e4-baseline.json`、`rs7-advanced-e4-result.json`。

| 步骤 | TX（32B 有效部分） | 设备响应（RX） | GET 结果 | 全量 diff | 恢复 |
| --- | --- | --- | --- | --- | --- |
| A point 30→40 | `03 96 20 00 00 03 00 05 00 00 28 00 01 03 03 03 01 00` + 14×00 | ① 回显 TX（ACK）② `02 96 20 00 00 01 00 05 00 00 28 ...`（新槽值）③ `02 96 0d ...`（travel buffer 推送，逐 chunk） | slot0 raw=`02 96 20 00 00 01 00 05 00 00 28 00 01 03 03 03 01 00`（仅 point 30→40） | travel：仅 A(3,1)/D(3,3) **30→40**；RT：diff=[]；keymap：layer0 diff=[] | `03 96 20 00 00 03 00 05 00 00 1e 00 01 03 03 03 01 00` → 回显+推送 `02 96 20 ... 1e`；GET/diff=[] |
| B rt 1→0 | `03 96 20 00 00 03 00 05 00 00 1e 00 00 03 03 03 01 00` + 14×00 | ① 回显 TX ② `02 96 20 00 00 01 00 05 00 00 1e 00 00 ...`（rt=0）③ `02 96 0e ...`（RT buffer 推送） | slot0 raw=`02 96 20 00 00 01 00 05 00 00 1e 00 00 03 03 03 01 00`（仅 rt 1→0） | RT：仅 A(3,1)/D(3,3) **on 1→0**（release/press 仍 50/50）；travel：diff=[] | `03 96 20 00 00 03 00 05 00 00 1e 00 01 03 03 03 01 00` → 回显+推送；GET/diff=[] |

- 关闭并重开 HID 后：slot0 与基线一致、travel diff=[]、RT diff=[]、layer0 一致（**FINAL_MATCHES_BASELINE=true**）；无重枚举。
- **结论**：① SET 帧字段顺序/偏移与 vS.create 一致（`00 <mode> <id> <point_hi> <point_lo> <withGlobal> <rt> <key1Row> <key1Col> <key2Row> <key2Col> <layer>`）；② ACK=回显整条 TX，随后主动推送新槽值 `02 96 20 ...` 及受影响键的 `02 96 0d`/`0e` 通知（读方应以 GET 为准）；③ 写后即时生效、无需 save；④ **不改 keymap**（layer0 diff=[]）；⑤ **槽 point↔键 travel、槽 rt↔键 RT on 联动确认**；⑥ 恢复即时、重开保持。
- **未做/未测**：不改 mode/id/key1/key2/layer（换绑、清空）；未测直接对 SOCD 键写 travel/RT（03 96 03/07）是否被槽覆盖 → 列为未知项；未测 RS/OKS/AKS/MT/TGL/DKS 写入；未做断电/重启（仅 HID 重开）。

### 方案原文（已执行；供复核）

- 脚本：tools/atk-research/rs7-advanced-e4.mjs；默认运行（无参数）为 plan 模式（只读 GET 快照、校验基线、打印将发送帧，不写）；加 --execute 才写（批准后再运行）。
- 前置快照（写入文件 rs7-advanced-e4-baseline.json）：slots 0..19、travel 96、RT 96、deadband、layer0 192B、layerCount、F11/F12 keycode（不写 F11/F12，仅作护栏）。
- Step A（point，slot0 30→40）：TX = 03 96 20 00 00 03 00 05 00 00 28 00 01 03 03 03 01 00 + 14×00（32B）。等待回显/推送（记录 RX 全部帧）；GET slot0 → 期望 raw[9..10]=00 28、其余不变；GET travel：期望 A(3,1)/D(3,3) 30→40（若不变记录“point 不联动 travel”）；GET RT：期望不变；layer0 全量 diff=[]（keymap 不变）。恢复：TX 03 96 20 00 00 03 00 05 00 00 1e 00 01 03 03 03 01 00 + 14×00；GET slot0/travel/RT 回到基线（diff=[]）。
- Step B（rt，slot0 1→0）：TX = 03 96 20 00 00 03 00 05 00 00 1e 00 00 03 03 03 01 00 + 14×00（raw[12]=00）；GET slot0 仅 rt 变；GET RT：期望 A/D on 1→0（或记录无联动）；恢复 TX ... raw[12]=01；GET 全部回基线。
- Step C（可选）：不测清空（mode=0/id=255 语义未确认）、不改 key1/key2（避免改绑定）；若 A/B 全通过，后续可单独批准换键/清空。
- 异常处理：任一步 GET 不符/超时 → 立即回写 slot0 原帧（... 00 00 1e 00 01 03 03 03 01 00）；重试/重开 HID；仍失败则停止并记录（不发送 reset）；不写 keymap/磁轴其它键。
- 风险：slot0 为当前生效 SOCD（A/D）；改 point/rt 预期短暂改变 A/D 触发/RT（数秒内恢复）；测试时避免操作键盘；若固件按槽位立即生效，A/D 行为在测试窗口变化；不影响其他键。
- 待 E4 回答：SET 字段顺序是否与 vS.create 一致；ACK 是否=回显 TX + 推送 02 96 20 ...；是否联动 travel/RT；是否改 keymap；id 规则；写后是否需 save/重开保持。

## 6. 能做什么 / 不能确认什么 / 风险

- **现在可做（只读，无风险）**：SOCD 槽只读展示（20 槽 GET + 解码：mode 名称[RS/SOCD/SOCD_KEY1/SOCD_KEY2/SOCD_BALANCE/OKS/AKS_*]、key1/key2 键名、point、rt、withGlobal、layer）；DKS/MT/TGL 空槽检测（“未配置”）；把槽位与 travel/RT 关联展示（如“A/D 由 SOCD 槽 0 管理，触发点 0.30mm、RT 开”）；不写入、不改设备。
- **E4 已通过，可做的最小写**：仅改 point 或 rt（slot0 验证；可按同帧改其它已配置槽的 point/rt，保留 mode/id/键位/layer，但其它槽建议先只读）；**改 mode 或 key1/key2（换绑）风险更高**，建议另批；清空槽位语义未确认前不做；**SOCD 管理键（A/D/LShift/Z/Q/E）的独立 travel/RT 写入未验证是否被槽覆盖 → 建议 UI/服务层跳过这些键的独立编辑**（统一经槽 point/rt），若允许独立编辑则写后须 GET 校验与槽一致。
- **不能确认（本轮）**：RS/OKS/AKS 中文名与实际功能；SOCD 各模式（Last/Key1/Key2/Nature→2/3/4/5）在 RS7 上的实际按键行为（需人工按 A+D、Q+E 等验证）；point/rt 对 RS/OKS/AKS 是否同 SOCD；withGlobal 的精确语义（已配置槽 0/1/2 均 0，空槽 3..19 均 1；推测 1=回退全局，未验证）；SOCD 键直接写 travel/RT 的优先级（未测试）；固件是否把槽位视为唯一真相（HUB 本地模型 vs 设备）；MT/TGL/DKS SET 未验证（仅 GET 空槽）。
- **实现建议**：① 只读展示 SOCD 槽（20 槽 + 解码）与 DKS/MT/TGL 空槽提示；② 因 E4 通过，可提供“SOCD 槽 point/rt 编辑”（仅已配置槽、写前快照、写后 GET 校验、失败立即回写）；③ travel/RT 视图对 SOCD 管理键（A/D/LShift/Z/Q/E）应显示“由 SOCD 槽管理”并**跳过独立编辑**（优先级未确认，避免槽覆盖造成不一致）；④ mode/键位编辑与清空放第二阶段；⑤ UI 不显示未确认的中文名（直接显示 RS/OKS/AKS/SOCD 原名 + “说明待确认”），或经产品确认文案后再补。

## 7. 证据与脚本

- tools/atk-research/rs7-advanced-extra.mjs：只读采集 slots 0..19 + DKS 0..19 + MT/TGL 0/1/20/21/39 → rs7-advanced-observations.json。
- tools/atk-research/rs7-advanced-e4.mjs：E4 方案脚本（plan 只读；--execute 待批准）。
- 静态：useDevice.js vS@402239、u1@397193、ih@399365、or 高级方法 @423k-432k、_getAdvancedKeyActions/_processAdvancedKeyActions@128k/432k、SOCD_MAP/AKS_MAP@96017、keyClass 映射@117360；static/bykb-advanced-keys.util-BfvtGi-i.js（枚举：MACRO/MT/TGL/DKS/RS/SOCD/OKS/AKS/GAMEPAD；SOCD 角色 Last/Key1/Key2/Nature；键 0/1/2/3 映射到 mode；SOCD 槽合并逻辑）。
- E4 证据：tools/atk-research/rs7-advanced-e4-baseline.json（写前快照）、rs7-advanced-e4-result.json（500 帧 + 结果）、rs7-advanced-e4-plan.json（方案）；脚本 rs7-advanced-e4.mjs（默认 plan 只读；--execute 已执行）。
- E4 后最终只读复核：slot0 raw 与基线一致（`02 96 20 00 00 01 00 05 00 00 1e 00 01 03 03 03 01 00`）、travel A/D=30、RT A/D=1/50/50、keymap F11/F12=00 44/00 45；设备 2000Hz；**仅 slot0 point/rt 两次写入并恢复**；未改 mode/id/key1/key2/layer、keymap、其它键、未 reset。
