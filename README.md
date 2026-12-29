# Agent Atlas

> **零运行时依赖**的 **24 大 AI 编程代理与 IDE 规则/技能全生态双向转换器（576 组无损转换）**、**24 规则冲突与 Token 预算审计引擎**、**交互式文件路径作用域模拟器**、**双传输 MCP Server（支持 20 客户端配置一键生成）** 与 **iOS 27 立体液态玻璃离线工作台**。

[English](./README.en.md) · [在线离线工作台 (GitHub Pages)](https://kenxu888.github.io/agent-atlas/) · [下载 Win / macOS / Linux 运行包](https://github.com/kenxu888/agent-atlas/releases) · [友情链接：LINUX DO 社区](https://linux.do/)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Zero Runtime Dependencies](https://img.shields.io/badge/runtime%20deps-0-10b981.svg)](#架构与零依赖设计)
[![24 AI Agent Formats](https://img.shields.io/badge/formats-24%20clients%20%C2%B7%20576%20pairs-6366f1.svg)](#支持的-24-大规则与技能生态)
[![Tests](https://img.shields.io/badge/tests-1994%20passed-2563eb.svg)](#验证与质量保证)

---

## 为什么需要 Agent Atlas？

当同一个仓库同时面向 Codex CLI、Claude Code、Cursor、GitHub Copilot、Windsurf、Cline / Roo、Gemini CLI、Antigravity、Trae、Kiro、WorkBuddy / CodeBuddy、Hermes / OpenClaw、DeepSeek (`dsh`)、Qwen Code、Qoder / 通义灵码、文心快码 Comate、JetBrains Junie、Augment Code、Kilo Code、Zed、Goose、Crush、Amazon Q 与 `SKILL.md` 协作时，规则文件很快会出现 4 类隐性失控：

1. **跨端指令打架**：`AGENTS.md` 要求 `pnpm`，`.cursor/rules/ui.mdc` 却写着 `Use npm`；中文回复与英文文档指令互相覆盖。
2. **常驻 Token 隐形爆炸**：几千 token 的历史规则每次对话都被塞进系统提示词，既拖慢首字延迟又直接拉垮 Prompt Cache 命中率。
3. **Glob / 作用域黑盒**：打开 `apps/web/src/App.tsx` 时，到底哪几条规则生效、分别占了多少 Token、有没有互相冲突，肉眼几乎无法判断。
4. **多端维护漂移**：手改完 `AGENTS.md` 忘了同步其他客户端，导致团队里不同工具的 AI 表现各异。

**Agent Atlas** 在 **100% 本地离线、零第三方运行时依赖** 的前提下，一次性解决上述全部痛点。

---

## 界面预览（iOS 27 立体液态玻璃 · 浅色珠光 / 深色蓝宝石）

> 纯静态浏览器运行，严格 CSP `connect-src 'none'`，绝不向任何服务器上传你的规则内容。

### 1. 审计评分、5 维健康度、Token 预算热力图与冲突定位（浅色珠光）
![Agent Atlas 审计与 Token 预算视图（浅色珠光）](./docs/assets/screenshot-audit-light.png)

### 2. 24 大 AI 客户端 4×6 Bento 转换/同步网格（含一键「国内主力」）+ 10 套技术栈双语模板（浅色珠光）
![Agent Atlas 24 端转换与模板视图（浅色珠光）](./docs/assets/screenshot-convert-light.png)

### 3. 交互式文件路径作用域模拟器 + 3 层作用域拓扑图（深色蓝宝石）
![Agent Atlas 作用域拓扑与路径模拟视图（深色蓝宝石）](./docs/assets/screenshot-atlas-dark.png)

---

## 支持的 24 大规则与技能生态（24×24 = 576 组无损双向转换）

| # | AI 客户端 / 生态 | 原生规则路径 / 目录 | Frontmatter & Glob |
|---|---|---|---|
| 1 | **Codex / AGENTS.md**（通吃 OpenCode / Aider / Magpie） | `AGENTS.md`、`AGENTS.override.md`（目录继承） | 目录继承 |
| 2 | **Claude Code** | `CLAUDE.md`、`CLAUDE.local.md`、`.claude/rules/*.md` | 是（`paths`） |
| 3 | **Cursor** | `.cursor/rules/*.mdc` / `*.md`、`.cursorrules` | 是（`globs` / `alwaysApply`） |
| 4 | **GitHub Copilot** | `.github/copilot-instructions.md`、`.github/instructions/*.instructions.md` | 是（`applyTo`） |
| 5 | **Windsurf** | `.windsurf/rules/*.md`、`.windsurfrules` | 是（`trigger` / `globs`） |
| 6 | **Cline / Roo Code** | `.clinerules`、`.clinerules/*.md`、`.roo/rules/*.md` | 否 |
| 7 | **Gemini CLI** | `GEMINI.md`（目录继承） | 目录继承 |
| 8 | **Antigravity**（Google） | `.agents/rules/*.md`、`.agent/rules/*.md` | 是（`trigger` / `globs`） |
| 9 | **Trae**（字节） | `.trae/rules/*.md` | 是（`globs` / `alwaysApply`） |
| 10 | **Kiro**（AWS） | `.kiro/steering/*.md` | 是（`inclusion` / `fileMatchPattern`） |
| 11 | **WorkBuddy / CodeBuddy**（腾讯） | `CODEBUDDY.md`、`.codebuddy/rules/*.md`、`.codebuddy/rules.md` | 目录继承 |
| 12 | **Hermes / OpenClaw** | `SOUL.md`、`.hermes/SOUL.md` | 否 |
| 13 | **DeepSeek Agent (`dsh`)** | `.dsh/AGENTS.md`、`AGENTS.local.md` | 否 |
| 14 | **Qwen Code**（通义千问 CLI） | `QWEN.md`（目录继承） | 目录继承 |
| 15 | **Qoder / 通义灵码**（阿里） | `.qoder/rules/*.md`、`.lingma/rules/*.md` | 是（`trigger` / `globs`） |
| 16 | **文心快码 Comate**（百度） | `.comate/rules/*.md`、`.comate/rules/*.mdr` | 是（`globs` / `alwaysApply`） |
| 17 | **JetBrains Junie** | `.junie/guidelines.md`、`.junie/AGENTS.md`、`.junie/rules/*.md` | 否 |
| 18 | **Augment Code** | `.augment/rules/*.md` / `*.mdc`、`.augment-guidelines` | 是（`type` / `globs`） |
| 19 | **Kilo Code** | `.kilocode/rules/*.md` | 否 |
| 20 | **Zed** | `.rules` | 否 |
| 21 | **Goose**（Block） | `.goosehints` | 否 |
| 22 | **Crush**（Charm） | `CRUSH.md`（目录继承） | 目录继承 |
| 23 | **Amazon Q Developer** | `.amazonq/rules/*.md` | 否 |
| 24 | **Agent Skills (`SKILL.md`)** | `.agents/skills/<name>/SKILL.md`、`.codebuddy/skills/*/SKILL.md` | 是（`name` / `description` / `globs`） |

---

## 快速开始

### 方式 1：浏览器直接打开（零安装）
直接访问 **[GitHub Pages 在线工作台](https://kenxu888.github.io/agent-atlas/)**，拖入你的规则文件即可本地审计、24 端转换/同步、模拟作用域与对比 Diff。

### 方式 2：下载免安装运行包（Windows / macOS / Linux）
前往 **[GitHub Releases](https://github.com/kenxu888/agent-atlas/releases)** 下载对应平台的预打包版本（含 `SHA256SUMS.txt` 校验）：

| 平台 | 下载包 | 说明 |
|---|---|---|
| **Windows (x64)** | `agent-atlas-v0.1.0-win-x64.zip` | 内置 Node 26 SEA 独立可执行文件（`agent-atlas.exe`） |
| **macOS Apple Silicon** | `agent-atlas-v0.1.0-macos-arm64.zip` | 内置 SEA + 双击 `agent-atlas-ui.command` 即开本地界面 |
| **macOS Intel** | `agent-atlas-v0.1.0-macos-x64.zip` | 内置 SEA + 双击 `agent-atlas-ui.command` 即开本地界面 |
| **Linux (x64)** | `agent-atlas-v0.1.0-linux-x64.tar.gz` | 内置 SEA 独立可执行文件 |
| **全平台便携版** | `agent-atlas-v0.1.0-portable.zip` | 单文件 `agent-atlas.cjs` + Win/macOS/Linux 启动器（需 Node ≥ 20） |

> macOS 首次从浏览器下载并解压后，如遇 Gatekeeper 拦截，可在解压目录执行 `xattr -dr com.apple.quarantine .` 后双击 `agent-atlas-ui.command`。

### 方式 3：源码克隆与 CLI 使用（需 Node.js ≥ 20）

```bash
git clone https://github.com/kenxu888/agent-atlas.git
cd agent-atlas
npm ci && npm run build

# 1. 启动本地离线液态玻璃工作台（自动加载当前仓库所有 24 种规则文件）
node packages/cli/dist/bin.js ui

# 2. 审计当前仓库的规则冲突、Token 预算、Glob 与死链（双语输出）
node packages/cli/dist/bin.js audit --locale zh

# 3. 模拟打开某个具体文件时实际生效的规则、Token 占比与活动冲突
node packages/cli/dist/bin.js simulate apps/web/src/App.tsx --locale zh

# 4. 单一事实源（.agent-atlas/rules/**/*.md 或 AGENTS.md）一键同步到多端
node packages/cli/dist/bin.js sync --targets claude-md,cursor-mdc,workbuddy,deepseek-dsh,hermes,antigravity --write

# 5. 从 10 套内置双语技术栈模板快速初始化规则
node packages/cli/dist/bin.js init --list
node packages/cli/dist/bin.js init --templates typescript,react-next,git-workflow --pm pnpm --locale zh --write

# 6. 导出 3 层作用域拓扑（Mermaid）与工作区 Diff
node packages/cli/dist/bin.js graph --format mermaid --locale zh
node packages/cli/dist/bin.js diff ./before-dir ./after-dir --locale zh
```

---

## 双传输 MCP Server（支持 20 大主流 AI 客户端配置生成）

`@agent-atlas/mcp` 同时支持 **`stdio`**（兼容 `Content-Length` 与 NDJSON 双分帧）和 **本地 `Streamable HTTP`**（`127.0.0.1` 回环绑定 + `Origin` 防 DNS rebinding 保护），向 AI Agent 暴露 6 个生产级工具：
`audit_rules` · `simulate_file_scope` · `convert_rules` · `token_budget` · `sync_from_source` · `list_templates`。

一键打印任意 **20 大主流 AI 客户端**（Claude Desktop、Claude Code、Codex CLI TOML、Cursor、VS Code、Windsurf、Cline、Antigravity、Gemini CLI、OpenCode、Zed、Roo Code、Trae、Kiro、Cherry Studio、WorkBuddy / CodeBuddy、Qoder / Lingma、Baidu Comate、Augment Code、Kilo Code）的即粘贴配置：

```bash
node packages/mcp/dist/bin.js --print-config codex-cli
node packages/mcp/dist/bin.js --print-config workbuddy
node packages/mcp/dist/bin.js --print-config cursor --transport http --port 3333
node packages/mcp/dist/bin.js --transport http --host 127.0.0.1 --port 3333
```

---

## GitHub Action 与 Git Hook / 漂移门禁

```yaml
name: Agent Atlas
on:
  pull_request:
  push:
    branches: ['main']
permissions:
  contents: read
  pull-requests: write
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: kenxu888/agent-atlas@v0.1.0
        with:
          fail-on: error
          locale: zh
          always-on-budget: 4000
          max-file-tokens: 1500
          total-budget: 10000
          comment-pr: true
          github-token: ${{ github.token }}
```

```bash
# 安全注入受管 Git pre-commit 区块（自动监听全部 24 种格式，绝不覆盖已有 hook）
node packages/hooks/dist/bin.js install --staged-only --fail-on error

# 检测多端生成文件与单一事实源是否产生漂移（in-sync / drifted / modified / unmanaged / missing）
node packages/hooks/dist/bin.js drift --targets claude-md,cursor-mdc,workbuddy,deepseek-dsh --locale zh
```

---

## 24 条审计规则一览（5 维 0–100 评分）

- **冲突检测 (`AA-CONF-001` ~ `005`)**：包管理器冲突、回复/文档语言冲突、测试框架冲突、缩进/引号/分号/模块风格冲突、同值正反极性矛盾（按作用域交集判定，自动排除 `manual` 跨文件误报）。
- **Token 预算与缓存 (`AA-BUD-001` ~ `005`)**：常驻上下文超 4,000 Token、单文件超 1,500 Token、工作区总量超 10,000 Token、常驻代码块占比超 45%、跨文件重复段落浪费。
- **作用域与 Glob (`AA-SCP-001` ~ `005`)**：非法/越界 Glob、空 Glob 死规则、过宽通配 `**`、无效/抵消排除模式、格式不支持的 Frontmatter 元数据。
- **清晰度与可执行性 (`AA-CLR-001` ~ `005`)**：`model-decision` / `SKILL.md` 缺描述、`SKILL.md` 缺 `name`、空泛无验证指令、缺少验证命令、相对路径引用死链。
- **结构与规范 (`AA-HYG-001` ~ `004`)**：Frontmatter 解析错误、空壳/纯注释规则、旧版废弃文件名（`.cursorrules` / `.windsurfrules`）、超 500 Token 无标题/列表长文墙。

---

## 架构与零依赖设计

```text
packages/core       # 24 格式解析/规范化/指令提取/中英 Token 估算/Glob 匹配/576 组双向转换（0 node:*）
packages/auditor    # 24 条规则 · 5 维评分 · 中英双语修复建议 · Text/Markdown/JSON 格式化（0 node:*）
packages/atlas      # 3 层作用域拓扑图 · 交互式路径模拟器 · 工作区 Diff 引擎（0 node:*）
packages/templates  # 10 套双语技术栈模板 · 单一事实源 FNV-1a 多端同步编译器（0 node:*）
packages/cli        # 10 命令 CLI + 本地回环离线 Liquid Glass UI 服务
packages/mcp        # stdio + Streamable HTTP 双传输 MCP Server + 20 客户端配置生成器
packages/hooks      # 受管 Git Hook 安装器 + 5 态跨端同步漂移检测器 + CI 生成器
packages/action     # GitHub Action + action.yml + 确定性单文件 action.cjs
apps/web            # iOS 27 立体液态玻璃棱镜 24 端 4×6 Bento 零后端工作台（connect-src 'none'）
scripts/            # 纯 Node ZIP/tar.gz、单文件打包器与 Node 26 四端 SEA 发布流水线
```

## 验证与质量保证

```bash
npm run build
npm run typecheck
npm test              # 9 个 workspace 共 1,970 项 Vitest 测试
npm run test:release  # 24 项发布/归档/SEA/工作流验收测试（总计 1,994 / 1,994 通过）
npm run check:bundle  # 验证 packages/action/dist/action.cjs 确定性一致
```

---

## 友情链接与开源协议

- 友情链接：**[LINUX DO — 新的理想型社区](https://linux.do/)**
- 参与贡献：欢迎阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 提交 Issue 或 PR
- 开源协议：[MIT License](./LICENSE)
