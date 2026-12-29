# Session 2 Spec — `@agent-atlas/auditor`

## Goal
Build the zero-runtime-dependency, browser-safe 24-rule conflict, token-budget, glob-scope, and clarity audit engine in `packages/auditor/` on top of `@agent-atlas/core`.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `packages/auditor/src/**` and `packages/auditor/tests/**`. Do NOT modify `packages/core`, other workspaces, or root files.
- **Zero Dependencies & Browser-Safe**: ZERO `node:*` imports, ZERO third-party packages. Only import from `@agent-atlas/core`.
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, literal auth header strings, or strong-copyleft abbreviations in code or tests.

## 24 Audit Rules (`RULE_CATALOG` — 5 Categories, 0–100 Score, Grades A–F)
Categories (`AuditCategory`): `"conflict" | "budget" | "scope" | "clarity" | "hygiene"`

### 1. Conflict (`conflict`, 5 rules)
- `AA-CONF-001` (`error`, penalty 18, cap 36): Conflicting package manager directives across files or sections (e.g. `pnpm` required in `AGENTS.md` vs `npm`/`yarn` required in `CLAUDE.md`, or both required & forbidden).
- `AA-CONF-002` (`error`, penalty 18, cap 36): Conflicting reply/doc language directives (e.g. `zh` vs `en` for the same `reply-language` or `doc-language` key).
- `AA-CONF-003` (`error`, penalty 15, cap 30): Conflicting test framework directives (e.g. `vitest` vs `jest`, `pytest` vs `unittest`).
- `AA-CONF-004` (`warning`, penalty 10, cap 20): Conflicting code style directives (indentation `2 spaces` vs `4 spaces` vs `tabs`, `single quotes` vs `double quotes`, `semicolons` require vs forbid, `esm` vs `commonjs`).
- `AA-CONF-005` (`error`, penalty 15, cap 30): Contradictory polarity on the exact same directive key+value (both `require`/`prefer` and `forbid` across overlapping rules).

### 2. Token Budget & Cache Efficiency (`budget`, 5 rules)
- `AA-BUD-001` (`error`, penalty 18, cap 18): Total always-on context tokens exceed `alwaysOnBudget` (default `4000` tokens) — bloats every single prompt and harms prompt cache economics.
- `AA-BUD-002` (`warning`, penalty 10, cap 20): Single rule file exceeds `maxFileTokens` (default `1500` tokens) — recommend splitting into glob-scoped rules or on-demand `SKILL.md`.
- `AA-BUD-003` (`warning`, penalty 8, cap 16): Workspace total tokens exceed `totalBudget` (default `10000` tokens).
- `AA-BUD-004` (`warning`, penalty 6, cap 18): Heavy code block bloat inside always-on rule (> 45% of file tokens are fenced code blocks and `codeBlocks >= 250` tokens).
- `AA-BUD-005` (`info`, penalty 3, cap 9): Duplicated large paragraph or section (> 40 normalized chars repeated verbatim across 2+ rule files, wasting context tokens).

### 3. Scope & Glob Accuracy (`scope`, 5 rules)
- `AA-SCP-001` (`error`, penalty 15, cap 30): Malformed or unsafe glob pattern (`validateGlob(pattern).valid === false`, e.g. absolute path, `..`, unclosed brace/bracket, `***`).
- `AA-SCP-002` (`warning`, penalty 8, cap 16): `trigger === "glob"` rule has empty `globs` array (dead rule — never matches any file!).
- `AA-SCP-003` (`warning`, penalty 6, cap 12): Overly broad glob pattern (`**`, `**/*`, `*`) on a glob-scoped rule when `always` or narrower path globs are intended.
- `AA-SCP-004` (`warning`, penalty 8, cap 16): Unreachable/contradictory negation glob (e.g. `src/**/*.ts` combined with `!src/**` or negative-only excluding everything).
- `AA-SCP-005` (`info`, penalty 4, cap 12): Format capability mismatch (e.g. YAML frontmatter globs/trigger placed in a plain format like `AGENTS.md`, `GEMINI.md`, or `.clinerules` that ignores frontmatter).

### 4. Clarity & Actionability (`clarity`, 5 rules)
- `AA-CLR-001` (`warning`, penalty 8, cap 16): Missing description on `model-decision` rule or `SKILL.md` (AI cannot decide when to activate it!).
- `AA-CLR-002` (`warning`, penalty 6, cap 12): Missing `name` frontmatter field on `SKILL.md`.
- `AA-CLR-003` (`info`, penalty 4, cap 12): Vague non-verifiable filler phrases without concrete constraints (e.g. "write clean code", "follow best practices", "be helpful", "写优雅的代码" as standalone bullets with no concrete command/rule).
- `AA-CLR-004` (`warning`, penalty 6, cap 12): Missing verification/testing command guidance across workspace when codebase rules exist (no test/lint/build command mentioned anywhere).
- `AA-CLR-005` (`info`, penalty 4, cap 12): Dead or suspicious relative file reference (when `existingFiles?: readonly string[]` is provided in `AuditOptions`, verify every `doc.fileRefs` target exists; report missing referenced files cleanly!).

### 5. Structure & Hygiene (`hygiene`, 4 rules)
- `AA-HYG-001` (`error`, penalty 15, cap 30): Frontmatter syntax or parse error (`doc.diagnostics` with `severity === "error"`).
- `AA-HYG-002` (`warning`, penalty 8, cap 16): Empty or near-empty rule body (< 10 non-whitespace chars).
- `AA-HYG-003` (`info`, penalty 3, cap 9): Legacy deprecated rule filename (`.cursorrules` or `.windsurfrules` — recommend migrating to `.cursor/rules/*.mdc` or `.windsurf/rules/*.md`).
- `AA-HYG-004` (`warning`, penalty 6, cap 12): Unstructured wall of text (> 500 tokens in body with zero Markdown headings or bullet lists).

## Required Exports (`packages/auditor/src/index.ts`)
- `AUDITOR_VERSION = "0.1.0"`
- Types: `AuditCategory`, `AuditRuleDefinition`, `AuditFinding`, `RuleConflict`, `CategoryScore`, `AuditGrade`, `AuditSummary`, `TokenBudgetStatus`, `AuditOptions`, `AuditReport`, `FormatAuditOptions`
- `RULE_CATALOG: readonly AuditRuleDefinition[]` (all 24 rules with bilingual `title`/`titleZh`, `message`/`messageZh`, `recommendation`/`recommendationZh`)
- `auditRuleWorkspace(workspace: NormalizedRuleWorkspace, options?: AuditOptions): AuditReport`
- `auditRuleFiles(files: readonly RuleFileInput[], options?: AuditOptions): AuditReport`
- Note: `options.minSeverity` filters ONLY returned `report.findings`; `report.summary` and `report.conflicts` always reflect all non-ignored findings!
- Formatters (zero `node:*`):
  - `formatAuditText(report: AuditReport, options?: { locale?: Locale; color?: boolean; minSeverity?: Severity }): string`
  - `formatAuditMarkdown(report: AuditReport, options?: { locale?: Locale; maxFindings?: number }): string`
  - `formatAuditJson(report: AuditReport): string`

## Verification
Write thorough unit tests in `packages/auditor/tests/` covering every single one of the 24 rules, scoring/grading math, `minSeverity` decoupling, `ignoreRules`, `existingFiles` dead-link checking, conflict detection across Chinese & English directives, and Text/Markdown/JSON formatters.
Run `npm run -w @agent-atlas/auditor typecheck`, `build`, `test` — all 0 errors, zero `node:*` imports.
