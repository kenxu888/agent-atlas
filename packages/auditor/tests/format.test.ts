/// <reference types="vitest/importMeta" />
import { auditRuleFiles, formatAuditJson, formatAuditMarkdown, formatAuditText } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

const files = [
  { path: "AGENTS.md", content: "# Test\nUse pnpm.\nRun pnpm test." },
  { path: ".cursorrules", content: "使用 npm。\n写优雅的代码。" },
  { path: "lib.mdc", content: "---\nglobs: **\n---\nReport failed checks." },
];
const report = auditRuleFiles(files);

it("prints a plain, complete English report by default", () => {
  const text = formatAuditText(report);
  expect(text).not.toContain("\x1b");
  expect(text).toContain("Score 69/100");
  expect(text).toContain("Grade D");
  expect(text).toContain("Findings 4");
  expect(text).toContain("Conflict 82/100");
  expect(text).toContain("Always-on tokens " + report.budget.alwaysOnTokens + "/4000");
  expect(text).toContain("AGENTS.md:2");
  expect(text).toContain(".cursorrules:1");
  for (const finding of report.findings) {
    for (const field of [finding.ruleId, finding.title, finding.message, finding.recommendation, finding.fix]) {
      expect(text).toContain(field);
    }
  }
});

it("localizes text and adds only opt-in ANSI codes", () => {
  const text = formatAuditText(report, { locale: "zh", color: true });
  expect(text).toContain("得分 69/100");
  expect(text).toContain("修复建议");
  expect(text).toContain("\x1b[31m错误\x1b[0m");
  expect(text).toContain("\x1b[33m警告\x1b[0m");
  expect(text).toContain("\x1b[36m提示\x1b[0m");
  for (const f of report.findings) {
    expect(text).toContain(f.titleZh);
    expect(text).toContain(f.messageZh);
    expect(text).toContain(f.recommendationZh);
    expect(text).toContain(f.fixZh);
  }
  expect(text.replace(/\x1b\[\d+m/g, "")).toBe(formatAuditText(report, { locale: "zh" }));
});

it("filters text details while keeping full counters, score and the original report", () => {
  const original = formatAuditJson(report);
  const result = formatAuditText(report, { minSeverity: "warning" });
  expect(result).toContain("Score 69/100");
  expect(result).toContain("Findings 4");
  expect(result).toContain("AA-CONF-001");
  expect(result).toContain("AA-SCP-003");
  expect(result).not.toContain("AA-CLR-003");
  expect(result).not.toContain("AA-HYG-003");
  expect(result).toContain("Findings omitted 2");
  expect(formatAuditJson(report)).toEqual(original);
});

it("prints bilingual Markdown with related locations and fenced fixes", () => {
  const markdown = formatAuditMarkdown(report);
  const zh = formatAuditMarkdown(report, { locale: "zh" });
  expect(markdown).toContain("# Agent Atlas audit");
  expect(markdown).toContain("Related · \x60.cursorrules:1\x60");
  expect(zh).toContain("# Agent Atlas 审计报告");
  expect(zh).toContain("修复建议");
  for (const f of report.findings) {
    expect(markdown).toContain(f.ruleId);
    expect(markdown).toContain("\x60\x60\x60\n" + f.fix + "\n\x60\x60\x60");
    expect(zh).toContain(f.titleZh);
    expect(zh).toContain(f.fixZh);
  }
});

it.each([0, 1, 2, 4, 99])("limits Markdown to %i entries in severity order", maxFindings => {
  const text = formatAuditMarkdown(report, { maxFindings });
  expect(text).toContain("Findings 4");
  expect(text.match(/^## /gm)?.length ?? 0).toBe(Math.min(maxFindings, 4));
  report.findings.forEach((f, i) => {
    expect(text.includes(f.ruleId)).toBe(i < maxFindings);
  });
});

it.each([
  ["text", formatAuditText],
  ["Markdown", formatAuditMarkdown],
] as const)("%s combines severity and count limits without changing the report", (_, format) => {
  const original = formatAuditJson(report);
  const limited = format(report, { minSeverity: "warning", maxFindings: 1 });
  expect(limited).toContain("AA-CONF-001");
  expect(limited).not.toContain("AA-SCP-003");
  expect(limited).toContain("Findings omitted 3");
  const filtered = format(report, { minSeverity: "warning", maxFindings: 3, locale: "zh" });
  expect(filtered).toContain("AA-SCP-003");
  expect(filtered).not.toContain("AA-CLR-003");
  expect(filtered).not.toContain("AA-HYG-003");
  expect(filtered).toContain("未展示的发现项 2");
  const none = format(report, { maxFindings: 0 });
  expect(none).not.toContain("AA-");
  expect(none).toContain("Findings omitted 4");
  expect(formatAuditJson(report)).toBe(original);
});

it("includes findings hidden during auditing in both formatters' omission counts", () => {
  const filtered = auditRuleFiles(files, { minSeverity: "warning" });
  for (const format of [formatAuditText, formatAuditMarkdown]) {
    const text = format(filtered, { minSeverity: "error", maxFindings: 2 });
    expect(text).toContain("Findings 4");
    expect(text).toContain("AA-CONF-001");
    expect(text).not.toContain("AA-SCP-003");
    expect(text).toContain("Findings omitted 3");
  }
});

it("distinguishes hidden findings from a clean audit", () => {
  const filtered = auditRuleFiles([{ path: "AGENTS.md", content: "Write clean code." }], { minSeverity: "error" });
  const clean = auditRuleFiles([]);
  expect(formatAuditText(filtered)).toContain("Findings omitted 2");
  expect(formatAuditMarkdown(filtered, { locale: "zh" })).toContain("未展示的发现项 2");
  expect(formatAuditText(clean)).toContain("No findings.");
  expect(formatAuditMarkdown(clean, { locale: "zh" })).toContain("未发现问题。");
});

it("keeps file names and glob markup from injecting headings, styles or control codes", () => {
  const unsafe = auditRuleFiles([{
    path: "a\x60\x60b\n# heading\x1b[33m.mdc", content: "---\nglobs: '../<mark>/**'\n---\nRun npm test.",
  }]);
  const markdown = formatAuditMarkdown(unsafe);
  expect(markdown).not.toContain("<mark>");
  expect(markdown).not.toContain("\n# heading");
  expect(markdown).toContain("\x60\x60\x60a\x60\x60b");
  expect(markdown).not.toContain("\x1b");
  expect(formatAuditText(unsafe)).not.toContain("\x1b");
});

it("round-trips JSON deterministically, preserving budgets and hidden conflicts", () => {
  const reduced = auditRuleFiles([
    { path: "AGENTS.md", content: "Use tabs.\nRun npm test.\nUse 2 spaces." },
  ], { minSeverity: "error" });
  const result = formatAuditJson(reduced);
  expect(result).toBe(formatAuditJson(reduced));
  expect(JSON.parse(result)).toEqual(reduced);
  expect(JSON.parse(result).findings).toEqual([]);
  expect(JSON.parse(result).conflicts).toHaveLength(1);
  expect(JSON.parse(formatAuditJson(report))).toEqual(report);
});
