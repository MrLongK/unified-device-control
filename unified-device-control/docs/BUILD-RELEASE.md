# Windows 打包与发布记录（BUILD-RELEASE）

> 日期：2026-12-21（Asia/Shanghai）· 执行者：researcher（task-8 打包 spike；后续最终重打/修复/验收为后续任务）· 状态：**当前交付包为跨品牌设备适配平台包（HEAD `0d948dd`，sha256 `bb1171d0…`，资料库/统一适配器/虚拟设备与故障注入/统一服务/Hub 研究/签名目录更新/开发者测试台）— 见 §6.14；§6.13（`ddac0e9`，详情页 v2）、§6.12（`61ea212`，详情页 v1）、§6.11（`d6df615`，跨电脑设备隔离 + 独立功能页）、§6.10（`291d55a`，键盘改键/磁轴）、§6.9（`8605d38`）、§6.8（`f4a438e`）、§7 为历史记录。**
> 关联：[PLAN-REMAINING.md](PLAN-REMAINING.md) §4。产物位于 `release/`（已 gitignore，不入库）；构建日志在 `_toolchain/packaging-logs/`（本地忽略）。

## 1. 结论摘要

| 项 | 结果 |
| --- | --- |
| electron-builder | 已安装 **26.18.0**（devDependency；pnpm 11，工作区 store），安装耗时约 19s；未改现有 scripts，仅新增 `dist:*` |
| 解包构建（`--dir`） | 通过：`release/win-unpacked`，使用本地 `node_modules/electron/dist`（未下载 Electron zip），耗时约 15s |
| NSIS 安装包（最终交付） | 通过：`release/KM-Hub-Setup-0.1.0.exe`，**129,895,676 B**，sha256 `68ed315702e292041ea24591dc50140221fd0cdeb6aa77de134cb73bdd4e0fb9`（HEAD `291d55a`，干净工作树，含键盘改键/磁轴 + `packaging/installer.nsh` 卸载钩子；详见 §6.10）；旧 `ef154f2c…`/`e24b64cc…`（§6.8）/`72344fb5…`（§6.9）已被取代 |
| portable（可选，最终重打） | 产物已重打：`release/KM-Hub-0.1.0-portable.exe`，**115,348,016 B**，sha256 `548544e40e774f55288e6d364283348fbf81d2a5255d64807481518262a33a7c`；**运行时仍未验证**（见 §6.5；不纳入验收） |
| 打包版只读探针（`win-unpacked`，与 NSIS 同源 app.asar） | 通过：`--smoke`（SMOKE_OK，crashed=false）、`--hid-discover`（readOnly，6 设备/23 接口）、`--s6-keyboard-probe`（**2000 Hz**；灯光 effect=4/speed=127/RGB 255,0,0/brightness=100）；stderr 为空；**未改 rate** |
| 打包版 E4（键盘改键/磁轴） | 通过：`--keymap-e4 --confirm-write --e4-no-force` exit 0（8/8 步骤，finalDiff=[]；仅 F11/F12，恢复）；`--magnetic-e4 --confirm-write --e4-no-force` exit 0（8/8 步骤，finalDiff=[]；仅 F12 travel/RT + deadband，恢复）；E4 后只读复核与基线一致（§6.10） |
| 打包版 UI 只读（CDP） | 通过：设备详情含「改键/磁轴」页签；磁轴页全局/死区/触发点/快速触发/SOCD 只读 3 槽（A+D 平衡 0.30/快速触发 开；Shift+Z 1.50/关；Q+E 1.50/关）；网格 A/D 0.30 标“由 SOCD 设置管理”、Ctrl 0.80、F12 1.50；改键页层 1–4/网格/恢复本层默认；consoleErrors=[]（§6.10） |
| node-hid 原生模块 | 正确解包：`resources/app.asar.unpacked/node_modules/node-hid/**`；app.asar 64,961,022 B sha256 `da988484…` |
| 安装/卸载/自启动清理（新包） | **本轮未执行**（用户生产安装 `E:\Apps\KM HUB\KM Hub.exe` 运行中 + 真实 `%APPDATA%\KM Hub`；按 lead 指示不静默安装/卸载，避免覆盖用户目录/注册项）。NSIS 脚本与配置与 `8605d38` 相同、仅 app.asar 变化 → §6.9 的安装/卸载/自启动清理/重装验证仍有效（历史） |
| 签名 | **未签名**（无证书；`Get-AuthenticodeSignature` = NotSigned）；SmartScreen 可能提示，见 §8 |
| 未验证 | 新包的全新安装/升级/卸载/自启动清理（用户生产安装运行中，本轮跳过）、干净机器/新用户、交互式升级向导、多用户/per-machine、portable 运行时、托盘菜单真实点击、自动切换复验、UI 写入交互点击（仅只读 UI + app 层 E4）、`--hidden`/关闭到托盘本轮重跑（详见 §6.10 与 §8） |

## 2. 依赖与环境

