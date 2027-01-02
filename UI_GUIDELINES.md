# Sedge 统一 UI/UX 设计与开发规范（UI_GUIDELINES）

> 本文档是 **Sedge** 项目的统一 UI/UX 规范真源，供后续 AI 辅助开发与所有人类贡献者直接遵循。
>
> **核心原则**：轻量、实用、可长期维护；基于现有技术栈（React 19 + Tailwind CSS v4 + Radix UI + Lucide Icons + Sonner）；**优先复用现有变量与公共组件，不为规范而过度抽象**。
>
> **同步维护红线**：每次新增或修改 `packages/ui/src/tokens/tokens.css` 变量、公共组件 API 或全局交互规则时，**必须同步更新本文档**。

---

## 1. 设计理念与双层主题红线

Sedge 整体视觉基调为 **「低噪微暖云母灰（浅色）/ 深邃石墨灰阶（深色）+ 克制桌面原生感」**。系统严格划分两层主题作用域，开发时**绝不可混淆**：

1. **应用外壳主题层（App Shell Theme）**
   - 定义于 `packages/ui/src/tokens/tokens.css`，由 `packages/ui/src/tokens/sedge-theme.css` 引入并挂载在 `:root`、`:root[data-app-theme="dark"]` 与 `:root[data-accent="*"]`。
   - 控制范围：标题栏、侧边栏、标签栏、设置页、弹窗、抽屉、下拉菜单、右键菜单、工具栏、Toast 与所有 `@sedge/ui` 公共组件。
2. **文档排版主题层（Document Typography Theme）**
   - 挂载于 `.doc-theme-scope`（由 `@sedge/core` 解析并注入 `--doc-*` 局部 CSS 变量）。
   - 控制范围：仅限 Markdown / 富文本文档正文阅读与编辑区，支持「单篇 > 空间 > 全局」三级继承，允许深色外壳下锁定浅色纸张主题。
   - **禁止**：在外壳 UI 组件中使用 `--doc-*` 变量（编辑器内与文档强关联的高亮/选区除外）；也禁止在文档正文强行覆盖外壳变量。

---

## 2. 视觉设计变量（`tokens.css` 速查）

所有视觉参数以 `packages/ui/src/tokens/tokens.css` 为单一真源（包导出路径：`@sedge/ui/tokens.css` / `@sedge/ui/theme.css`）。**严禁在 UI 控件中硬编码裸十六进制颜色（如 `#2563eb`）或随意 Tailwind 调色板（如 `text-red-500`、`border-amber-500/30`）**。

### 2.1 颜色体系

| 类别 | 设计变量 | 用途说明 |
| --- | --- | --- |
| **背景分层** | `--bg-app` / `--bg-sidebar` / `--bg-surface` / `--bg-elevated` / `--bg-settings-card` / `--bg-muted` | 底层画布 → 侧栏 → 主表面 → 浮层/弹窗 → 设置分组卡（配 `--border-settings-card`） → 弱底色/禁用槽 |
| **侧栏毛玻璃** | `--bg-sidebar-glass` / `--sidebar-backdrop` / `--sidebar-glass-highlight` / `--sidebar-glass-border` / `--sidebar-item-hover` / `--sidebar-item-active` / `--sidebar-stage-shadow` | 按 `data-platform`（`macos` / `windows` / `web`）分级配比的毛玻璃侧栏润色、交互态与主画布融合边界（`linux`、`data-opaque-window="true"` 及 `prefers-reduced-transparency` 自动回退纯色） |
| **交互底色** | `--bg-hover` / `--bg-active` / `--backdrop-overlay` | 悬停态、按压/选中态、模态遮罩层 |
| **文字层级** | `--fg-primary` / `--fg-secondary` / `--fg-muted` / `--fg-disabled` | 主文案、次级文案、占位/元信息、禁用态 |
| **边框层级** | `--border-subtle` / `--border-default` / `--border-strong` | 区域分隔线、控件常规边框、强调/开关关闭态轨道 |
| **强调色** | `--accent` / `--accent-hover` / `--accent-soft` / `--accent-fg` | 跟随用户 6 套界面高亮色预设（墨黑/蓝/紫/绿/橙/玫红） |
| **图形选框色** | `--selection-accent` / `--selection-accent-soft` | 画布/表格框选与高辨识度图形焦点色（避免墨黑主题下选框发黑） |
| **语义状态色** | `--danger` / `--success` / `--warning` / `--info`（均配 `-soft` 底色与 `-border` 边框） | 危险操作、成功反馈、警告/只读锁定、信息提示 |
| **模块识别色** | `--kind-markdown` / `--kind-document` / `--kind-database` / `--kind-canvas` / `--kind-mindmap` | 五类内容模块低饱和度识别色 |
| **Tooltip 色** | `--tooltip-bg` / `--tooltip-fg` / `--tooltip-muted` / `--tooltip-border` | 深色高对比悬停提示气泡 |

