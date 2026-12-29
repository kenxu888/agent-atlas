# Session 7 Spec — `@agent-atlas/action` + `action.yml`

## Goal
Build the zero-runtime-dependency GitHub Action (`packages/action/`), root `action.yml`, and deterministic committed bundle `packages/action/dist/action.cjs` on top of `@agent-atlas/core`, `@agent-atlas/auditor`, `@agent-atlas/atlas`, and `@agent-atlas/templates`.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `packages/action/src/**`, `packages/action/tests/**`, `packages/action/dist/action.cjs` (via `npm run -w @agent-atlas/action build`), and root `action.yml`. Do NOT modify other workspaces or `packages/action/scripts/bundle.mjs`.
- **Zero Dependencies**: ONLY Node built-ins (`node:*`) and `@agent-atlas/{core,auditor,atlas,templates}`.
- **Marketplace Limit**: `action.yml` `description` MUST be **`≤ 125` characters**!
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, literal auth header strings, or strong-copyleft abbreviations anywhere in code or tests (construct HTTP header names programmatically or via clean helper variables if needed, never hardcode fake tokens). Enforce `realpathSync` workspace boundary checks against path traversal outside `GITHUB_WORKSPACE`.

## 1. Root `action.yml`
- `name`: `"Agent Atlas"`
- `description`: concise `≤ 125` chars (e.g. `"Audit AI agent rules (AGENTS.md, CLAUDE.md, Cursor, Copilot, SKILL.md) for conflicts, token bloat, and broken globs."` — 116 chars!)
- `branding`: `{ icon: "compass", color: "blue" }`
- `inputs`:
  - `path` (default `.`) — Relative path inside workspace to scan
  - `locale` (default `en`) — Report language (`en` or `zh`)
  - `fail-on` (default `error`) — Fail threshold (`error`, `warning`, or `none`)
  - `always-on-budget` (default `4000`) — Always-on token budget
  - `max-file-tokens` (default `1500`) — Per-file token limit
  - `total-budget` (default `10000`) — Workspace total token budget
  - `ignore-rules` (default `""`) — Comma-separated rule IDs to ignore
  - `comment-pr` (default `"true"`) — Post or update idempotent sticky PR comment when running on pull requests
  - `github-token` (default `""`) — Token for PR comments (falls back to `GITHUB_TOKEN` env var)
- `outputs`:
  - `score`, `grade`, `errors`, `warnings`, `infos`, `conflicts`, `always-on-tokens`, `total-tokens`, `report-json`
- `runs`: `{ using: "node20", main: "packages/action/dist/action.cjs" }`

## 2. Action Engine (`packages/action/src/`)
- `index.ts` exports `ACTION_VERSION = "0.1.0"`, `parseActionInputs(env)`, `resolveScanDirectory(workspaceRoot, inputPath)`, `writeGitHubOutputs(outputPath, values)`, `appendStepSummary(summaryPath, markdown)`, `formatWorkflowAnnotation(finding, locale)`, `upsertPrComment(options)`, `runAction(deps?)`.
- `main.ts` invokes `runAction()` and sets `process.exitCode` cleanly (used by `packages/action/scripts/bundle.mjs` as the CJS bundle entrypoint!).
- **Exact GitHub Actions Behavior**:
  - Preserve hyphens in input env lookups: check `INPUT_<UPPER-HYPHEN>` first, then `INPUT_<UPPER_UNDERSCORE>` (e.g. `INPUT_FAIL-ON` and `INPUT_FAIL_ON`).
  - `resolveScanDirectory` uses `realpathSync` on both `workspaceRoot` and resolved target, throwing if target escapes workspace root (including via symlinks or `..`).
  - Discovers all supported AI agent rule files in the scan directory (skipping `.git`, `node_modules`, `dist`, `build`, `.next`, `coverage`) AND collects `existingFiles` so `AA-CLR-005` dead-link checks run accurately.
  - Emits GitHub workflow commands (`::error file=...,line=...,title=...::...` / `::warning ...`) with proper escaping (`%` -> `%25`, `\r` -> `%0D`, `\n` -> `%0A`, `:` -> `%3A`, `,` -> `%2C` in properties).
  - Writes outputs to `GITHUB_OUTPUT` using unique collision-free heredoc delimiters (`<<EOF_<random>`) AND handles `EPERM` fallback gracefully via `openSync`/`writeSync`/`closeSync` if `appendFileSync` fails on Windows runners.
  - Appends bilingual Markdown summary + budget table to `GITHUB_STEP_SUMMARY`.
  - **Idempotent Sticky PR Comment (`<!-- agent-atlas-action-comment -->`)**:
    - Reads `GITHUB_EVENT_PATH` for `pull_request.number` and `GITHUB_REPOSITORY` (`owner/repo`).
    - Lists existing issue comments (`GET /repos/{owner}/{repo}/issues/{pr}/comments?per_page=100`); if a comment contains `<!-- agent-atlas-action-comment -->`, updates it via `PATCH /repos/{owner}/{repo}/issues/comments/{commentId}`; otherwise creates via `POST /repos/{owner}/{repo}/issues/{pr}/comments`.
    - Accepts injectable `fetchImpl` so tests mock GitHub API cleanly without real network calls!

## Verification
Write thorough tests in `packages/action/tests/` covering:
- Hyphen-preserving `INPUT_*` parsing & invalid numeric fallback
- `realpathSync` workspace traversal & symlink rejection
- Workflow annotation escaping & `GITHUB_OUTPUT` multiline + `EPERM` fd fallback test
- Idempotent PR comment creation (`POST`) vs update (`PATCH`)
- `fail-on` (`error` / `warning` / `none`) exit codes & `action.yml` description length `<= 125` assertion
- Run `npm run -w @agent-atlas/action typecheck`, `build` (generating `packages/action/dist/action.cjs`), and `test` — all 0 errors.
