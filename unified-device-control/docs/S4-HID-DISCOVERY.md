# S4 · 真实 HID 只读发现

> 依据 v2.0 §7.1 HID 发现、§10 阶段 S4。本阶段只做只读枚举、聚合与插拔差集，不打开接口、不发送任何报文。

## 1. 目标与退出条件

- 异步枚举真实 HID 接口，保留多 interface 映射。
- 按物理设备聚合（VID/PID 只作筛选线索，不单独判定品牌/型号）。
- 插拔差集事件（新增/移除）。
- 只读诊断 UI 与设备锁机制。
- 退出条件：真实设备只读列表 + 插拔状态更新。

## 2. 实现

| 文件 | 职责 |
| --- | --- |
| `electron/main/hid/records.ts` | `devicesAsync()` 异步枚举，产出含运行时 `path` 的内部记录（path 仅在 Main 使用） |
| `electron/main/hid/discovery.ts` | 设备键生成、按物理设备聚合多 interface、差集计算 |
| `electron/main/hid/watch.ts` | `HidWatcher`：扫描去重、4s 轮询兜底、差集事件、快照 |
| `electron/main/device/locks.ts` | `InterfaceLockManager`：设备级互斥（S6 事务使用，S4 仅登记/展示） |
| `electron/main/ipc.ts` | `hid:discovery` / `hid:refresh` / `events:hid-changed` |
| `src/renderer/src/pages/settings.tsx` | 「真实 HID 只读发现」卡片：设备/接口/锁定统计、接口 usage 列表、事件提示 |

设备键规则：`hid:<vid>:<pid>:<product-slug>`；无产品名回退 serial，再回退 unknown；同名同 VID/PID 多实例追加 `#n` 防冲突。

## 3. IPC（全部 Zod 校验）

| 通道 | 载荷 |
| --- | --- |
| `hid:discovery` | 无参数 → `HidDiscoverySnapshot`（devices/interfaceCount/locks/warnings，**无 path**） |
| `hid:refresh` | 无参数 → 立即扫描并返回快照 |
| `events:hid-changed` | `{reason: added|removed, deviceKeys, at}` |

## 4. 实测结果（2026-12-16，本机）

`pnpm hid:discover`（Electron Main 内真实执行）：

| 指标 | 结果 |
| --- | --- |
| HID 接口总数 | **23** |
| 聚合后物理设备 | **6** |
| 典型聚合 | ATK Mouse 8K Dongle 合并 **10** 个 interface；Redmi 电脑音箱 2 个；AURA LED 1 个；其余各 1–3 个 |
| 只读声明 | `readOnly: true`，全程未 open / 未写 Feature/Output Report |
| 原始快照 | 本地证据：`docs/reference/s4-hid-discovery.json`（含设备键与 usage；路径字段不下发） |

S0 已知事实仍然成立：同一 VID `0x373b` 出现在 ATK 鼠标接收器、RS7 RGB 键盘与 Horizon 上，因此型号识别必须联合 PID/Usage/interface/产品名与握手证据（S5）。

## 5. 限制（如实记录）

- **Windows 设备到达/移除通知未接入**：本机没有可编译原生模块（无 MSVC），Electron 无对应 API；因此按合同 §7.1 采用 **4s 定时枚举差集兜底**。插拔事件在 4s 内可被观测，但不是内核级通知。
- 聚合键依赖产品名；同名多实例用序号区分，重插后序号可能变化（S5 型号识别不受影响，但展示层需容忍键变化）。
- 仅只读；未验证任何真实设备能力。

## 6. 测试与门禁

| 项 | 结果 |
| --- | --- |
| `pnpm typecheck` / `pnpm lint` | 通过 |
| `pnpm test` | **30/30**（新增 HID 分组/差集 4 项、设备锁 4 项） |
| `pnpm build` | 通过（main 36.46 kB / preload 8.42 kB / renderer 1,353 kB） |
| `pnpm smoke` | `SMOKE_OK` |
| `pnpm hid:discover` | 23 接口 → 6 设备 |

## 7. 下一步（S5）

S5 型号身份与能力注册：`device-definitions/` 规则（VID+PID+Usage+interface+产品名+握手证据联合判定、置信度、多候选要用户选择）、Capability Registry、未知设备只读。需要负责人确认样机型号/固件后才能把真实设备从「只读发现」推进到「已识别」。
