/// <reference types="vitest/importMeta" />
import { normalizeRuleWorkspace } from "@agent-atlas/core";
import { auditRuleFiles, auditRuleWorkspace } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

function findings(content: string, path = "AGENTS.md") {
  return auditRuleFiles([{ path, content }]).findings;
}

function ids(content: string, path?: string) {
  return findings(content, path).map(f => f.ruleId);
}

it("AA-CLR-001 requires a description for model decisions but allows manual triggers", () => {
  const path = ".windsurf/rules/review.md";
  expect(ids("---\ntrigger: model_decision\n---\nRun npm test.", path)).toEqual(["AA-CLR-001"]);
  expect(ids("---\ntrigger: manual\n---\nRun npm test.", path)).toEqual([]);
  expect(ids("---\ndescription: Review code\ntrigger: model_decision\n---\nRun npm test.", path)).toEqual([]);
});

it("AA-CLR-001/002 read the declared fields even with an inferred skill name or glob trigger", () => {
  const path = ".agents/skills/review/SKILL.md";
  const body = "Review the migration plan.";
  expect(ids(body, path)).toEqual(["AA-CLR-001", "AA-CLR-002"]);
  expect(ids("---\nglobs: src/**\nname: review\n---\n" + body, path)).toEqual(["AA-CLR-001"]);
  expect(ids('---\nname: "  "\ndescription: Review code\n---\n' + body, path)).toEqual(["AA-CLR-002"]);
  expect(ids("---\nname: review\ndescription: Review code\n---\n" + body, path)).toEqual([]);
});

it.each(["Write clean code!", "follow best practices", "Be helpful.", "写优雅的代码。", "遵循最佳实践。"])(
  "AA-CLR-003 finds standalone filler %s with a frontmatter offset", phrase => {
    const result = findings("---\ntitle: Rules\n---\nRun npm test.\n- **" + phrase + "**");
    expect(result).toMatchObject([{ ruleId: "AA-CLR-003", location: { line: 5 } }]);
  },
);

it("AA-CLR-003 ignores concrete instructions and fenced examples", () => {
  expect(ids([
    "- Write clean code by running npm run lint.",
    "- 遵循最佳实践，提交前运行 npm test。",
    "~~~md", "- Be helpful", "~~~", "\x60\x60\x60", "Write clean code", "\x60\x60\x60",
  ].join("\n"))).toEqual([]);
});

it("AA-CLR-004 emits once across code rules and accepts verification from a different document", () => {
  const docs = [
    { path: "AGENTS.md", content: "Review the changes carefully." },
    { path: "GEMINI.md", content: "Add tests for all changes." },
  ];
  expect(auditRuleFiles(docs).findings.map(f => f.ruleId)).toEqual(["AA-CLR-004"]);
  docs.push({ path: "CLAUDE.md", content: "运行 pnpm lint。" });
  expect(auditRuleFiles(docs).findings).toEqual([]);
});

it.each([
  "npm run build", "npm run -w web test", "pnpm --filter ui test", "yarn lint", "bun test",
  "npx vitest run", "Run pytest", "python -m unittest", "go test ./...", "cargo test",
  "make check", "eslint .", "node --test", "dotnet build", "tsc --noEmit",
])("AA-CLR-004 recognizes the command %s", command => {
  expect(ids("# Verification\n" + command)).not.toContain("AA-CLR-004");
});

it.each(["Use Vitest.", "Use npm and test all changes.", "Test and lint before merging."])(
  "AA-CLR-004 requires an actionable command in %s", phrase => {
    expect(ids(phrase)).toContain("AA-CLR-004");
  },
);