### 2.2 字体与可缩放字号阶梯

Sedge 支持「设置 → 外观 → 界面字号（小 `15px` / 标准 `16px` / 大 `18px`）」动态缩放 `--font-size-ui`。**常规 UI 文本必须使用基于 `rem` 的字号变量，禁止随意写死 `text-[11.5px]`、`text-[12.5px]`、`text-[13.5px]` 等碎片像素值**：

| 变量 | 基准尺寸（@16px） | 适用场景 |
| --- | --- | --- |
| `--text-2xs` | `0.6875rem`（11px） | `Badge` 徽章、`Kbd` 快捷键、角标、次级元标签 |
| `--text-xs` | `0.75rem`（12px） | 辅助说明、表单描述、时间戳、紧凑按钮、Tooltip |
| `--text-sm` | `0.8125rem`（13px） | **桌面端主力控件**：常规按钮、输入框、下拉框、菜单项 |
| `--text-base` | `0.875rem`（14px） | 列表主标题、设置项标题、侧边抽屉标题 |
| `--text-md` | `0.9375rem`（15px） | 模态弹窗标题、内容概览标题 |
| `--text-lg` | `1.0625rem`（17px） | 统计卡片大数字、分节主标题 |

- 字体族：界面统一 `var(--font-ui)`，代码/路径/快捷键等宽内容统一 `var(--font-mono)`。
- **数字等宽对齐**：所有计数、文件大小、进度、时间戳、版本号与数值列**必须添加 `tabular-nums`**，避免数值变化时布局抖动。

### 2.3 控件高度、间距与图标

- **控件高度**：`--control-xs (24px)` 超紧凑行内操作 · `--control-sm (28px)` 工具栏按钮与小号控件 · `--control-md (32px)` 标准表单输入框与按钮 · `--control-lg (36px)` 搜索框与主引导控件。
- **间距基准**：以 `4px` 为最小网格步进（`--space-1: 4px` / `6px` / `8px` / `10px` / `12px` / `16px` / `20px` / `24px`）。
- **图标规范**：
  - 统一使用 `lucide-react`（五类内容图标与文件夹图标统一使用 `@sedge/ui` 的 `ContentKindIcon` / `FolderNodeIcon`）。
  - 尺寸收敛为三档：紧凑菜单/按钮内 `h-3.5 w-3.5`（14px）、顶栏/侧栏/标准按钮 `h-4 w-4`（16px）、空状态/大卡片 `h-5 w-5`（20px）。
  - 线性图标描边统一优先使用 `strokeWidth={1.75}`，避免同一排图标粗细不一。

### 2.4 圆角、阴影、层级栈与动效

| 维度 | 统一阶梯 |
| --- | --- |
| **圆角** | `--radius-xs (4px)` 徽章/Kbd · `--radius-sm (6px)` 小按钮/菜单高亮项 · `--radius-md (8px)` 标准按钮/输入框 · `--radius-lg (12px)` 所有下拉菜单/右键菜单/Popover/Toast · `--radius-xl (14px)` Dialog 弹窗/Drawer 抽屉 · `--radius-2xl (16px)` 设置分组大卡片/画布胶囊工具坞 |
| **阴影** | `--shadow-xs` 按钮微凸 · `--shadow-sm` 悬浮小卡 · `--shadow-md` Toast/轻浮条 · `--shadow-lg` 下拉菜单/右键菜单/Popover/查找栏 · `--shadow-xl` Dialog/Drawer/命令面板 |
| **z-index 层级** | `--z-sticky (20)` → `--z-toolbar (30)` → `--z-floating (40)` → `--z-drawer (50)` → `--z-modal (60)` → `--z-popover (70)` → `--z-context-menu (80)` → `--z-toast (90)` → `--z-tooltip (9999)`（**严禁写随意魔法数字**，确保弹窗内打开的 Select/Popover 永远高于 Modal） |
| **动效** | `--duration-fast (100ms)` 悬停/按压 · `--duration-normal (150ms)` 浮层显隐 · `--duration-smooth (200ms)` 抽屉/视图切换；高频列表项禁止滥用 `transition-all`，须明确指定 `transition-colors` 或 `transition-opacity`；全局已内置 `prefers-reduced-motion: reduce` 降级 |

