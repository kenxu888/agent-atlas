/// <reference types="vitest/importMeta" />
import { auditRuleFiles } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

const examples = [
  ["001", "package-manager", "Use pnpm.", "必须使用 npm。"],
  ["001", "package-manager", "优先使用 yarn。", "Use bun."],
  ["002", "reply-language", "Respond in English.", "请用简体中文回复。"],
  ["002", "doc-language", "文档使用英语。", "Write documentation in Chinese."],
  ["003", "test-framework", "Use Vitest.", "用 Jest 测试。"],
  ["003", "test-framework", "使用 pytest。", "Use unittest."],
  ["004", "indentation", "Use 2 spaces.", "使用四个空格缩进。"],
  ["004", "indentation", "用制表符缩进。", "Use 4 spaces."],
  ["004", "quotes", "Use single quotes.", "统一使用双引号。"],
  ["004", "module-system", "Use ESM.", "使用 CommonJS。"],
  ["005", "force-push", "Prefer force push.", "禁止强制推送。"],
] as const;

it.each(examples)("AA-CONF-%s compares %s for %s and %s", (number, key, a, b) => {
  const report = auditRuleFiles([
    { path: "AGENTS.md", content: "# Rules\n- " + a },
    { path: "CLAUDE.md", content: "---\ntitle: Test\n---\n" + b },
  ]);
  const ruleId = "AA-CONF-" + number;
  expect(report.conflicts).toMatchObject([{
    ruleId, key, left: { file: "AGENTS.md", line: 2 }, right: { file: "CLAUDE.md", line: 4 },
  }]);
  expect(report.findings.find(f => f.ruleId === ruleId)).toMatchObject({
    location: { file: "AGENTS.md", line: 2 }, related: [{ file: "CLAUDE.md", line: 4 }],
  });
});

it("identifies instructions across sections of one file and groups repeated mentions", () => {
  const report = auditRuleFiles([{
    path: "AGENTS.md", content: "# Install\nUse pnpm.\nRun pnpm test.\n# CI\nUse npm.",
  }]);
  expect(report.conflicts).toEqual([{
    ruleId: "AA-CONF-001", key: "package-manager",
    left: { file: "AGENTS.md", line: 2, value: "pnpm", polarity: "require" },
    right: { file: "AGENTS.md", line: 5, value: "npm", polarity: "require" },
  }]);
});

it.each([
  ["001", "Use pnpm.", "禁止使用 pnpm。"],
  ["004", "使用分号。", "Never use semicolons."],
])("reports both AA-CONF-%s and exact polarity reversal independently", (number, a, b) => {
  const files = [{ path: "AGENTS.md", content: a + "\n" + b }];
  const report = auditRuleFiles(files);
  expect(report.conflicts.map(c => c.ruleId)).toEqual(["AA-CONF-" + number, "AA-CONF-005"]);
  const findings = report.findings.filter(f => f.category === "conflict");
  expect(new Set(findings.map(f => f.fix)).size).toBe(1);
  expect(new Set(findings.map(f => f.fixZh)).size).toBe(1);
  const single = auditRuleFiles(files, { ignoreRules: ["AA-CONF-" + number] });
  expect(single.conflicts.map(c => c.ruleId)).toEqual(["AA-CONF-005"]);
  expect(single.conflicts[0]?.right.polarity).toBe("forbid");
});

it("does not mix reply and documentation languages, different bans or example code", () => {
  const report = auditRuleFiles([
    { path: "AGENTS.md", content: "用中文回复。\nUse npm.\nNever use yarn.\n~~~sh\nUse bun.\n~~~" },
    { path: "CLAUDE.md", content: "Write docs in English.\n禁止使用 pnpm。\nPrefer npm." },
  ]);
  expect(report.conflicts).toEqual([]);
});

const scoped = (name: string, globs: string[], content: string) => ({
  path: ".cursor/rules/" + name + ".mdc",
  content: "---\nglobs: " + JSON.stringify(globs) + "\n---\n" + content,
});

