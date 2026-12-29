# Session 9 Spec — `@agent-atlas/hooks`

## Goal
Build the zero-runtime-dependency **Git Hook Guard Installer**, **Cross-Client Sync Drift Detector**, and **GitHub Actions CI Snippet Generator** in `packages/hooks/` on top of `@agent-atlas/core`, `@agent-atlas/auditor`, and `@agent-atlas/templates`.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `packages/hooks/src/**` and `packages/hooks/tests/**`. Do NOT modify other workspaces or root files.
- **Zero Dependencies**: ONLY Node built-ins (`node:*`) and `@agent-atlas/{core,auditor,templates}`.
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, or strong-copyleft abbreviations. Preserve existing user Git hooks safely (never blindly overwrite!).

## Required Features & Exports (`packages/hooks/src/index.ts` & `packages/hooks/src/bin.ts`)
1. **Managed Git Hook Installer (`git-hook.ts`)**:
   - `HOOK_MARKER_START = "# >>> agent-atlas-hook >>>"` and `HOOK_MARKER_END = "# <<< agent-atlas-hook <<<"`
   - `resolveGitHooksDir(repoDir: string): string` — handles standard `.git/hooks`, Git worktrees (where `.git` is a file containing `gitdir: ...`), and respects local `core.hooksPath` if present in `.git/config`!
   - `buildHookBlock(options?: HookInstallOptions): string` — generates portable POSIX sh snippet running `npx --no-install agent-atlas audit --fail-on <error|warning>` (or custom `command`), optionally skipping when no agent rule files are staged!
   - `installGitHook(repoDir: string, options?: HookInstallOptions): HookInstallResult` (`hookType?: "pre-commit" | "pre-push"`, `failOn?: "error" | "warning"`, `command?: string`, `stagedOnly?: boolean`).
     - If hook file doesn't exist: creates `#!/bin/sh\n` + managed block and sets `0o755`.
     - If hook file exists without marker: appends managed block cleanly, preserving every existing user line!
     - If hook file already contains marker block: updates ONLY between markers idempotently!
   - `uninstallGitHook(repoDir: string, options?: { hookType?: "pre-commit" | "pre-push" }): HookUninstallResult` — removes ONLY the managed block; deletes the file only if nothing besides the bare shebang remains!
   - `checkGitHookStatus(repoDir: string, options?: { hookType?: "pre-commit" | "pre-push" }): HookStatusResult`

2. **Cross-Client Sync Drift Detector (`drift.ts`)**:
   - `detectRuleDrift(canonicalFiles: readonly RuleFileInput[], repoFiles: readonly RuleFileInput[], options: DriftOptions): DriftReport`
     - `DriftOptions`: `{ targets: readonly AgentFormat[]; merge?: boolean; locale?: Locale; preserveMetadata?: boolean }`
     - Uses `syncFromCanonical` + `parseSyncHeader` / `extractSyncHeaderHash` from `@agent-atlas/templates`!
     - Compares every expected target file path against `repoFiles` (normalized POSIX paths):
       - `"in-sync"`: file exists, has valid `agent-atlas-sync` header, AND `extractedHash === expectedSourceHash` AND body matches! (If header hash matches `expectedSourceHash` BUT user hand-edited the generated file body away from expected compiled output, classify as `"modified"` so local tampering is ALSO caught!)
       - `"drifted"`: file exists with `agent-atlas-sync` header whose hash differs from `expectedSourceHash` (canonical source was updated without re-running `sync`).
       - `"unmanaged"`: file exists at expected target path WITHOUT an `agent-atlas-sync` header.
       - `"missing"`: expected target file does not exist in `repoFiles`.
     - Returns `{ sourceHash, sourceFiles, hasDrift: boolean, summary: { inSync, drifted, modified, unmanaged, missing }, entries: DriftEntry[] }`.
   - `formatDriftText(report: DriftReport, locale?: Locale): string`
   - `formatDriftMarkdown(report: DriftReport, locale?: Locale): string`

3. **CI Workflow Generator (`ci.ts`)**:
   - `generateCiWorkflow(options?: CiWorkflowOptions): string`
     - Generates a clean, minimal `.github/workflows/agent-atlas.yml` using `actions/checkout@v4` and `kenxu888/agent-atlas@v0.1.0` with configurable `failOn`, `locale`, `alwaysOnBudget`, `maxFileTokens`, `totalBudget`, `commentPr`, and `branches`.

4. **CLI Entry (`bin.ts` & `runHooksCli`)**:
   - `runHooksCli(argv: readonly string[], io?: HooksCliIo): Promise<number>` supporting `install`, `uninstall`, `status`, `drift`, `ci-workflow`, `--help`, `--version`.

## Verification
Write comprehensive tests in `packages/hooks/tests/` covering:
- Fresh hook install, preserving pre-existing custom hook lines, idempotent re-install/update, clean uninstall (restoring original hook vs removing empty hook), Git worktree `.git` file resolution, `core.hooksPath` support
- All 5 drift states (`in-sync`, `drifted`, `modified`, `unmanaged`, `missing`) + bilingual Text/Markdown formatting
- CI workflow YAML generation & CLI commands
Run `npm run -w @agent-atlas/hooks typecheck`, `build`, `test` — all 0 errors.