---

## 3. 公共 UI 组件库与选型指南

开发新功能前，**必须先检查 `@sedge/ui` 与 `@sedge/editor-shared` 是否已有对应组件**，禁止在业务模块重复实现下拉框、表情选择器、抽屉、弹窗、开关或分段器。

### 3.1 `@sedge/ui` 基础原语（`packages/ui/src/primitives/`）

| 组件 | 适用场景与核心能力 | 禁止事项 |
| --- | --- | --- |
| `Button` | 常规操作按钮，支持 `primary / secondary / ghost / danger / danger-outline` 五种变体、`xs / sm / md / icon` 尺寸、`:active` 按压态、`loading` 防连点、`active` 开关高亮 | 禁止在弹窗/设置页手写重复按钮样式 |
| `IconButton` | **所有纯图标按钮的首选**；强制传入 `label`（自动同步 `aria-label` 与 Tooltip），可选 `shortcut="mod+k"` 自动跨平台格式化 | 禁止出现无 `aria-label` 或无 Tooltip 的孤立图标按钮 |
| `Input` / `Textarea` | 表单单行/多行输入，支持 `uiSize="sm" \| "md"` 与统一聚焦环 | — |
| `Select` | **全局唯一自定义下拉选择器**：Portal 渲染防裁剪、视口防溢出翻转、支持选项 `icon / group / description / disabled` 与键盘 `↑/↓/Enter/Esc` 导航 | **严禁使用浏览器原生 `<select>`**，严禁在模块内重写 Select |
| `Switch` | 布尔开关，支持 `size="sm" \| "md"` 与清晰关闭态轨道 | 禁止手写假开关 `<span>` |
| `SegmentedControl` | 互斥选项胶囊分段切换，支持 `xs / sm / md`、图标与数量角标 | 禁止手写多套分段切换条 |
| `Dialog` / `DialogContent` | 模态对话框（基于 Radix Dialog），内置遮罩、焦点锁定、`Esc` 关闭与无障碍标题 | 禁止手写 `fixed inset-0` 模态弹窗 |
| `ConfirmDialog` | 高危/不可逆操作确认弹窗，支持 `tone="default" \| "danger"` 与异步 `onConfirm` 自动 loading | **严禁调用浏览器原生 `window.confirm` / `window.alert`** |
| `Drawer` | 右侧/左侧悬浮抽屉（如文档信息、版本历史），内置 `Esc` 逐层剥离关闭、外部点击关闭与焦点回归 | 禁止手写固定定位右侧抽屉外壳 |
| `DropdownMenu*` / `ContextMenu*` | 下拉菜单与右键菜单，内置 `danger` 危险项、`disabled` 禁用态与右侧 `shortcut` 快捷键插槽 | 禁止漏写禁用态或危险项不置底 |
| `Popover*` / `AnchoredPopover` | 按钮触发浮层优先用 `Popover`；坐标/选区/表格单元格锚定浮层统一用 `AnchoredPopover`（Portal + 边缘翻转 + `Esc` 栈感知） | 禁止在模块内手写定位计算与全局 `mousedown` 关闭逻辑 |
| `TooltipProvider` / `Tooltip` | 全局已挂载 `GlobalNativeTooltipHost`，任意元素的原生 `title` 属性自动转为统一深色气泡并解析快捷键 | 无需为每个普通按钮手动包 `<Tooltip>`，直接用 `IconButton` 或规范 `title` 即可 |
| `Kbd` / `formatShortcutDisplay` / `isComposingEvent` | 快捷键按键徽章、Win/Mac 跨平台快捷键格式化、IME 输入法组合态判定工具 | 禁止各处手写 `<kbd>` 或硬编码仅限 Windows 的 `Ctrl` |
| `EmojiPicker` / `EmojiView` | 全局统一表情选择器与渲染器（共享唯一词库，自动跟随设置中的 Fluent / 系统表情风格） | 禁止在业务模块拷贝 `emoji-catalog.ts` |
| `Badge` / `Skeleton` / `EmptyState` / `Spinner` / `InlineAlert` | 语义标签（6 种 tone）、骨架屏、两档空状态（`sm / md`）、`150ms` 防闪烁加载转圈、页内语义提示横幅 | 禁止硬编码 `bg-amber-500/10` / `bg-red-500/10` |

