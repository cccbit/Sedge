# Sedge

[![CI](https://github.com/cccbit/Sedge/actions/workflows/ci.yml/badge.svg)](https://github.com/cccbit/Sedge/actions/workflows/ci.yml)
[![Release Desktop](https://github.com/cccbit/Sedge/actions/workflows/release-desktop.yml/badge.svg)](https://github.com/cccbit/Sedge/actions/workflows/release-desktop.yml)
[![License: GPL-3.0-only](https://img.shields.io/badge/License-GPL--3.0--only-blue.svg)](LICENSE)

**Sedge** 是一款现代化、**本地优先（Local-First）**的个人知识工作空间。采用 `pnpm` Workspace Monorepo 架构，将 Markdown 写作、富文本块文档、无限画布、思维导图与多维数据库整合在统一的工作区中。

> **开发路线说明**：当前阶段聚焦 **桌面端（Tauri 2）** 开发与自动打包发布；移动端（`@sedge/mobile`）暂缓推进，仅保留基础工程骨架。

---

## 核心特性

- **多模态知识模块**
  - **Markdown 编辑器** (`@sedge/module-markdown`)：基于 CodeMirror 6，集成 unified/remark/rehype 管线、GFM、Frontmatter、KaTeX 数学公式、Shiki 代码高亮与 DOMPurify 安全净化。
  - **富文本块文档** (`@sedge/module-document`)：基于 Tiptap / ProseMirror，支持表格、任务列表、代码块高亮、数学公式与丰富排版工具。
  - **无限画布** (`@sedge/module-canvas`)：基于 Konva / react-konva，结合 RBush 空间索引实现流畅的大规模图形缩放与检索。
  - **思维导图** (`@sedge/module-mindmap`)：基于 React Flow (`@xyflow/react`) 与 `d3-flextree` 自动布局。
  - **多维数据库** (`@sedge/module-database`)：基于 TanStack Table、TanStack Virtual 与 dnd-kit，支持虚拟滚动与拖拽排序。
- **桌面端原生能力** (`@sedge/desktop`)
  - 基于 **Tauri 2 + Rust** 构建，支持本地文件系统 Vault 与 `notify` 实时文件监听。
  - 内置 SQLite (`rusqlite`) 索引与 `jieba-rs` 中文分词搜索。
  - 支持反向链接、文件快照、回收站以及 ZIP 备份与恢复校验。
  - 原生窗口体验：系统托盘最小化、关闭行为设置、Acrylic / Mica 半透明窗口效果。
- **扩展与工具链**
  - **MCP 服务端** (`@sedge/mcp-server`)：内置 `sedge-mcp` CLI，便于与 AI 工具链集成。
  - **开源许可证合规审计**：内置 `tooling/license-audit/audit.mjs`，自动校验工作区直接生产依赖的开源协议。

---

## 项目结构

```text
Sedge/
├── apps/
│   ├── desktop/              # 【当前主力】Tauri 2 + React 19 桌面端应用 (@sedge/desktop)
│   │   └── src-tauri/        # Rust 后端（Vault、SQLite 索引、分词、监听、备份）
│   ├── web/                  # Web 端工程（辅助验证，非当前发布重点）
│   └── mobile/               # 移动端骨架（暂缓开发）
├── packages/
│   ├── shared-types/         # 共享 TypeScript 类型定义 (@sedge/shared-types)
│   ├── core/                 # 核心领域逻辑与存储抽象 (@sedge/core)
│   ├── ui/                   # 共享 UI 组件库 (@sedge/ui)
│   ├── module-markdown/      # Markdown 编辑与预览模块 (@sedge/module-markdown)
│   ├── module-document/      # 富文本块文档模块 (@sedge/module-document)
│   ├── module-canvas/        # 无限画布模块 (@sedge/module-canvas)
│   ├── module-mindmap/       # 思维导图模块 (@sedge/module-mindmap)
│   ├── module-database/      # 多维数据库模块 (@sedge/module-database)
│   └── mcp-server/           # MCP 服务端 CLI (@sedge/mcp-server)
├── tooling/
│   ├── benchmarks/           # 存储与导图布局性能基准脚本
│   ├── license-audit/        # 依赖许可证合规审计脚本
│   └── tsconfig/             # 共享 TypeScript 配置
└── .github/workflows/        # CI 校验与桌面端自动打包发布工作流
```

---

## 技术栈

| 层级 | 主要技术 |
| --- | --- |
| Monorepo / 包管理 | pnpm 10 (`pnpm@10.33.0`)、TypeScript 5.8 |
| 前端框架 | React 19、Vite 6、Tailwind CSS v4、Zustand 5、Lucide Icons |
| 桌面端运行时 | Tauri 2、Rust 2021、rusqlite (bundled)、jieba-rs、notify |
| 内容模块 | CodeMirror 6、Tiptap / ProseMirror、Konva、RBush、React Flow、d3-flextree、TanStack Table / Virtual、dnd-kit、KaTeX、Shiki |
| 测试与质量 | Vitest 3、Cargo Test、自定义许可证审计脚本 |

---

## 快速开始

### 环境要求

- **Node.js**：`>= 20`（推荐 `22`）
- **pnpm**：`10.33.0`（可通过 `corepack enable` 自动启用）
- **Rust / Tauri 系统依赖**：请参考 [Tauri 2 前置条件文档](https://v2.tauri.app/start/prerequisites/)

### 安装依赖

```bash
pnpm install
```

### 桌面端开发

```bash
# 仅启动桌面端前端热更新 (Vite)
pnpm dev

# 启动桌面端 Tauri 完整窗口（前端 + Rust 后端）
pnpm dev:desktop
```

### 构建与验证

```bash
# 构建桌面端前端资源
pnpm build

# 构建桌面端二进制（不生成安装包）
pnpm build:desktop

# 类型检查（桌面端及其依赖包）
pnpm --filter @sedge/desktop... typecheck

# 单元测试（桌面端及其依赖包）
pnpm --filter @sedge/desktop... test

# Rust 后端单元测试
pnpm test:rust

# 开源许可证合规审计
pnpm license:audit
```

### 基准测试

```bash
node tooling/benchmarks/database-storage-bench.mjs
node tooling/benchmarks/mindmap-layout-bench.mjs
```

---

## GitHub 自动打包与 CI

仓库 `.github/workflows/` 下已配置 2 条自动化工作流，聚焦桌面端质量校验与安装包自动打包：

| 工作流文件 | 触发条件 | 作用 |
| --- | --- | --- |
| [ci.yml](.github/workflows/ci.yml) | `push` (`main`) / `pull_request` / 手动触发 | 对桌面端及其依赖包执行许可证审计、`typecheck`、`vitest` 测试、前端构建，以及 Rust `cargo test` |
| [release-desktop.yml](.github/workflows/release-desktop.yml) | 推送 `v*` 标签（如 `v0.1.0`） / 手动触发 | 使用 Tauri 2 自动打包桌面端安装包（Windows NSIS、Linux `.deb` / AppImage），并上传到 GitHub **Draft Release** |

### 自动打包与发布步骤

1. **配置 Actions 写入权限**
   - 前往仓库 **Settings → Actions → General → Workflow permissions**。
   - 选择 **Read and write permissions**（用于创建 Draft Release 并上传打包产物）。

2. **触发自动打包**
   - 同步更新 `package.json`、`apps/desktop/package.json`、`apps/desktop/src-tauri/tauri.conf.json`、`apps/desktop/src-tauri/Cargo.toml` 中的版本号。
   - 提交并推送版本标签：
     ```bash
     git tag v0.1.0
     git push origin v0.1.0
     ```
   - 也可以在 GitHub **Actions → Release Desktop (Tauri) → Run workflow** 中手动触发打包（支持自定义 Release 标题和 Pre-release 标记）。

3. **下载与发布**
   - 工作流完成后，在仓库 **Releases** 页面审阅草稿并下载对应平台的安装包，确认无误后点击发布。

> **提示**：当前 `apps/desktop/src-tauri/icons/` 包含 Windows (`icon.ico`) 与 Linux (`32x32.png`、`128x128.png`) 图标。如需同时自动打包 macOS (`.dmg` / `.app`)，补充 `icon.icns` 后在 `release-desktop.yml` 的矩阵中取消 macOS 任务注释即可。

---

## 开源协议

本项目基于 [GPL-3.0-only](LICENSE) 协议开源。

工作区所有直接生产依赖均会通过 `pnpm license:audit` 进行合规校验，确保仅引入允许商业使用的宽松开源协议（MIT、Apache-2.0、BSD、ISC 等）。
