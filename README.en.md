# Agent Atlas

> **Zero-runtime-dependency** **24-client AI coding agent rules & skills converter** (576 lossless bidirectional conversions across Codex/`AGENTS.md`, `CLAUDE.md`, Cursor `.mdc`, GitHub Copilot, Windsurf, Cline/Roo, `GEMINI.md`, Antigravity, Trae, Kiro, WorkBuddy/CodeBuddy, Hermes/OpenClaw `SOUL.md`, DeepSeek `dsh`, Qwen Code, Qoder/Lingma, Baidu Comate, JetBrains Junie, Augment Code, Kilo Code, Zed, Goose, Crush, Amazon Q, `SKILL.md`), **24-rule conflict & token budget auditor**, **interactive file-path scope simulator**, **dual-transport MCP server (20 clients)**, and **iOS 27 Volumetric Liquid Glass offline workbench**.

[简体中文](./README.md) · [Live Offline Workbench (GitHub Pages)](https://kenxu888.github.io/agent-atlas/) · [Download Win / macOS / Linux Releases](https://github.com/kenxu888/agent-atlas/releases) · [Friendly Link: LINUX DO](https://linux.do/)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Zero Runtime Dependencies](https://img.shields.io/badge/runtime%20deps-0-10b981.svg)](#architecture)
[![24 AI Agent Formats](https://img.shields.io/badge/formats-24%20clients%20%C2%B7%20576%20pairs-6366f1.svg)](#highlights)
[![Tests](https://img.shields.io/badge/tests-1994%20passed-2563eb.svg)](#verification)

---

## Highlights

- **24-Client Lossless Bidirectional Converter (576 Pairwise Conversions)**: Full normalization, path detection (`isKnownRulePath`), native frontmatter parsing, and lossless conversion across `Codex / AGENTS.md`, `Claude Code`, `Cursor`, `GitHub Copilot`, `Windsurf`, `Cline / Roo`, `Gemini CLI`, `Antigravity`, `Trae`, `Kiro`, `WorkBuddy / CodeBuddy`, `Hermes / OpenClaw (SOUL.md)`, `DeepSeek (dsh)`, `Qwen Code`, `Qoder / Lingma`, `Baidu Comate`, `JetBrains Junie`, `Augment Code`, `Kilo Code`, `Zed (.rules)`, `Goose (.goosehints)`, `Crush (CRUSH.md)`, `Amazon Q`, and `Agent Skills (SKILL.md)`.
- **24-Rule Conflict, Token Budget, Scope & Clarity Auditor**: 0–100 score (Grades A–F) across 5 dimensions (`conflict`, `budget`, `scope`, `clarity`, `hygiene`) with bilingual English/Chinese fix snippets, scope-aware contradiction detection, dead relative link checks, and prompt-cache bloat metrics.
- **Interactive File-Path Scope Simulator & 3-Layer Scope Atlas**: Enter any file path (e.g. `apps/web/src/App.tsx`) to inspect matched rules, match reasons, per-file context token share, active AI clients, and active-only conflicts—plus interactive 3-layer SVG topology & Mermaid export.
- **10 Tech-Stack Bilingual Templates + Single-Source `sync` Compiler**: Maintain one canonical source (`.agent-atlas/rules/**/*.md` or `AGENTS.md`) and compile synchronized rule files across any of the 24 clients with deterministic FNV-1a sync banners and 5-state drift detection (`in-sync`, `drifted`, `modified`, `unmanaged`, `missing`).
- **Dual-Transport MCP Server (`stdio` + Local `Streamable HTTP`) + 20-Client Config Generator**: Exposes 6 tools (`audit_rules`, `simulate_file_scope`, `convert_rules`, `token_budget`, `sync_from_source`, `list_templates`) and prints ready-to-paste configs for 20 AI clients including Claude Desktop, Claude Code, Codex CLI (TOML), Cursor, VS Code, Windsurf, Cline, Antigravity, Gemini CLI, OpenCode, Zed, Roo Code, Trae, Kiro, Cherry Studio, WorkBuddy, Qoder/Lingma, Baidu Comate, Augment Code, and Kilo Code.
- **iOS 27 Volumetric Liquid Glass Offline Workbench**: Dual themes (`Light Pearlescent` + `Dark Sapphire`), `4×6` 24-client Bento grid with quick presets (`All (24)` / `Common 4` / `CN Stack` / `Clear`), instant `中 / EN` switching, strict `connect-src 'none'` CSP, zero external requests.

---

## Showcase (`1440×900`)

![Audit & Token Budget Workbench (Light Pearlescent)](./docs/assets/screenshot-audit-light.png)
![24-Client 4x6 Bento Converter & Templates (Light Pearlescent)](./docs/assets/screenshot-convert-light.png)
![3-Layer Scope Atlas & File-Path Simulator (Dark Sapphire)](./docs/assets/screenshot-atlas-dark.png)

---

## Quick Start

### 1. Zero-Install Web Workbench
Open **[https://kenxu888.github.io/agent-atlas/](https://kenxu888.github.io/agent-atlas/)** directly in your browser. All parsing, auditing, conversion, and simulation run 100% locally.

### 2. Prebuilt Binaries & Portable Package (Win / macOS / Linux)
Download from **[GitHub Releases](https://github.com/kenxu888/agent-atlas/releases)** (verified with `SHA256SUMS.txt`):
- `agent-atlas-v0.1.0-win-x64.zip` — Windows x64 standalone SEA executable
- `agent-atlas-v0.1.0-macos-arm64.zip` — macOS Apple Silicon SEA + `agent-atlas-ui.command`
- `agent-atlas-v0.1.0-macos-x64.zip` — macOS Intel SEA + `agent-atlas-ui.command`
- `agent-atlas-v0.1.0-linux-x64.tar.gz` — Linux x64 standalone SEA executable
- `agent-atlas-v0.1.0-portable.zip` — Universal portable bundle (requires Node.js ≥ 20)

### 3. CLI & MCP Server from Source

```bash
git clone https://github.com/kenxu888/agent-atlas.git
cd agent-atlas
npm ci && npm run build

node packages/cli/dist/bin.js ui
node packages/cli/dist/bin.js audit
node packages/cli/dist/bin.js simulate apps/web/src/App.tsx
node packages/cli/dist/bin.js sync --targets claude-md,cursor-mdc,workbuddy,deepseek-dsh,hermes,antigravity --write
node packages/mcp/dist/bin.js --print-config codex-cli
node packages/mcp/dist/bin.js --transport http --host 127.0.0.1 --port 3333
```

---

## Architecture

| Workspace | Responsibility | Runtime Deps |
|---|---|---|
| `@agent-atlas/core` | 24-format parser, `isKnownRulePath`, normalizer, directive extractor, bilingual token estimator, glob engine, 576 pairwise conversions | 0 (0 `node:*`) |
| `@agent-atlas/auditor` | 24 audit rules, 5-dimension scoring, bilingual fixes, Text/Markdown/JSON formatters | 0 (0 `node:*`) |
| `@agent-atlas/atlas` | 3-layer scope topology graph, interactive file-path scope simulator, rule workspace diff | 0 (0 `node:*`) |
| `@agent-atlas/templates` | 10 bilingual tech-stack templates, single-source FNV-1a 24-client sync compiler | 0 (0 `node:*`) |
| `@agent-atlas/cli` | 10-command CLI + local loopback Liquid Glass UI server | 0 |
| `@agent-atlas/mcp` | Dual-transport (`stdio` + `Streamable HTTP`) MCP server + 20-client config generator | 0 |
| `@agent-atlas/hooks` | Safe managed Git hook installer (24 formats), 5-state sync drift detector, CI workflow generator | 0 |
| `@agent-atlas/action` | GitHub Action (`action.yml` + deterministic `packages/action/dist/action.cjs`) | 0 |
| `@agent-atlas/web` | iOS 27 Volumetric Liquid Glass 24-client `4×6` Bento offline workbench (`connect-src 'none'`) | 0 (0 `node:*`) |

## Verification

```bash
npm run build && npm run typecheck && npm test && npm run test:release && npm run check:bundle
```

---

## Friendly Link & License

- Friendly Link: **[LINUX DO Community](https://linux.do/)**
- Contributing: see [CONTRIBUTING.md](./CONTRIBUTING.md)
- License: [MIT](./LICENSE)
