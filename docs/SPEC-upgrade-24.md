# Upgrade Spec — 24-Client Grand Slam (`@agent-atlas/core` + Full Monorepo)

## Complete 24 AI Coding Agent Formats (Exact IDs, Labels, Paths, Capabilities)
Order in `AGENT_FORMATS` (24 entries):
1. `agents-md` — Label: `"Codex / AGENTS.md"` | Zh: `"Codex / 通用代理规则"` | Default: `"AGENTS.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `AGENTS.md`, `AGENTS.override.md` (except inside `.dsh/` or `.junie/`)
2. `claude-md` — Label: `"Claude Code"` | Zh: `"Claude Code 规则"` | Default: `"CLAUDE.md"` | Frontmatter/Globs: `true` (`paths`) | Trigger: `"always"` | Detects: `CLAUDE.md`, `CLAUDE.local.md`, `.claude/rules/*.md`
3. `cursor-mdc` — Label: `"Cursor"` | Zh: `"Cursor 规则"` | Default: `".cursor/rules/rules.mdc"` | Frontmatter/Globs: `true` (`globs`, `alwaysApply`) | Trigger: `"always"` | Detects: `.cursor/rules/*.mdc`, `.cursor/rules/*.md`, `*.mdc`, `.cursorrules`
4. `copilot` — Label: `"GitHub Copilot"` | Zh: `"GitHub Copilot 指令"` | Default: `".github/copilot-instructions.md"` | Frontmatter/Globs: `true` (`applyTo`) | Trigger: `"always"` | Detects: `copilot-instructions.md`, `.github/instructions/*.md`, `*.instructions.md`
5. `windsurf` — Label: `"Windsurf"` | Zh: `"Windsurf 规则"` | Default: `".windsurf/rules/rules.md"` | Frontmatter/Globs: `true` (`trigger`, `globs`) | Trigger: `"always"` | Detects: `.windsurf/rules/*.md`, `.windsurfrules`
6. `cline` — Label: `"Cline / Roo Code"` | Zh: `"Cline / Roo Code 规则"` | Default: `".clinerules/rules.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `.clinerules`, `.clinerules/*.md`, `.roo/rules/*.md`
7. `gemini-md` — Label: `"Gemini CLI"` | Zh: `"Gemini CLI 规则"` | Default: `"GEMINI.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `GEMINI.md`
8. `antigravity` — Label: `"Antigravity"` | Zh: `"Antigravity 规则"` | Default: `".agents/rules/rules.md"` | Frontmatter/Globs: `true` (`trigger`, `globs`) | Trigger: `"always"` | Detects: `.agents/rules/*.md`, `.agent/rules/*.md`
9. `trae` — Label: `"Trae"` | Zh: `"Trae 规则"` | Default: `".trae/rules/rules.md"` | Frontmatter/Globs: `true` (`globs`, `alwaysApply`) | Trigger: `"always"` | Detects: `.trae/rules/*.md`
10. `kiro` — Label: `"Kiro"` | Zh: `"Kiro 引导规则"` | Default: `".kiro/steering/rules.md"` | Frontmatter/Globs: `true` (`inclusion`, `fileMatchPattern`) | Trigger: `"always"` | Detects: `.kiro/steering/*.md`
11. `workbuddy` — Label: `"WorkBuddy / CodeBuddy"` | Zh: `"WorkBuddy / CodeBuddy 规则"` | Default: `"CODEBUDDY.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `CODEBUDDY.md`, `.codebuddy/rules/*.md`, `.codebuddy/rules.md`
12. `hermes` — Label: `"Hermes / OpenClaw"` | Zh: `"Hermes / OpenClaw 契约"` | Default: `"SOUL.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `SOUL.md`, `.hermes/SOUL.md`
13. `deepseek-dsh` — Label: `"DeepSeek (dsh)"` | Zh: `"DeepSeek Agent 规则"` | Default: `".dsh/AGENTS.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `.dsh/AGENTS.md`, `AGENTS.local.md`
14. `qwen-code` — Label: `"Qwen Code"` | Zh: `"Qwen Code 规则"` | Default: `"QWEN.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `QWEN.md`
15. `qoder` — Label: `"Qoder / Lingma"` | Zh: `"Qoder / 通义灵码规则"` | Default: `".qoder/rules/rules.md"` | Frontmatter/Globs: `true` (`trigger`, `globs`) | Trigger: `"always"` | Detects: `.qoder/rules/*.md`, `.lingma/rules/*.md`
16. `comate` — Label: `"Baidu Comate"` | Zh: `"文心快码 Comate 规则"` | Default: `".comate/rules/rules.md"` | Frontmatter/Globs: `true` (`globs`, `alwaysApply`) | Trigger: `"always"` | Detects: `.comate/rules/*.md`, `.comate/rules/*.mdr`, `*.mdr`
17. `junie` — Label: `"JetBrains Junie"` | Zh: `"JetBrains Junie 规则"` | Default: `".junie/guidelines.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `.junie/guidelines.md`, `.junie/AGENTS.md`, `.junie/rules/*.md`, `.junie/guidelines/*.md`
18. `augment` — Label: `"Augment Code"` | Zh: `"Augment Code 规则"` | Default: `".augment/rules/rules.md"` | Frontmatter/Globs: `true` (`type`, `globs`) | Trigger: `"always"` | Detects: `.augment/rules/*.md`, `.augment/rules/*.mdc`, `.augment-guidelines`, `.augment-guidelines.md`
19. `kilo-code` — Label: `"Kilo Code"` | Zh: `"Kilo Code 规则"` | Default: `".kilocode/rules/rules.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `.kilocode/rules/*.md`
20. `zed` — Label: `"Zed"` | Zh: `"Zed 规则"` | Default: `".rules"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `.rules`
21. `goose` — Label: `"Goose"` | Zh: `"Goose 规则"` | Default: `".goosehints"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `.goosehints`
22. `crush` — Label: `"Crush"` | Zh: `"Crush 规则"` | Default: `"CRUSH.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `CRUSH.md`
23. `amazon-q` — Label: `"Amazon Q"` | Zh: `"Amazon Q 规则"` | Default: `".amazonq/rules/rules.md"` | Frontmatter/Globs: `false` | Trigger: `"always"` | Detects: `.amazonq/rules/*.md`
24. `skill-md` — Label: `"Agent Skills"` | Zh: `"代理技能 (SKILL.md)"` | Default: `".agents/skills/rules/SKILL.md"` | Frontmatter/Globs: `true` (`name`, `description`, `globs`) | Trigger: `"model-decision"` | Detects: `SKILL.md` (including `.agents/skills/*/SKILL.md`, `.codebuddy/skills/*/SKILL.md`)

## Detection Priority & Exported Helper
- Export `isKnownRulePath(path: string): boolean` from `@agent-atlas/core` (`packages/core/src/formats.ts` -> re-exported from `index.ts`)!!
  - Having ONE canonical `isKnownRulePath(path)` in `@agent-atlas/core` eliminates duplicated regexes across `cli`, `mcp`, `action`, and `hooks` — any path matching one of the 24 official formats (excluding arbitrary non-rule `README.md` / `docs/guide.md`) returns `true`!
- Detection order carefully checks folder-scoped special cases BEFORE generic `agents.md`:
  - `.dsh/AGENTS.md` -> `deepseek-dsh` (NOT `agents-md`!)
  - `.junie/AGENTS.md` -> `junie` (NOT `agents-md`!)
  - `.augment/rules/*.mdc` -> `augment` (NOT `cursor-mdc`!)
  - `SKILL.md` (even inside `.codebuddy/skills/*/SKILL.md`) -> `skill-md`!
- Frontmatter emission & parsing:
  - `antigravity` & `qoder`: use `trigger: always_on | glob | model_decision | manual` + `globs` (same rich 4-trigger frontmatter as `windsurf`)
  - `comate`: uses `description`, `globs`, `alwaysApply` (same clean frontmatter as `cursor-mdc` / `trae`)
  - `augment`: uses `type: always_apply | agent_requested | manual` (mapped cleanly from/to `always` / `model-decision` / `manual` / `glob`), `description`, `globs`
  - Directory-scoped plain formats: `agents-md`, `gemini-md`, `workbuddy` (root `CODEBUDDY.md` / subdir `CODEBUDDY.md`), `qwen-code` (`QWEN.md`), `crush` (`CRUSH.md`).
  - Plain root/folder formats without frontmatter emit clean warning notes when converting glob/manual/model-decision rules and preserve metadata comment when `preserveMetadata: true`.
