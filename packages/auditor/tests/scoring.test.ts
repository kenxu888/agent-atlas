/// <reference types="vitest/importMeta" />
import { normalizeRuleWorkspace, type RuleFileInput } from "@agent-atlas/core";
import {
  AUDITOR_VERSION, RULE_CATALOG, auditRuleFiles, auditRuleWorkspace,
  type AuditCategory, type AuditGrade,
} from "../src/index.js";

const { it, expect } = import.meta.vitest!;

const catalog: [AuditCategory, string, number[], number[], string][] = [
  ["conflict", "CONF", [18, 18, 15, 10, 15], [36, 36, 30, 20, 30], "eeewe"],
  ["budget", "BUD", [18, 10, 8, 6, 3], [18, 20, 16, 18, 9], "ewwwi"],
  ["scope", "SCP", [15, 8, 6, 8, 4], [30, 16, 12, 16, 12], "ewwwi"],
  ["clarity", "CLR", [8, 6, 4, 6, 4], [16, 12, 12, 12, 12], "wwiwi"],
  ["hygiene", "HYG", [15, 8, 3, 6], [30, 16, 9, 12], "ewiw"],
];

it("publishes exactly 24 unique rules with bilingual advice and fix snippets", () => {
  expect(AUDITOR_VERSION).toBe("0.1.0");
  expect(RULE_CATALOG).toHaveLength(24);
  expect(new Set(RULE_CATALOG.map(rule => rule.id)).size).toBe(24);
  for (const [category, prefix, costs, caps, levels] of catalog) {
    costs.forEach((penalty, i) => {
      const id = "AA-" + prefix + "-00" + (i + 1);
      const rule = RULE_CATALOG.find(item => item.id === id)!;
      const severity = levels[i] === "e" ? "error" : levels[i] === "w" ? "warning" : "info";
      expect(rule).toMatchObject({ category, penalty, cap: caps[i], severity });
      for (const text of [rule.title, rule.message, rule.recommendation]) expect(text).toMatch(/[a-z]/i);
      for (const text of [rule.titleZh, rule.messageZh, rule.recommendationZh]) expect(text).toMatch(/\p{Script=Han}/u);
      expect(rule.fix.trim()).not.toBe("");
      expect(rule.fixZh.trim()).not.toBe("");
    });
  }
});

it("starts with five perfect scores and no findings in an empty workspace", () => {
  const report = auditRuleFiles([]);
  expect(report.summary).toEqual({ fileCount: 0, totalFindings: 0, errors: 0, warnings: 0, infos: 0 });
  expect(report.categories).toEqual(catalog.map(([category]) => ({
    category, score: 100, penalty: 0, findingCount: 0,
  })));
  expect(report.conflicts).toEqual([]);
  expect(report.findings).toEqual([]);
});

// Independent fixtures for a legacy file, a vague line, an empty file,
// a large file and a parse error. Only the large fixture exceeds 20 tokens.
function fixture(cost: number, index: number): RuleFileInput {
  const path = index + "/AGENTS.md";
  switch (cost) {
    case 3: return { path: index + "/.cursorrules", content: "Run npm test." };
    case 4: return { path, content: "Write clean code." };
    case 8: return { path, content: "" };
    case 10: return { path, content: "check ".repeat(30) };
    case 15: return { path, content: "---\nRun npm test." };
    default: throw new Error("Unknown scoring fixture");
  }
}

const boundaries: [number, AuditGrade, number[]][] = [
  [100, "A", []], [90, "A", [10]], [89, "B", [8, 3]], [80, "B", [10, 10]],
  [79, "C", [15, 3, 3]], [70, "C", [15, 15]], [69, "D", [15, 8, 8]],
  [60, "D", [15, 15, 10]], [59, "F", [15, 15, 8, 3]],
];

it.each(boundaries)("scores %i as %s", (score, grade, costs) => {
  const report = auditRuleFiles(costs.map(fixture), {
    maxFileTokens: 20, ignoreRules: ["AA-CLR-004", "AA-BUD-005"],
  });
  expect(report).toMatchObject({ score, grade });
  expect(report.categories.reduce((sum, entry) => sum + entry.penalty, 0)).toBe(100 - score);
});

