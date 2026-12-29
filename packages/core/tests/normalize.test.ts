/// <reference types="vitest/importMeta" />
import {
  AGENT_FORMATS, detectAgentFormat, formatInfo, normalizeRuleFile, normalizeRuleWorkspace,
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
];

it.each(paths)("identifies %s as %s before considering contents", (path, format) => {
  expect(detectAgentFormat(path, "---\napplyTo: src/**\n---")).toBe(format);
});

it("publishes ten unique self-consistent format descriptors", () => {
  expect(new Set(AGENT_FORMATS.map(meta => meta.id)).size).toBe(10);
  for (const meta of AGENT_FORMATS) {
    expect(formatInfo(meta.id)).toBe(meta);
    expect(meta.labelZh).toMatch(/\p{Script=Han}/u);
    expect(detectAgentFormat(meta.defaultPath)).toBe(meta.id);
  }
});

it("recognizes plain Markdown in client rule folders without content hints", () => {
  expect(detectAgentFormat(".cursor/rules/style.md")).toBe("cursor-mdc");
  expect(detectAgentFormat(".github/instructions/api.md")).toBe("copilot");
});

it("uses content hints for unknown paths and respects an explicit format", () => {
  const content = "---\ninclusion: manual\n---";
  expect(detectAgentFormat("docs/import.md", content)).toBe("kiro");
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
