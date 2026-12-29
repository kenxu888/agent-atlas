/// <reference types="vitest/importMeta" />
import {
  AGENT_FORMATS, detectAgentFormat, formatInfo, isKnownRulePath, normalizeRuleFile, normalizeRuleWorkspace,
  type AgentFormat, type RuleTriggerMode,
} from "../src/index.js";

const { it, expect } = import.meta.vitest!;

const paths: [string, AgentFormat][] = [
  ["AGENTS.md", "agents-md"], ["apps/web/AGENTS.override.md", "agents-md"],
  ["client\\CLAUDE.md", "claude-md"], ["CLAUDE.local.md", "claude-md"],
  [".claude/rules/typescript.md", "claude-md"], [".cursor/rules/rules.mdc", "cursor-mdc"],
  [".cursor/rules/sub/other.mdc", "cursor-mdc"], [".cursorrules", "cursor-mdc"],
  [".cursor/rules/style.md", "cursor-mdc"], [".github/instructions/api.md", "copilot"],
  [".clinerules/.cursor/rules/sub/style.md", "cursor-mdc"],
  [".claude/rules/.github/instructions/api.md", "copilot"],
  [".github/instructions/AGENTS.md", "agents-md"], [".cursor/rules/SKILL.md", "skill-md"],
  [".github/instructions/check.mdc", "cursor-mdc"], [".cursor/rules/ui.instructions.md", "copilot"],
  [".github/copilot-instructions.md", "copilot"], [".github/instructions/ui.instructions.md", "copilot"],
  [".windsurf/rules/a.md", "windsurf"], [".windsurfrules", "windsurf"],
  [".clinerules", "cline"], [".clinerules/rule.md", "cline"], [".roo/rules/a.md", "cline"],
  ["src/GEMINI.md", "gemini-md"], [".trae/rules/alpha.md", "trae"],
  [".kiro/steering/demo.md", "kiro"], ["SKILL.md", "skill-md"], ["elsewhere/abc/SKILL.md", "skill-md"],
  [".claude/rules/.trae/rules/foo.md", "trae"], [".windsurf/rules/.clinerules/test.md", "cline"],
  [".clinerules/AGENTS.md", "agents-md"], [".cursor/rules/.windsurf/rules/GEMINI.md", "gemini-md"],
  [".kiro/steering/.claude/rules/SKILL.md", "skill-md"], [".trae/rules/CLAUDE.local.md", "claude-md"],
  [".claude/rules/x.instructions.md", "copilot"], [".clinerules/x.mdc", "cursor-mdc"],
  [".claude/rules/.windsurfrules", "windsurf"], [".windsurf/rules/.github/copilot-instructions.md", "copilot"],
  ["docs/custom.mdc", "cursor-mdc"], ["copilot-instructions.md", "copilot"], ["ui.instructions.md", "copilot"],
  [".agents/rules/ui.md", "antigravity"], [".agent/rules/testing.md", "antigravity"],
  ["CODEBUDDY.md", "workbuddy"], [".codebuddy/rules/style.md", "workbuddy"], [".codebuddy/rules.md", "workbuddy"],
  ["SOUL.md", "hermes"], [".hermes/SOUL.md", "hermes"],
  [".dsh/AGENTS.md", "deepseek-dsh"], [".dsh/AGENTS.override.md", "deepseek-dsh"],
  ["AGENTS.local.md", "deepseek-dsh"], ["QWEN.md", "qwen-code"],
  [".qoder/rules/tests.md", "qoder"], [".lingma/rules/style.md", "qoder"],
  [".comate/rules/ui.md", "comate"], [".comate/rules/ui.mdr", "comate"], ["standalone.mdr", "comate"],
  [".junie/AGENTS.md", "junie"], [".junie/AGENTS.override.md", "junie"], [".junie/guidelines.md", "junie"],
  [".junie/rules/format.md", "junie"], [".junie/guidelines/java.md", "junie"],
  [".augment/rules/UI.md", "augment"], [".augment/rules/UI.mdc", "augment"],
  [".augment/rules/nested/test.mdc", "augment"], [".augment-guidelines", "augment"], [".augment-guidelines.md", "augment"],
  [".kilocode/rules/work.md", "kilo-code"], [".rules", "zed"], [".goosehints", "goose"],
  ["CRUSH.md", "crush"], [".amazonq/rules/sql.md", "amazon-q"],
  [".agents/skills/foo/SKILL.md", "skill-md"], [".codebuddy/skills/bar/SKILL.md", "skill-md"],
  [".agent-atlas/rules/custom.md", "agents-md"],
];