it("caps each rule across files without dropping later occurrences", () => {
  const report = auditRuleFiles([8, 8, 8, 8].map(fixture), { ignoreRules: ["AA-CLR-004"] });
  expect(report.findings.map(finding => finding.penalty)).toEqual([8, 8, 0, 0]);
  expect(report.score).toBe(84);
  expect(report.categories.find(score => score.category === "hygiene"))
    .toMatchObject({ score: 84, penalty: 16, findingCount: 4 });
  expect(report.summary.warnings).toBe(4);
});

const files = [
  { path: "AGENTS.md", content: "Use pnpm.\nUse 2 spaces.\nReply in English.\nUse Vitest.\nRun pnpm test." },
  { path: ".cursorrules", content: "使用 npm。\n使用四个空格。\n用中文回答。\n使用 Jest。\n写优雅的代码。" },
];

it("computes full scores, summary, budget and conflicts before severity filtering", () => {
  const workspace = normalizeRuleWorkspace(files);
  const full = auditRuleFiles(files);
  expect(auditRuleWorkspace(workspace)).toEqual(full);
  expect(full.summary).toEqual({ fileCount: 2, totalFindings: 6, errors: 3, warnings: 1, infos: 2 });
  expect(full.score).toBe(32);
  for (const minSeverity of ["warning", "error"] as const) {
    const report = auditRuleWorkspace(workspace, { minSeverity });
    expect(report.findings).toHaveLength(minSeverity === "error" ? 3 : 4);
    expect(report.conflicts).toHaveLength(4);
    expect({ ...report, findings: full.findings }).toEqual(full);
  }
  expect(workspace).toEqual(normalizeRuleWorkspace(files));
});

it("ignores selected rules in every aggregate and keeps unrelated diagnostics", () => {
  const report = auditRuleFiles(files, {
    ignoreRules: ["AA-CONF-001", "AA-CONF-003", "AA-CLR-003", "unknown"],
    minSeverity: "error",
  });
  expect(report.score).toBe(69);
  expect(report.summary).toMatchObject({ errors: 1, warnings: 1, infos: 1, totalFindings: 3 });
  expect(report.conflicts.map(c => c.ruleId)).toEqual(["AA-CONF-004", "AA-CONF-002"]);
  expect(report.findings.map(f => f.ruleId)).toEqual(["AA-CONF-002"]);
  expect(auditRuleFiles(files, { ignoreRules: RULE_CATALOG.map(rule => rule.id) }))
    .toMatchObject({ score: 100, grade: "A", findings: [], conflicts: [] });
});

it("sorts by descending severity then file, numeric line and rule ID regardless of input order", () => {
  const docs = [
    { path: "z.mdc", content: "---\nglobs: ../bad\n---\nRun npm test.\nBe helpful." },
    { path: "b.mdc", content: "---\nglobs: **\n---\nShort" },
    { path: "a/.cursorrules", content: "[Guide](gone.md)\nBe helpful.\n" + "\n".repeat(7) + "Write clean code." },
    { path: "a/SKILL.md", content: "Check the deployment." },
  ];
  for (const input of [docs, [...docs].reverse()]) {
    const result = auditRuleFiles(input, { existingFiles: [] });
    expect(result.findings.map(f => [f.severity, f.location.file, f.location.line, f.ruleId])).toEqual([
      ["error", "z.mdc", 2, "AA-SCP-001"],
      ["warning", "a/SKILL.md", 1, "AA-CLR-001"],
      ["warning", "a/SKILL.md", 1, "AA-CLR-002"],
      ["warning", "b.mdc", 2, "AA-SCP-003"],
      ["warning", "b.mdc", 4, "AA-HYG-002"],
      ["info", "a/.cursorrules", 1, "AA-CLR-005"],
      ["info", "a/.cursorrules", 1, "AA-HYG-003"],
      ["info", "a/.cursorrules", 2, "AA-CLR-003"],
      ["info", "a/.cursorrules", 10, "AA-CLR-003"],
      ["info", "z.mdc", 5, "AA-CLR-003"],
    ]);
  }
});

it("floors both category and overall scores at zero", () => {
  const report = auditRuleFiles([...files, {
    path: "GEMINI.md", content: "Use yarn.\nUse tabs.\nReply in Japanese.\nUse Mocha.\nNever use pnpm.",
  }]);
  expect(report).toMatchObject({ score: 0, grade: "F" });
  expect(report.categories.find(entry => entry.category === "conflict")?.score).toBe(0);
});
