# 跨品牌设备适配系统 · 文档索引（2026-12-21）

> 对应任务书：《KM HUB 跨品牌设备适配系统 — 完整实施任务书 V1.0》。基线 HEAD `0d948dd`；新安装包 `bb1171d0…`（见 `docs/BUILD-RELEASE.md` §6.14）。
> 所有文档为工程事实记录；**模拟/虚拟成功与真机验证严格分开**，未实测项一律标注。

| 文档 | 内容 |
| --- | --- |
| [00-project-audit.md](00-project-audit.md) | 第一阶段项目审计：现状（已完成/部分/未开发）、文件:行号证据、与 12 项验收标准的差距、风险、模块划分与实施顺序 |
| [01-architecture.md](01-architecture.md) | 资料库/Brand/Protocol/Model/Adapter/Registry/统一服务/门控/契约/IPC/CLI 的结构与数据流 |
| [02-virtual-and-fault-injection.md](02-virtual-and-fault-injection.md) | 虚拟设备 Provider、协议模拟器、故障注入矩阵、开发者测试台（adapterLab）与实跑结果 |
| [03-hub-research.md](03-hub-research.md) | 官方 Hub 研究模块：安全边界、静态分析提取项、A–D 证据分级、真实 `hub.atk.pro` 只读实跑报告 |
| [04-catalog-release-security.md](04-catalog-release-security.md) | 签名目录更新：Ed25519 验签、sha256/size、版本/兼容、回滚、审计、威胁模型与“可执行适配器明确不开放” |
| [05-acceptance-report.md](05-acceptance-report.md) | 最终验收报告：12 项标准逐条对照、测试/冒烟/打包结果、未验证项与风险、交付判定 |

## 快速命令

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build      # 门禁
pnpm adapter-platform:smoke  # 适配平台 headless smoke（29 检查；真实只读 + 虚拟；临时 userData）
pnpm adapter-lab:ui-smoke    # 适配器测试台 UI smoke（32 检查；真实窗口；不写真实设备）
pnpm ui:routes-smoke         # 15 路由（含 adapterLab）
pnpm keyboard:ui-smoke       # RS7 设备详情/回报率/灯光只读回归
pnpm hub:research -- --brand=ATK --model=RS7 --hub-url=https://hub.atk.pro/ --hub-research-out=<dir>
```

## 数据与边界速览

- **资料库**：`resources/adapter-catalog/catalog.json`（4 品牌 / 7 型号 / 6 协议族）+ `virtual-profiles.json`（5 虚拟档案）——独立数据文件，严格 Zod + 交叉引用校验；**真实验证等级仍由本地证据决定，资料库/远程目录不能声明 L3/L4**。
- **真实 vs 虚拟**：真实设备只来自本机 HID 枚举 + 身份解析；虚拟设备只在 `VirtualDeviceProvider` 内存态（`virtual:*` 键），永不进入 `showcase/identity/catalog/profiles/presence/identity-selections/adapter-authorizations`。
- **真实写入**：仅 `level≥L3 && write && access=read-write` 且属于统一标量 API 的能力；当前真实环境唯一可写标量 = RS7 `keyboard.polling_rate`，经既有 `KeyboardControlService`（E3/E4 门禁、串行队列、写→回读→失败恢复）代理。COMPX 鼠标、QMK/VIA 参考型号真实读写**不开放**。
- **虚拟写入**：仅内存 + 虚拟日志；结果带 `source:'virtual', simulated:true`，UI/文档明确“不代表真机验证”；不写真实证据/配置/目录。
- **远程代码**：任何 GitHub 资源/目录更新都**不执行**；可执行适配器本平台不开放（见 04）。