it.each(paths)("identifies %s as %s before considering contents", (path, format) => {
  for (const candidate of [path, ".\\Apps\\Web\\" + path.toUpperCase().replaceAll("/", "\\")]) {
    expect(isKnownRulePath(candidate)).toBe(true);
    expect(detectAgentFormat(candidate, "---\napplyTo: src/**\n---")).toBe(format);
  }
});

it.each([
  "", "README.md", "docs/guide.md", "docs/guide.md.bak", "docs/rules.md", "AGENTS.md/",
  ".agent-atlas/README.md", ".agent-atlas/rules/guide.txt", ".agent-atlas/rules-old/guide.md",
  ".codebuddy/skills/foo/README.md", ".codebuddy/rules/../notes.md", ".hermes/config.md",
  ".dsh/notes.md", "guidelines.md", ".junie/readme.md", ".augment/rules.json",
  ".agents/rule/x.md", "my.qoder/rules/x.md", ".comate/rules/a.mdr.bak", ".amazonq/tasks/test.md",
  ".rules.md", ".goosehints.txt", "AGENTS.local.txt", "foo.codebuddy.md", "foo.mdcreadme", ".instructions.md",
])("excludes non-rule paths from discovery (%s)", path => {
  expect(isKnownRulePath(path)).toBe(false);
});

it.each([
  [".dsh\\AGENTS.md", "deepseek-dsh"],
  [".codebuddy\\rules\\ts.md", "workbuddy"],
  [".lingma\\rules\\sec.md", "qoder"],
  [".junie\\AGENTS.md", "junie"],
] as const)("recognizes Windows rule paths %s as %s", (path, format) => {
  expect(isKnownRulePath(path)).toBe(true);
  expect(detectAgentFormat(path)).toBe(format);
});

it("publishes all 24 descriptors in specification order", () => {
  const expected = [
    ["agents-md", "Codex / AGENTS.md", "Codex / 通用代理规则", "AGENTS.md", false],
    ["claude-md", "Claude Code", "Claude Code 规则", "CLAUDE.md", true],
    ["cursor-mdc", "Cursor", "Cursor 规则", ".cursor/rules/rules.mdc", true],
    ["copilot", "GitHub Copilot", "GitHub Copilot 指令", ".github/copilot-instructions.md", true],
    ["windsurf", "Windsurf", "Windsurf 规则", ".windsurf/rules/rules.md", true],
    ["cline", "Cline / Roo Code", "Cline / Roo Code 规则", ".clinerules/rules.md", false],
    ["gemini-md", "Gemini CLI", "Gemini CLI 规则", "GEMINI.md", false],
    ["antigravity", "Antigravity", "Antigravity 规则", ".agents/rules/rules.md", true],
    ["trae", "Trae", "Trae 规则", ".trae/rules/rules.md", true],
    ["kiro", "Kiro", "Kiro 引导规则", ".kiro/steering/rules.md", true],
    ["workbuddy", "WorkBuddy / CodeBuddy", "WorkBuddy / CodeBuddy 规则", "CODEBUDDY.md", false],
    ["hermes", "Hermes / OpenClaw", "Hermes / OpenClaw 契约", "SOUL.md", false],
    ["deepseek-dsh", "DeepSeek (dsh)", "DeepSeek Agent 规则", ".dsh/AGENTS.md", false],
    ["qwen-code", "Qwen Code", "Qwen Code 规则", "QWEN.md", false],
    ["qoder", "Qoder / Lingma", "Qoder / 通义灵码规则", ".qoder/rules/rules.md", true],
    ["comate", "Baidu Comate", "文心快码 Comate 规则", ".comate/rules/rules.md", true],
    ["junie", "JetBrains Junie", "JetBrains Junie 规则", ".junie/guidelines.md", false],
    ["augment", "Augment Code", "Augment Code 规则", ".augment/rules/rules.md", true],
    ["kilo-code", "Kilo Code", "Kilo Code 规则", ".kilocode/rules/rules.md", false],
    ["zed", "Zed", "Zed 规则", ".rules", false],
    ["goose", "Goose", "Goose 规则", ".goosehints", false],
    ["crush", "Crush", "Crush 规则", "CRUSH.md", false],
    ["amazon-q", "Amazon Q", "Amazon Q 规则", ".amazonq/rules/rules.md", false],
    ["skill-md", "Agent Skills", "代理技能 (SKILL.md)", ".agents/skills/rules/SKILL.md", true],
  ] as const;
  expect(AGENT_FORMATS.map(meta => [meta.id, meta.label, meta.labelZh, meta.defaultPath, meta.supportsGlobs])).toEqual(expected);
  expect(new Set(AGENT_FORMATS.map(meta => meta.id)).size).toBe(24);
  for (const meta of AGENT_FORMATS) {
    expect(formatInfo(meta.id)).toBe(meta);
    expect(meta.supportsFrontmatter).toBe(meta.supportsGlobs);
    expect(meta.defaultTrigger).toBe(meta.id === "skill-md" ? "model-decision" : "always");
    expect(normalizeRuleFile({ path: meta.defaultPath, content: "" }).trigger).toBe(meta.defaultTrigger);
    expect(detectAgentFormat(meta.defaultPath)).toBe(meta.id);
    expect(isKnownRulePath(meta.defaultPath)).toBe(true);
  }
});