### 3.2 `@sedge/ui` 工作空间组件与 `@sedge/editor-shared` 编辑器共享组件

- **`@sedge/ui` 工作空间级组件**：`ContentKindIcon`、`FolderNodeIcon`、`VirtualizedFileTree`、`WorkspaceTabBar`、`GlobalSearchDialog`、`DocumentThemePanel`、`TrashDialog`、`AssetManagerDialog`、`ExternalConflictDiffDialog`、`LossyConvertDialog`、`EditorErrorBoundary`。
- **`@sedge/editor-shared`（文档与 Markdown 共享）**：`EditorFindReplaceBar`、`EditorUploadBanner`、`LinkEditPanel`、`AttachmentPreview`（含 `AttachmentFullscreenModal`）、`highlightCodeWithShiki`。

---

## 4. 全局交互细节必遵规范（12 条）

1. **悬停提示（Tooltip）与无障碍标签**
   - 所有**纯图标按钮**必须使用 `IconButton` 或同时提供 `aria-label` 与 `title`。
   - Tooltip 延迟统一 `320ms`，自动在顶部栏向下弹出、其他区域向上弹出；若包含快捷键，采用 `操作名称 (Mod+K)` 格式，由全局 Tooltip 自动拆分为主文案 + 灰色快捷键。
2. **按钮状态完备性**
   - 任何交互按钮必须具备清晰可辨的：默认态、悬停态（`--bg-hover`）、按压态（`--bg-active` / `active:opacity-90`）、键盘焦点环（`focus-visible:ring-2`）、禁用态（`opacity-45` 且不可点击）；
   - 触发异步保存、导入、导出、删除等操作时，**必须开启 `loading` 状态防止双击重入**；工具栏开关类按钮必须传递 `active`（`aria-pressed`）。
3. **快捷键提示与跨平台适配**
   - 快捷键定义统一使用 `mod` 代表主修饰键（Windows/Linux 展示为 `Ctrl`，macOS 自动展示为 `⌘`），展示时统一通过 `formatShortcutDisplay` 或 `<Kbd shortcut="mod+k" />`。
   - 菜单项有对应快捷键时，通过 `DropdownMenuItem` / `ContextMenuItem` 的 `shortcut` 属性右对齐展示。
4. **右键菜单规范**
   - 桌面端非输入区全局禁用浏览器原生右键菜单（输入框与可编辑区保留系统粘贴/拼写菜单或由编辑器接管）。
   - 菜单项按功能分组以分隔线隔开；**删除等破坏性操作一律置于菜单最底部**并标记 `danger`（`--danger` 红字 + `--danger-soft` 悬停底）；不可用项置灰禁用而非静默无响应；自定义坐标菜单必须做视口右侧/底部防溢出修正。
5. **弹窗与多层浮层关闭规则（`Esc` 逐层剥离栈）**
   - 所有模态弹窗、抽屉、下拉框与浮层均支持 `Esc` 关闭；嵌套打开时（如 `Dialog` 内打开 `Select`，或 `Drawer` 内打开 `Popover`），**每次按 `Esc` 只关闭最顶层浮层并 `stopPropagation()`**，绝不穿透关闭底层容器。
   - 非破坏性信息弹窗/抽屉允许点击遮罩关闭；处于 `loading` 提交中或包含重要未保存表单草稿的弹窗，在忙碌期间禁止遮罩误关。
   - 浮层关闭后，焦点应平滑回归触发元素或当前活跃编辑器。
6. **IME 中文输入法组合态保护**
   - 任何输入框监听 `Enter` 提交、`Esc` 取消、`/` 或单键快捷键时，**必须先判断 `if (isComposingEvent(e)) return;`**，避免中文拼音选词按回车导致误提交或误关闭。
