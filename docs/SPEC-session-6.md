# Session 6 Spec — `@agent-atlas/mcp`

## Goal
Build the zero-runtime-dependency, **dual-transport (`stdio` + local `Streamable HTTP`) MCP Server** and **15-Client MCP Config Generator** in `packages/mcp/` on top of `@agent-atlas/core`, `@agent-atlas/auditor`, `@agent-atlas/atlas`, and `@agent-atlas/templates`.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `packages/mcp/src/**` and `packages/mcp/tests/**`. Do NOT modify other workspaces or root files.
- **Zero Dependencies**: ONLY Node built-ins (`node:*`) and `@agent-atlas/{core,auditor,atlas,templates}`.
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, or strong-copyleft abbreviations. Local Streamable HTTP MUST bind only to loopback (`127.0.0.1`, `localhost`, `::1`), validate `Origin` headers (rejecting non-loopback origins against DNS rebinding), enforce request body size limits (e.g. 2 MiB), and enforce `realpathSync` workspace boundary checks when reading a `workspaceDir`.

## 1. JSON-RPC 2.0 MCP Core (`server.ts` & `tools.ts`)
- Protocol versions supported: `"2025-03-26"` and `"2024-11-05"` (echo client's supported version or default `"2025-03-26"`).
- Server info: `{ name: "agent-atlas", version: "0.1.0" }`, capabilities: `{ tools: { listChanged: false } }`.
- Handles standard MCP lifecycle methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call` (plus clean JSON-RPC error codes `-32700`, `-32600`, `-32601`, `-32602`, `-32603`).
- **6 Production MCP Tools** (with complete JSON Schema `inputSchema` and structured JSON + concise human-readable text responses):
  1. `audit_rules`: Accepts `files?: Array<{ path, content }>` OR `workspaceDir?: string` (confined to allowed root when configured), plus `locale`, `alwaysOnBudget`, `maxFileTokens`, `totalBudget`, `ignoreRules`, `minSeverity`. Returns full `AuditReport` JSON + formatted summary.
  2. `simulate_file_scope`: Accepts `filePath: string` + `files` or `workspaceDir`, plus `formats`, `includeManual`, `includeModelDecision`, `tokenBudget`, `locale`. Returns `ScopeSimulationResult` + formatted text.
  3. `convert_rules`: Accepts `target: AgentFormat` + `files` or `workspaceDir`, plus `merge`, `locale`, `preserveMetadata`. Returns `ConvertRuleResult`.
  4. `token_budget`: Accepts `files` or `workspaceDir`, plus `alwaysOnBudget`, `maxFileTokens`, `totalBudget`. Returns `TokenBudgetStatus` + per-file breakdown.
  5. `sync_from_source`: Accepts `targets: AgentFormat[]` + `files` or `workspaceDir`, plus `merge`, `locale`, `includeSyncHeader`, `preserveMetadata`. Returns `SyncPlanResult` (read-only dry-run plan).
  6. `list_templates`: Accepts optional `category`, `query`, `renderId`, `target`, `locale`, `projectName`, `packageManager`, `testCommand`. Lists matching templates or renders a chosen template.

## 2. Dual Transports (`stdio.ts` & `http.ts`)
- **`stdio` transport (`stdio.ts`)**:
  - Supports BOTH standard LSP/MCP `Content-Length: N\r\n\r\n<body>` framing AND newline-delimited JSON-RPC (`{...}\n`) so every MCP host works out of the box!
  - Works over injectable `Readable` / `Writable` streams for deterministic unit tests (never prints logs to `stdout`).
- **Local `Streamable HTTP` transport (`http.ts`)**:
  - `startMcpHttpServer({ host?: "127.0.0.1", port?: number, allowedRoot?: string }): Promise<McpHttpServerHandle>`
  - Endpoints:
    - `POST /mcp`: Accepts JSON-RPC request or notification; manages `Mcp-Session-Id` header on `initialize`; returns `200 application/json` (or `202` for notifications).
    - `DELETE /mcp`: Terminates session (`204` or `404`).
    - `GET /health`: Returns `200 application/json` `{ ok: true, name: "agent-atlas", version: "0.1.0", transport: "streamable-http" }`.
  - Rejects non-loopback `host`, non-loopback `Origin`, oversized bodies (`413`), and malformed JSON (`400` / `-32700`).

## 3. 15-Client Ready-to-Use MCP Config Generator (`client-configs.ts`)
- Export `MCP_CLIENTS` and `generateMcpClientConfig(clientId: McpClientId, options?: { transport?: "stdio" | "http"; url?: string; command?: string; args?: string[] }): McpClientConfigSnippet`
- Covers ALL **15 mainstream AI coding clients**:
  `claude-desktop`, `claude-code`, `codex-cli` (TOML!), `cursor`, `vscode`, `windsurf`, `cline`, `antigravity`, `gemini-cli`, `opencode`, `zed`, `roo-code`, `trae`, `kiro`, `cherry-studio`.
- Each entry includes `{ id, label, format: "json" | "toml", defaultPath, content, notesEn, notesZh }`.

## 4. Binary (`packages/mcp/src/bin.ts`)
- `#!/usr/bin/env node` supporting:
  - Default / `--transport stdio`: starts stdio MCP server.
  - `--transport http [--port 3333] [--host 127.0.0.1]`: starts local Streamable HTTP MCP server.
  - `--print-config <client|all> [--transport stdio|http] [--url http://127.0.0.1:3333/mcp]`: prints ready-to-paste client configuration.
  - `--help` / `--version`.

## Verification
Write thorough tests in `packages/mcp/tests/` covering JSON-RPC lifecycle, all 6 MCP tools, both `stdio` framings (`Content-Length` & NDJSON), real `Streamable HTTP` loopback server (`node:http` with `{ agent: false }`), Origin/host/size security rejections, and all 15 client config generators (including valid TOML for `codex-cli` and valid JSON for the other 14).
Run `npm run -w @agent-atlas/mcp typecheck`, `build`, `test` — all 0 errors.