it("recognizes plain Markdown in client rule folders without content hints", () => {
  expect(detectAgentFormat(".cursor/rules/style.md")).toBe("cursor-mdc");
  expect(detectAgentFormat(".github/instructions/api.md")).toBe("copilot");
});

it("uses content hints for unknown paths and respects an explicit format", () => {
  const content = "---\ninclusion: manual\n---";
  expect(detectAgentFormat("docs/import.md", content)).toBe("kiro");
  expect(detectAgentFormat("docs/import.md", "---\ntype: agent_requested\nglobs: [src/**]\n---")).toBe("augment");
  expect(isKnownRulePath("docs/import.md")).toBe(false);
  expect(detectAgentFormat("ordinary.md")).toBe("agents-md");
  expect(normalizeRuleFile({ path: "ordinary.md", content, format: "trae" }).format).toBe("trae");
});

const modes: [string, string, RuleTriggerMode, string[]][] = [
  [".claude/rules/x.md", 'paths:\n  - "src/**/*.ts"\n  - test/**', "glob", ["src/**/*.ts", "test/**"]],
  [".claude/rules/x.md", 'globs: ["x/**"]', "glob", ["x/**"]],
  [".cursor/rules/x.mdc", "alwaysApply: false\nglobs: ./src/*.{ts,tsx}", "glob", ["src/*.{ts,tsx}"]],
  [".cursor/rules/x.mdc", "alwaysApply: true\nglobs: lib/**", "always", ["lib/**"]],
  [".cursor/rules/x.mdc", "alwaysApply: false\ndescription: test", "model-decision", []],
  [".cursor/rules/x.mdc", "alwaysApply: false", "manual", []],
  [".github/instructions/x.instructions.md", 'applyTo: "src/**, lib/**/*.{js,jsx}"', "glob", ["src/**", "lib/**/*.{js,jsx}"]],
  [".github/instructions/x.instructions.md", 'applyTo: ["a", "b"]', "glob", ["a", "b"]],
  [".windsurf/rules/x.md", "trigger: glob\nglobs: [abc/**]", "glob", ["abc/**"]],
  [".windsurf/rules/x.md", "trigger: model_decision", "model-decision", []],
  [".windsurf/rules/x.md", "trigger: always_on", "always", []],
  [".windsurf/rules/x.md", "trigger: manual", "manual", []],
  [".agents/rules/x.md", "trigger: always_on", "always", []],
  [".agent/rules/x.md", "trigger: glob\nglobs:\n  - ./app/**\n  - '!app/gen/**'", "glob", ["app/**", "!app/gen/**"]],
  [".agents/rules/x.md", "trigger: model_decision", "model-decision", []],
  [".agent/rules/x.md", "trigger: manual\nglobs: [app/**]", "manual", ["app/**"]],
  [".qoder/rules/x.md", "trigger: always_on\nglobs: [a/**]", "always", ["a/**"]],
  [".lingma/rules/x.md", "trigger: glob\nglobs: lib/**/*.{ts,tsx}, test/**", "glob", ["lib/**/*.{ts,tsx}", "test/**"]],
  [".qoder/rules/x.md", "trigger: model_decision\nglobs: [a/**]", "model-decision", ["a/**"]],
  [".lingma/rules/x.md", "trigger: manual", "manual", []],
  [".comate/rules/x.md", "alwaysApply: true\nglobs: [a/**]", "always", ["a/**"]],
  [".comate/rules/x.mdr", "alwaysApply: false\nglobs: [./b/**, b/**]", "glob", ["b/**"]],
  ["x.mdr", "alwaysApply: false\ndescription: frontend", "model-decision", []],
  ["x.mdr", "alwaysApply: false", "manual", []],
  [".augment/rules/x.md", "type: always_apply", "always", []],
  [".augment/rules/x.mdc", "type: agent_requested\ndescription: frontend", "model-decision", []],
  [".augment-guidelines", "type: manual\nglobs: [a/**]", "manual", ["a/**"]],
  [".augment-guidelines.md", "type: agent_requested\nglobs: [b/**, !b/tmp/**]", "glob", ["b/**", "!b/tmp/**"]],
  [".trae/rules/x.md", "description: ui\nglobs: [ui/**]\nalwaysApply: false", "glob", ["ui/**"]],
  [".kiro/steering/x.md", "inclusion: manual", "manual", []],
  [".kiro/steering/x.md", "inclusion: always", "always", []],
  [".kiro/steering/x.md", 'inclusion: fileMatch\nfileMatchPattern: "**/*.py"', "glob", ["**/*.py"]],
  ["abc/SKILL.md", "triggers: [docs/**]", "glob", ["docs/**"]],
  ["abc/SKILL.md", "globs: [test/**]", "glob", ["test/**"]],
];

