# Session 5 Spec — `@agent-atlas/cli`

## Goal
Build the zero-runtime-dependency CLI and local Liquid Glass Web UI server (`packages/cli/`) on top of `@agent-atlas/core`, `@agent-atlas/auditor`, `@agent-atlas/atlas`, and `@agent-atlas/templates`.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `packages/cli/src/**` and `packages/cli/tests/**`. Do NOT modify other workspaces or root files.
- **Zero Dependencies**: ONLY Node built-ins (`node:*`) and `@agent-atlas/{core,auditor,atlas,templates}`.
- **Standalone CJS Bundler Compatibility**: ZERO `.mts` files, ZERO `import.meta.url`, ZERO dynamic `import()`. Use `process.argv[1]` / `process.cwd()` for local web asset fallback so `scripts/build-standalone.mjs` can bundle `packages/cli/src/**` cleanly into single-file CommonJS (`dist/release/agent-atlas.cjs`).
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, or strong-copyleft abbreviations. Bind local UI server ONLY to loopback hosts (`127.0.0.1`, `localhost`, `::1`). Enforce `realpathSync` workspace boundary checks when writing files.

## Frozen Global Contracts
- `globalThis.__AGENT_ATLAS_WEB_ASSETS__?: Record<"/index.html" | "/styles.css" | "/app.js", string>` (checked first by `ui` command for standalone SEA/CJS bundles before falling back to `apps/web/dist/`).
- `/initial.js` dynamically served by `ui` command setting `globalThis.__AGENT_ATLAS_INITIAL__ = { files: [...] };` with safe `<` / `>` / `&` / `\u2028` / `\u2029` JSON escaping so `</script>` injection is impossible.
- Strict CSP header on UI responses: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`.

## Required Exports (`packages/cli/src/index.ts` & `packages/cli/src/bin.ts`)
- `CLI_VERSION = "0.1.0"`
- `discoverRuleFiles(rootDir: string): Promise<RuleFileInput[]>` (and `collectExistingFiles(rootDir: string)` skipping `.git`, `node_modules`, `dist`, `build`, `.next`, `coverage`)
- `runCli(argv: readonly string[], io?: CliIo): Promise<number>` (testable injectable `stdout`, `stderr`, `cwd`, `env`)
- `startUiServer(options: UiServerOptions): Promise<UiServerHandle>` (cleanly startable and closeable in tests; returns `{ url, port, close() }`)
- `packages/cli/src/bin.ts`: `#!/usr/bin/env node` calling `runCli(process.argv.slice(2))` and assigning `process.exitCode`.

## 10 CLI Commands
1. `audit [target...]` — Audits discovered rule files (or specified paths), automatically passing `existingFiles` from the scanned directory so `AA-CLR-005` dead-link checks work. Flags: `--format text|json|markdown`, `--locale en|zh`, `--min-severity error|warning|info`, `--fail-on error|warning|none` (default `error`), `--ignore <csv>`, `--always-on-budget <n>`, `--max-file-tokens <n>`, `--total-budget <n>`, `--no-color`.
2. `convert <input...>` — Converts rules to any of the 10 AI client formats (`--to <format>` required). Flags: `--merge`, `--out <dir>`, `--write`, `--locale en|zh`, `--preserve-metadata`.
3. `sync [source...]` — Single-Source-of-Truth compiler (`syncFromCanonical`). Auto-discovers `AGENTS.md` or `.agent-atlas/rules/*.md` when omitted. Flags: `--targets <csv>` (default `claude-md,cursor-mdc,copilot,windsurf`), `--merge`, `--out <dir>`, `--write`, `--dry-run`, `--no-header`, `--preserve-metadata`, `--locale en|zh`.
4. `simulate <filePath>` — Runs `simulateFileScope` against repo rules. Flags: `--dir <dir>`, `--formats <csv>`, `--include-manual`, `--include-model`, `--budget <n>`, `--format text|json|markdown`, `--locale en|zh`.
5. `budget [dir]` — Displays always-on, total, and per-file token usage table with budget status & code-block share. Flags: `--format text|json`, `--locale en|zh`, `--always-on-budget <n>`, `--max-file-tokens <n>`, `--total-budget <n>`.
6. `graph [dir]` — Outputs 3-layer scope topology graph (`--format mermaid|json`, `--locale en|zh`).
7. `diff <beforeDir> <afterDir>` — Compares two rule directories (`diffRuleFiles`), reporting file/directive/token deltas and budget regressions (`--format text|json|markdown`, `--locale en|zh`).
8. `init` — Scaffolds rules from the 10 built-in bilingual templates (`--list`, `--templates <csv>`, `--to <format>`, `--project <name>`, `--pm <manager>`, `--test <cmd>`, `--locale en|zh`, `--out <dir>`, `--write`, `--merge`).
9. `rules` — Prints all 24 audit rules from `RULE_CATALOG` (`--format text|json`, `--locale en|zh`).
10. `ui [dir]` — Launches local loopback HTTP server preloading discovered rules via `/initial.js` (`--port <n>`, `--host 127.0.0.1`, `--no-open`).
11. Also support `--help` / `-h` and `--version` / `-v`.

## Verification
Write thorough unit & integration tests in `packages/cli/tests/` covering all 10 commands, `--fail-on` exit codes, `--write` path traversal protection, `ui` server HTTP responses (`/`, `/styles.css`, `/app.js`, `/initial.js`, CSP headers, non-loopback rejection, `globalThis.__AGENT_ATLAS_WEB_ASSETS__` priority — use `node:http` with `{ agent: false }` for clean Windows teardown!).
Run `npm run -w @agent-atlas/cli typecheck`, `build`, `test` — all 0 errors.
