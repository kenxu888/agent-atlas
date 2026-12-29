# Session 1 Spec — `@agent-atlas/core`

## Goal
Build the foundational, zero-runtime-dependency core package `@agent-atlas/core` in `packages/core/` for **Agent Atlas** — an AI coding agent rules & skills analyzer, bilingual token estimator, and 10-client bidirectional converter.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `packages/core/src/**` and `packages/core/tests/**`. Do NOT modify other workspaces or root files.
- **Zero Dependencies & Browser-Safe**: ZERO `node:*` imports, ZERO third-party runtime packages. Must run identically in Node.js 20+ and browsers.
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, literal auth header strings, or strong-copyleft abbreviations in code or tests.

## The 10 Supported AI Coding Agent Rule / Skill Formats (`AgentFormat`)
1. `agents-md` — **AGENTS.md** (Codex CLI / Antigravity / OpenCode / universal standard): `AGENTS.md`, `**/AGENTS.md`, `AGENTS.override.md` (directory-scoped by parent dir)
2. `claude-md` — **Claude Code**: `CLAUDE.md`, `**/CLAUDE.md`, `CLAUDE.local.md`, `.claude/rules/*.md` (supports YAML frontmatter `paths` / `globs` array in `.claude/rules/*.md`!)
3. `cursor-mdc` — **Cursor**: `.cursor/rules/*.mdc`, `.cursor/rules/**/*.mdc`, legacy `.cursorrules` (supports YAML frontmatter `description`, `globs`, `alwaysApply`)
4. `copilot` — **VS Code / GitHub Copilot**: `.github/copilot-instructions.md`, `.github/instructions/*.instructions.md` (supports YAML frontmatter `applyTo` glob string/array)
5. `windsurf` — **Windsurf**: `.windsurf/rules/*.md`, legacy `.windsurfrules` (supports YAML frontmatter `trigger`: `always_on` | `glob` | `model_decision` | `manual`, `globs`, `description`)
6. `cline` — **Cline / Roo Code**: `.clinerules`, `.clinerules/*.md`, `.roo/rules/*.md`
7. `gemini-md` — **Gemini CLI**: `GEMINI.md`, `**/GEMINI.md`
8. `trae` — **Trae**: `.trae/rules/*.md` (supports optional frontmatter `globs` / `alwaysApply` / `description`)
9. `kiro` — **Kiro**: `.kiro/steering/*.md` (supports YAML frontmatter `inclusion`: `always` | `fileMatch` | `manual`, `fileMatchPattern`)
10. `skill-md` — **Agent Skills**: `**/SKILL.md` (supports YAML frontmatter `name`, `description`, `triggers` / `globs`)