| 项 | 值 |
| --- | --- |
| OS | Windows 11 10.0.26300（AMD64） |
| Node | v24.21.0（DSH 运行时 `C:/Users/32302/.dsh/dsh-runtimes/dsh-next-primary-runtime/dependencies/node/bin/node.exe`） |
| pnpm | 11.28.5（`node .../pnpm/bin/pnpm.mjs`；store `E:/Data/DSH-Work/Workspace-KM Hub/_toolchain/pnpm-store`） |
| Electron | 45.7.0（`node_modules/electron/dist`，已安装，未重新下载） |
| electron-builder | **26.18.0**（新增 devDependency；安装 258 个包；`pnpm add` 19s） |
| 打包相关配置 | `electron-builder.yml`（新增，sha256 `33edcc3a75c5753687d52d8160daf0e2c4c8557f1ee19c7981eccd6bbbce4957`） |
| 图标/资源 | `packaging/icon.ico`（sha256 `c036e8c63444e3dbd34fed09908300aa362127deea4c4eb6eae09be627c74c72`，106,883 B，7 帧：16/24/32/48/64/128/256）、`resources/tray-icon.png`（sha256 `f4dfc195949e1419dfdd5f4993f07ca529820d1d0f0c99c90523077dc1ed221b`，700 B，32×32） |
| 图标生成 | 既有 `scripts/generate-icons.mjs`（未改逻辑）生成 `build/icon.ico` 与 `resources/tray-icon.png`；因 `build/` 被 `.gitignore` 忽略，已把 `build/icon.ico` 复制为 `packaging/icon.ico` 并设 `directories.buildResources: packaging`（`packaging/` 不在 ignore 中，随仓库跟踪） |
| 镜像/缓存 | `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`；工具集缓存 `%LOCALAPPDATA%\electron-builder\Cache\`（`7zip@1.0.0`、`nsis-3.0.4.1`、`nsis-resources-3.4.1`，共约 17MB；本次未下载 winCodeSign——无签名不需要） |
| 依赖变更 | `package.json`：新增 `electron-builder: 26.18.0` 与 scripts `dist:dir` / `dist:nsis` / `dist:portable`（未改现有 scripts）；`pnpm-workspace.yaml`：`allowBuilds` 增加 `electron-winstaller: false`（仅 Squirrel.Windows 使用，本项目用 NSIS，明确跳过其构建脚本；否则 pnpm 11 报 `ERR_PNPM_IGNORED_BUILDS`）；`pnpm-lock.yaml` 由安装更新；`.gitignore` 增加 `release/` |

## 3. 打包配置（`electron-builder.yml`）

| 配置 | 值 | 说明 |
| --- | --- | --- |
| `appId` / `productName` | `com.kmhub.desktop` / `KM Hub` | productName 与现有 `userData=%APPDATA%\KM Hub` 一致 |
| `directories.output` / `buildResources` | `release` / `packaging` | 产物在 `release/`（gitignore）；图标在 `packaging/icon.ico` |
| `files` | `out/**`、`package.json`、`resources/**` | 仅运行所需；`docs/`、`tools/`、`_toolchain/`、`scripts/` 不进包 |
| `extraResources` | `resources/tray-icon.png` → `tray-icon.png` | 打包后位于 `process.resourcesPath/tray-icon.png`（与 `platform/tray.ts` 约定一致） |
| `electronDist` | `node_modules/electron/dist` | 复用本地 Electron 45.7.0，不触发 @electron/get 下载与离线 SHASUMS 校验 |
| `npmRebuild` | `false` | 不调用 node-gyp / install-app-deps（本机无 MSVC）；node-hid 使用 N-API 预编译 |
| `asar` / `asarUnpack` | `true` / `**/*.node`、`node_modules/node-hid/**` | node-hid 及全部 prebuilds 解包到 `app.asar.unpacked` |
| `win.target` | `nsis` x64 + `portable` x64 | 默认构建 NSIS；portable 为可选兜底（本次仅生成、未验证运行） |
| `win.icon` | `packaging/icon.ico` | 多尺寸 ICO（含 256） |
| `nsis.artifactName` | `KM-Hub-Setup-${version}.${ext}` | 产物名固定 |
| `nsis` | `oneClick: false`、`perMachine: false`、`allowToChangeInstallationDirectory: true`、桌面+开始菜单快捷方式、`shortcutName: KM Hub`、`deleteAppDataOnUninstall: false` | 每用户安装（`%LOCALAPPDATA%\Programs\KM Hub`）；卸载保留用户数据；不注册文件关联（非文件查看器） |
| `portable.artifactName` | `KM-Hub-${version}-portable.${ext}` | 可选绿色版 |
| 发布/自动更新 | 无 `publish` 配置 | 不发布、不自动更新；主程序更新策略见 PLAN §8 |
| 代码签名 | 无 | 无证书；electron-builder 日志 `no code signing certificate configured, signing is skipped` |

**新增 scripts**（不改现有 scripts）：`dist:dir` = `electron-builder --dir --win`；`dist:nsis` = `tsc --noEmit && electron-vite build && electron-builder --win nsis --x64`；`dist:portable` = `tsc --noEmit && electron-vite build && electron-builder --win portable --x64`。

## 4. 实施命令与结果

| 步骤 | 命令（工作目录 `unified-device-control/`） | 结果 |
| --- | --- | --- |
| 安装 | `node "$PNPM" add -D electron-builder@26.18.0` | 19s；+258 包；pool 首次返回 `ERR_PNPM_IGNORED_BUILDS: electron-winstaller@5.4.0`（exit 1）；`package.json` 已写入 devDependency |
| 放行/收敛 | 编辑 `pnpm-workspace.yaml` 增加 `electron-winstaller: false`；`node "$PNPM" install` | 0.65s，exit 0；lockfile up to date |
| 构建应用产物 | `node "$PNPM" build` | exit 0；`out/main/index.js`、`out/preload/index.js`、`out/renderer/` 于 **00:16:37** 生成（详见 §7 来源说明） |
| 解包构建 | `ELECTRON_BUILDER_BINARIES_MIRROR=… node "$PNPM" exec electron-builder --dir --win` | exit 0（00:17:19→00:17:34）；输出 `release/win-unpacked`；日志 `_toolchain/packaging-logs/dir.log` |
| NSIS 构建 | `ELECTRON_BUILDER_BINARIES_MIRROR=… node "$PNPM" exec electron-builder --win nsis --x64` | exit 0，完成于 **00:24:07**；下载 `7zip-win-x64.tar.gz`、`nsis-3.0.4.1.7z`、`nsis-resources-3.4.1.7z`（镜像，progress=100%）；日志 `nsis.log` |
| portable 构建 | `… electron-builder --win portable --x64` | exit 0，完成于 **00:31:49**；日志 `portable.log` |
| 测试回归 | `node "$PNPM" test`（安装后） | **28 文件 / 207 测试全部通过**（00:36，说明依赖安装未破坏测试） |

> 并发说明：工作树在整个过程中由其他成员并行修改（D1/波次二接线）；打包前 `git rev-parse HEAD` = `b627957`，`git status --porcelain` = 57 项未提交；`out/` 由我在 00:16:37 重建；之后 00:31:42 他人又重建了 `out/`。**本记录中 NSIS 安装包对应 00:16:37 的 `out/` 快照**（见 §7）。

## 5. 产物清单（第一批 spike 记录；最终包见 §6.10）

| 产物 | 路径 | 大小 | sha256 | 备注 |
| --- | --- | --- | --- | --- |
| NSIS 安装包 | `release/KM-Hub-Setup-0.1.0.exe` | 129,780,691 B（约 123.8 MB） | `ef154f2c255f3864d942d926e95c6d3f484e1faf0a22ef2bc13fc2ab0d35826d` | 未签名；x64；per-user |
| NSIS blockmap | `release/KM-Hub-Setup-0.1.0.exe.blockmap` | 135,832 B | — | 自动生成（差分更新元数据；当前未使用） |
| 解包目录 | `release/win-unpacked/` | 约 425 MB（当前目录为 00:31 重建版本） | — | `KM Hub.exe` 250,847,232 B；`resources/app.asar` 约 64 MB；`resources/app.asar.unpacked/node_modules/node-hid/**`；`resources/tray-icon.png` 700 B |
| portable | `release/KM-Hub-0.1.0-portable.exe` | 115,240,558 B（约 109.9 MB） | `afc2e8347b74bf4382b90682cdc73764fbccb676220c2d20d36f23d7b1fff9dc` | 未签名；**运行时未验证**；构建时 `out/` 可能已更新（§7） |
| builder 调试 | `release/builder-debug.yml` | ~6–8 KB | — | 构建元数据，不入库 |

**Exe 元数据**（`Get-Item ...VersionInfo`）：
- 内层 `win-unpacked/KM Hub.exe`：FileDescription `KM Hub`；ProductName `KM Hub`；ProductVersion `0.1.0.0`；CompanyName `GitHub, Inc.`（Electron 默认；`package.json` 无 `author`，electron-builder 日志有 `author is missed` 警告；本次未改 package.json 元数据字段，属外观项）。
- 安装包 `KM-Hub-Setup-0.1.0.exe`：FileDescription 为 package description；ProductName `KM Hub`；ProductVersion `0.1.0`；CompanyName 空。

## 6. 验证记录

### 6.1 解包版（`--dir`）只读探针（2026-12-20 00:22–00:23）

运行方式：`Start-Process` 重定向 stdout/stderr（`_toolchain/packaging-logs/probe.ps1`）；**必须先 `unset ELECTRON_RUN_AS_NODE`**（否则打包 exe 以 Node 语义运行，报 `KM Hub.exe: bad option: --…`，退出码 9——本次已踩到并修正）。日志：`_toolchain/packaging-logs/pkg-{smoke,hid-discover,s6-keyboard-probe}.{out,err}`。

| 探针 | 退出码 | 关键输出 |
| --- | --- | --- |
| `KM Hub.exe --smoke` | 0 | `SMOKE_OK={"url":"file:///E:/Data/DSH-Work/Workspace-KM%20Hub/unified-device-control/release/win-unpacked/resources/app.asar/out/renderer/index.html","crashed":false}` |
| `KM Hub.exe --hid-discover` | 0 | `"readOnly": true`、`"deviceCount": 6`、`"interfaceCount": 23`（设备含 ATK RS7 RGB、ATK Mouse 8K Dongle 等；stderr 中文因控制台代码页显示乱码，不影响解析） |
| `KM Hub.exe --s6-keyboard-probe` | 0 | `readOnly: true`；`reportRate: ok, hz: 1000`；`lighting: ok, effect: 4, speed: 127, color: 255/0/0, brightness: 100`；`adapterReportRate: ok, 1000` |

- `app.asar.unpacked` 检查：`release/win-unpacked/resources/app.asar.unpacked/node_modules/node-hid/` 存在，含 `prebuilds/HID-win32-x64/node-napi-v4.node` 及 `nodehid.js`/`package.json` 等；说明 node-hid 已正确解包并被加载（6 设备/23 接口即证）。
- `release/win-unpacked/resources/tray-icon.png` 存在（700 B）。
- **stderr 说明**：运行期间本机有开发实例（`electron . --remote-debugging-port=9333`，00:22:33 启动）并发占用同一 `%APPDATA%\KM Hub`，Chromium 报 `Unable to move the cache / Unable to create cache / Gpu Cache Creation failed`（0x5）；探针功能与退出码均正常。该错误在**无并发实例**时应消失——本次未在无并发实例下复测（未关闭他人开发实例），列为待复验项。

### 6.2 NSIS 静默安装（00:27 前后）

| 项 | 结果 |
| --- | --- |
| 命令 | `Start-Process 'KM-Hub-Setup-0.1.0.exe' -ArgumentList '/S' -Wait`（PS 脚本 `_toolchain/packaging-logs/install.ps1`） |
| 退出码 / 耗时 | `0` / 7,105 ms |
| 安装目录 | `%LOCALAPPDATA%\Programs\KM Hub\`（含 `KM Hub.exe` 250,847,232 B、`Uninstall KM Hub.exe` 264,523 B、`resources/`、`locales/` 等） |
| 快捷方式 | 桌面 `%USERPROFILE%\Desktop\KM Hub.lnk` = True；开始菜单 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\KM Hub.lnk` = True |
| 卸载项 | `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\6247cc0e-d08a-5a8f-bed7-0cc74add662e`：DisplayName `KM Hub 0.1.0`，DisplayVersion `0.1.0`，UninstallString `"…\Uninstall KM Hub.exe" /currentuser` |
| Run 键 | 与安装前一致：`AMDNoiseSuppression`、`Weixin`、`GameViewer`、`BitDock`；**无 KM Hub 项**（本快照未接开机自启动；最终包需按开关行为复验） |
| 文件关联 | 未注册（仅快捷方式与卸载项） |

### 6.3 已安装程序只读探针（00:27–00:28）

对 `C:\Users\32302\AppData\Local\Programs\KM Hub\KM Hub.exe` 执行同样三个探针（日志 `_toolchain/packaging-logs/installed-*.{out,err}`）：

| 探针 | 退出码 | 关键输出 |
| --- | --- | --- |
| `--smoke` | 0 | `SMOKE_OK={"url":"file:///C:/Users/32302/AppData/Local/Programs/KM%20Hub/resources/app.asar/out/renderer/index.html","crashed":false}` |
| `--hid-discover` | 0 | `"readOnly": true`、`"deviceCount": 6`、`"interfaceCount": 23` |
| `--s6-keyboard-probe` | 0 | `hz: 1000`、`effect: 4`、`adapterReportRate ok`；灯光字段与解包版一致 |

（同样出现并发开发实例导致的 Chromium cache stderr；功能正常。）

### 6.4 卸载与保留用户数据（00:28）

| 项 | 结果 |
| --- | --- |
| 命令 | `Start-Process '…\KM Hub\Uninstall KM Hub.exe' -ArgumentList '/S','/currentuser' -Wait`（`_toolchain/packaging-logs/uninstall.ps1`） |
| 退出码 / 耗时 | `0` / 4,072 ms（轮询至安装目录消失） |
| 安装目录 | `%LOCALAPPDATA%\Programs\KM Hub` 已删除（exists=False） |
| 快捷方式 | 桌面与开始菜单 `KM Hub.lnk` 均消失 |
| 卸载项 | HKCU Uninstall 下无 KM Hub 项 |
| Run 键 | 仍仅 `AMDNoiseSuppression`、`Weixin`、`GameViewer`、`BitDock`（无 KM Hub） |
| **用户数据保留** | `%APPDATA%\KM Hub` 存在；与安装前哈希完全一致：`profiles.json` `F6496BFA7FB49B7015D9F2EF671A93AE103CFB698EE3D243F29AD7469DB0DE67`（1355 B）、`catalog.json` `588016A3…233F`（925 B）、`identity-selections.json` `43633EFE…CA1`（116 B）、`device-presence.json` `BCAA5F6F…58A`（432 B）、`profile-backups/` 7 个文件；`app-settings.json` 安装前/卸载后均不存在（本快照尚未落盘设置） |

### 6.5 portable（未验证）

- 产物生成成功（见 §5）；用 PS 包装以 `--smoke` / `--hid-discover` 启动时，NSIS portable 桩退出码 0 但**未回传子进程 stdout/stderr**（输出文件 0 字节），且未观察到残留进程；因此**无法确认参数是否转发、应用是否真正完成自检**。为避免拉起 GUI 干扰并发的开发实例，未进一步做运行时/界面验证。**结论：portable 仅产物存在，未验证，不纳入验收**；如需支持便携版，须单独设计自启动/数据目录语义并实测。

### 6.6 签名与安全软件

- `Get-AuthenticodeSignature release/KM-Hub-Setup-0.1.0.exe` → `Status: NotSigned`（"is not digitally signed"）。无代码签名证书；electron-builder 日志多次 `no code signing certificate configured, signing is skipped`（含 exe、卸载器、elevate.exe 临时文件）。
- 未在带杀软拦截/企业策略的机器上测试；未验证 SmartScreen 实际提示界面（未签名 PE 通常触发"未知发布者"提示，属预期，需如实告知用户）。

### 6.7 测试回归

安装 electron-builder 后执行 `pnpm test`：**28 文件 / 207 tests 通过**（00:36，4.27s）。`pnpm build` 于 00:16 通过（tsc + electron-vite）。本次未重跑 lint（未改源码）。

### 6.8 最终包（HEAD f4a438e；已被 §6.9 取代）验收（2026-12-20 10:44–11:00）

> **状态：已被 §6.9 取代。** 本小节为第一轮最终包（HEAD `f4a438e`，无 NSIS 卸载清理钩子）：实测发现“自启动开启时静默卸载残留 `electron.app.KM Hub` Run 项”（§6.9 已修复并重打）。旧 sha `e24b64cc…` / portable `debac771…` 不再作为交付包引用；保留本节作为缺陷发现与修复前证据。

> 本批为**最终打包执行**（researcher，基于 lead 指定的稳定提交）。**未改任何源码/配置**；仅写入 `release/` 与本文件（及 gitignored 的 `_toolchain/` 日志/脚本）。未 commit/push（由 lead 提交）。

**构建信息**

| 项 | 值 |
| --- | --- |
| HEAD / 远端 | `f4a438e3fd2ce2fa6b4e1ac6e3f8fd8f55cc3e36`；`git ls-remote origin refs/heads/main` = 同值；`git status --short` = **0 项**（打包前/打包中/验证后均干净） |
| 门禁（10:44，`_toolchain/packaging-logs/final/`） | `typecheck` exit 0（日志空）；`lint` exit 0（仅 `$ eslint .` 一行）；`test` **40 文件 / 313 测试全部通过**；`build` exit 0 |
| out/ 输入 | `out/main/index.js`、`out/preload/index.js` 10:44:56；`out/renderer/index.html` 10:44:58（本次构建）；renderer assets：`index-CqmOI2mF.js` 1,716,193 B、`index-Hp8q21eP.css`、`measure-DpyjQND4.js`、`drag-measure-D_f0sxhq.js`、`layout-fetched-KYnTwY2n.js` |
| NSIS 构建 | `ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" node "$PNPM" exec electron-builder --win nsis --x64` → `NSIS_EXIT=0`；日志 `final/nsis.log`；安装包 mtime **10:45:54** |
| portable 构建（可选） | 同一镜像 + `--win portable --x64` → exit 0；日志 `final/portable.log`；产物 mtime **10:48:46** |
| 并发说明 | 打包期间 QA 的 i18n 实例以**临时 data-dir**（`%TEMP%/kmhub-qa-final/i18n`，`--hidden`，port 9333）运行，不占用真实 `%APPDATA%\KM Hub`，不影响本任务；我们的探针 stderr 为空（无 Chromium cache 报错）。10:48:51 有并发成员/负责人**再次重建 out/**：来自同一干净 HEAD，renderer asset 文件名/大小及 main/preload 大小与 10:44 构建一致；两个 exe 均已于此前完成（10:45:54 / 10:48:46），**产物不受影响** |
| 旧中间态包 | 被覆盖：NSIS `ef154f2c…`（129,780,691 B）→ 新 `e24b64cc…`；portable `afc2e834…`（115,240,558 B）→ 新 `debac771…`；旧 blockmap `0970af9f…` → 新 `41297ef0…`；**旧 sha 不再引用** |

**最终产物**

| 产物 | 大小 | sha256 | 备注 |
| --- | --- | --- | --- |
| `release/KM-Hub-Setup-0.1.0.exe` | **129,852,419 B**（约 123.8 MB） | `e24b64cc07ca4c94b54e83e2cafdf6ebb1f264a01b5485d9d8d87cdbdea4f859` | 未签名；x64；per-user；NSIS；ProductName `KM Hub` / ProductVersion `0.1.0`；sha256 经 `sha256sum` 与 `Get-FileHash` 双验一致 |
| `release/KM-Hub-Setup-0.1.0.exe.blockmap` | 135,956 B | `41297ef04e6af4d39631a69d9f00f4af1d5420cf3df313a516c93a8bee1755df` | 自动生成（差分更新元数据，当前未使用） |
| `release/KM-Hub-0.1.0-portable.exe` | **115,298,635 B** | `debac7711bddf71e0eb4cbb452a344810adfd0594a7d137312b0a2633370cb8a` | 未签名；由同一 out 重打；**运行时仍未验证**（§6.5；不纳入验收） |
| `release/win-unpacked/` | 约 425 MB | — | 当前为 portable 构建重建版（10:48）；`resources/app.asar` 64,627,780 B sha256 `54fc9f2a9e7c59931b6a5d0ca300f7baa304a311930c2f4c3116648f87271507`；内层 `KM Hub.exe` 250,847,232 B；`resources/tray-icon.png` 700 B |
| 已安装卸载器 | 264,501 B | — | 安装后位于 `%LOCALAPPDATA%\Programs\KM Hub\Uninstall KM Hub.exe`（仅安装时生成，win-unpacked 中无） |

**验证记录（实际运行；日志/脚本见 `_toolchain/packaging-logs/final/`）**

| 项 | 结果 |
| --- | --- |
| 环境前置 | 打包/安装/探针前 `Get-Process 'KM Hub'` / `electron` 无 KM Hub 窗口（无并发开发实例占用真实 `%APPDATA%\KM Hub`）；自启动测试前 Run 键仅 `AMDNoiseSuppression/Weixin/GameViewer/BitDock` |
| 静默安装 | `/S` exit 0，**7,103 ms**；安装目录 `%LOCALAPPDATA%\Programs\KM Hub`（含 `KM Hub.exe` 250,847,232 B、`Uninstall KM Hub.exe` 264,501 B、`resources/`、`locales/` 等）；桌面 `KM Hub.lnk`、开始菜单 `KM Hub.lnk` 创建；卸载项 `HKCU\...\Uninstall\6247cc0e-d08a-5a8f-bed7-0cc74add662e`（`KM Hub 0.1.0` / `0.1.0`，UninstallString `"…\Uninstall KM Hub.exe" /currentuser`）；Run 键无新增 |
| 安装版只读探针（临时 `--data-dir`，`unset ELECTRON_RUN_AS_NODE`） | `--smoke` exit 0：`SMOKE_OK={"url":"file:///C:/Users/32302/AppData/Local/Programs/KM%20Hub/resources/app.asar/out/renderer/index.html","crashed":false}`；`--hid-discover` exit 0：`readOnly=true`、**6 设备 / 23 接口**；`--s6-keyboard-probe` exit 0：`readOnly=true`、`reportRate hz=1000`、`lighting effect=4/speed=127/RGB 255,0,0/brightness=100`、`adapterReportRate=1000`；三次 **stderr 均为空**（无 Chromium cache 报错） |
| 托盘创建 / 正常启动（安装版，临时 data-dir，CDP 9566） | `TRAY_CREATED={"created":true,"iconPath":"C:\\Users\\32302\\AppData\\Local\\Programs\\KM Hub\\resources\\tray-icon.png","language":"zh-Hans"}`；`APP_READY={"hidden":false,"automationEnabled":true,"automationDevices":0,"pollMs":1000}`；主窗口 `visible=true / hwnd=152831842 / title="KM Hub · KeyMouse Hub"`；4 个 KM Hub 进程（main+gpu+utility+renderer），无 electron 进程 |
| 设置页与资源中心（安装版，CDP 实读 DOM） | 侧栏点「设置」→ 页面含：`外观`、`资源与更新`、`适配器`、`导入适配器`、`暂无适配器`、`检查更新`、`检查适配器更新`、`最近检查 12/20 10:51`、`状态 已是最新`、`版本 0.1.0`（i18n 第二批后的最终文案；新增文案已生效） |
| 安装版启动自动检查（真实网络） | 8s 后自动检查：临时 data-dir `client-state.json` `lastIndexOk=true`、`lastIndexOffline=false`、`lastIndexSha256=874d410e…`（与仓库 `resources/index.json` 一致）、`lastAdapterCheckAt` 已写；`updates/update-state.json` `lastCheckStatus=up-to-date`；`updates/` 仅 `update-state.json`（无 exe、无适配器授权文件）→ **未自动下载/未自动授权**。真实默认 data-dir 启动同样写入 `%APPDATA%\KM Hub\client-state.json`（lastIndexOk=true，10:56:47） |
| 关闭到托盘（默认 `closeToTray=true`） | 对安装版主窗口发 `WM_CLOSE`（`win.ps1 close -TargetPid 85424`）→ 2s 后主进程 `hwnd=0 / title 空 / visible=false`，**4 个进程仍存活**，CDP 页面仍可读 → 窗口隐藏到托盘、后台继续运行 |
| 托盘恢复（等效路径） | 关闭态启动第二实例（同 `--data-dir`）→ 第二进程 1,045 ms 内 exit 0；原进程窗口恢复 `visible=true / hwnd=152831842 / title="KM Hub · KeyMouse Hub"`（单实例锁 + `second-instance` → `showMainWindow`，与托盘 `onShow` 同一函数） |
| `--hidden` 启动（安装版，另一临时 data-dir，CDP 9567） | `APP_READY={"hidden":true,...}`；`TRAY_CREATED.created=true`；4 个 KM Hub 进程全部 `hwnd=0 / visible=false`（无可见窗口）；CDP 可访问页面；`Stop-Process` 清理后 0 进程 |
| `closeToTray=false` 真退出 | 设置页/IPC 置 `closeToTray=false`（`已保存`）→ `WM_CLOSE` → 进程数归 0（**干净退出**，无残留子进程） |
| 开机自启动（设置页真实点击，临时 data-dir） | 首次：开关 `aria-checked false→true`；`AUTOSTART_APPLY={"enabled":true,"ok":true,"openAtLogin":true,"error":null}`；Run 键新增 `electron.app.KM Hub = "C:\Users\32302\AppData\Local\Programs\KM Hub\KM Hub.exe" --hidden`（安装版 exe 路径 + `--hidden`）；`app-settings.json` `autoStart:true`。关闭：`AUTOSTART_APPLY={enabled:false,ok:true,openAtLogin:false}`；`aria-checked true→false`；Run 项消失；`autoStart:false` |
| 开机自启动启动同步（真实默认 data-dir） | 在 `autoStart=true` 落盘后重启安装版：启动日志 `AUTOSTART_SYNC={"ok":true,"openAtLogin":true,"error":null}`；设置页开关 `aria-checked=true`；随后点开关关闭 → Run 项清除、`autoStart:false`、`closeToTray:true` |
| 静默卸载（自启动**已关**，`/S /currentuser`） | exit 0，**4,074 ms**；安装目录删除（exists=False）；桌面/开始菜单快捷方式消失；HKCU Uninstall 无 KM Hub 项；Run 键无 KM Hub 项；`%APPDATA%\KM Hub` 保留且卸载前后哈希一致：`profiles.json` `D6608CA8…DCD6D`（842 B）、`identity-selections.json` `43633EFE…58CA1`（116 B）、`device-presence.json` `83483927…06233`（432 B）、`app-settings.json` `BE66D125…962D3`（241 B，`autoStart:false`）、`profile-backups/` 4 文件 |
| 静默卸载（自启动**开启**，专项验证） | **发现缺陷**：exit 0 / 4,082 ms；安装目录、快捷方式、卸载项均移除；但 **HKCU Run 仍残留 `electron.app.KM Hub = "…\KM Hub.exe" --hidden`（已删除的 exe 路径）**；`%APPDATA%\KM Hub\app-settings.json`（`autoStart:true`）保留。测试后已手工删除该 Run 值，并把真实 `app-settings.json` 的 `autoStart` 恢复为 `false`（保留默认设置文件；当前真实 `%APPDATA%\KM Hub` 无 KM Hub Run 项） |
| 清理 | 测试用 `%TEMP%\kmhub-final` 已删除；无 KM Hub 残留进程；Run 键无 KM Hub 项；截图/日志保留在 `_toolchain/packaging-logs/final/`（gitignored） |

**最终包未验证项 / 已知限制**

- **卸载不清理自启动 Run 项（自启动开启时）**：见上表；复现：安装 → 设置页开「开机启动」→ 确认 `HKCU\...\Run\electron.app.KM Hub` → 静默卸载 → Run 项仍在（指向已不存在的 exe）。影响：留一条失效启动项；若用户重装并启动（设置仍 `autoStart:true`）会再次注册。缓解/修复建议（未在本批实施，需改 `electron-builder.yml`/NSIS 配置并重打）：(a) NSIS `include` 自定义 `customUnInstall` 删除 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 值 `electron.app.KM Hub`；(b) 卸载前提示用户先关闭「开机启动」；(c) 应用启动时若检测运行中的 exe 与设置不一致则自愈。**本批按 lead 要求如实记录，未伪造通过**。
- 托盘图标真实鼠标点击/菜单项（显示/退出）仍未验证：本机通知区域被 BitDock 接管（QA 已记录）；等价路径（`second-instance` 显示、`closeToTray=false` 退出、`tray.test.ts` 8 项）已覆盖；托盘「退出」菜单未在安装版点击。
- 自动切换（前台应用切换）**未在安装版复验**：QA 已在开发构建 + 真实 RS7 + 真实前台切换验证（`PLATFORM-AUTOMATION.md` §10.2；本次未重跑写入设备）；安装版仅验证 `automationEnabled:true, automationDevices:0` 的默认启动状态与设置页/自动切换开关存在。设备保持只读探针（键盘 1000 Hz；未做写入）。
- 交互式安装向导、改安装目录、升级/降级/覆盖安装、干净机器/新用户、多用户/per-machine、杀软/SmartScreen 实际提示：未验证（同 §8）。
- portable 运行时：未验证（仅重打产物；§6.5）。
- `%APPDATA%\KM Hub\catalog.json` 在真实数据中不存在（本机真实数据未创建过目录分组；安装/卸载前后均 MISSING）——保留语义已由存在文件（profiles/identity/presence/app-settings/backups）证明。
- 本次真实 `%APPDATA%\KM Hub` 因自启动验证新生成 `app-settings.json`（默认值 + `autoStart:false`，241 B）与 `client-state.json/index-cache.json/updates/update-state.json`（资源检查状态）；其余既有文件未改（profile-backups 仍 4 文件）。
- 时间：11:00 前完成；6h 周期未实跑（8s 首次已在安装版实跑）；镜像构建未出现下载（工具集已缓存）。

### 6.9 最终包（含卸载清理自启动修复，HEAD 8605d38）验收（2026-12-20 11:15–11:25）

> **历史记录（`8605d38`，不含键盘改键/磁轴；已被 §6.10 取代）。** 本节保留安装/卸载/自启动清理/重装验证证据；其安装器机制在 §6.10 新包中未变（仅 app.asar 变化），故历史验证仍具参考效力。

> 本批为**修复并重打的最终包**（researcher，按 lead 批准）：修复 §6.8 实测缺陷“自启动开启时静默卸载残留 Run 项”；同时包含 lead 的 UI 修复（侧栏设备项进入各自设备页）。**变更范围仅**：`electron-builder.yml`（`nsis.include: packaging/installer.nsh`）、新增 `packaging/installer.nsh`（`customUnInstall` 删 Run 值）、`src/renderer/src/App.tsx`/`app/sidebar.tsx`（lead 的 UI 修复，已随提交 `8605d38`）与本节文档。**未改**其他源码/配置；未 commit/push（由 lead 提交）。

**修复内容（卸载清理自启动）**

- `electron-builder.yml` → `nsis.include: packaging/installer.nsh`。
- 新增 `packaging/installer.nsh`（纯 ASCII 注释，避免 NSIS 编码问题）：

  ```nsis
  !macro customUnInstall
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.KM Hub"
  !macroend
  ```

- 值名依据：安装版实测 `setLoginItemSettings` 写入 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 的值名为 `electron.app.KM Hub`（Electron 默认 `electron.app.<app name>`，app name = productName `KM Hub`），值数据 `"C:\Users\<user>\AppData\Local\Programs\KM Hub\KM Hub.exe" --hidden`。**仅删除该值**，不触碰其他 Run 项（实测 `AMDNoiseSuppression/Weixin/GameViewer/BitDock` 保持原样）。
- **值名绑定到应用名**：若未来改 `productName`/`app.name`，须同步修改 `installer.nsh` 中的值名（当前 `electron.app.KM Hub`）。
- 未改 NSIS 其他选项；未改 `deleteAppDataOnUninstall: false`（用户数据仍保留：`%APPDATA%\KM Hub` 的 `app-settings.json` 若 `autoStart:true` 在卸载后保留——重装并启动时启动同步会按用户设置重新注册 Run 项；若用户不重装，Run 项已被卸载器清除）。
- 预验证：先用 `f4a438e` 的 out/ + 新 `installer.nsh` 以独立产物名 `KM-Hub-PRETEST-0.1.0.exe` 做一次 NSIS 构建（`PRETEST_EXIT=0`，11:15），确认 `include`/宏可编译且卸载器体积由 264,501→264,546 B；随后按 `8605d38` 重打最终包并删除 PRETEST 产物。

**构建信息**

| 项 | 值 |
| --- | --- |
| HEAD / 远端 | `8605d3864ca6c120cd33c4c17b12535be0ba9a9f`（`fix(UI): 侧栏设备项进入各自设备页（详情设备统一取 activeDeviceKey）；NSIS 卸载清理自启动 Run 项；最终包验收记录`）；`git ls-remote origin refs/heads/main` = 同值；`git status --short` = **0 项**（构建/验证前后均干净） |
| 门禁（11:16–11:17，`_toolchain/packaging-logs/final-r2/`） | `typecheck` exit 0（日志空）；`lint` exit 0（仅 `$ eslint .`）；`test` **40 文件 / 313 测试全部通过**；`build` exit 0（`tsc --noEmit && electron-vite build`） |
| out/ 输入 | `out/main/index.js` 11:16:59（424,219 B）、`out/preload/index.js` 11:16:59（36,883 B）、`out/renderer/index.html` 11:17:01；assets：`index-KcV3GdG3.js` 1,716,228 B、`index-Hp8q21eP.css`、`measure-CRRfxefm.js`、`drag-measure-x4iSmbyq.js`、`layout-fetched-Z_J1PG4K.js`（相对 `f4a438e` 的 `index-CqmOI2mF.js` 变化来自 UI 修复） |
| NSIS 构建 | 镜像同前 + `node "$PNPM" exec electron-builder --win nsis --x64` → `NSIS_EXIT=0`（11:17:54 日志）；`nsis.log` 显示打包 `KM-Hub-Setup-0.1.0.exe` 与 blockmap；安装包 mtime **11:17:50**；无签名（跳过） |
| portable 构建（可选） | 同一镜像 + `--win portable --x64` → `PORTABLE_EXIT=0`；产物 mtime **11:20:42**；`win-unpacked` 由该构建重建（11:18:4x） |
| 并发说明 | 11:18:44–46 有并发成员/负责人再次重建 `out/`（同一干净 HEAD 8605d38；assets 文件名/大小与 11:16:59 构建完全一致）；NSIS 包（11:17:50）与 portable 的 `app.asar`（11:18:40）均早于该重建，**由 11:16:59 构建打包，产物不受影响**。11:18:57 第一轮默认 data-dir 启动 stderr 出现 15 行 Chromium cache 0x5（见下“stderr 说明”）；11:22:22 重装后启动复测 **0 行**。 |
| 旧包取代链 | `ef154f2c…`（spike）→ `e24b64cc…`（§6.8，f4a438e，无卸载钩子）→ **`72344fb5…`（本节，8605d38，最终交付）**；旧 sha 不再引用 |

**最终产物（当前 `release/`）**

| 产物 | 大小 | sha256 | 备注 |
| --- | --- | --- | --- |
| `release/KM-Hub-Setup-0.1.0.exe` | **129,851,192 B**（约 123.8 MB） | `72344fb59b25bf9ac0ab0fcb44b9780a5b3394da312e3ecc7505a17e5d17d9aa` | 未签名；x64；per-user；NSIS（含 `installer.nsh`）；mtime 11:17:50；ProductName `KM Hub` / ProductVersion `0.1.0`；sha256 经 `sha256sum` 与 `Get-FileHash` 双验一致 |
| `release/KM-Hub-Setup-0.1.0.exe.blockmap` | 135,998 B | `71b1bffcd17a6f7ac8b70d780513311503f142f77248f372f06bea0c11dbb5f9` | 自动生成（差分更新元数据，未使用） |
| `release/KM-Hub-0.1.0-portable.exe` | **115,299,441 B** | `3825cf2fcc2b78df843eefb7e7c1c9b7bc003bed2dddfeb995a4f79c87e87070` | 未签名；由同一 out 重打（mtime 11:20:42）；**运行时仍未验证**（§6.5；不纳入验收） |
| `release/win-unpacked/` | 约 425 MB | — | 当前为 portable 构建重建版；`resources/app.asar` 64,627,815 B sha256 `faeeb0983b914100d1961acf7b836a80a4d243f86084e8e27e991d89abf10a64`；内层 `KM Hub.exe` 250,847,232 B（ProductVersion 0.1.0.0，CompanyName GitHub, Inc.）；`resources/tray-icon.png` 700 B |
| 已安装卸载器 | 264,546 B | — | `Uninstall KM Hub.exe`（安装后；较 §6.8 的 264,501 B +45 B，来自 `customUnInstall`；win-unpacked 中无） |

**验证记录（实际运行；日志/脚本见 `_toolchain/packaging-logs/final-r2/`；临时数据目录 `%TEMP%\kmhub-final2` 已清理）**

| 项 | 结果 |
| --- | --- |
| 环境前置 | 无 KM Hub/electron 进程；安装目录不存在；Run 键仅 `AMDNoiseSuppression/Weixin/GameViewer/BitDock`；`%APPDATA%\KM Hub` 既有文件：profiles `D6608CA8…`、identity `43633EFE…`、device-presence `CCE051B7…`、app-settings `BE66D125…`（autoStart:false，241 B）、backups 4 |
| 静默安装（1st） | `/S` exit 0，**8,110 ms**；`%LOCALAPPDATA%\Programs\KM Hub`（`KM Hub.exe` 250,847,232 B、`Uninstall KM Hub.exe` **264,546 B**、resources/locales 等）；桌面+开始菜单快捷方式创建；卸载项 `6247cc0e-d08a-5a8f-bed7-0cc74add662e`（`KM Hub 0.1.0`）；Run 键无新增 |
| 安装版只读探针（临时 `--data-dir`） | `--smoke` exit 0（1,022 ms）：`SMOKE_OK={"url":"file:///C:/Users/32302/AppData/Local/Programs/KM%20Hub/resources/app.asar/out/renderer/index.html","crashed":false}`；`--hid-discover` exit 0（1,007 ms）：`readOnly=true`、**6 设备/23 接口**；`--s6-keyboard-probe` exit 0（1,007 ms）：`readOnly=true`、`reportRate hz=1000`、`lighting effect=4/speed=127/RGB 255,0,0/brightness=100`、`adapterReportRate=1000`；**三次 stderr 均为空** |
| UI 修复验证（侧栏设备项，安装版 CDP 实读） | 点侧栏「ATK RS7 · 已连接」→ 页面出现 `设备详情 / 返回 / ATK RS7 / 键盘 / 回报率 当前 1000 Hz / 灯光（原始值）只读 / 设备信息`；点「ATK Mouse 8K Dongle · 已连接」→ `设备详情 / ATK Mouse 8K Dongle / 鼠标 / 设备信息 / 上次发现 12/20 11:18`（此前旧版两项均进“设备”列表页；修复生效） |
| 设置页/资源中心（安装版） | 页面含 `外观/资源与更新/适配器/导入适配器/暂无适配器/检查更新/检查适配器更新/最近检查/状态 已是最新/版本 0.1.0`；启动 8s 自动检查真实网络：`%APPDATA%\KM Hub\client-state.json` `lastIndexCheckAt=2026-12-20T03:22:31.705Z`（11:22:31）、`lastIndexOk=true`、`lastIndexOffline=false`、`lastIndexSha256=874d410e…`（与仓库 index 一致）；`updates/update-state.json` `lastCheckStatus=up-to-date`；无自动下载/授权 |
| 自启动开启（设置页真实点击，默认 data-dir，CDP 9571） | 开关 `aria-checked false→true`；`AUTOSTART_APPLY={"enabled":true,"ok":true,"openAtLogin":true,"error":null}`；Run 键出现 `electron.app.KM Hub = "C:\Users\32302\AppData\Local\Programs\KM Hub\KM Hub.exe" --hidden`；`app-settings.json` `41A0033C…`（240 B，`autoStart:true`、`closeToTray:true`）；`TRAY_CREATED.created=true`、`APP_READY hidden=false` |
| 停止应用（保留 autoStart=true） | `Stop-Process` 主进程（84760）→ `kmhub=0`；设置已落盘；不修改 autoStart |
| **静默卸载（自启动开启，关键回归）** | `/S /currentuser` exit 0，**4,073 ms**；安装目录删除（exists=False）；桌面/开始菜单快捷方式消失；HKCU Uninstall 无 KM Hub 项；**Run 键无 `electron.app.KM Hub`**（仅剩 `AMDNoiseSuppression/Weixin/GameViewer/BitDock`，其他项未被触碰）；`%APPDATA%\KM Hub` 保留且卸载前后哈希一致：profiles `D6608CA8…`、identity `43633EFE…`、device-presence `C2C3C85B…`、app-settings `41A0033C…`（`autoStart:true`，240 B）、profile-backups 4 文件 → **修复生效** |
| 重装（2nd）并启动（默认 data-dir，CDP 9572） | 安装 exit 0，**7,108 ms**；启动日志 `AUTOSTART_SYNC={"ok":true,"openAtLogin":true,"error":null}`（按保留的 `autoStart:true` 启动同步）→ `TRAY_CREATED.created=true`、`APP_READY hidden=false`；Run 键**重新注册** `electron.app.KM Hub = "…\KM Hub.exe" --hidden`；设置页 `ev-state-r2`：`autoStart:true, closeToTray:true, minimizeToTray:true, switchAutoStart:"true", switchCloseToTray:"true"` |
| 自启动关闭（设置页真实点击） | 开关 `true→false`；`autoStart:false`；Run 键清除（NO_KM_RUN_ENTRY）；`app-settings.json` `BE66D125…`（241 B，`autoStart:false`、`closeToTray:true`） |
| 停止应用并最终卸载（自启动关闭） | `Stop-Process`（64632）→ 0 进程；`/S /currentuser` exit 0，**4,087 ms**；安装目录/快捷方式/卸载项移除；Run 无 KM 项；`%APPDATA%\KM Hub` 保留：profiles `D6608CA8…`、identity `43633EFE…`、device-presence `5C017F0B…`（随启动更新）、app-settings `BE66D125…`（`autoStart:false`，241 B）、backups 4 |
| stderr 说明 | 11:18:57 首轮默认 data-dir 启动：`gui-r2.err` 有 15 行 `Unable to move the cache (0x5) / Unable to create cache / Gpu Cache Creation failed`（Chromium cache；应用功能正常、CDP 正常）；11:18:44 有并发 out/ 重建，推断同一时段有并发实例占用真实 `%APPDATA%\KM Hub`（未捕获到其进程/未复现）。11:22:22 重装后启动 `gui-r2b.err`：**cache 错误 0 行**（仅 DevTools 行）；探针（临时 data-dir）stderr 均为空 → 判定为瞬时并发占用，非本包问题 |
| 最终机器状态 | **已卸载（无安装版）**：安装目录不存在；无 KM Hub/electron 进程；Run 键无 KM 项；`%APPDATA%\KM Hub` 保留且 `app-settings.json` 为默认（`autoStart:false`、`closeToTray:true`、`minimizeToTray:true`、`language:zh-Hans`）；资源检查状态文件保留；PRETEST 产物已删除；`%TEMP%\kmhub-final2` 已清理；保留 `_toolchain/packaging-logs/final-r2/` 证据 |

**最终包未验证项 / 已知限制（相对 §6.8 更新）**

- ~~自启动开启时卸载残留 Run 项~~ → **已修复并实测通过**（§6.9 卸载回归）；值名绑定 `electron.app.KM Hub`，若改 productName/app.name 需同步改 `installer.nsh`。
- 卸载保留 app-settings（autoStart:true）属**用户数据保留**设计：重装并启动会按设置重新注册 Run 项（已实测），若用户不重装则 Run 项已被卸载器清除；未在卸载时把 `autoStart` 改写为 false（避免篡改用户配置；文档说明）。
- 托盘图标真实鼠标点击/菜单项（显示/退出）：未验证（BitDock 接管通知区域；等效路径 `second-instance`、`closeToTray=false`、`tray.test.ts` 已覆盖；本轮未重跑第二实例/关闭到托盘——应用代码仅侧栏/路由改动，§6.8 已验证同一逻辑；本轮验证了 `TRAY_CREATED.created=true`）。
- 自动切换（前台应用切换）未在安装版复验（QA 已在开发构建+真实 RS7 验证；本轮仅只读探针，设备未写；键盘 1000 Hz 未变）。
- 干净机器/新用户、交互式安装向导/改目录、升级/降级/覆盖安装、多用户/per-machine、杀软/SmartScreen 实际提示、portable 运行时：未验证（同 §8/§6.5）。
- 6h 周期未实跑（8s 首次已在安装版实跑）；镜像构建未下载（工具集已缓存）。
- `--hidden` 启动/关闭到托盘未在本轮重跑（§6.8 已对同一主进程逻辑验证；本轮 HEAD 仅侧栏/路由与 NSIS 钩子变化）。

### 6.10 最终包（键盘改键与磁轴，HEAD 291d55a）验收（2026-12-20 15:26–15:50）

> 本批为**含键盘改键/磁轴新功能的最终包**（researcher，按 lead GO 执行）：覆盖 `release/` 产物；**仅改本文档 + `release/` + `_toolchain/` 日志**（未改源码/配置；未 commit/push；由 lead 提交）。**未执行静默安装/升级/卸载**（原因：用户生产安装 `E:\Apps\KM HUB\KM Hub.exe` 正在运行、旧卸载项存在、真实 userData `%APPDATA%\KM Hub`；按 lead 指示避免覆盖/干扰）；改为验证与 NSIS 同源的 `release/win-unpacked/KM Hub.exe`。

**app.asar 同源性（验证对象 = NSIS 包内容）**

- NSIS 构建（15:29:40–15:30:03）先生成 `release/win-unpacked/`（`resources/app.asar` **64,961,022 B**、sha256 `da98848425e8e2deb22e54a53f7064c58e7f86ca6e81ddf760593e291398782b`，15:29:40；内层 `KM Hub.exe` 250,847,232 B，15:29:41），随后将其打入 `KM-Hub-Setup-0.1.0.exe`（15:30:00）。
- **所有打包版验证（探针 / keymap E4 / magnetic E4 / UI CDP）均在 15:29 构建的 `win-unpacked` 上执行**，即与 NSIS 包内 app.asar 同一构建、同一哈希 `da988484…`。
- 15:43 portable 重建覆盖了 `win-unpacked`（当前目录 mtime 15:43:49），其 `resources/app.asar` 仍为 64,961,022 B、sha256 **`da988484…`**（逐字节同哈希）→ 当前 `win-unpacked` 与 NSIS 包内 app.asar 同源；portable 所用 15:31 重建 out/ 与 NSIS 所用 15:28 out/ 内容等价。
- 说明：E4/UI 运行产生的 `win-unpacked/resources/tools/atk-verify/out/*.json` 已被 15:43 重建清除（当前 `resources/tools` 不存在，已确认无残留）；E4 完整结果 JSON 行保留在 `final-r3/pkg-keymap-e4.out`、`pkg-magnetic-e4.out`。

**构建信息**

| 项 | 值 |
| --- | --- |
| HEAD / 远端 | `291d55abf25f157976e0292bf5b686bbb2dc1684`（`feat(keyboard): RS7 改键与磁轴…`）；`git ls-remote origin refs/heads/main` = 同值；门禁前 `git status --short` = 0 项 |
| 门禁（15:28，`_toolchain/packaging-logs/final-r3/`） | `typecheck` exit 0（日志空）；`lint` exit 0（仅 `$ eslint .`）；`test` **46 文件 / 413 测试全部通过**；`build` exit 0（`tsc --noEmit && electron-vite build`） |
| out/ 输入 | `out/main/index.js` 15:28:39（554,116 B）、`out/preload/index.js` 15:28:39（48,769 B）、`out/renderer/index.html` 15:28:41；assets：`index-Cz-5U0fV.js` 1,905,434 B、`index-DH7opDqp.css` 64,541 B、`measure-B7dk2q32.js` 7,266 B、`drag-measure-CIBKl0Vp.js` 32,409 B、`layout-fetched-Cg957kQj.js` 75,922 B |
| NSIS 构建 | 镜像 + `node "$PNPM" exec electron-builder --win nsis --x64` → `NSIS_EXIT=0`（15:30:03 日志）；安装包 mtime **15:30:00**；未签名跳过；包内 app.asar 64,961,022 B sha256 `da988484…`；内层 exe 250,847,232 B |
| portable 构建（可选） | 同一 out + `--win portable --x64` → `PORTABLE_EXIT=0`；产物 mtime **15:45:49**；重建的 `win-unpacked/resources/app.asar` 仍为 64,961,022 B sha256 `da988484…`（与 NSIS 包内 app.asar 逐字节一致） |
| 并发说明 | 15:31:03–15:31:06 他人/并行任务重建 `out/`（同一干净 HEAD；assets 文件名与字节数同 15:28）；NSIS 包已于 15:30 完成（对应 15:28 out/）；15:43 portable 用 15:31 out 重建 win-unpacked，其 app.asar 与 NSIS 包 app.asar 哈希一致，佐证输入等价。工作区当前另有 `docs/QA-REPORT.md`、`docs/TEST-CHECKLIST.md` 未提交改动（QA，非本任务） |
| 旧包取代链 | `ef154f2c…`（spike）→ `e24b64cc…`（§6.8）→ `72344fb5…`（§6.9）→ **`68ed3157…`（本节，291d55a，含改键/磁轴）** |

**最终产物（当前 `release/`）**

| 产物 | 大小 | sha256 | 备注 |
| --- | --- | --- | --- |
| `release/KM-Hub-Setup-0.1.0.exe` | **129,895,676 B** | `68ed315702e292041ea24591dc50140221fd0cdeb6aa77de134cb73bdd4e0fb9` | 未签名（NotSigned）；x64；per-user；NSIS（含 `packaging/installer.nsh`）；mtime 15:30:00；ProductName `KM Hub` / ProductVersion `0.1.0`；sha256 经 `sha256sum` 与 `Get-FileHash` 双验 |
| `release/KM-Hub-Setup-0.1.0.exe.blockmap` | 135,956 B | `4c5792d1e84e272b4f01efedbd5b57b0c4587f9a646468f9673c8a3a4a511400` | 自动生成（差分更新元数据，未使用） |
| `release/KM-Hub-0.1.0-portable.exe` | **115,348,016 B** | `548544e40e774f55288e6d364283348fbf81d2a5255d64807481518262a33a7c` | 未签名；由同一 out 重打（mtime 15:45:49）；**运行时仍未验证**（§6.5） |
| `release/win-unpacked/` | 约 425 MB | — | 当前为 portable 重建版（15:43:49）；`resources/app.asar` 64,961,022 B sha256 `da988484…`；内层 `KM Hub.exe` 250,847,232 B sha256 `92aa9cf872b0791942f710ed82afb75a4e5cc19ba440d383e12ce9af75833028`；`resources/tray-icon.png` 700 B；`resources/tools` 不存在（无 E4 残留） |

**打包版验证（`release/win-unpacked/KM Hub.exe`，临时 `--data-dir`，与 NSIS 同源 app.asar；日志 `final-r3/`）**

| 项 | 结果 |
| --- | --- |
| 只读探针 `--smoke` | exit 0：`SMOKE_OK={"url":"file:///E:/Data/DSH-Work/Workspace-KM%20Hub/…/app.asar/out/renderer/index.html","crashed":false}`；stderr 空 |
| 只读探针 `--hid-discover` | exit 0：`readOnly=true`、**6 设备 / 23 接口**；stderr 空 |
| 只读探针 `--s6-keyboard-probe` | exit 0：`readOnly=true`、`reportRate hz=2000`、灯光 `effect=4/speed=127/RGB 255,0,0/brightness=100`、`adapterReportRate=2000`；**未改 rate**；stderr 空 |
| 打包版 keymap E4（`--keymap-e4 --confirm-write --e4-no-force --data-dir=…`；仅 F12/F11，写后恢复） | **exit 0，ok=true，finalDiff=[]**；步骤 8/8 通过：`snapshot-layer0`、`set-f12-to-f11`、`reset-key-f12`、`save-set-e4-test`、`change-after-save`、`apply-set-e4-test`、`cleanup-e4-set`、`final-layer-identical`；initial F11=`{0,0x44}`/F12=`{0,0x45}`；elapsed 1,607 ms |
| 打包版磁轴 E4（`--magnetic-e4 --confirm-write --e4-no-force --data-dir=…`；仅 F12 travel/RT + deadband，写后恢复） | **exit 0，ok=true，finalDiff=[]**；步骤 8/8 通过：`snapshot-magnetic`、`travel-f12-to-2.00`、`restore-travel-f12`、`rt-f12-to-0.60`、`restore-rt-f12`、`deadband-to-0.20`、`restore-deadband`、`final-magnetic-identical`；initial F12 `{point:1.5,pressRt:0.5,releaseRt:0.5,rtOn:true}`、deadband `0.16/0.16`；elapsed 2,328 ms |
| E4 后只读基线复核（`tools/atk-research/rs7-r3-baseline-check.mjs`） | `slot0..3` 原样（slot0=`… 00 05 00 00 1e 00 01 03 03 03 01 00`）；travel A(3,1)=30/D(3,3)=30/0.30mm、F12=150/1.50mm、LCtrl=80/0.80mm、LShift/Z/Q/E=150；RT A/D on=1/50/50、F12 on=1/50/50、LCtrl on=1/80/80、LShift/Z/Q/E on=0/50/50；deadband 16/16；F11=`00 44`、F12=`00 45`；rate 2000Hz；layerCount 4 → **与基线一致，无残留** |
| 打包版 UI 只读 CDP（`win-unpacked\KM Hub.exe --data-dir=<临时> --remote-debugging-port=9336 --hidden`，`ev-keyboard-ui-r3.js`；**未点任何写入/保存/应用/恢复按钮**） | 设备详情：`设备详情`/`ATK RS7`/`当前 2000 Hz`/`写入已验证`/灯光 4/127/255,0,0/100；页签 `改键`（active）与 `磁轴`（role=tab）。磁轴页：`全局`/`顶部死区`/`底部死区`/`触发点`/`快速触发`/`数值单位 mm`/`恢复基线`；**SOCD 只读块**：`A + D 平衡 基准触发点 0.30 mm 快速触发 开启`、`Shift + Z 最后优先 基准触发点 1.50 mm 快速触发 关闭`、`Q + E 最后优先 基准触发点 1.50 mm 快速触发 关闭`；网格单元格 title：`A · 0.30 · 由 SOCD 设置管理`、`D · 0.30 · 由 SOCD 设置管理`、`Ctrl · 0.80`、`F12 · 1.50`、`Shift · 1.50 · 由 SOCD 设置管理`、`Z · 1.50…`、`Q · 1.50…`、`E · 1.50…`；选 A → `所选按键 SOCD A 由 SOCD 设置管理 当前 0.30 mm · 快速触发 开启`；选 Ctrl → `当前 0.80 mm` + 可编辑控件（非 SOCD 管理键）；改键页：层 1–4、刷新、恢复本层默认、Esc…F12 Del 网格、`已修改`、`点击按键修改`、`读取成功`、`按键配置 暂无配置`；`consoleErrors=[]` |
| 托盘创建 | `TRAY_CREATED={"created":true,"iconPath":"…\\win-unpacked\\resources\\tray-icon.png","language":"zh-Hans"}`（隐藏启动）；托盘图标路径正确；真实鼠标点击/菜单仍未验证（同 §6.9） |
| 用户环境 | **未动**：用户生产安装 `E:\Apps\KM HUB\KM Hub.exe`（6 进程）全程未杀/未覆盖；真实 `%APPDATA%\KM Hub` 关键文件 mtime 未变（`profiles.json` 12:27:34、`app-settings.json` 12:27:26；`autoStart:false`；无新增 keymap/magnetic 文件）；我们启动的 packaged 实例（PID 36288）已停止，`win-unpacked` 进程数 0；临时数据目录 `%TEMP%\kmhub-r3` 已清理 |

**本轮未执行项（如实记录）**

- **全新安装 / 升级 / 卸载 / 自启动清理未在新包上重跑**：用户生产安装 `E:\Apps\KM HUB\KM Hub.exe` 正在运行、旧卸载项存在且真实数据在 `%APPDATA%\KM Hub`；NSIS 新包可能按既有安装/卸载项升级或覆盖用户目录与注册项 → 按 lead 指示不执行静默安装/卸载。**依据**：NSIS 脚本与配置（`electron-builder.yml` 的 nsis 段、`packaging/installer.nsh`）与 8605d38 §6.9 完全相同，仅 app.asar 内容变化；§6.9 的安装/卸载/自启动清理/重装验证仍然有效（安装器机制未变）。**用户升级路径**：退出旧版（托盘退出/结束进程）后运行新 `KM-Hub-Setup-0.1.0.exe`（默认 per-user、可改安装目录；若旧版装在 `E:\Apps\KM HUB`，安装向导选择同目录或按向导覆盖；`%APPDATA%\KM Hub` 数据保留）。
- **用户真实设备的写入**：E4 在打包版仅写 F12/F11 键码、F12 travel/RT、deadband，均已恢复；用户实例同时在运行且共用 RS7（只读共享接口），测试窗口内未按键盘；E4 后只读复核确认基线。用户 12:27 自设的 `polling_rate=2000` 未被改（全程 rate=2000Hz）。
- **UI 首次启动失败记录**：首次以含空格的 `--data-dir=E:/Data/DSH-Work/Workspace-KM Hub/...` 经 PowerShell `Start-Process` 传递时参数被空格拆分（data-dir 失效 → 回退真实 `%APPDATA%\KM Hub` → 与用户实例单实例锁冲突 → 进程退出、无 APP_READY）；未写用户数据（关键文件 mtime 未变），改用无空格临时目录 `%TEMP%\kmhub-r3\ui-data` 后正常（`APP_READY hidden=true`、`TRAY_CREATED.created=true`、CDP 可用）。**脚本注意**：`Start-Process -ArgumentList` 不对含空格参数自动加引号；含空格路径需自行加引号或用无空格路径。

**限制 / 未验证**

- 干净机器/新用户、交互式升级向导（覆盖 `E:\Apps\KM HUB`）、升级/降级、多用户/per-machine、杀软/SmartScreen 实际提示：未验证（同 §8；本轮另因用户生产安装运行而跳过安装）。
- portable 运行时仍未验证；`win-unpacked` 当前为 portable 重建版（app.asar 与 NSIS 同哈希）。
- 键盘改键/磁轴 UI 的**写入**交互（改键对话框保存、磁轴滑块应用、恢复基线、SOCD 只读）未通过 UI 点击验证——仅验证了只读展示与底层 app 层 E4（CLI）；写入交互由 QA/后续手工测试覆盖（app 层 E4 已证读回恢复；UI 未点写入）。
- 托盘菜单真实点击、关闭到托盘、`--hidden` 生命周期、自启动：本轮未重跑（§6.9 已对同逻辑验证；本轮确认 `TRAY_CREATED.created=true`、`APP_READY hidden=true`）。
- 用户真实设备背景实例并发下的设备共享：E4 成功；但若用户同时按键/改设置，读数可能受干扰（本轮未见）。
- 其他同 §6.9（TOFU/无签名/6h 周期未实跑等）；旧 `72344fb5…`/`e24b64cc…`/`ef154f2c…` 不再引用。
### 6.11 问题整合整改包（跨电脑设备隔离 + 独立功能页；2026-12-20 18:34–18:45）

> 对应提交 `d6df615`（fix(device+ui)）；问题清单与验收细节见 `docs/REMEDIATION-2026-12-20.md`。**本节取代 §6.10 成为当前交付包。**

| 项 | 值 |
| --- | --- |
| HEAD / 工作树 | `d6df615`；构建时工作树干净（`git status --porcelain` 为空） |
| 构建命令 | `pnpm run dist:nsis`（tsc + electron-vite build + electron-builder --win nsis --x64）→ exit 0（18:34）；随后 `electron-builder --win portable --x64` → exit 0（18:45） |
| 构建警告 | electron-builder 探测依赖时子进程找不到裸 `pnpm` → 回退手动遍历 `node_modules`（`node module collection failed` 警告）；不影响产物，打包版 smoke 实测 node-hid 正常加载并读到真实 RS7 |
| NSIS 安装包 | `release/KM-Hub-Setup-0.1.0.exe` **129,899,525 B** sha256 `2825cf9f8caae662ec9a7f3f85eb556fcb6a76a2aa20aff2e18e053de39d113a`（mtime 18:34:59；未签名 NotSigned） |
| blockmap | 135,845 B sha256 `e79f05f4908425a1cb0175e34746ee5fe9f4276c74a76e19ff47fed8839a58e5` |
| app.asar | 64,992,942 B sha256 `5b9dd7dbd219c2916c33ab134765aa434b04363479913a586cb5d570387af4d6`；含 `kmhub.demo-mode`/`detail-feature-entry`/`keymap.panelTitle` 新逻辑（旧包 `da988484…` 为旧 showcase 逻辑） |
| win-unpacked exe | 250,847,232 B sha256 `1ee0df4588fd62737fce04280686b8e1d6a8379b1dac2d6136dc705809a1e6a1` |
| portable（可选） | `release/KM-Hub-0.1.0-portable.exe` **115,348,885 B** sha256 `c451e6185bf0bbbff82d5a0c25a3d5a84d1828cee13beecef88402d34da5780e`（mtime 18:45:36；与 NSIS 同源 out/ 重建；**运行时未验证**） |
| 旧包取代链 | `68ed3157…`（§6.10，291d55a）→ **`2825cf9f…`（本节，d6df615）**；旧包仍含无设备也输出 ATK 卡片的旧 showcase，不再交付 |

**打包版验证（`release/win-unpacked/KM Hub.exe`，临时 `--data-dir`；日志 `_toolchain/remediation-2026-12-20/logs/pkg-*`）**

| 项 | 结果 |
| --- | --- |
| `--smoke` | exit 0：`SMOKE_OK={"url":"file:///…/app.asar/out/renderer/index.html","crashed":false}`；stderr 空 |
| `--ui-routes-smoke` | exit 0：`ok=true`；14 路由全部通过；演示模式默认关闭时 `mouse/keyboard` 回设备首页，开启 `kmhub.demo-mode=1` 后演示页可渲染（demoModeResults 均 true）；`consoleErrors=[]` |
| `--keyboard-ui-smoke` | exit 0：`ok=true`、`connected=true`、`detailEntries` 6 项（键盘改键/磁轴设置/回报率/灯光（原始值）/配置中心/设备信息）、回报率页 `读取成功`/`2000 Hz`/四档且 2000 选中、灯光页只读原值 4/127/255,0,0/100；证明打包版 node-hid 正常加载并读到真实 RS7 |

**真机写入回归（开发构建，同 HEAD 源码；临时 `--data-dir`，设备状态恢复）**

| 项 | 结果 |
| --- | --- |
| `--profile-smoke` | `ok=true`：`before=2000` → 写 1000 → 回读 1000（verified）→ 恢复 2000 → 回读 2000（verified）；最终设备回读 2000（用户默认仍 2000）；备份 2 份（临时目录） |
| `--keymap-e4 --confirm-write --e4-no-force` | `ok=true`，8/8 步骤，`finalDiff=[]`（F11/F12 恢复原值；elapsed 1,631 ms） |
| `--magnetic-e4 --confirm-write --e4-no-force` | `ok=true`，8/8 步骤，`finalDiff=[]`（F12 travel 1.50↔2.00、RT 0.50↔0.60、deadband 0.16↔0.20 恢复；elapsed 2,607 ms） |
| 截图 | 开发构建 out（同 HEAD）`--capture` 1440×900 双主题 16 张，见 `_toolchain/remediation-2026-12-20/shots/`；详见 REMEDIATION §5.5 |

**本轮未执行项**：全新安装/升级/卸载/自启动清理（用户生产安装 `E:\Apps\KM HUB` 运行中，未覆盖；NSIS 脚本/配置与 §6.9 相同，仅 app.asar 变化）；第二台电脑/无 ATK 设备真机验收（本机 RS7+Z1 接收器在连；空列表由 showcase/profile 单测覆盖，见 REMEDIATION §6.1）；portable 运行时；UI 写入按钮点击；四语言新页面逐页截图。

### 6.12 设备详情页重构包（2026-12-20 19:29–19:4x）

> 对应提交 `61ea212`（feat(device-detail)）；设计/验收见 `docs/DEVICE-DETAIL-REDESIGN-2026-12-20.md`；**本节取代 §6.11 成为当前交付包**。

| 项 | 值 |
| --- | --- |
| HEAD / 工作树 | `61ea212`；构建时工作树干净（`git status --porcelain` 为空） |
| 构建命令 | `pnpm run dist:nsis`（tsc + electron-vite build + electron-builder --win nsis --x64）→ exit 0（19:29）；随后 `electron-builder --win portable --x64` → exit 0（19:36） |
| 构建警告 | 同 §6.11：electron-builder 依赖收集回退手动遍历 `node_modules`；不影响产物，打包版 smoke 实测 node-hid 正常加载并读到真实 RS7 |
| NSIS 安装包 | `release/KM-Hub-Setup-0.1.0.exe` **129,900,201 B** sha256 `4be0f6694270aa1ccf0bf655446659f6b656179c877558acd2aa38915d4ba904`（mtime 19:29:31；未签名 NotSigned） |
| blockmap | 135,984 B sha256 `c5e20cf2c58db925911699c5781981193ecd7c53cdb6a770ebb987e0fff83eca` |
| app.asar | 64,997,797 B sha256 `faf69141b823ded7e3c76ea56f7e8b147eab0cf7a6e00f5be6e3c625beee2fd5`；含 `detail-overview`/`detail-more-params`、设备功能与设备识别/连接信息两卡逻辑 |
| win-unpacked exe | 250,847,232 B sha256 `f7ddfbf10e29e3535b23d1f532510e83c69225195a5b2271b39aa0e9a7616fc1` |
| portable（可选） | `release/KM-Hub-0.1.0-portable.exe` **115,348,786 B** sha256 `28879c76f1759fce9f726b03e59965882c20b10fe8a01f80ad32204a86ece999`（同源 out/ 重建；mtime 19:36:30；**运行时未验证**） |
| 旧包取代链 | `68ed3157…`（§6.10，291d55a）→ `2825cf9f…`（§6.11，d6df615）→ **`4be0f669…`（本节，61ea212）**；§6.10/§6.11 不再交付 |

**打包版验证（`release/win-unpacked/KM Hub.exe`，临时 `--data-dir`；日志 `_toolchain/device-detail-redesign-2026-12-20/logs/pkg2-*`）**

| 项 | 结果 |
| --- | --- |
| `--ui-routes-smoke` | exit 0：`ok=true`；14 路由全部通过；演示模式默认关闭时 mouse/keyboard 回首页，开启 `kmhub.demo-mode=1` 后演示页可渲染；`consoleErrors=[]` |
| `--keyboard-ui-smoke`（含新布局/二级页断言） | exit 0：`ok=true`，`flags` 全 true（connected/opened/entriesOk/layoutOk/infoOk/backFromInfo/rateOk/lightingOk）；`layout.h3=["ATK RS7","设备功能"]`（仅 2 张卡，无独立「设备信息」卡）；设备概况含 设备概况/更多设备参数/品牌/设备类型/连接方式/分组；「更多设备参数」→ `infoPage.sections=["设备识别","连接信息"]`；返回后 6 个功能入口齐全；回报率 `2000 Hz` 读取成功、灯光只读原值成功 |

**本轮未执行项**：全新安装/升级/卸载/自启动清理（用户生产安装 `E:\Apps\KM HUB` 运行中，未覆盖）；第二台电脑/无 ATK 设备真机验收；portable 运行时；UI 写入按钮点击；四语言新页面逐页截图（详见 `docs/DEVICE-DETAIL-REDESIGN-2026-12-20.md §5` 与 `docs/REMEDIATION-2026-12-20.md §6`）。

### 6.13 设备详情页等尺寸返工包（2026-12-20 20:38–20:44）

> 对应提交 `ddac0e9`（fix(device-detail)：左右卡片等宽等高）；设计/验收见 `docs/DEVICE-DETAIL-REDESIGN-2026-12-20.md`（v2）；**本节取代 §6.12 成为当前交付包**。

| 项 | 值 |
| --- | --- |
| HEAD / 工作树 | `ddac0e9`；构建时工作树干净（`git status --porcelain` 为空） |
| 构建命令 | `pnpm run dist:nsis`（tsc + electron-vite build + electron-builder --win nsis --x64）→ exit 0（20:39）；随后 `electron-builder --win portable --x64` → exit 0（20:44） |
| 构建警告 | 同 §6.11/§6.12：electron-builder 依赖收集回退手动遍历 `node_modules`；不影响产物，打包版 smoke 实测 node-hid 正常加载并读到真实设备 |
| NSIS 安装包 | `release/KM-Hub-Setup-0.1.0.exe` **129,900,585 B** sha256 `af5627edb6218b47afd06697d424c5236019db82b86980eac8a2a586541afe55`（mtime 20:39:11；未签名 NotSigned） |
| blockmap | 135,960 B sha256 `17118d94186bf75fb6882fd35b532418191c5fbe24dd21f8eb4cbd2c20759676` |
| app.asar | 65,002,255 B sha256 `db800be5029394619554c8bdacf9205fcea7e7043b333744d898d749b7c92928`；grep 核验含 `detail-columns`(1)/`detail-verified-only-note`(2)/“仅显示当前设备已验证可用的功能”文案(2) |
| win-unpacked exe | 250,847,232 B sha256 `4f711b62533f3c5d264c5da7c0c3a6b8888284eb7ebf67d695ec018f57e2aa9d` |
| portable（可选） | `release/KM-Hub-0.1.0-portable.exe` **115,349,303 B** sha256 `854057fe39e373b9cbcc0ed1b8bec801173d080ee0c0c8d8e964bdf5c2b961e4`（mtime 20:44:37；同源 out/ 重建；**运行时未验证**） |
| 旧包取代链 | `2825cf9f…`（§6.11，d6df615）→ `4be0f669…`（§6.12，61ea212 详情页 v1）→ **`af5627ed…`（本节，ddac0e9 详情页 v2 等尺寸）**；§6.12 不再交付 |

**打包版验证（`release/win-unpacked/KM Hub.exe`，临时 `--data-dir`；日志 `_toolchain/device-detail-redesign-2026-12-20/logs/pkg3-*`）**

| 项 | 结果 |
| --- | --- |
| `--ui-routes-smoke` | exit 0：`ok=true`；14 路由全部通过；演示模式默认关闭时 mouse/keyboard 回首页，开启 `kmhub.demo-mode=1` 后演示页可渲染；`consoleErrors=[]` |
| `--keyboard-ui-smoke`（含等宽等高与鼠标断言） | exit 0：`ok=true`，flags 全 true（connected/opened/entriesOk/layoutOk/equalSizeOk/infoOk/backFromInfo/rateOk/lightingOk/mouseLayoutOk）；RS7 左右卡 **646×553 = 646×553**；鼠标左右卡 **651×553 = 651×553**、2 入口 + 底部说明命中；二级页 `sections=["设备识别","连接信息"]`；回报率 `2000 Hz`、灯光只读原值成功 |

**本轮未执行项**：全新安装/升级/卸载/自启动清理（用户生产安装 `E:\Apps\KM HUB` 运行中，未覆盖）；第二台电脑/无 ATK 设备真机验收；portable 运行时；UI 写入按钮点击；四语言新页面逐页截图（详见 `docs/DEVICE-DETAIL-REDESIGN-2026-12-20.md §5` 与 `docs/REMEDIATION-2026-12-20.md §6`）。

### 6.14 跨品牌设备适配平台包（2026-12-21 00:59–01:07）

> 对应提交 `0d948dd`（feat(adapter-platform)）；设计/验收见 `docs/adapter-system/`（00 审计、01 架构、02 虚拟/故障、03 Hub 研究、04 签名目录更新、05 最终验收）；**本节取代 §6.13 成为当前交付包**。

| 项 | 值 |
| --- | --- |
| HEAD / 工作树 | `0d948dd`；构建时工作树干净（`git status --porcelain` 为空） |
| 构建命令 | `pnpm run dist:nsis`（tsc + electron-vite build + electron-builder --win nsis --x64）→ exit 0（01:00）；随后 `electron-builder --win portable --x64` → exit 0（01:07） |
| 构建警告 | electron-builder 依赖收集回退手动遍历 `node_modules`（同前）；不影响产物，打包版 smoke 实测 node-hid 与内置资料库正常加载 |
| NSIS 安装包 | `release/KM-Hub-Setup-0.1.0.exe` **129,954,567 B** sha256 `bb1171d032834fb9e71e4ff10412fa6672a40feffc2c03d8f77b9d9382ab9372`（mtime 2026-12-21 01:00:38；未签名 NotSigned） |
| blockmap | 136,203 B sha256 `99574ce2485ec6dedb52b7f74526ac16c905a590882e66b2ac4bce9050246a75` |
| app.asar | 65,317,738 B sha256 `94b2cc0da0a0e0dd0b13a7cd143d3d6c135394a6d830a2658369a269283fbb33`；grep 核验含 `adapter-platform`(12)、`adapter-catalog`(3)、`virtual-profiles`(3) |
| win-unpacked exe | 250,847,232 B sha256 `3fbf54ba7b7fa377f6d7c667e747088c3e127be157fe14160bcb1081c7c4982a` |
| portable（可选） | `release/KM-Hub-0.1.0-portable.exe` **115,393,997 B** sha256 `600bfc49f99f5b0a8aad85c3c048ffcdbbbad8dd3892beb3819d3d4456f04a75`（mtime 01:07:02；同源 out/ 重建；**运行时未验证**） |
| 旧包取代链 | `4be0f669…`（§6.12，61ea212）→ `af5627ed…`（§6.13，ddac0e9）→ **`bb1171d0…`（本节，0d948dd）**；§6.13 及更早不再交付 |

**打包版验证（`release/win-unpacked/KM Hub.exe`，临时 `--data-dir`；日志 `_toolchain/adapter-system-2026-12-21/logs/pkg-ap-*`）**

| 项 | 结果 |
| --- | --- |
| `--adapter-platform-smoke` | exit 0：`ok=true`，29/29 检查（打包版内置资料库 1.0.0/7 型号/6 协议/6 适配器；node-hid 读真实 RS7 回报率 2000 Hz；虚拟添加/读 1.5/写 2 模拟成功/故障注入/隔离/重置） |
| `--adapter-lab-ui-smoke` | exit 0：`ok=true`，32/32 检查，`consoleErrors=[]`（真实窗口操作适配器测试台：统一设备列表 3 真实 + 1 虚拟、添加/读取/模拟写/readback 2、write-ignored→回读不一致并恢复 2、日志 12 条/清空、重置、目录更新面板、诊断页入口） |
| `--ui-routes-smoke` | exit 0：`ok=true`；15 路由（新增 adapterLab）；演示开关生效；`consoleErrors=[]` |
| `--keyboard-ui-smoke` | exit 0：`ok=true`，flags 全 true（详情 6 入口/等宽等高/二级页/回报率 2000Hz/灯光只读/鼠标场景） |

**代码门禁（开发版，同 HEAD）**：tsc 0 错误、eslint 0 错误 0 警告、vitest **53 文件/573 通过**（原 416 未改 + 新增 157）、electron-vite build 通过；开发版 `--adapter-platform-smoke` 29/29、`--adapter-lab-ui-smoke` 32/32、`--ui-routes-smoke` 15/15、`--keyboard-ui-smoke` 全 flags、`--hub-research` 真实 `hub.atk.pro` 只读报告（grade C）通过。

**本轮未执行项**：真实设备写入（未运行 E4/profile-smoke；未改 RS7 协议/写入代码；平台 smoke 仅只读 GET 回报率）；全新安装/升级/卸载/自启动清理（用户生产安装运行中，未覆盖）；第二台电脑/无设备真机验收；portable 运行时；真实 GitHub 签名目录发布/更新闭环；真实 QMK/VIA/COMPX 硬件；可执行适配器（明确不开放）；详见 `docs/adapter-system/05-acceptance-report.md §4`。

## 7. 构建来源历史（中间态说明；已由 §6.14 当前包取代）

> 以下为 00:16–00:36 第一批 spike 的记录，仅作历史/证据链保留。**当前交付包为 §6.14 的 `bb1171d0…`（HEAD `0d948dd`）；§6.13 的 `af5627ed…`（`ddac0e9`）、§6.12 的 `4be0f669…`（`61ea212`）、§6.11 的 `2825cf9f…`（`d6df615`）、§6.10 的 `68ed3157…`（`291d55a`）及旧 `ef154f2c…` / `afc2e834…` / `e24b64cc…` / `72344fb5…` 不再交付。**

| 时间 | 事件 |
| --- | --- |
| 00:16:33–00:16:37 | 我执行 pnpm build（exit 0），生成 out/；当时 HEAD=b627957，git status --porcelain = 57 项未提交改动（D1/波次二接线进行中） |
| 00:17:19–00:17:34 | electron-builder --dir --win → release/win-unpacked（用于 §6.1 探针） |
| 00:20:39 | 负责人提交 942de1b（包含本任务新增的 electron-builder.yml、packaging/icon.ico、resources/tray-icon.png、scripts/generate-icons.mjs、package.json scripts/devDependency、pnpm-workspace.yaml、pnpm-lock.yaml、.gitignore、docs/PLAN-REMAINING.md 等） |
| 00:24:07 | NSIS 安装包 KM-Hub-Setup-0.1.0.exe 生成：使用 00:16:37 的 out/ 快照（当时未重新 build） |
| 00:27–00:28 | 安装、已安装程序探针、卸载验证（对应 00:16 快照） |
| 00:29:49 | release/win-unpacked/resources/app.asar 被 portable 构建重写（mtime） |
| 00:31:42–00:31:49 | 他人/并行任务重建 out/（00:31:42）；portable 构建完成于 00:31:49；release/win-unpacked 当前内容为 00:31 构建版本 |
| 00:36 | pnpm test：28 文件/207 通过（当前工作树，含他人后续修改） |

**结论**：
1. **NSIS 安装包 ef154f2c… 对应 00:16:37 的 out/ 快照**（工作树在 b627957 之后的未提交状态；随后 00:20:39 提交为 942de1b）。它与 942de1b 的源码可能不完全逐字一致（00:16→00:20 之间他人可能继续改过源码），也**不包含** 00:20 之后落地的波次二托盘/自启动接线、自动化 runtime、D1 最后修复等改动（00:16 构建的主进程尚不含 createTray / requestSingleInstanceLock 等符号；00:31 后 out/ 已被重建）。因此它**是中间态快照，不是最终发布版**。
2. **portable afc2e834… 的构建输入不可靠**：构建期间 out/ 于 00:31:42 被并发重建，无法确认其打包的是 00:16 还是 00:31 的 out/；且运行时未验证。**不纳入验收**。
3. **最终重打流程**：等负责人确认波次二（D1 + 平台/自动化接线）完成且工作树稳定（建议先提交/停止并发加源）→ 执行 §9 步骤 → 重新记录安装包 sha256 与验证结果（托盘、自启动、--hidden、用户数据、卸载清理、无并发实例下 Chromium 无 cache 报错）→ 更新本文件或发布记录。**现有 NSIS 安装包与 sha256 仅作为 spike 证据，不应当作最终交付包引用。**

## 8. 未验证项与已知限制

> 注：本节主体为第一批 spike 记录；当前包（`0d948dd`）的限制与未验证项以 **§6.14 末尾**、`docs/adapter-system/05-acceptance-report.md §4`、`docs/DEVICE-DETAIL-REDESIGN-2026-12-20.md §5` 及 `docs/REMEDIATION-2026-12-20.md §6` 为准（§6.13/§6.12/§6.11/§6.10 为历史版本）。

| 项 | 状态/说明 |
| --- | --- |
| 干净机器 / 全新 Windows 用户配置 | **未测试**。本次为同一用户、本机、且存在并发开发实例；未在无历史数据的机器或新用户下验证安装/启动/卸载 |
| 交互式安装向导 | **未测试**（仅 /S 静默）。oneClick: false + allowToChangeInstallationDirectory: true 的向导路径、改安装目录、桌面快捷方式选项未验证 |
| 升级 / 降级 / 同版本覆盖安装 | **未测试**；卸载后重装未测 |
| 多用户 / per-machine 安装 | 未测试（配置为 perMachine: false 每用户） |
| portable 运行时 | **未验证**（见 §6.5） |
| 托盘图标 / 关闭最小化 / 开机自启动 | 本快照的 out/ 不含波次二接线，**未在安装版验证**；resources/tray-icon.png 已随包放入 process.resourcesPath，Run 键在本快照安装/卸载前后均无 KM Hub 项（默认未启用自启动）。最终重打后必须验证：托盘显示与菜单、关闭→托盘、退出、自启动开→Run 项出现→关→消失、--hidden 启动不弹窗、卸载清除 Run 项（若开启） |
| 设置持久化（app-settings.json） | 本快照尚未落盘（安装前后均无该文件）；最终重打后验证用户设置保留/卸载保留 |
| 应用数据并发冲突 | 探针运行期间有开发实例并发占用 %APPDATA%\KM Hub，Chromium 报 cache 错误但功能正常；**无并发实例下的干净日志未复测** |
| 签名 / SmartScreen / 杀软 | 未签名（NotSigned）；未实际触发/截图 SmartScreen 提示；未在杀软/企业策略环境测试 |
| exe 元数据 | 内层 exe CompanyName 为 Electron 默认 GitHub, Inc.（package.json 无 author）；安装包 CompanyName 为空；仅外观项，未改 package.json 元数据（超出本任务“仅新增 devDeps/scripts/build 配置”范围） |
| 构建日志中的 pnpm 依赖收集失败 | electron-builder 调用 pnpm list --prod --json 时 pnpm 不在 PATH（本环境 pnpm 是 node pnpm.mjs，无全局命令），报错后自动回退为“手工遍历 node_modules”；结果正确（node-hid + prebuilds 已入包、探针通过）。属**日志噪声**；如需消除可在打包环境 PATH 提供 pnpm。**未改用 hoisted/staging**（回退方案生效） |
| node-hid 解包范围 | 当前 asarUnpack: node_modules/node-hid/** 将整个包（含非 Windows prebuilds 与 hidapi 源码）解包，增加体积（少量 MB）；后续可收窄为 node_modules/node-hid/prebuilds/HID-win32-x64/** + 必要 JS，属优化项，不影响功能 |
| 体积 | 安装包约 124 MB、portable 约 110 MB、解包约 425 MB；未做裁剪（locales 等）；可接受，记录备查 |
| 构建期间工作树变化 | 已记录（§7）；最终包必须从稳定提交/干净工作树重建 |
| Windows 10 / ARM64 / 其他架构 | 未测试（仅 Windows 11 x64） |
| 设备读取与写入 | 打包版仅做**只读**探针（smoke/discover/keyboard-probe）；未在安装版做写入（profile:smoke 等写设备验证），避免与并发开发实例争用设备；最终验收时按 QA 清单执行 |

## 9. 重建步骤（干净 checkout 如何复现）

### 9.1 在线（推荐，镜像可达时）

```bash
# 0) 环境（MSYS Bash；工作区根 E:/Data/DSH-Work/Workspace-KM Hub）
export PATH="/c/Users/32302/.dsh/dsh-runtimes/dsh-next-primary-runtime/dependencies/node/bin:$PATH"
unset ELECTRON_RUN_AS_NODE
PNPM="C:/Users/32302/.dsh/dsh-runtimes/dsh-next-primary-runtime/dependencies/pnpm/bin/pnpm.mjs"
cd unified-device-control

# 1) 依赖（store 已固定在工作区 _toolchain/pnpm-store；electron-builder 26.18.0 已在 devDependencies）
node "$PNPM" install --frozen-lockfile

# 2) 应用产物 + 测试门禁
node "$PNPM" typecheck && node "$PNPM" lint && node "$PNPM" test && node "$PNPM" build

# 3) 解包构建与只读探针（先确认无并发开发实例占用 %APPDATA%/KM Hub）
node "$PNPM" exec electron-builder --dir --win
# 探针：unset ELECTRON_RUN_AS_NODE 后再运行（见 §6.1 方法）
# "release/win-unpacked/KM Hub.exe" --smoke / --hid-discover / --s6-keyboard-probe

# 4) NSIS 安装包（推荐走镜像；镜像失败可去掉该环境变量走 GitHub Release，二者均实测可达）
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
  node "$PNPM" exec electron-builder --win nsis --x64

# 5) 产物与校验
ls -la release/KM-Hub-Setup-*.exe
sha256sum release/KM-Hub-Setup-*.exe
```

等价的 npm scripts：node "$PNPM" run dist:nsis（内部先 tsc --noEmit && electron-vite build 再 electron-builder --win nsis --x64）；dist:dir 仅解包；dist:portable 仅 portable。**注意**：scripts 内不含镜像环境变量；需要镜像时在命令前 export。

### 9.2 离线重建（预热缓存后断网）

- Electron：electronDist: node_modules/electron/dist 直接使用已安装的 Electron 45.7.0，**不需要** Electron zip 或 SHASUMS 校验；前提是 node_modules/electron/dist 已由 pnpm install 安装（或从缓存/安装目录复制）。
- 工具集：首次联网构建后 %LOCALAPPDATA%\electron-builder\Cache\ 已有 7zip@1.0.0、nsis-3.0.4.1、nsis-resources-3.4.1（约 17 MB）；离线重建时保证该目录存在，或复制到 _toolchain/electron-builder-cache/ 后设 ELECTRON_BUILDER_CACHE=<该目录>。electron-builder 26.15+ 工具集缓存布局为 <toolset>@<version>/<archive>；无需预解压。
- 无签名流程不需要 winCodeSign（本次镜像缓存中也没有该目录）。
- 断网重建未实际演练（本次缓存已预热，可作为一次断网验证的输入）：预期只需 electronDist + 工具集缓存即可完成 --dir 与 NSIS。

### 9.3 最终重打（必须）

1. 等负责人确认 D1 + 波次二完成、工作树稳定（无并行加源/构建）；建议基于一个明确提交打包。
2. 先关闭所有开发实例/旧安装实例（避免 %APPDATA%\KM Hub 并发锁与 Run 键混淆）。
3. 按 §9.1 步骤 1–5 执行；记录新的 git rev-parse HEAD（及 dirty 状态，应为 0）、out/ 时间、产物 sha256。
> 更新（§6.10 最终重打）：**用户生产安装（`E:\Apps\KM HUB\KM Hub.exe`）运行中时，本轮未执行安装/卸载/自启动复验**（避免覆盖用户目录与注册项）；改为验证 `win-unpacked` 打包版（探针/E4/UI 只读）+ 复用 §6.9 安装器历史验证。用户可退出旧版后运行新安装包升级。

4. 安装/启动/卸载复验（按 QA 清单重点）：托盘显示与菜单、关闭→托盘、退出、自启动开关与 HKCU\...\Run 项（开→有、关→无、卸载→无）、--hidden 启动不弹窗、设置持久化与卸载保留 %APPDATA%\KM Hub、%APPDATA%\KM Hub/app-settings.json 保留、只读探针（smoke/6 设备 23 接口/1000 Hz）、profile:smoke 等写设备验证按设备在线情况执行。
5. 无并发实例下确认无 Chromium cache stderr；
6. 更新 docs/BUILD-RELEASE.md（或另起发布记录）与最终交付说明；release/ 仍不入库，sha256 写进文档/发布说明。

## 10. 风险与注意事项

| 风险 | 影响 | 缓解/备注 |
| --- | --- | --- |
| 中间态/旧最终包被误当最终版 | 交付物缺少改键/磁轴或历史修复 | **已重打并取代（§6.10）**：最终包 `68ed3157…`（HEAD `291d55a`）；旧 `ef154f2c…`（spike）、`e24b64cc…`（§6.8）、`72344fb5…`（§6.9）仅历史记录，不引用 |
| 用户生产安装运行中重打/安装 | 新包静默安装可能覆盖用户 `E:\Apps\KM HUB` 或卸载项/注册项，影响用户运行实例 | **本轮不执行安装/卸载**；只验证与 NSIS 同源的 `win-unpacked`（探针/E4/UI 只读）；NSIS 脚本与配置同 `8605d38`，安装机制历史已验证；用户自行退出旧版后运行新安装包升级（§6.10） |
| 用户设备并发（真实实例 + 测试实例） | E4 写入/回读受用户按键/设置干扰 | 仅写 F12/F11、F12 travel/RT、deadband 且立即恢复；用户 rate=2000 未改；E4 后只读复核基线；测试窗口避免按键（§6.10） |
| 打包版 UI 首次启动 data-dir 含空格 | PowerShell `Start-Process` 空格拆参 → data-dir 失效 → 回退真实 userData → 与用户实例单实例锁冲突退出 | 改用无空格临时 data-dir 重试成功；含空格路径需加引号；未写用户数据（§6.10） |
| 自启动开启时卸载残留 Run 项 | 卸载后留下失效启动项；重装启动会按 autoStart=true 再次注册 | **已修复（§6.9 实测）**：`packaging/installer.nsh` 的 `customUnInstall` 删除 `HKCU\...\Run\electron.app.KM Hub`；卸载器 264,546 B；卸载前后其他 Run 项未动；`app-settings` 保留用户设置（重装启动按设置再注册，已实测）。值名绑定 `electron.app.KM Hub`，改 app name 需同步改 nsh |
| 无代码签名 | SmartScreen“未知发布者”、杀软可能拦截，用户信任成本高 | 明示未签名；后续可购证书签名（需用户决策）；更新策略要求用户确认 + sha256 |
| 工作树并发修改 | 产物与源码不一致、探针结果不可归因 | 打包前记录 HEAD/未提交数；最终从稳定提交重建；本次已如实记录 |
| pnpm 依赖收集回退 | 若未来 node_modules 结构变化，手工遍历可能漏包 | 每次打包必须先验 app.asar.unpacked 含 node-hid 且跑 --hid-discover（6/23）；如失效再启用 hoisted/staging（PLAN §4.4） |
| out/ 陈旧 | 打包旧代码 | 用 dist:nsis（先 build）或手动先 pnpm build；记录 out 时间 |
| 并发实例占用用户数据 | cache 报错、数据被并发改写、单实例行为不确定 | 打包/安装验证前关闭开发实例；最终验收在干净用户配置下进行 |
| 缓存目录不在仓库 | 新机器首次构建需联网下载工具集（约 17MB） | 镜像/GitHub 均可达；可将 _toolchain/electron-builder-cache 随工作区保留；离线步骤见 §9.2 |
| 镜像不可达 | 工具集下载失败 | 去掉 ELECTRON_BUILDER_BINARIES_MIRROR 走 GitHub Release（实测 200）；或使用已预热本地缓存 |
| 卸载保留数据 vs 清理预期 | 用户可能期望卸载即清空 | 明确文档说明：配置/备份/授权/缓存保留在 %APPDATA%\KM Hub，由用户手动清理；不提供一键清空（避免误删备份） |
| 安装目录/快捷方式权限 | per-user 安装无需管理员；若用户用管理员安装可能落入不同位置 | 当前 perMachine: false；安装向导未验证；最终验收时确认实际目录 |
| portable 语义未定 | 绿色版自启动/数据目录/卸载语义不清 | 本阶段不推荐；若保留需单独设计并实测，或从 win.target 移除以免误用 |
| 体积/公司名等外观项 | 企业分发观感 | 可后续加 author、收窄解包范围、裁剪 locales；不影响功能 |

## 附：本次构建日志与证据文件（本地 _toolchain/packaging-logs/，gitignore）

- build.log：00:16 pnpm build 输出；dir.log：--dir 构建；nsis.log：NSIS 构建（含工具集下载）；portable.log：portable 构建。
- probe.ps1：PowerShell 探针包装（Start-Process + 重定向 stdout/stderr）；state.ps1、install.ps1、uninstall.ps1、procs.ps1：安装/卸载/状态/进程核对脚本。
- pkg-*.{out,err}：解包版探针输出；installed-*.{out,err}：已安装版探针输出；portable-*.{out,err}：portable 探针输出（0 字节，未回传）。
- 构建缓存：%LOCALAPPDATA%\electron-builder\Cache\（7zip@1.0.0、nsis-3.0.4.1、nsis-resources-3.4.1）。
- **第一轮最终包（§6.8，f4a438e）证据**：`_toolchain/packaging-logs/final/` — `typecheck.log`、`lint.log`、`test.log`（40/313）、`build.log`、`nsis.log`、`portable.log`；`installed-{smoke,hid-discover,s6-keyboard-probe}.{out,err}`；`gui.out/.err`、`gui-start.txt`、`hidden.out/.err`、`gui-default*.out`、`state-*.txt`、`install.txt`、`uninstall{,-2,-3}.txt`；脚本 `s1-probes.ps1`、`s2-gui-start.ps1`、`s3-list-procs.ps1`、`s4-second-instance.ps1`、`s5-gui-default-start.ps1`、`s6-artifact-meta.ps1`、`ev-*.js`。
- **最终重打（§6.10，291d55a，改键/磁轴）证据**：`_toolchain/packaging-logs/final-r3/` — `typecheck.log`、`lint.log`、`test.log`（46/413）、`build.log`、`nsis.log`、`portable.log`；`pkg-smoke.{out,err}`、`pkg-hid-discover.{out,err}`、`pkg-s6-keyboard-probe.{out,err}`；`pkg-keymap-e4.{out,err}`、`pkg-magnetic-e4.{out,err}`（完整结果 JSON 行）；`pkg-gui.out/.err`、`pkg-gui-start.txt`、`pkg-ui-eval.{out,err}`、`ev-keyboard-ui-r3.js`、`s2-gui-pkg-start.ps1`；临时数据 `probe-data/`、`e4-data/`、`ui-data/`；只读基线复核脚本 `tools/atk-research/rs7-r3-baseline-check.mjs`。
- **最终修复重打（§6.9，8605d38）证据**：`_toolchain/packaging-logs/final-r2/` — `typecheck.log`、`lint.log`、`test.log`（40/313）、`build.log`、`nsis.log`、`portable.log`（含 PRETEST 记录见 `final/pretest-nsis.log`）；`installed-{smoke,hid-discover,s6-keyboard-probe}.{out,err}`；`gui-r2.*`、`gui-r2b.*`、`install.txt`、`uninstall-autostart-on.txt`、`uninstall-final-off.txt`、`state-{before-install,before-uninstall,final}.txt`；脚本 `s1-r2-probes.ps1`、`s2-gui-start.ps1`、`s3-list-procs.ps1`、`s4-second-instance.ps1`、`s5-gui-default-start.ps1`、`s6-artifact-meta.ps1`、`ev-info-r2.js`、`ev-state-r2.js`、`ev-toggle-autostart.js`、`ev-closeoff.js`、`ev-body.js`。旧批次日志仍在 `_toolchain/packaging-logs/` 根目录。
