# S3 · Mock 服务与 IPC

> 依据 v2.0 §3 架构与安全边界、§6 核心接口、§9 写入事务、§10 阶段 S3。S3 只把"设备读写"接到 Main 进程的 Mock 服务，不触达真实 HID。

## 1. 目标与退出条件

- typed preload API：`window.deviceAPI` 只暴露固定方法。
- IPC 全部经 Zod 校验（参数与返回值）。
- MockTransport / MockAdapter / Capability Service / Device Registry 分层落地。
- 设备状态事件（写入成功、连接/断开）推送到渲染层；渲染层不再依赖内存 Mock。
- 模拟读写与失败（回读不一致、超时、只读/未验证拒绝）可测试。

## 2. 链路

```
Renderer（pages / device-store）
  │ window.deviceAPI（preload，contextBridge）
  ▼
Main IPC（handlers，Zod parse）
  ▼
CapabilityService（写入事务 + 设备锁 + 事件）
  ▼
MockAdapter（鼠标 / 键盘能力定义与读写）
  ▼
MockTransport（内存态、延迟、场景注入）
```

文件：
- `electron/shared/contracts.ts`：设备/能力/写入结果/事件/场景的 Zod schema 与 IPC 通道常量。
- `electron/main/mock/transport.ts`：MockTransport（ok / mismatch / timeout 三场景）。
- `electron/main/mock/adapters.ts`：能力定义与读写适配（鼠标 3 项、键盘 5 项，含未验证/只读项）。
- `electron/main/mock/registry.ts`：虚构设备目录（`mock:nova-x1`、`mock:aero-75`）。
- `electron/main/capability/service.ts`：读取、写入事务、设备锁、事件发射、场景与连接控制。
- `electron/main/ipc.ts`：窄化 handler + 事件广播。
- `electron/preload/index.ts`：typed API（含 `onDeviceChanged` 返回取消订阅函数）。
- `src/renderer/src/state/device-store.tsx`：IPC 驱动的设备状态仓（拉取设备/能力/数值、订阅事件、写入动作）。

## 3. IPC 通道（全部固定、Zod 校验）

| 通道 | 方向 | 载荷（schema） |
| --- | --- | --- |
| `devices:list` | invoke | 无参数 → `DeviceSummary[]` |
| `devices:get` | invoke | `{deviceKey}` → `DeviceDetail` |
| `capabilities:list` | invoke | `{deviceKey}` → `Capability[]` |
| `capability:read` | invoke | `{deviceKey, capabilityId}` → `CapabilityValue` |
| `capability:write` | invoke | `{deviceKey, capabilityId, value: number|boolean}` → `WriteAndVerifyResult` |
| `events:device-changed` | send | `DeviceChangedEvent`（Zod 校验后广播） |
| `mock:set-scenario` / `mock:get-scenario` | invoke | `ok|mismatch|timeout` |
| `mock:set-connected` | invoke | `{deviceKey, connected}` |
| `window:control` | invoke | `minimize|toggle-maximize|close` |
| `app:info` / `diagnostics:hid-snapshot` | invoke | 只读诊断（node-hid 枚举） |

## 4. 写入事务（合同 §9.1 落地）

1. 设备存在性与连接状态校验（不存在/断开 → `DEVICE_NOT_FOUND`）。
2. 能力存在性 + 可写 + 已验证校验（只读/映射/未验证 → `DEVICE_NOT_VERIFIED` 拒绝，不进入锁）。
3. 数值归一化：clamp 到 min/max → 按 step 取整 → 或校验 options 命中（失败 → `WRITE_REJECTED`，锁外返回）。
4. 获取**设备级互斥锁**（同一 deviceKey 的写入串行）。
5. 读当前值（before）→ 写入 → 等待 80ms → 回读（readback）→ 归一化比较。
6. 一致 → `status=verified` 并发 `value-changed` 事件；不一致 → `status=mismatch` + `READBACK_MISMATCH`（保留设备原值）。
7. 超时/传输错误 → `status=error` + `PROTOCOL_TIMEOUT` 等；`finally` 释放锁。

错误码与契约一致：`DEVICE_NOT_FOUND / DEVICE_AMBIGUOUS / DEVICE_NOT_VERIFIED / INTERFACE_BUSY / PROTOCOL_TIMEOUT / WRITE_REJECTED / READBACK_MISMATCH`。

## 5. 场景模拟

- `ok`：写入生效，回读等于目标。
- `mismatch`：设备静默忽略写入（值不变），上层回读发现不一致。
- `timeout`：写入等待 1.5s 后返回超时，不改变设备值。
- 设置页可切换场景；设备连接开关会发出 `connected/disconnected` 事件并刷新侧栏。

## 6. 安全边界（本阶段实测口径）

- Renderer 只调用 `window.deviceAPI`，无 `electron`/`node-hid`/Node API 依赖（ESLint 规则强制，构建通过）。
- 所有 IPC 载荷在 Main 侧 `z.parse`；事件在广播前再校验。
- Mock 服务不打开任何 HID 接口；`diagnostics:hid-snapshot` 仍为只读枚举（真实设备 23 interface）。
- 虚构设备/能力/数值不对应真实型号，不构成支持声明。

## 7. 验证结果（真实执行）

| 项 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | 22/22 通过（契约 7、页面数据 4、能力服务 11） |
| `pnpm build` | 通过（main 28.54 kB / preload 6.49 kB / renderer 1,347 kB） |
| `pnpm smoke` | `SMOKE_OK`，crashed=false |
| `pnpm capture` | 26 张双主题截图按 IPC 数据渲染（设备/能力/回读值均来自 Main） |

能力服务用例覆盖：写入成功、回读不一致、超时、只读/未验证拒绝、越界/非档位拒绝、step 归一化（1633→1600）、未连接、并发串行、布尔能力。

## 8. 已知限制 / 下一步（S4）

- 配置档案仍为页面内存态（未落库）；SQLite 持久化按计划在后续阶段接入。
- 键盘参数为整机级；逐键矩阵与真实布局待 S6。
- 按键映射只读展示；写入语义未验证前不开放。
- 下一阶段 S4：真实 HID 只读发现（异步枚举、多 interface、插拔差集、设备锁、只读诊断）。