## Core Architecture & Exports (`packages/core/src/index.ts`)
1. **Types (`types.ts`)**:
   - `Locale = "zh" | "en"`, `Severity = "error" | "warning" | "info"`, `AgentFormat` (10 union values), `RuleTriggerMode = "always" | "glob" | "manual" | "model-decision"`, `DirectiveCategory = "package-manager" | "language" | "test-framework" | "style" | "git" | "security" | "build" | "architecture" | "custom"`
   - `AgentFormatMetadata`: `{ id: AgentFormat; label: string; labelZh: string; defaultPath: string; supportsFrontmatter: boolean; supportsGlobs: boolean; defaultTrigger: RuleTriggerMode }`
   - `RuleFileInput`: `{ path: string; content: string; format?: AgentFormat }`
   - `SourceLocation`: `{ file: string; line: number }`
   - `FrontmatterField`: `{ key: string; value: unknown; line: number }`
   - `ParsedFrontmatter`: `{ raw: string; data: Record<string, unknown>; lineMap: Map<string, number>; startLine: number; endLine: number; bodyStartLine: number; diagnostics: ParseDiagnostic[] }`
   - `ParseDiagnostic`: `{ file: string; line: number; severity: "error" | "warning"; message: string }`
   - `RuleSection`: `{ heading: string; level: number; startLine: number; endLine: number; body: string; tokenCount: number; bulletCount: number }`
   - `ExtractedDirective`: `{ id: string; category: DirectiveCategory; key: string; value: string; polarity: "require" | "forbid" | "prefer"; raw: string; file: string; line: number; format: AgentFormat }`
   - `FileReference`: `{ raw: string; normalized: string; line: number }` (markdown links `[text](path)` & inline backtick relative paths like `` `src/foo.ts` `` or `` `package.json` ``)
   - `TokenBreakdown`: `{ total: number; frontmatter: number; body: number; codeBlocks: number; cjkChars: number; asciiWords: number; lineCount: number; charCount: number; byteCount: number }`
   - `NormalizedRuleDoc`:
     ```ts
     {
       id: string;
       path: string;
       directory: string; // normalized POSIX dir without trailing slash, "" for repo root
       format: AgentFormat;
       title: string;
       description?: string;
       skillName?: string;
       trigger: RuleTriggerMode;
       globs: string[]; // normalized POSIX globs; empty when always/manual without explicit glob
       frontmatter?: ParsedFrontmatter;
       body: string;
       bodyStartLine: number;
       sections: RuleSection[];
       directives: ExtractedDirective[];
       fileRefs: FileReference[];
       tokens: TokenBreakdown;
       diagnostics: ParseDiagnostic[];
     }
     ```
   - `NormalizedRuleWorkspace`: `{ docs: NormalizedRuleDoc[]; totalTokens: number; alwaysOnTokens: number; formatCounts: Record<string, number>; diagnostics: ParseDiagnostic[] }`
   - `ConvertRuleOptions`: `{ target: AgentFormat; merge?: boolean; defaultGlobs?: string[]; defaultTrigger?: RuleTriggerMode; includeHeaderComment?: boolean; locale?: Locale }`
   - `ConvertedFile`: `{ path: string; format: AgentFormat; content: string; tokens: number }`
   - `ConversionNote`: `{ severity: "info" | "warning"; file?: string; message: string; messageZh: string }`
   - `ConvertRuleResult`: `{ target: AgentFormat; files: ConvertedFile[]; notes: ConversionNote[]; totalTokens: number }`

