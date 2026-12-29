# Session 4 Spec — `@agent-atlas/templates`

## Goal
Build the zero-runtime-dependency, browser-safe **Bilingual Tech-Stack Rule & Skill Template Library** and **Single-Source-of-Truth (`sync`) Multi-Client Compiler** in `packages/templates/` on top of `@agent-atlas/core` ONLY.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `packages/templates/src/**` and `packages/templates/tests/**`. Do NOT modify `packages/core`, other workspaces, or root files.
- **Zero Dependencies & Browser-Safe**: ZERO `node:*` imports, ZERO third-party packages. Only import from `@agent-atlas/core`.
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, or strong-copyleft abbreviations in templates, code, or tests.

## 1. 10 High-Craft Bilingual Rule & Skill Templates (`catalog.ts` & `render.ts`)
Each `RuleTemplate` has:
- `id`: `"typescript" | "nodejs" | "python" | "go" | "rust" | "react-next" | "docker" | "openwrt" | "git-workflow" | "security-hygiene"`
- `name` (en), `nameZh` (zh), `description` (en), `descriptionZh` (zh)
- `category`: `"language" | "framework" | "infra" | "workflow" | "security"`
- `defaultGlobs: string[]` (e.g. `["**/*.ts", "**/*.tsx"]`, `["**/*.py"]`, `["Dockerfile*", "**/compose*.yml"]`, `[]` for global workflows)
- `recommendedTrigger: RuleTriggerMode`
- `tags: string[]`
- `bodyEn: string`, `bodyZh: string` (concise, concrete, token-efficient engineering rules — NOT bloated fluff — including explicit verifiable commands, package manager / test runner directives, and clear constraints!)
- `skillName?: string` (for generating ready-to-use `SKILL.md` skills!)

Required Template APIs:
- `TEMPLATE_CATALOG: readonly RuleTemplate[]` (all 10 templates)
- `getTemplate(id: string): RuleTemplate | undefined`
- `listTemplates(filter?: { category?: string; query?: string }): RuleTemplate[]`
- `renderTemplate(id: string, options?: RenderTemplateOptions): ConvertedFile`
  - `RenderTemplateOptions`: `{ target?: AgentFormat; locale?: Locale; projectName?: string; packageManager?: string; testCommand?: string; customGlobs?: string[]; preserveMetadata?: boolean }` (default `target = "agents-md"`, `locale = "en"`)
  - Supports parameter interpolation (`{{projectName}}`, `{{packageManager}}`, `{{testCommand}}`) cleanly!
- `composeTemplates(ids: readonly string[], options?: ComposeTemplatesOptions): ConvertRuleResult`
  - Composes multiple templates cleanly into any target `AgentFormat` (merged or per-template files), deduplicating repeated sections and computing exact `totalTokens`!

## 2. Single-Source-of-Truth Multi-Client Sync Compiler (`sync.ts`)
Developers maintain ONE canonical source (e.g. `AGENTS.md` or `.agent-atlas/rules/*.md`), and `syncFromCanonical()` compiles synchronized rule files for ANY chosen set of the 10 AI clients (`targets: readonly AgentFormat[]`)!

- `SyncOptions`:
  ```ts
  {
    targets: readonly AgentFormat[];
    merge?: boolean;
    locale?: Locale;
    includeSyncHeader?: boolean; // default true: adds deterministic sync banner comment with source path & FNV-1a content hash!
    preserveMetadata?: boolean; // default false for clean repo outputs unless requested
  }
  ```
- `SyncedOutputFile`:
  ```ts
  {
    path: string;
    format: AgentFormat;
    content: string;
    tokens: number;
    sourceHash: string; // deterministic 8-char hex FNV-1a hash of canonical input
  }
  ```
- `SyncPlanResult`:
  ```ts
  {
    sourceHash: string;
    sourceFiles: string[];
    files: SyncedOutputFile[];
    notes: ConversionNote[];
    totalTokens: number;
  }
  ```
- `computeContentHash(text: string): string` (pure JS deterministic FNV-1a 64-bit / dual-32-bit hex hash — zero `node:crypto` needed so it runs in browsers too!)
- `syncFromCanonical(sourceFiles: readonly RuleFileInput[], options: SyncOptions): SyncPlanResult`
- `extractSyncHeaderHash(content: string): string | undefined` (parses `<!-- agent-atlas-sync source=... hash=... -->` so `@agent-atlas/hooks` can detect drift in Wave 3!)

## Verification
Write thorough unit tests in `packages/templates/tests/`:
- `catalog.test.ts` (all 10 templates valid, concise token counts, bilingual bodies, clean `normalizeRuleWorkspace` round-trip with 0 parse errors)
- `render.test.ts` (parameter interpolation, composing multiple templates into Cursor / Claude / Copilot / Windsurf / Kiro / SKILL.md)
- `sync.test.ts` (deterministic hashing, syncing 1 canonical `AGENTS.md` to all 10 clients, header extraction, clean re-parsing of every generated file)
Run `npm run -w @agent-atlas/templates typecheck`, `build`, `test` — all 0 errors, zero `node:*` imports.