7. **加载状态（Loading）防闪烁原则**
   - `< 150ms` 的本地极速读写操作不展示转圈，使用 `<Spinner delayMs={150} />` 避免闪烁；
   - 列表/页面首屏加载优先使用 `<Skeleton />` 占位；
   - 文件导出、大批量导入等长耗时任务参考 `apps/desktop/src/services/export-toast.tsx` 的非阻塞进度卡片模式（延迟显现 → 原地切换成功/失败）。
8. **空状态（EmptyState）分层规范**
   - **初始无数据（主视图/大弹窗）**：使用 `<EmptyState size="md" />`，包含图标、简明标题、一句场景说明，并尽可能提供主引导操作按钮（如「新建文档」/「导入文件」）。
   - **搜索或筛选无匹配（紧凑浮层/列表）**：使用 `<EmptyState size="sm" />`，提示「未找到匹配的项」并引导更换关键词或清空筛选。
9. **错误反馈规范**
   - **严禁直接将底层原始英文异常堆栈（如 Rust `io::Error`）裸露给用户**；须将常见权限、磁盘空间、文件占用、路径失效等错误转译为简明可读的中文原因（参考 `formatExportErrorMessage`）。
   - 瞬时操作失败用 `toast.error(...)`；可恢复错误（如导出失败、保存异常）优先提供「重试」按钮；编辑器渲染崩溃由 `EditorErrorBoundary` 隔离兜底，保障用户本地文件零损。
10. **操作撤销与三级危险确认梯度**
    - **一级（可逆操作）**：移入回收站、删除表格行/导图节点、拖拽自动切换排序 → **直接执行，不弹窗打断**，通过 Toast 提供「撤销」按钮或支持 `Mod+Z` 回退。
    - **二级（单项轻量不可逆）**：回收站单条彻底删除、删除单个历史快照 → **行内二次确认（4 秒无操作自动复位）**，兼顾安全与流畅度。
    - **三级（高危/批量/全局不可逆）**：清空全部历史版本、未保存落盘失败强制关窗、整张导图覆盖导入 → **使用 `<ConfirmDialog tone="danger" />`**，明确说明影响范围。
11. **长文件名截断与路径展示**
    - 文件名过长时优先采用**保留扩展名的中间截断**（参考 `truncateMiddleFileName`），并在 `title` 中保留完整路径/文件名供悬停查看；路径文本统一使用 `font-mono` 并提供一键复制反馈（`Check` 图标停留 `1.5s`）。
12. **只读 / 页面锁定态与可拖拽分割线**
    - 页面处于只读或锁定状态时：工具栏隐藏或禁用写入类控件，并用统一的语义提示（`InlineAlert tone="warning"` 或顶栏锁定状态徽章）告知原因，禁止点击后静默无反应。
    - 可拖拽调节宽度的分割条（侧边栏、分屏、表格列宽）应具备悬停高亮反馈、`cursor-col-resize` 光标，并支持**双击复位默认宽度**。

---

## 5. 全局规范与五大业务模块专属规范边界

所有业务模块的外壳容器、弹窗、下拉框、右键菜单视觉、Tooltip、错误与撤销机制**必须遵循全局规范**；同时允许各专业模块保留以下领域专属交互：

| 业务模块 | 允许保留的专属专业交互 | 需遵守的全局约束 |
| --- | --- | --- |
| **富文本文档** (`@sedge/module-document`) | `.doc-theme-scope` 独立文档排版；块级左侧拖拽手柄与整块高亮；划词浮动工具条（Bubble Menu）；`/` 与中文 `、` 双区斜杠插入菜单；表格行列悬浮控制条 | 浮层统一使用 `--radius-lg`、`--shadow-lg`、`--z-floating`；复用 `@sedge/ui` 的 `EmojiPicker` 与 `@sedge/editor-shared` 的 `LinkEditPanel` / `EditorFindReplaceBar` |
| **Markdown** (`@sedge/module-markdown`) | CodeMirror 6 Live Preview 语法装饰与源码模式切换；行号边栏；双向链接 `[[` 联想补全；上下文块转换右键菜单 | 选中文本高亮跟随 `--doc-accent / --accent`；自定义右键菜单必须做视口防溢出并采用 `--z-context-menu` 与 `--shadow-lg` |
| **多维数据库** (`@sedge/module-database`) | 20+ 字段类型单元格内联编辑；矩形框选与 TSV 剪贴板粘贴；虚拟滚动表格、看板、日历、画廊视图；用户自定义多色单选/状态胶囊 | 单元格浮层与下拉选择统一复用 `@sedge/ui` 的 `AnchoredPopover`、`Select` 与 `EmojiPicker`；只读/删除提示使用语义变量 |
| **无限画布** (`@sedge/module-canvas`) | Konva 三层动静隔离舞台；底部居中胶囊工具坞（`--radius-2xl` 特例）；选中图元顶部属性浮条；`Space` 抓手平移与滚轮缩放；智能吸附对齐线 | 画布外围工具栏/提示条使用全局语义变量（`--warning-*`、`--danger-*`）与 `IconButton` / 规范 Tooltip；选框色可采用 `--selection-accent` |
| **思维导图** (`@sedge/module-mindmap`) | React Flow + `d3-flextree` 自动布局；`Tab / Enter / Space / Ctrl+/` 纯键盘建树流；节点拖拽三区重挂载；分支彩虹语义色；右下角轻量快捷键提示角标 | 导入/导出弹窗统一复用 `Dialog` + `SegmentedControl` + `Button` + `Textarea`；节点关联文档下拉统一使用 `@sedge/ui` 的 `Select` |

