# 状态（STATUS）

| 字段 | 内容 |
| --- | --- |
| 当前阶段 | S2 完成（S0/S1/S2 已交付） |
| 更新时间 | 2026-12-16 |
| 阶段结论 | 通过：骨架 + 设计系统 + 高保真 Mock UI 全部落地并实测 |
| 下一阶段 | S3 Mock 服务与 IPC（等负责人确认后开始） |

## 各阶段实测结果

| 阶段 | 交付 | 实测 |
| --- | --- | --- |
| S0 | Electron + electron-vite + React + TS 骨架；node-hid 只读枚举；启动自检 | typecheck/lint/test/build 通过；Electron 与 Node 两路各枚举 23 个 HID interface |
| S1 | 语义 token（浅/深）、11 个定制 UI 原语、主题机制 | 双主题截图一致性检查通过；组件全部走自有 token |
| S2 | 7 个页面、Mock 状态闭环、26 张双主题截图 | 1280×800 / 1440×900 / 1920×1080 截图产出；写入状态（pending/success/mismatch/error）可演示 |

## 本阶段验证命令（真实结果）

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过（0 error） |
| `pnpm lint` | 通过（0 error） |
| `pnpm test` | 通过（4/4） |
| `pnpm build` | 通过；renderer 1,433.99 kB / CSS 52.78 kB |
| `pnpm smoke` | `SMOKE_OK`，crashed=false |
| `pnpm hid:enum-electron` | 通过，23 个只读接口 |
| `pnpm capture` | 26 张截图写入 docs/screenshots |

## 文档

- 计划与验收：`docs/S0-PLAN.md`
- 设计系统：`docs/S1-DESIGN-SYSTEM.md`
- Mock UI：`docs/S2-MOCK-UI.md`
- 硬件日志：`docs/HARDWARE-TEST-LOG.md`
- 只读枚举快照：`docs/reference/s0-hid-enum-electron.json` / `s0-hid-enum-node.json`

## 远端同步

| 项 | 值 |
| --- | --- |
| 远端 | `git@github.com:MrLongK/unified-device-control.git`（origin / main） |
| 认证 | SSH ed25519（指纹 `SHA256:XR2601zX0/TnedzRmmzlxzOwzhrq6fvGwjiezqazhsg`） |
| 首推验收 | 远端 `refs/heads/main` = `d6c44c0ee680e0c8288f6de0dbe36aa36ef2805f` = 本地 HEAD；upstream 已绑定 |
| 维护约定 | 每次修改用 `E:\Pro\Git\cmd\git.exe` 提交并 push；不推 `_toolchain/`、`node_modules/`、`out/` |

## 环境性约束（沿用 S0 结论）

1. 启动 Electron 前必须 `unset ELECTRON_RUN_AS_NODE`。
2. Node 不在系统 PATH，pnpm 脚本需注入 DSH 运行时 Node 目录。
3. pnpm 11 配置在 `pnpm-workspace.yaml`（`allowBuilds` / `storeDir`），store 在工作区 `_toolchain/pnpm-store`。
4. electron 二进制经 npmmirror 镜像下载；无 MSVC，node-hid 走 N-API 预编译。
5. 本地 Git 为 `E:\Pro\Git`（PortableGit 2.56.1，官方 sha256 校验）；所有提交使用该 git。
