# S6 主线冻结记录（2026-12-19，原冻结决定已被取代）

> **2026-12-19 更新**：负责人选择选项 B（恢复“自研统一控制”），本冻结决定解除。S6 恢复为主线，按 `docs/S6-R1-PLAN.md` 推进；真实设备 `writeAllowed=false` 仍保持，直到逐能力验证通过。以下为原冻结内容，仅作历史记录。

依据负责人《KM Hub 下一阶段方向与执行指令 v1.0》，第一阶段改为**路线 A：统一入口 + 原厂 Hub**。

- 本目录及 `electron/main/adapters/atk/*`、`electron/main/identity/evidence.ts`、`tests/compx-mouse-protocol.test.ts` 保留为路线 C（未来混合模式）的参考成果。
- **不再继续** S6 的协议写入实验与适配器扩展；真实设备 `writeAllowed=false` 保持不变。
- 本地取证材料（`tools/atk-probe/`、`tools/b-capture/`、原始 pcap）不进入公开仓库。
- 当前主线：`docs/ROUTE-A.md`。
