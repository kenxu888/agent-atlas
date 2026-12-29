/// <reference types="vitest/importMeta" />
import { auditRuleFiles } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

function check(frontmatter: string, path = ".cursor/rules/app.mdc") {
  return auditRuleFiles([{ path, content: "---\n" + frontmatter + "\n---\nRun npm test." }])
    .findings.filter(f => f.category === "scope");
}

function patterns(...globs: string[]) {
  return check("globs: " + JSON.stringify(globs));
}

it.each(["/root/*.js", "../app", "src/{a,b", "src/[ab", "src/***/lib"])(
  "AA-SCP-001 rejects %s at its metadata field", pattern => {
    const result = patterns(pattern);
    expect(result).toMatchObject([{ ruleId: "AA-SCP-001", location: { line: 2 } }]);
    expect(result[0]?.message).toContain(pattern);
  },
);

it("AA-SCP-002 identifies a dead trigger and suggests the right format field", () => {
  expect(check("trigger: glob\nglobs: []", ".windsurf/rules/empty.md"))
    .toMatchObject([{ ruleId: "AA-SCP-002", location: { line: 2 } }]);
  expect(check("inclusion: fileMatch", ".kiro/steering/test.md"))
    .toMatchObject([{ ruleId: "AA-SCP-002", fix: 'fileMatchPattern: "src/**/*.ts"' }]);
  expect(check("alwaysApply: false")).toEqual([]);
});

it.each(["**", "**/*", "*"])("AA-SCP-003 reports %s only on a glob trigger", pattern => {
  expect(patterns(pattern)).toMatchObject([{ ruleId: "AA-SCP-003" }]);
  expect(check("alwaysApply: true\nglobs: " + JSON.stringify(pattern))).toEqual([]);
});

it.each([
  ["src/**/*.ts", "!src/**"],
  ["src/*.ts", "!src/*.ts"],
  ["src/**/*.ts", "!**/*.ts"],
  ["src/tools/*.ts", "!src/**/*.ts"],
  ["src/**/*.ts", "!src/**/*.{ts,tsx}"],
  ["lib/*.json", "!lib/*"],
  ["src/**/*.ts", "!docs/**"],
  ["src/app.js", "!src/*.js"],
  ["!**/*"], ["!**"],
])("AA-SCP-004 detects a cancelled or unreachable pattern in %s %s", (...globs: string[]) => {
  expect(patterns(...globs)).toMatchObject([{ ruleId: "AA-SCP-004" }]);
});

it("allows useful exclusions and valid sets of brace and bracket patterns", () => {
  expect(patterns("src/**/*.{ts,tsx}", "!src/generated/**")).toEqual([]);
  expect(patterns("src/**/*.{ts,tsx}", "!src/**/*.ts")).toEqual([]);
  expect(patterns("src/[ab]/*.ts", "tests/**/*.ts", "!tests/generated/**")).toEqual([]);
  expect(patterns("!dist/**")).toEqual([]);
  expect(patterns("src/**", "!src/*.ts")).toEqual([]);
});

it.each(["AGENTS.md", "GEMINI.md", ".clinerules"])("AA-SCP-005 detects ignored scope settings in %s", path => {
  expect(check("title: Rules\nglobs: src/**/*.ts", path))
    .toMatchObject([{ ruleId: "AA-SCP-005", location: { file: path, line: 3 } }]);
  expect(check("trigger: manual", path)).toMatchObject([{ ruleId: "AA-SCP-005" }]);
  expect(check("description: Project checks", path)).toEqual([]);
});

it("accepts client-specific supported scope fields", () => {
  expect(check("applyTo: src/**/*.ts", "test.instructions.md")).toEqual([]);
  expect(check("paths: docs/**", ".claude/rules/doc.md")).toEqual([]);
  expect(check("inclusion: fileMatch\nfileMatchPattern: lib/*.ts", ".kiro/steering/test.md")).toEqual([]);
});