it("AA-CLR-005 checks only supplied inventories and reports the missing targets and lines", () => {
  const docs = [{
    path: "docs/AGENTS.md",
    content: [
      "Run npm test.",
      "[Guide](./guide.md#setup)",
      "[Intro](../README.md?view=short)",
      "See \x60src\\main.ts\x60 and [missing](./missing.md).",
      "Refer to \x60lost.ts\x60.",
      "[Site](https://example.org/page) [Heading](#start)",
      "~~~md", "[Example](missing.md)", "~~~",
    ].join("\n"),
  }];
  expect(auditRuleFiles(docs).findings).toEqual([]);
  const existingFiles = ["docs\\guide.md", "./README.md", "src/main.ts", "missing.md"];
  const report = auditRuleFiles(docs, { existingFiles });
  expect(report.findings).toMatchObject([
    { ruleId: "AA-CLR-005", location: { file: "docs/AGENTS.md", line: 4 } },
    { ruleId: "AA-CLR-005", location: { file: "docs/AGENTS.md", line: 5 } },
  ]);
  expect(report.findings[0]?.messageZh).toContain("docs/missing.md");
  expect(report.findings[1]?.message).toContain("lost.ts");
  expect(auditRuleFiles(docs, { existingFiles: [] }).findings).toHaveLength(5);
});

it("AA-CLR-005 accepts encoded paths and handles literal percent signs", () => {
  const report = auditRuleFiles([{
    path: "docs/AGENTS.md", content: "Run npm test.\n[Guide](./start%20here.md) [Stats](100%.md) [Bad](%xx.md)",
  }], { existingFiles: ["docs/start here.md", "docs/100%.md"] });
  expect(report.findings.map(f => f.ruleId)).toEqual(["AA-CLR-005"]);
  expect(report.findings[0]?.message).toContain("docs/%xx.md");
});

it("AA-HYG-001 retains parse error locations and leaves warnings out", () => {
  expect(findings("---\ntitle: Project\nRun npm test.")).toMatchObject([
    { ruleId: "AA-HYG-001", severity: "error", location: { file: "AGENTS.md", line: 1 } },
  ]);
  expect(ids("---\ntitle: One\ntitle: Two\n---\nRun npm test.")).toEqual([]);
});

it("AA-HYG-002 excludes sync headers and multiline HTML comments from the body length", () => {
  const header = "---\ntitle: Shared\n---\n<!-- agent-atlas-sync source=AGENTS.md -->\n";
  expect(findings(header)).toContainEqual(expect.objectContaining({
    ruleId: "AA-HYG-002", location: { file: "AGENTS.md", line: 4 },
  }));
  const comment = "<!-- line one\nline two -->";
  expect(ids(header + "1234 " + comment + " 56789")).toContain("AA-HYG-002");
  expect(ids(header + "1234 " + comment + " 567890")).not.toContain("AA-HYG-002");
});

it("AA-HYG-002 counts only non-whitespace body characters", () => {
  expect(ids("---\ntitle: A longer title\n---\n   \n")).toContain("AA-HYG-002");
  expect(ids("1234  5\n6789")).toContain("AA-HYG-002");
  expect(ids("1234  5\n67890")).not.toContain("AA-HYG-002");
});

it.each([
  [".cursorrules", ".cursor/rules/project.mdc"],
  ["nested/.windsurfrules", ".windsurf/rules/project.md"],
])("AA-HYG-003 suggests the correct migration for %s", (path, fix) => {
  expect(findings("Run npm test.", path)).toMatchObject([{ ruleId: "AA-HYG-003", fix }]);
  expect(ids("Run npm test.", fix)).toEqual([]);
});

it("AA-HYG-004 checks body tokens only and honors headings and ordered or unordered lists", () => {
  const workspace = normalizeRuleWorkspace([{ path: "AGENTS.md", content: "Run npm test." }]);
  const doc = workspace.docs[0]!;
  doc.tokens.body = 500;
  doc.tokens.total = 530;
  expect(auditRuleWorkspace(workspace).findings).toEqual([]);
  doc.tokens.body++;
  expect(auditRuleWorkspace(workspace).findings.map(f => f.ruleId)).toEqual(["AA-HYG-004"]);
  for (const prefix of ["# Tests\n", "- ", "1. "]) {
    expect(ids(prefix + "Run npm test.\n" + "word ".repeat(510))).not.toContain("AA-HYG-004");
  }
});
