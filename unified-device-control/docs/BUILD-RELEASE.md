# Windows 打包与发布记录（BUILD-RELEASE）

> 日期：2026-12-20（Asia/Shanghai）· 执行者：researcher（task-8 打包 spike；最终重打/修复/验收为后续任务）· 状态：**最终交付包已重打（HEAD `8605d38`，含 NSIS 卸载清理自启动修复 + UI 侧栏修复）并完成安装/探针/自启动/卸载回归/重装验证 — 见 §6.9；§6.8 为上一轮（`f4a438e`，无卸载钩子）已取代记录；§7 为中间态历史。**
> 关联：[PLAN-REMAINING.md](PLAN-REMAINING.md) §4。产物位于 `release/`（已 gitignore，不入库）；构建日志在 `_toolchain/packaging-logs/`（本地忽略）。

## 1. 结论摘要

| 项 | 结果 |
| --- | --- |
| electron-builder | 已安装 **26.18.0**（devDependency；pnpm 11，工作区 store），安装耗时约 19s；未改现有 scripts，仅新增 `dist:*` |
| 解包构建（`--dir`） | 通过：`release/win-unpacked`，使用本地 `node_modules/electron/dist`（未下载 Electron zip），耗时约 15s |
| NSIS 安装包（最终交付） | 通过：`release/KM-Hub-Setup-0.1.0.exe`，**129,851,192 B**，sha256 `72344fb59b25bf9ac0ab0fcb44b9780a5b3394da312e3ecc7505a17e5d17d9aa`（HEAD `8605d38`，干净工作树，含 `packaging/installer.nsh` 卸载钩子；详见 §6.9）；旧 `ef154f2c…`（spike）、`e24b64cc…`（§6.8）已被取代 |
| portable（可选，最终重打） | 产物已重打：`release/KM-Hub-0.1.0-portable.exe`，**115,299,441 B**，sha256 `3825cf2fcc2b78df843eefb7e7c1c9b7bc003bed2dddfeb995a4f79c87e87070`；**运行时仍未验证**（见 §6.5；不纳入验收） |
| 打包后只读探针 | 最终安装版（`8605d38`）通过：`--smoke`（SMOKE_OK，crashed=false）、`--hid-discover`（readOnly，6 设备/23 接口）、`--s6-keyboard-probe`（1000 Hz；灯光 effect=4/speed=127/RGB 255,0,0/brightness=100）；**stderr 为空** |
| node-hid 原生模块 | 正确解包：`resources/app.asar.unpacked/node_modules/node-hid/**`（含 `prebuilds/HID-win32-x64/node-napi-v4.node`），未走 hoisted/staging 改造 |
| 安装验证（最终包） | NSIS 静默安装 `/S`：退出 0，8.1s；安装到 `%LOCALAPPDATA%\Programs\KM Hub`；桌面/开始菜单快捷方式与卸载项创建（卸载器 264,546 B）；Run 键无新增；只读探针通过；安装版 UI 修复验证（侧栏设备项→各自设备详情）、设置页/资源自动检查、自启动开关（开→Run 项、关→清除）均通过（§6.9） |
| 卸载验证（最终包） | 静默卸载 `/S /currentuser`：退出 0，4.07–4.09s；安装目录、快捷方式、卸载项均移除；**自启动开启时 Run 项 `electron.app.KM Hub` 由 `customUnInstall` 清除**（关键回归通过，其他 Run 项未动）；`%APPDATA%\KM Hub` 用户数据完整保留（profiles/identity/device-presence/app-settings/backups 哈希一致）；重装+启动按保留的 `autoStart:true` 重新注册 Run 项并 `AUTOSTART_SYNC ok`（§6.9） |
| 签名 | **未签名**（无证书；`Get-AuthenticodeSignature` = NotSigned）；SmartScreen 可能提示，见 §8 |
| 未验证 | 干净机器/全新用户配置、交互式安装向导、升级/降级、多用户/per-machine、portable 运行时、托盘菜单真实点击、自动切换在安装版复验、`--hidden`/关闭到托盘本轮重跑（详见 §6.9 与 §8） |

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

## 5. 产物清单（第一批 spike 记录；最终包见 §6.9）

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

## 7. 构建来源历史（中间态说明；已由 §6.9 最终包取代）

> 以下为 00:16–00:36 第一批 spike 的记录，仅作历史/证据链保留。**最终交付包为 §6.9 的 `72344fb5…`；旧 `ef154f2c…` / `afc2e834…` / `e24b64cc…` 不再引用。**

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

> 注：本节主体为第一批 spike 记录；最终包（`8605d38`）的限制与未验证项以 **§6.9 末尾** 为准。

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
4. 安装/启动/卸载复验（按 QA 清单重点）：托盘显示与菜单、关闭→托盘、退出、自启动开关与 HKCU\...\Run 项（开→有、关→无、卸载→无）、--hidden 启动不弹窗、设置持久化与卸载保留 %APPDATA%\KM Hub、%APPDATA%\KM Hub/app-settings.json 保留、只读探针（smoke/6 设备 23 接口/1000 Hz）、profile:smoke 等写设备验证按设备在线情况执行。
5. 无并发实例下确认无 Chromium cache stderr；
6. 更新 docs/BUILD-RELEASE.md（或另起发布记录）与最终交付说明；release/ 仍不入库，sha256 写进文档/发布说明。

## 10. 风险与注意事项

| 风险 | 影响 | 缓解/备注 |
| --- | --- | --- |
| 中间态/旧最终包被误当最终版 | 交付物缺少卸载清理修复/UI 修复 | **已重打并取代（§6.9）**：最终包 `72344fb5…`（HEAD `8605d38`）；旧 `ef154f2c…`（spike）、`e24b64cc…`（§6.8）仅历史记录，不引用 |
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
- **最终修复重打（§6.9，8605d38）证据**：`_toolchain/packaging-logs/final-r2/` — `typecheck.log`、`lint.log`、`test.log`（40/313）、`build.log`、`nsis.log`、`portable.log`（含 PRETEST 记录见 `final/pretest-nsis.log`）；`installed-{smoke,hid-discover,s6-keyboard-probe}.{out,err}`；`gui-r2.*`、`gui-r2b.*`、`install.txt`、`uninstall-autostart-on.txt`、`uninstall-final-off.txt`、`state-{before-install,before-uninstall,final}.txt`；脚本 `s1-r2-probes.ps1`、`s2-gui-start.ps1`、`s3-list-procs.ps1`、`s4-second-instance.ps1`、`s5-gui-default-start.ps1`、`s6-artifact-meta.ps1`、`ev-info-r2.js`、`ev-state-r2.js`、`ev-toggle-autostart.js`、`ev-closeoff.js`、`ev-body.js`。旧批次日志仍在 `_toolchain/packaging-logs/` 根目录。