2. **Frontmatter & Markdown Parser (`frontmatter.ts` & `markdown.ts`)**:
   - Line-aware zero-dependency YAML frontmatter parser (`--- ... ---` at start of file, handling strings, quoted strings, booleans, numbers, inline arrays `[a, b]`, multi-line `- item` arrays, CRLF normalization, unclosed frontmatter diagnostic, malformed line diagnostic).
   - Markdown section splitter (`#`–`######`, ignoring `#` inside fenced code blocks ```` ``` ```` / `~~~`!), accurate `startLine`/`endLine`, bullet counter, and relative file reference extractor (extracting markdown relative links & backticked project paths while skipping `http(s)://`, `mailto:`, `#anchors`).

3. **Bilingual Token Estimator (`tokens.ts`)**:
   - `estimateTokens(text: string): number` and `analyzeTokens(fullText: string, frontmatterRaw?: string, body?: string): TokenBreakdown`
   - Realistic BPE-calibrated heuristic for mixed English/code/Chinese text (zero external tokenizer files!):
     - CJK / Han characters: ~`1.5` tokens per char (or `Math.ceil(cjk * 1.5)`) — accurate for modern GPT/Claude/Gemini tokenizers on Chinese!
     - Code punctuation / symbols & whitespace-separated ASCII/CamelCase identifiers calibrated cleanly so estimates match real BPE within ~10–15%, deterministic and fast.

4. **Glob Matcher (`glob.ts`)**:
   - Zero-dependency POSIX glob validator & matcher (`validateGlob(pattern: string): { valid: boolean; reason?: string }` and `matchGlob(pattern: string, filePath: string): boolean`) supporting `*`, `**`, `?`, `{a,b}`, `[abc]`, `!negation`, and directory-scoped `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` inheritance (`doc.directory === ""` matches all files; `doc.directory === "apps/web"` matches `apps/web/**`!).

5. **Semantic Directive Extractor (`directives.ts`)**:
   - Extracts structured, conflict-checkable directives from rule bodies (both English & Chinese!):
     - `package-manager`: `npm`, `pnpm`, `yarn`, `bun`, `uv`, `pip`, `poetry` (detecting `use/prefer/always` vs `never/do not/avoid/禁止/不要`)
     - `language`: reply/doc language (`zh` / `en` / `ja`, e.g., `始终使用简体中文` vs `respond in English`)
     - `test-framework`: `vitest`, `jest`, `mocha`, `pytest`, `unittest`, `go test`, `cargo test`
     - `style`: indentation (`tabs` vs `2 spaces` vs `4 spaces`), semicolons (`semicolons` vs `no semicolons`), quotes (`single quotes` vs `double quotes`), module system (`esm` vs `commonjs`)
     - `git`: commit style (`conventional commits`), branch protection (`never force push` / `no push to main`)
     - `security`: secret hygiene (`never commit secrets`), shell safety (`confirm before destructive commands`)

6. **10-Client Detection, Normalization & Bidirectional Conversion (`formats.ts`, `normalize.ts`, `convert.ts`)**:
   - `AGENT_FORMATS: readonly AgentFormatMetadata[]`, `formatInfo(format: AgentFormat)`
   - `detectAgentFormat(path: string, content?: string): AgentFormat` (exact filenames/subpath suffixes first so parent dirs don't misclassify!)
   - `normalizeRuleWorkspace(files: readonly RuleFileInput[]): NormalizedRuleWorkspace`
   - `convertRuleWorkspace(workspace: NormalizedRuleWorkspace, options: ConvertRuleOptions): ConvertRuleResult` and `convertRuleFiles(files: readonly RuleFileInput[], options: ConvertRuleOptions): ConvertRuleResult`
   - Lossless format mapping:
     - `cursor-mdc`: emits `---\ndescription: ...\nglobs: ...\nalwaysApply: ...\n---` under `.cursor/rules/<slug>.mdc`
     - `claude-md`: root merged `CLAUDE.md` or glob-scoped `.claude/rules/<slug>.md` with `paths: [...]` frontmatter
     - `copilot`: root `.github/copilot-instructions.md` or glob-scoped `.github/instructions/<slug>.instructions.md` with `applyTo: "..."`
     - `windsurf`: `.windsurf/rules/<slug>.md` with `trigger: always_on|glob|model_decision|manual` + `globs` + `description`
     - `kiro`: `.kiro/steering/<slug>.md` with `inclusion: always|fileMatch|manual` + `fileMatchPattern`
     - `trae`: `.trae/rules/<slug>.md`
     - `cline`: `.clinerules/<slug>.md` (or `.clinerules` when merged)
     - `agents-md`: `AGENTS.md` (or `<dir>/AGENTS.md` preserving directory scope!)
     - `gemini-md`: `GEMINI.md`
     - `skill-md`: `.agents/skills/<slug>/SKILL.md` with `name` + `description` frontmatter!
   - Emit helpful bilingual `ConversionNote` warnings when downgrading rich glob/trigger semantics into formats that lack native glob frontmatter (e.g., `agents-md`, `gemini-md`, `cline`).

## Verification
Write comprehensive unit tests in `packages/core/tests/`:
- `frontmatter.test.ts`, `markdown.test.ts`, `tokens.test.ts`, `glob.test.ts`, `directives.test.ts`, `normalize.test.ts`, `convert.test.ts` (including 10×10 = 100 pairwise conversion matrix verification!).
- All commands must pass cleanly:
  - `npm run -w @agent-atlas/core typecheck`
  - `npm run -w @agent-atlas/core build`
  - `npm run -w @agent-atlas/core test`
