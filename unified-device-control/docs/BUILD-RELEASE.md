# Windows 打包与发布记录（BUILD-RELEASE）

> 日期：2026-12-20（Asia/Shanghai）· 执行者：researcher（task-8）· 状态：**打包 spike 已通过；NSIS 安装包为中间态快照，最终发布包需在波次二完成后重打**（见 §7）。
> 关联：[PLAN-REMAINING.md](PLAN-REMAINING.md) §4。产物位于 `release/`（已 gitignore，不入库）；构建日志在 `_toolchain/packaging-logs/`（本地忽略）。

## 1. 结论摘要

| 项 | 结果 |
| --- | --- |
| electron-builder | 已安装 **26.18.0**（devDependency；pnpm 11，工作区 store），安装耗时约 19s；未改现有 scripts，仅新增 `dist:*` |
| 解包构建（`--dir`） | 通过：`release/win-unpacked`，使用本地 `node_modules/electron/dist`（未下载 Electron zip），耗时约 15s |
| NSIS 安装包 | 通过：`release/KM-Hub-Setup-0.1.0.exe`，**129,780,691 B**，sha256 `ef154f2c255f3864d942d926e95c6d3f484e1faf0a22ef2bc13fc2ab0d35826d` |
| portable（可选） | 产物已生成：`release/KM-Hub-0.1.0-portable.exe`，**115,240,558 B**，sha256 `afc2e8347b74bf4382b90682cdc73764fbccb676220c2d20d36f23d7b1fff9dc`；**运行时未验证**（见 §6.5） |
| 打包后只读探针 | 通过：`--smoke`（SMOKE_OK，crashed=false）、`--hid-discover`（readOnly，6 设备/23 接口）、`--s6-keyboard-probe`（1000 Hz；灯光 effect=4/speed=127/RGB 255,0,0/brightness=100）；**解包版与已安装版均通过** |
| node-hid 原生模块 | 正确解包：`resources/app.asar.unpacked/node_modules/node-hid/**`（含 `prebuilds/HID-win32-x64/node-napi-v4.node`），未走 hoisted/staging 改造 |
| 安装验证 | NSIS 静默安装 `/S`：退出 0，7.1s；安装到 `%LOCALAPPDATA%\Programs\KM Hub`；桌面/开始菜单快捷方式与卸载项创建；Run 键无新增；已安装程序只读探针通过 |
| 卸载验证 | 静默卸载 `/S /currentuser`：退出 0，4.1s；安装目录、快捷方式、卸载项均移除；Run 键无 KM Hub 项；`%APPDATA%\KM Hub` 用户数据完整保留（文件与哈希与安装前一致） |
| 签名 | **未签名**（无证书；`Get-AuthenticodeSignature` = NotSigned）；SmartScreen 可能提示，见 §8 |
| 未验证 | 干净机器/全新用户配置、交互式安装向导、升级/降级、多用户/per-machine、portable 运行时、托盘/自启动在新包中的行为（中间态未接线，最终重打后必验）；见 §8 |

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

## 5. 产物清单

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
## 7. 构建来源（中间态说明）与最终重打必要性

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
| 中间态安装包被误当最终版 | 交付物缺少波次二功能/修复 | 本文件 §7 明确标注；最终重打前不发布；不要引用 ef154f2c… 为最终校验和 |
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