it.each([
  [".kiro/steering/legacy.md", "inclusion: manual"],
  [".windsurf/rules/special.md", "trigger: manual"],
  [".windsurf/rules/scoped.md", "trigger: manual\nglobs: src/**"],
])("isolates manual directives in %s from automatic rules in either input order", (path, metadata) => {
  const manual = { path, content: "---\n" + metadata + "\n---\nUse npm.\nNever use pnpm." };
  const always = { path: "AGENTS.md", content: "Run pnpm test." };
  const glob = scoped("web", ["src/**/*.ts"], "Use pnpm for installs.");
  for (const docs of [[manual, always, glob], [always, glob, manual]]) {
    const report = auditRuleFiles(docs);
    expect(report.conflicts).toEqual([]);
    expect(report.findings.filter(f => f.category === "conflict")).toEqual([]);
    expect(report.score).toBe(100);
  }
});

it("checks contradictions inside a manual document without comparing separate manual files", () => {
  const path = ".kiro/steering/legacy.md";
  const report = auditRuleFiles([
    { path, content: "---\ninclusion: manual\n---\nUse pnpm.\nUse npm." },
    { path: ".windsurf/rules/special.md", content: "---\ntrigger: manual\n---\nUse yarn." },
  ]);
  expect(report.conflicts).toMatchObject([{
    ruleId: "AA-CONF-001", left: { file: path, line: 4 }, right: { file: path, line: 5 },
  }]);
});

it("still checks a manual file internally when its glob exclusions cancel all inclusions", () => {
  const report = auditRuleFiles([{
    path: ".windsurf/rules/one.md",
    content: '---\ntrigger: manual\nglobs: ["src/**", "!src/**"]\n---\nUse pnpm.\nUse npm.',
  }]);
  expect(report.conflicts.map(item => item.ruleId)).toEqual(["AA-CONF-001"]);
});

it.each([
  ["src/**/*.ts", "docs/**/*.ts"],
  ["src/**/*.ts", "src/**/*.js"],
  ["src/*/index.ts", "src/components/buttons/index.ts"],
  ["src/**/*.{ts,tsx}", "src/App.js"],
  ["src/**/*.{ts,tsx}", "src/**/*.js"],
  ["packages/*/src/**", "packages/*/dist/**"],
  ["src/*", "src/lib/**/*.ts"],
  ["src/**", "src2/**"],
])("avoids conflicts between distinct scopes %s and %s", (one, two) => {
  expect(auditRuleFiles([
    scoped("a", [one], "Use npm."), scoped("b", [two], "Use pnpm."),
  ]).conflicts).toEqual([]);
});

it("finds overlapping alternatives and suggests one of the actual tools", () => {
  const report = auditRuleFiles([
    scoped("a", ["{src,lib}/**/*.{ts,tsx}"], "Use yarn."),
    scoped("b", ["lib/**/*.tsx"], "Use bun."),
  ]);
  expect(report.conflicts).toHaveLength(1);
  expect(report.findings.find(f => f.ruleId === "AA-CONF-001")?.fix).toContain("yarn");
});

it("respects directory inheritance, glob exclusions and inactive patterns", () => {
  const dir = { path: "web/AGENTS.md", content: "Use npm." };
  const other = { path: "api/AGENTS.md", content: "Use pnpm." };
  expect(auditRuleFiles([dir, other]).conflicts).toHaveLength(0);
  expect(auditRuleFiles([dir, { ...other, path: "web/ui/AGENTS.md" }]).conflicts).toHaveLength(1);
  expect(auditRuleFiles([dir, scoped("api", ["api/**/*.js"], "Use pnpm.")]).conflicts).toHaveLength(0);
  expect(auditRuleFiles([dir, scoped("all", ["**/*.js", "!web/**"], "Use pnpm.")]).conflicts).toHaveLength(0);
  expect(auditRuleFiles([dir, scoped("all", ["**/*.js"], "Use pnpm.")]).conflicts).toHaveLength(1);
  expect(auditRuleFiles([
    scoped("a", ["src/**", "!src/generated/**"], "Use npm."),
    scoped("b", ["src/generated/**/*.ts"], "Use pnpm."),
  ]).conflicts).toHaveLength(0);
  expect(auditRuleFiles([dir, {
    path: ".windsurf/rules/test.md", content: "---\ntrigger: glob\n---\nUse pnpm.",
  }]).conflicts).toHaveLength(0);
});