---

## 6. AI 与贡献者开发自检清单

提交代码或生成新 UI 前，请逐项核对：

- [ ] **零硬编码样式**：是否全部使用 `tokens.css` 变量？是否避免了 `text-red-500`、`border-amber-500/30`、`#2563eb` 和随意 `text-[11.5px]` 像素字号？
- [ ] **深浅色与高亮色验证**：在浅色模式、深色模式、默认墨黑强调色与彩色强调色、以及「界面字号：大（18px）」下是否均清晰协调？
- [ ] **优先复用公共组件**：按钮/纯图标按钮是否用 `Button` / `IconButton`？下拉框是否用 `Select`？弹窗/确认框/抽屉是否用 `Dialog` / `ConfirmDialog` / `Drawer`？
- [ ] **交互细节完整**：纯图标按钮是否有 `label`/Tooltip？输入框回车是否做了 `isComposingEvent` 中文输入法保护？异步按钮是否有 `loading` 防连点？弹窗/浮层 `Esc` 是否只关闭最顶层？
- [ ] **危险操作与错误提示**：是否消灭了 `window.confirm`？报错文案是否人类可读？统计数字是否加了 `tabular-nums`？
- [ ] **文档同步**：若新增或改动了公共变量/组件，是否已同步更新本 `UI_GUIDELINES.md`？

---

## 7. 国际化（i18n）与防长文本破坏排版规范

Sedge 桌面端及其公共包统一通过 `@sedge/i18n`（基于 `i18next` + `react-i18next`）提供多语言支持，首批支持 `zh-CN`、`en-US`、`system`（跟随系统）与开发期 `pseudo`（分档伪本地化：短词 2～2.5×、长句约 1.5×）。

1. **禁止本地化的边界红线**：文件路径、系统目录（`.sedge` / `.assets` / `.trash`）、`localStorage` 键名、IPC 命令名、内部节点/字段 ID 与用户笔记正文**严禁本地化**。
2. **错误码与业务判断**：Rust 后端与前端的错误分类判断**严禁依赖中文子串匹配**（如 `includes('不存在')`），必须统一使用稳定错误码映射。
3. **弹性布局防溢出**：
   - 含文本容器禁止写死固定宽 `w-[...]`，改用 `min-w` / `max-w` 或 `flex-wrap`；
   - `Button` 与 `SegmentedControl` 使用 `min-h-*` 替代死高度，单行高密区（侧栏导航、标签页、菜单项）必须带 `min-w-0 truncate` 并配置 `title` 悬浮全显；
   - 左文右控行（如 `SettingsRow`）允许 `flex-wrap` 自动折行，3 个及以上长选项优先使用 `Select` 而非横向分段器；
   - 工具栏坚持「纯图标 `IconButton` + Tooltip」承接文案，天然免疫词长膨胀；
   - 非中文语言（`:root[lang]:not([lang^="zh"])`）自动启用 `overflow-wrap: break-word; hyphens: auto;`。
4. **排版验收基准**：任何新 UI 必须在 **最小窗口（900×620）+ 18px 大字号 + `pseudo` 伪本地化模式** 下验收，确认无裁切（`]` 完整可见）、无重叠、无横向滚动条溢出。
