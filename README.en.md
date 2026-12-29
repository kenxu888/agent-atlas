# Agent Atlas

> **Zero-runtime-dependency** AI coding agent rules & skills converter (`AGENTS.md`, `CLAUDE.md`, Cursor `.mdc`, GitHub Copilot, Windsurf, Cline / Roo, `GEMINI.md`, Trae, Kiro, `SKILL.md`), **24-rule conflict & token budget auditor**, **interactive file-path scope simulator**, **dual-transport MCP server (15 clients)**, and **iOS 27 Volumetric Liquid Glass offline workbench**.

[简体中文](./README.md) · [Live Offline Workbench (GitHub Pages)](https://kenxu888.github.io/agent-atlas/) · [Download Win / macOS / Linux Releases](https://github.com/kenxu888/agent-atlas/releases) · [Friendly Link: LINUX DO](https://linux.do/)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Zero Runtime Dependencies](https://img.shields.io/badge/runtime%20deps-0-10b981.svg)](#architecture)
[![Tests](https://img.shields.io/badge/tests-1000%20passed-2563eb.svg)](#verification)

---

## Highlights

- **10-Client Lossless Bidirectional Converter**: Seamlessly normalize and convert across `AGENTS.md`, `CLAUDE.md` / `.claude/rules/*.md`, Cursor `.cursor/rules/*.mdc`, GitHub Copilot `.github/copilot-instructions.md` & `*.instructions.md`, Windsurf, Cline / Roo Code, `GEMINI.md`, Trae, Kiro, and `SKILL.md` (100/100 pairwise conversion matrix).
- **24-Rule Conflict, Token Budget, Scope & Clarity Auditor**: 0–100 score (Grades A–F) across 5 dimensions (`conflict`, `budget`, `scope`, `clarity`, `hygiene`) with bilingual English/Chinese fix snippets, scope-aware contradiction detection, dead relative link checks, and prompt-cache bloat metrics.
- **Interactive File-Path Scope Simulator & 3-Layer Scope Atlas**: Enter any file path (e.g. `apps/web/src/App.tsx`) to see which exact rules match, why (`glob` / `directory` / `always` / `model-decision` / `manual`), per-file context token share, active AI clients, and active-only conflicts—plus interactive 3-layer SVG topology & Mermaid export.
- **10 Tech-Stack Bilingual Templates + Single-Source `sync` Compiler**: Maintain one canonical source (`.agent-atlas/rules/*.md` or `AGENTS.md`) and compile synchronized rule files across all chosen clients with deterministic pure-JS FNV-1a sync banners and 5-state drift detection (`in-sync`, `drifted`, `modified`, `unmanaged`, `missing`).
- **Dual-Transport MCP Server (`stdio` + Local `Streamable HTTP`) + 15-Client Config Generator**: Exposes 6 tools (`audit_rules`, `simulate_file_scope`, `convert_rules`, `token_budget`, `sync_from_source`, `list_templates`) and prints ready-to-paste configs for Claude Desktop, Claude Code, Codex CLI (TOML), Cursor, VS Code, Windsurf, Cline, Antigravity, Gemini CLI, OpenCode, Zed, Roo Code, Trae, Kiro, and Cherry Studio.
- **iOS 27 Volumetric Liquid Glass Offline Workbench**: Dual themes (`Light Pearlescent` + `Dark Sapphire`), instant `中 / EN` switching, strict `connect-src 'none'` CSP, zero external requests.

---

## Showcase (`1440×900`)

![Audit & Token Budget Workbench (Light Pearlescent)](./docs/assets/screenshot-audit-light.png)
![10-Client Bento Converter & Templates (Light Pearlescent)](./docs/assets/screenshot-convert-light.png)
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

# Launch local offline Liquid Glass UI preloaded with your repo's rules
node packages/cli/dist/bin.js ui

# Audit rules, simulate a file path, or sync from canonical source
node packages/cli/dist/bin.js audit
node packages/cli/dist/bin.js simulate apps/web/src/App.tsx
node packages/cli/dist/bin.js sync --targets claude-md,cursor-mdc,copilot,windsurf --write

# Print MCP config for any of the 15 AI clients or run Streamable HTTP MCP server
node packages/mcp/dist/bin.js --print-config codex-cli
node packages/mcp/dist/bin.js --transport http --host 127.0.0.1 --port 3333
```

---

## Architecture

| Workspace | Responsibility | Runtime Deps |
|---|---|---|
| `@agent-atlas/core` | 10-format parser, normalizer, directive extractor, bilingual token estimator, glob engine, bidirectional converter | 0 (0 `node:*`) |
| `@agent-atlas/auditor` | 24 audit rules, 5-dimension scoring, bilingual fixes, Text/Markdown/JSON formatters | 0 (0 `node:*`) |
| `@agent-atlas/atlas` | 3-layer scope topology graph, interactive file-path scope simulator, rule workspace diff | 0 (0 `node:*`) |
| `@agent-atlas/templates` | 10 bilingual tech-stack templates, single-source FNV-1a multi-client sync compiler | 0 (0 `node:*`) |
| `@agent-atlas/cli` | 10-command CLI + local loopback Liquid Glass UI server | 0 |
| `@agent-atlas/mcp` | Dual-transport (`stdio` + `Streamable HTTP`) MCP server + 15-client config generator | 0 |
| `@agent-atlas/hooks` | Safe managed Git hook installer, 5-state sync drift detector, CI workflow generator | 0 |
| `@agent-atlas/action` | GitHub Action (`action.yml` + deterministic `packages/action/dist/action.cjs`) | 0 |
| `@agent-atlas/web` | iOS 27 Volumetric Liquid Glass 4-view offline workbench (`connect-src 'none'`) | 0 (0 `node:*`) |

## Verification

```bash
npm run build && npm run typecheck && npm test && npm run test:release && npm run check:bundle
```

---

## Friendly Link & License

- Friendly Link: **[LINUX DO Community](https://linux.do/)**
- Contributing: see [CONTRIBUTING.md](./CONTRIBUTING.md)
- License: [MIT](./LICENSE)
