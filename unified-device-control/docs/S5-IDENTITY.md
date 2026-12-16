# S5 · 型号身份与能力注册

> 依据 v2.0 §7.2 型号识别、§10 阶段 S5。退出条件：共享 VID 不误判；未知设备只读。

## 1. 目标

- 型号规则数据化，逐条注明证据来源、置信度、排除条件。
- 身份解析：0/1/多候选分别给出 unknown / identified / ambiguous，**多候选绝不自动选第一条**。
- 用户选择持久化（本地 JSON），选择仅代表身份，不授予写权限。
- Capability Registry 只登记已验证能力；无协议证据的型号保持空能力、只读。

## 2. 规则（device-definitions 等价物：`electron/main/identity/rules.ts`）

| modelId | 匹配条件 | 置信度 | 证据 |
| --- | --- | --- | --- |
| `atk.aero-rs7-rgb` | 0x373b / 0x1044 / product 含 "ATK RS7 RGB" | medium | S0 只读枚举（VID/PID/product/manufacturer "ATK GEAR"） |
| `atk.mouse-8k-receiver` | 0x373b / 0x101b / product 含 "ATK Mouse 8K Dongle" / ≥4 接口 | low | S0 只读枚举（10 个接口）；**具体鼠标型号待负责人确认** |
| `atk.horizon` | 0x373b / 0x120c / product 含 "ATK Horizon" | low | S0 只读枚举 |

规则只使用只读枚举可得字段（VID/PID/产品名/接口 usage）；**不包含任何猜想的协议、固件或能力声明**。同一 VID 0x373b 被三款设备共用，因此全部规则联合 PID + 产品名。

## 3. 解析语义

| 命中 | status | 行为 |
| --- | --- | --- |
| 0 条 | `unknown` | 只读，不做探测性写入 |
| 1 条 | `identified` | 保留候选置信度；**仍只读**（未验证能力） |
| ≥2 条 | `ambiguous` | 必须由用户选择；禁止写入；`modelId` 为空 |
| 用户已选 | `confirmed` | 记录所选 modelId；仍需协议证据才能读写 |

选择存于 `userData/identity-selections.json`（不记录原始 HID 报文，不上传）。

## 4. Capability Registry（本阶段诚实口径）

- 真实型号当前 **没有** 经握手/抓包验证的能力，因此 `capabilities` 为空，UI 显示「无登记能力」。
- 不声明 DPI/回报率/触发点等范围；这些必须等 S6 的协议证据与回读验证。
- Mock 设备的 Ability 仍由 S3 Mock 服务提供，与真实身份完全分离（两条链路不混用）。

## 5. IPC 与 UI

| 通道 | 载荷 |
| --- | --- |
| `identity:map` | → `IdentityResult[]`（含 candidates/evidence/note/readOnly） |
| `identity:select` | `{deviceKey, modelId}` → 校验候选集后持久化并返回结果 |

设备库页新增「真实 HID 设备」区块：设备键、身份状态徽标（已确认/已识别/需选择/未识别）、候选与置信度、证据行；「选择型号」用 Dialog 展示候选（不预选、不自动提交）。

## 6. 实测结果（`pnpm identity:map`，本机真实枚举）

| 设备键 | 结果 |
| --- | --- |
| hid:373b:1044:atk-rs7-rgb | identified · atk.aero-rs7-rgb · medium |
| hid:373b:101b:atk-mouse-8k-dongle | identified · atk.mouse-8k-receiver · low（鼠标型号待确认） |
| hid:373b:120c:atk-horizon | identified · atk.horizon · low |
| hid:0b05:19af:aura-led-controller | unknown · 只读 |
| hid:2717:5086:redmi | unknown · 只读 |
| hid:5e2a:71b4:hid-vhf-driver | unknown · 只读 |

全部结果 `readOnly: true`，未打开任何接口。

## 7. 测试与门禁

| 项 | 结果 |
| --- | --- |
| `pnpm test` | **38/38**（新增身份解析/持久化 8 项：单一候选、同 VID 不同 PID、未知、多候选歧义 + 选择、选择失效、产品名不命中、批量、持久化） |
| typecheck / lint / build | 通过（main 39.9 kB / preload 8.8 kB / renderer 1,417 kB） |
| `pnpm identity:map` | 6 设备：3 identified / 3 unknown，全部只读 |

## 8. 限制与停止点

- 规则证据仅来自设备自报描述，置信度 low/medium；**未做握手验证**（合同禁止无证据的探测性命令）。
- 真实型号能力为空；不会因 VID/PID 匹配就声明支持。
- 进入 S6（第一款真实设备读写回读）需要：负责人指定样机（型号/固件/连接方式）+ 协议证据（官方文档或可审计抓包）+ 可恢复的写入方案。缺少任一项即保持只读。
