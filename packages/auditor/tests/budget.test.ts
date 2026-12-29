/// <reference types="vitest/importMeta" />
import { normalizeRuleWorkspace } from "@agent-atlas/core";
import { auditRuleFiles, auditRuleWorkspace, type AuditReport } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

const budgetIds = (report: AuditReport) =>
  report.findings.filter(finding => finding.category === "budget").map(finding => finding.ruleId);

const files = [
  { path: "AGENTS.md", content: "Run npm test.\n" + "Check this. ".repeat(40) },
  { path: ".windsurf/rules/extra.md", content: "---\ntrigger: manual\n---\nRead the guide." },
];

it("AA-BUD-001/002/003 use independent strict thresholds and exclude manual tokens from always-on", () => {
  const workspace = normalizeRuleWorkspace(files);
  const { alwaysOnTokens, totalTokens } = workspace;
  expect(alwaysOnTokens).toBeLessThan(totalTokens);
  const defaults = auditRuleWorkspace(workspace);
  expect(defaults.budget).toEqual({
    alwaysOnTokens, alwaysOnBudget: 4000, overAlwaysOn: false,
    totalTokens, totalBudget: 10000, overTotal: false,
    maxFileTokens: 1500, oversizedFiles: [],
  });
  const limits = { alwaysOnBudget: alwaysOnTokens, totalBudget: totalTokens, maxFileTokens: alwaysOnTokens };
  expect(budgetIds(auditRuleFiles(files, limits))).toEqual([]);
  const tight = auditRuleFiles(files, {
    alwaysOnBudget: alwaysOnTokens - 1, totalBudget: totalTokens - 1, maxFileTokens: alwaysOnTokens - 1,
  });
  expect(budgetIds(tight)).toEqual(["AA-BUD-001", "AA-BUD-002", "AA-BUD-003"]);
  expect(tight.categories.find(item => item.category === "budget")?.score).toBe(64);
  expect(tight.budget).toMatchObject({
    overAlwaysOn: true, overTotal: true, oversizedFiles: [{ file: "AGENTS.md", tokens: alwaysOnTokens }],
  });
});

it.each([NaN, -1, Infinity, -Infinity])("uses default limits for invalid budget %s", invalid => {
  const options = { alwaysOnBudget: invalid, maxFileTokens: invalid, totalBudget: invalid };
  expect(auditRuleFiles(files, options)).toEqual(auditRuleFiles(files));
  const large = [{ path: "AGENTS.md", content: "文".repeat(7000) }];
  expect(budgetIds(auditRuleFiles(large, options))).toEqual(["AA-BUD-001", "AA-BUD-002", "AA-BUD-003"]);
});

it("validates each budget independently and enforces zero limits", () => {
  const report = auditRuleFiles(files, { alwaysOnBudget: 0, maxFileTokens: NaN, totalBudget: 0 });
  expect(report.budget).toMatchObject({ alwaysOnBudget: 0, maxFileTokens: 1500, totalBudget: 0 });
  expect(budgetIds(report)).toEqual(["AA-BUD-001", "AA-BUD-003"]);
  const perFile = auditRuleFiles(files, { maxFileTokens: 0, alwaysOnBudget: -1, totalBudget: Infinity });
  expect(perFile.budget).toMatchObject({ alwaysOnBudget: 4000, maxFileTokens: 0, totalBudget: 10000 });
  expect(budgetIds(perFile)).toEqual(["AA-BUD-002", "AA-BUD-002"]);
});

it("honors zero limits and retains measured usage when budget rules are ignored", () => {
  const report = auditRuleFiles(files, {
    alwaysOnBudget: 0, maxFileTokens: 0, totalBudget: 0, ignoreRules: ["AA-BUD-001", "AA-BUD-003"],
  });
  expect(budgetIds(report)).toEqual(["AA-BUD-002", "AA-BUD-002"]);
  expect(report.budget.oversizedFiles).toHaveLength(2);
  expect(report.budget.overAlwaysOn).toBe(true);
  expect(report.budget.overTotal).toBe(true);
});

it("triggers the default budgets on real token counts", () => {
  const report = auditRuleFiles([{ path: "AGENTS.md", content: "# Verify\nRun npm test.\n" + "文".repeat(7000) }]);
  expect(budgetIds(report)).toEqual(["AA-BUD-001", "AA-BUD-002", "AA-BUD-003"]);
});

it.each([
  [249, 300, false], [250, 500, true], [270, 600, false], [271, 600, true],
] as [number, number, boolean][])("AA-BUD-004 checks fenced tokens %i of %i", (codeBlocks, total, expected) => {
  const workspace = normalizeRuleWorkspace(files.slice(0, 1));
  Object.assign(workspace.docs[0]!.tokens, { total, codeBlocks });
  workspace.totalTokens = workspace.alwaysOnTokens = total;
  expect(budgetIds(auditRuleWorkspace(workspace)).includes("AA-BUD-004")).toBe(expected);
});

it("AA-BUD-004 only flags large code blocks in always-on rules", () => {
  const body = "Run npm test.\n~~~js\n" + "run()\n".repeat(150) + "~~~";
  const report = auditRuleFiles([
    { path: "AGENTS.md", content: body },
    { path: "app.mdc", content: "---\nglobs: src/**\n---\n" + body },
  ]);
  expect(report.findings.filter(f => f.ruleId === "AA-BUD-004"))
    .toMatchObject([{ location: { file: "AGENTS.md" } }]);
});

function duplicates(...contents: string[]) {
  return auditRuleFiles(contents.map((content, i) => ({ path: i + "/AGENTS.md", content })))
    .findings.filter(f => f.ruleId === "AA-BUD-005");
}

it("AA-BUD-005 groups normalized paragraphs by distinct files with original line numbers", () => {
  const para = "Review migrations in a separate change before deployment.";
  expect(duplicates(
    "# Release\n\n" + para + "\n\nEnd.",
    "Intro.\n\n" + para.replace(/ /g, "   ") + "\n\n" + para,
    "## Check\n" + para,
  )).toMatchObject([{
    location: { file: "0/AGENTS.md", line: 3 },
    related: [{ file: "1/AGENTS.md", line: 3 }, { file: "2/AGENTS.md", line: 2 }],
  }]);
  expect(duplicates(para + "\n\n" + para)).toEqual([]);
});

it("AA-BUD-005 ignores 40 characters and counts 41 including Chinese text", () => {
  for (const char of ["a", "项", "🌍"]) {
    expect(duplicates(char.repeat(40), char.repeat(40))).toEqual([]);
    expect(duplicates(char.repeat(41), char.repeat(41))).toHaveLength(1);
  }
});

it("AA-BUD-005 detects sections made of short paragraphs and avoids charging their children twice", () => {
  for (const size of [25, 45]) {
    const section = "a".repeat(size) + "\n\n" + "b".repeat(size);
    expect(duplicates("# One\n" + section, "# Two\n" + section)).toHaveLength(1);
  }
});
