# 03 · 官方 Hub 研究工具（Hub Research）

> 模块：`electron/main/adapter-platform/research/hub-research.ts`；CLI：`--hub-research`（`pnpm hub:research`）；测试：`tests/adapter-hub-research.test.ts`（22 项）。
> 定位：**只读静态研究**。输入品牌/型号/官方页面/Hub 地址/下载地址，产出可复核的候选档案（WebHID 过滤器、机制、端点、型号/参数线索）、A–D 证据等级与未知项；不执行远程代码、不触设备、不绕过登录/加密/访问控制。

## 1. 安全边界

| 约束 | 实现 |
| --- | --- |
| 仅 https | `isResearchUrlAllowed` 只接受 `https:`；非 https/非法 URL 拒绝 |
| 拒凭据 | URL 含 userinfo（`user:pass@` 或空用户名 `@`）拒绝 |
| 拒内网/保留地址 | localhost/*.localhost/*.local/*.internal/*.lan/*.home.arpa/单标签主机；0/8、10/8、127/8、169.254/16、172.16–31/12、192.168/16、100.64–127/10、保留/组播；IPv6 ::、::1、fc00::/7、fe80::/10、ff00::/8、IPv4-mapped；**私网即使列入白名单也拒绝** |
| 主机白名单 | `allowedHosts` 精确或子域匹配；空数组即全部拒绝；脚本/资源仅保留同源或白名单主机，其余记 `blocked` artifact |
| 不执行远程代码 | 模块仅依赖 `node:crypto`；无 `eval`/`new Function`/`vm`/`child_process`/Electron/`node:fs`；只对文本做正则静态分析；WASM 只记录引用，不下载/不反编译/不执行（测试含源码扫描与 `globalThis` 标记验证脚本文本未被执行） |
| 预算与降级 | `maxScripts=12`、`maxArtifactBytes=1_500_000`、`maxTotalBytes=8_000_000`、`maxEndpoints=30`；超出/失败/被拦截记 artifact 状态并继续，不抛错（仅目标页 URL 非法抛错） |
| 不触设备/不写盘 | 模块不访问 HID/USB/串口/蓝牙/文件系统；由 CLI 写报告到指定目录 |
| 不绕过 | 不访问登录/鉴权/加密后的内容；报告 unknowns 显式列出 |

`--hub-research` CLI 复用 `createHttpFetch()`（`redirect:'error'`、超时 8s、上限 1.5MB/请求；Node 24 全局 fetch）；`allowedHosts` = 目标页/产品页主机 + `raw.githubusercontent.com`/`cdn.jsdelivr.net`/`github.com`/`bpcdn.atkgear.com`。

## 2. 输入 / 输出（契约 `HubResearchReport`）

- 输入 `HubResearchTarget`：`{ brand, modelName, productUrl?, hubUrl, downloadUrls[] }`。
- 报告字段：`schemaVersion/engineVersion/generatedAt/target/artifacts[]/findings{mechanisms,webhidFilters,modelHints,paramHints,endpoints,webApiHits,webusbMentions,wasmRefs,scriptCount,wasmCount}/evidence{grade,summary,proven,inferred,unknowns,nextSteps}/sources[]`；Zod strict 校验。
- 提取项：
  - **WebHID 过滤器**：匹配 `{ vendorId, productId, usagePage?, usage } `（十六进制/十进制、任意顺序、带引号键值、仅 vendor/product 或 vendor-only）；`source` 记录产物 URL + 定位，`grade:'B'`。
  - **机制**：WebHID（`navigator.hid|requestDevice|WebHID`）、WebUSB（`navigator.usb|WebUSB`）、WASM（`.wasm|WebAssembly`）、本地服务/WebSocket（`ws://127.0.0.1`、`localhost:<port>`、`wss://`）。
  - **端点**：文本中 https/ws(s) URL 去重（最多 30；排除 data:/blob: 截断 200）。
  - **型号/产品候选**：title/og:title/heading + `custom.name:"…"`/`title:"…"`/`model:"…"` 字符串（2–60 字符，去重 ≤20）。
  - **参数候选**：`travel|actuation|rapid|deadband|dpi|pollingRate|reportRate` 邻近 min/max 数值或对象形式（`grade:'C'`，min/max 可 null，最多 12）。
  - **WEB API 线索** `webApiHits`：navigator.bluetooth / serial / nfc 等非 HID/USB/WASM 命中（无命中为 []）。
- **证据分级**：有已抓取公开脚本中提取到 ≥1 条 WebHID 过滤器 → `B`；否则抓到页面/脚本且发现机制/端点/Web API 线索 → `C`；否则 `D`。**本工具最高只输出 B，不输出 A**（A 需官方资料明确声明并经人工核验来源）；参数/型号候选一律标 C/候选，需人工确认后再入库。
- **来源**：hub 页与产品页 `grade:'A', method:'E1'`（成功时附 artifactSha256）；公开脚本 `grade:'B', method:'E1'`（附 artifactSha256）；`retrievedAt`。
- Markdown 渲染 `renderHubResearchMarkdown`：目标、证据等级、机制、WebHID 过滤器、型号/参数候选、端点、产物表、已证明/推测/未知/下一步、来源。

## 3. 真实只读实跑（`hub.atk.pro`，2026-12-21）

命令：

```bash
electron . --hub-research --brand=ATK --model=RS7 --hub-url=https://hub.atk.pro/ \
  --hub-research-out=<dir> --data-dir=<临时目录>
```

输出（`_toolchain/adapter-system-2026-12-21/hub-research/hub-research-atk-rs7-*.{json,md}`；原始日志 `logs/ap-hub-research.out`）：

| 项 | 结果 |
| --- | --- |
| Hub 页面 | HTTP 200，1905 字节，sha256 `bbea0b1d…0373b7`，fetched |
| 产物（13） | html fetched×1；script fetched×8、failed×2（2 个脚本抓取失败/资源不存在）；image/stylesheet skipped×2（不下载图片/CSS 二进制） |
| 脚本分析 | scriptCount=10（同源/白名单）；已抓取分析 8 个（含 `static/index-CeuIjAiS.js` 1.2MB、`rolldown-runtime`、`defineProperty`、`ipcrenderer-util` 等） |
| 机制 | WASM（引用）、本地服务/WebSocket（线索） |
| WebHID 过滤器 | **0 条**（公开入口页是应用壳，过滤器代码在懒加载/动态 chunk 中，未在本次已抓取的 8 个脚本中出现） |
| 端点 | 30 个（到上限；含 `https://bpcdn.atkgear.com/hub-v3/production/3.2.37/…`、`https://hm.baidu.com/hm.js?…` 等） |
| 参数候选 | 0 条（入口页/已抓脚本无参数范围文本） |
| 型号候选 | 20 条（多为 `ATK HUB`/`img/apng` 等通用词，需人工筛选；工具在 inferred 中明示“可能含营销文案或通用词”） |
| WASM | wasmRefs=0、wasmCount=0（未下载/未反编译/未执行） |
| WebUSB/Web Bluetooth | false / webApiHits=0 |
| 证据等级 | **C**（代码分析推测）；已证明=页面/脚本可抓取视图；推测=型号候选等；未知=固件版本、真机读写、WASM 语义、动态加载行为、未抓资产、登录/鉴权后的内容、WebHID 过滤器未提取到 |
| 来源 | 9 条（hub 页 A/E1 + 8 个脚本 B/E1，均带 sha256）；json 12.3KB + md 9.9KB |

**结论解读（如实）**：本次真实实跑证明——工具可对公开官方页做受控只读抓取/哈希/静态分析并产出结构化报告；但**没有**从当前公开入口页自动提取到 WebHID 过滤器和参数范围（入口页为 SPA 壳，真过滤器在更深 chunk 里，旧 S7 证据来自人工解包/手工定位 useDevice chunk）。这与任务书“如果无法自动分析，允许人工提供资料并由 Agent 继续研究”一致：后续可把已下载 chunk/官方客户端解包产物作为输入（本地文件仅静态读），或扩展动态懒加载资产探测（仍只读、不执行）；**不得**把本次 0 过滤器的结果误读为“ATK 无 WebHID 过滤器”。

## 4. 测试

`tests/adapter-hub-research.test.ts` **22/22 通过**（假 fetch）：合成 hub HTML + 脚本（WebHID 过滤器十六进制/十进制/乱序/仅 vendor-product、model 字符串、参数范围、`.wasm` 引用、`ws://127.0.0.1`、外链脚本/下载）；assert artifacts 抓取/哈希/限额/跳过、filters、mechanisms（WebHID/WASM/本地服务）、endpoints、paramHints、grade B、sources、Markdown 关键行；URL 安全（http/内网/带凭据/非白名单拒绝）；404/异常仍产出且 grade 合理；脚本超限跳过；report 过 schema；源码扫描无 eval/new Function/vm、脚本文本未被当作代码执行。

## 5. 局限与后续

- 只抓静态文本；不运行页面 JS/不等待懒加载 chunk（因此 SPA 壳页提取有限）；不解析 WASM。
- 下载地址仅登记（不下载）；产物不落盘（仅 sha/大小/状态；如需归档二进制由调用方/后续工具完成）。
- 不自动写资料库/registry/证据表：研究结果是**候选**；入库需人工复核并按 `catalog.json` 的 `sources/evidenceIds` 规则登记（可把报告 artifact 的 sha256 作为 `artifactSha256` 写入来源）。
- 未提供 UI 页面：通过 CLI 产出 JSON/MD（避免把研究/开发信息暴露在普通用户界面；后续如需可放开发者控制台或单独工具页）。
- 本轮在线抓取仅 ATK 一家；其他官方 Hub 未实跑（无目标/未提供 URL）。
