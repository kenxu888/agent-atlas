# Session 3 Spec — `@agent-atlas/atlas`

## Goal
Build the zero-runtime-dependency, browser-safe **3-Layer Scope Topology Graph**, **Interactive File-Path Scope Simulator**, **Rule Workspace Diff Engine**, and **Mermaid / Text / Markdown Formatters** in `packages/atlas/` on top of `@agent-atlas/core` ONLY.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `packages/atlas/src/**` and `packages/atlas/tests/**`. Do NOT modify `packages/core`, `packages/auditor`, other workspaces, or root files.
- **Zero Dependencies & Browser-Safe**: ZERO `node:*` imports, ZERO third-party packages. Only import from `@agent-atlas/core`! (Accept findings via a lightweight structural interface `AtlasFindingRef` so `@agent-atlas/atlas` works seamlessly with `@agent-atlas/auditor` output WITHOUT importing `@agent-atlas/auditor`.)
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, or strong-copyleft abbreviations.

## Core Features & Exports (`packages/atlas/src/index.ts`)
1. **Structural Finding Reference (`types.ts`)**:
   ```ts
   export interface AtlasFindingRef {
     ruleId: string;
     severity: Severity;
     location: SourceLocation;
     title?: string;
     titleZh?: string;
   }
   ```

2. **3-Layer Scope Topology Graph (`topology.ts`)**:
   - Layers:
     - **Layer 0 (`scope`)**: Scope buckets (e.g. `scope:global` = `Global / All Files`, directory scopes `scope:dir:<dir>`, glob scopes `scope:glob:<pattern>`, `scope:manual` = `Manual Only`, `scope:model` = `Model Decision`).
     - **Layer 1 (`rule`)**: Each `NormalizedRuleDoc` (`rule:<doc.id>`), carrying `path`, `format`, `trigger`, `tokens`, `findingCount`, `severity`, `hasConflict`, `globs`.
     - **Layer 2 (`client`)**: Each active `AgentFormat` (`client:<format>`), carrying `label`, `labelZh`, `docCount`, `totalTokens`, `findingCount`, `severity`.
   - Edges (`ScopeEdge`):
     - `applies-to`: Layer 0 Scope → Layer 1 Rule Doc (labeled with trigger/glob, `highRisk` if error finding or conflict)
     - `loaded-by`: Layer 1 Rule Doc → Layer 2 AI Client Format
   - `buildScopeTopology(workspace: NormalizedRuleWorkspace, findings?: readonly AtlasFindingRef[]): ScopeTopologyGraph`
   - `formatTopologyMermaid(graph: ScopeTopologyGraph, locale?: Locale): string` (sanitizing labels so Mermaid syntax never breaks!)

3. **Interactive File-Path Scope Simulator (`simulator.ts`)**:
   - `simulateFileScope(workspace: NormalizedRuleWorkspace, filePath: string, options?: SimulateOptions): ScopeSimulationResult`
   - `SimulateOptions`: `{ formats?: readonly AgentFormat[]; includeManual?: boolean; includeModelDecision?: boolean; tokenBudget?: number }` (default `tokenBudget = 4000`)
   - Uses `evaluateRuleScope(doc, filePath, options)` from `@agent-atlas/core`!
   - Returns:
     - `filePath`: normalized POSIX path
     - `matchedDocs`: ordered list (highest specificity first: explicit `glob` → nested `directory` → root `always` → `model-decision` → `manual`) of `{ doc, reason, matchedGlobs, tokens, sharePercent }`
     - `unmatchedCount`: number of workspace docs not active on this file
     - `activeClients`: unique `AgentFormat[]` active on this file
     - `totalTokens`: summed tokens of all matched docs
     - `budgetLimit`: `tokenBudget`
     - `budgetPercent`: percentage of budget used (rounded to 1 decimal)
     - `overBudget`: boolean
     - `activeDirectives`: all `ExtractedDirective[]` from matched docs
     - `activeConflicts`: detected semantic directive conflicts ONLY among the rules actually active on this exact `filePath` (e.g. `package-manager`, `language`, `test-framework`, `style`, or polarity clash!)
   - `simulateMultiplePaths(workspace: NormalizedRuleWorkspace, filePaths: readonly string[], options?: SimulateOptions): ScopeSimulationResult[]`
   - `formatSimulationText(sim: ScopeSimulationResult, locale?: Locale): string`
   - `formatSimulationMarkdown(sim: ScopeSimulationResult, locale?: Locale): string`

4. **Rule Workspace Diff Engine (`diff.ts`)**:
   - `diffRuleWorkspaces(before: NormalizedRuleWorkspace, after: NormalizedRuleWorkspace): RuleDiffReport`
   - `diffRuleFiles(beforeFiles: readonly RuleFileInput[], afterFiles: readonly RuleFileInput[]): RuleDiffReport`
   - Computes:
     - `addedFiles: string[]`, `removedFiles: string[]`, `modifiedFiles: RuleFileChange[]` (tracking `tokenDelta`, `triggerChanged`, `globsAdded`, `globsRemoved`, `sectionsAdded`, `sectionsRemoved`)
     - `beforeTotalTokens`, `afterTotalTokens`, `totalTokenDelta`
     - `beforeAlwaysOnTokens`, `afterAlwaysOnTokens`, `alwaysOnTokenDelta`
     - `addedDirectives: ExtractedDirective[]`, `removedDirectives: ExtractedDirective[]`
     - `hasBudgetRegression`: boolean (`alwaysOnTokenDelta > 500` or `totalTokenDelta > 1500`)
   - `formatDiffText(diff: RuleDiffReport, locale?: Locale): string`
   - `formatDiffMarkdown(diff: RuleDiffReport, locale?: Locale): string`

## Verification
Write thorough unit tests in `packages/atlas/tests/`:
- `topology.test.ts` (3-layer nodes/edges, conflict/error flagging, Mermaid escaping)
- `simulator.test.ts` (path simulation across nested `AGENTS.md`, glob `.cursor/rules/*.mdc`, `manual` Kiro, `model-decision` `SKILL.md`, per-file token budget %, active-only conflict isolation)
- `diff.test.ts` (file add/remove/modify, token deltas, directive diffs, Text & Markdown bilingual formatting)
Run `npm run -w @agent-atlas/atlas typecheck`, `build`, `test` — all 0 errors, zero `node:*` imports.