it.each(modes)("normalizes %s with %s", (path, fields, trigger, globs) => {
  const doc = normalizeRuleFile({ path, content: "---\n" + fields + "\n---\n# Doc\nBody" });
  expect(doc).toMatchObject({ trigger, globs, body: "# Doc\nBody", title: "Doc", diagnostics: [] });
});

it("propagates original line numbers throughout the document", () => {
  const doc = normalizeRuleFile({
    path: ".\\skills\\ui\\SKILL.md",
    content: "---\r\nname: ui-check\r\ndescription: Check UI\r\n---\r\n# Design\r\nUse pnpm\r\n`ui/main.ts`",
  });
  expect(doc).toMatchObject({
    directory: "skills/ui", path: "skills/ui/SKILL.md", skillName: "ui-check",
    description: "Check UI", title: "Design", bodyStartLine: 5,
  });
  expect(doc.sections[0]?.startLine).toBe(5);
  expect(doc.directives[0]?.line).toBe(6);
  expect(doc.fileRefs[0]?.line).toBe(7);
  expect(doc.tokens.lineCount).toBe(7);
});

it("aggregates tokens, formats and parser and scope diagnostics", () => {
  const files = [
    { path: "AGENTS.md", content: "# Hello" }, { path: "docs/AGENTS.md", content: "中文" },
    { path: ".windsurf/rules/x.md", content: "---\ntrigger: glob\nbad line\n---\n# Invalid" },
    { path: "other.mdc", content: '---\nglobs: "bad["\n---\n# Bad glob' },
  ];
  const workspace = normalizeRuleWorkspace(files);
  const sum = (count: number) => workspace.docs.slice(0, count).reduce((a, d) => a + d.tokens.total, 0);
  expect(workspace.totalTokens).toBe(sum(4));
  expect(workspace.alwaysOnTokens).toBe(sum(2));
  expect(workspace.formatCounts).toEqual({ "agents-md": 2, windsurf: 1, "cursor-mdc": 1 });
  expect(workspace.diagnostics.map(item => item.line).sort()).toEqual([2, 2, 3]);
  expect(workspace.docs[0]!.directory).toBe("");
  expect(normalizeRuleWorkspace(files)).toEqual(workspace);
});

it("handles empty workspaces and keeps unclosed frontmatter available as text", () => {
  expect(normalizeRuleWorkspace([])).toEqual({ docs: [], totalTokens: 0, alwaysOnTokens: 0, formatCounts: {}, diagnostics: [] });
  const content = "---\nname: demo\n# Body";
  expect(normalizeRuleFile({ path: "AGENTS.md", content })).toMatchObject({ body: content, bodyStartLine: 1 });
});
