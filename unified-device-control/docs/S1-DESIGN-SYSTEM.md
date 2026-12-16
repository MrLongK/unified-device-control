# S1 · Design System

> 依据 v2.0 合同 §4.1 视觉原则、§4.2 圆角/间距/表面层级、§4.4 控件状态与交互。

## 1. 设计原则（落地口径）

- **轻盈优先**：浅色底 + 低对比 1px 描边 + 柔和阴影，不用重阴影与大面积渐变；仅保留一处环境光渐变（左上极淡 accent 光晕）提升层次。
- **圆润克制**：控件 11px、卡片 17px、面板 22px、状态标签全圆角；不把按钮做成胶囊。
- **信息密度适中**：正文 13px / 20px 行高；卡片内主次层级用字号 + 颜色对比，而非分隔线堆叠。
- **层级 > 装饰**：所有区块由留白与 4px 网格定位；卡片阴影只在 hover/浮层加强。
- **深色同构**：深浅主题共用同一套布局与组件，只换语义 token。

## 2. Token（唯一事实源：`src/renderer/src/styles/main.css`）

### 2.1 颜色（语义化，浅/深各一套）

| Token | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--bg` | #f2f4f7 | #0c0e12 | 应用底色 |
| `--surface` | #ffffff | #14171d | 卡片/浮层表面 |
| `--surface-2` | #f7f8fa | #191d24 | 次级表面（输入/分段容器） |
| `--surface-3` | #eef1f5 | #21262f | 滑块轨道、修饰键 |
| `--line` / `--line-strong` | #e4e7ec / #d3d8e0 | #23272f / #2e343e | 描边层级 |
| `--ink` / `--ink-2` / `--ink-3` | #14161a / #565e6b / #8b929e | #f2f4f8 / #a2aab6 / #6d7581 | 主/次/弱文本 |
| `--accent` / `--accent-soft` / `--accent-ink` | #4f6bff / #edf0ff / #2a3fc9 | #7b8fff / #1b2140 / #b9c4ff | 主操作与选中态 |
| `--success` / `--warning` / `--danger` (+soft) | #12946b / #b67807 / #d92d20 | #34d399 / #fbbf24 / #f87171 | 状态语义色 |

约束：状态不得只靠颜色区分——组件同时带图标或文案（如「已验证 / 未验证 / 回读不一致」）。

### 2.2 圆角 / 间距 / 字号 / 阴影

| 类别 | Token | 值 |
| --- | --- | --- |
| 控件 | `--radius-control` | 11px（10–12 合同区间） |
| 卡片 | `--radius-card` | 17px（16–18） |
| 面板/弹窗 | `--radius-panel` | 22px（20–24） |
| 标签 | `--radius-pill` | 999px |
| 间距 | Tailwind 4px 基数 | 4/8/12/16/20/24/32/40 |
| 字号 | `text-caption/body/title/display` | 11/16 · 13/20 · 15/22 · 26/32 |
| 阴影 | `--shadow-card` / `--shadow-float` | 卡片静态弱阴影；浮层/弹窗深阴影 |
| 动效 | 120–220ms | 页面切换 180ms、控件 150ms、按下位移 1px |

## 3. 组件（`src/renderer/src/components/ui`）

| 组件 | 基座 | 变体/定制点 |
| --- | --- | --- |
| Button | 原生 + Slot | primary / secondary / soft / ghost / outline / danger；28/34/40px 三档高度；按下 1px 位移 |
| IconButton | 原生 | 30px 方形、9px 圆角、危险态 hover 变红 |
| Card / SectionCard | 原生 | 17px 圆角 + 语义描边 + 弱阴影；SectionCard 统一标题/描述/右侧操作区 |
| Badge / StatusDot | 原生 | 6 种 tone（neutral/accent/success/warning/danger/outline）+ 全圆角；StatusDot 支持 pulse |
| Slider | Radix Slider | 6px 轨道、18px 白底拇指、accent 填充；与数值输入双向绑定 |
| Switch | Radix Switch | 38×22、选中 accent 填充、16px 拇指位移 |
| Select | Radix Select | 32px 触发、14px 圆角浮层、禁用项灰化 |
| Tabs / Segmented | Radix Tabs | 分段容器 surface-2 + 选中白底浮起；用于档位、主题、Mock 场景 |
| Dialog | Radix Dialog | 22px 圆角面板、毛玻璃遮罩 |
| Tooltip | Radix Tooltip | 9px 圆角、阴影浮层、延迟 160ms |
| Input | 原生 | 32px 高、11px 圆角、focus 边框提亮 |

**深度定制证据**：未使用 shadcn 默认主题（无默认 zinc 配色/默认圆角/默认页面模板）；所有原语按语义 token 重写，圆角、间距、阴影全部走自有 token；Radix 仅作为无障碍原语，样式层完全自建。

## 4. 状态与无障碍

- 控件状态：default / hover / focus-visible（3px accent ring）/ disabled（45% 不透明）/ 按下位移。
- 设备连接状态：connecting/connected/disconnected/busy/error 用 StatusDot tone + 文案；写入状态 idle/pending/success/mismatch/error 用 WriteBar（图标 + 颜色 + 文案三重编码）。
- `prefers-reduced-motion` 全局降级；截图模式额外冻结动效（`.capture` 类）。
- 焦点环使用统一 `:focus-visible` 规则；键盘可达（原生 button/Radix 组件）。

## 5. 主题机制

- `ThemeProvider`：mode = light | dark | system，写 localStorage（`udc-theme`），`.dark` 类挂在 html 上，`color-scheme` 同步。
- 截图模式通过 `?theme=light|dark` 强制解析值，保证验收可重复。

## 6. 验收对照

| 合同条款 | 落地 |
| --- | --- |
| 控件 10–12 / 卡片 16–18 / 主面板 20–24 / 标签全圆角 | 11 / 17 / 22 / 999 ✓ |
| 4px 间距基数 | Tailwind 默认 4px 网格 ✓ |
| 浅色/深色同布局 | 同一组件、仅换 token ✓ |
| 动效 120–220ms + reduced-motion | 150–180ms + 全局降级 ✓ |
| 不使用组件库默认主题 | 全量语义 token 重写 ✓ |
