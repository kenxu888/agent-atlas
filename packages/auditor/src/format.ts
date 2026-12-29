import type { Locale, Severity, SourceLocation } from "@agent-atlas/core";
import { severityRank } from "./internal.js";
import type { AuditFinding, AuditReport, FormatAuditOptions } from "./types.js";

const labels = {
  en: {
    title: "Agent Atlas audit", score: "Score", grade: "Grade", files: "Files", findings: "Findings",
    severity: { error: "Error", warning: "Warning", info: "Info" },
    category: { conflict: "Conflict", budget: "Budget", scope: "Scope", clarity: "Clarity", hygiene: "Hygiene" },
    always: "Always-on tokens", total: "Total tokens", limit: "Tokens per file", conflicts: "Conflicts",
    suggestion: "Recommendation", fix: "Example fix", related: "Related",
    empty: "No findings.", hidden: "Findings omitted",
  },
  zh: {
    title: "Agent Atlas 审计报告", score: "得分", grade: "等级", files: "文件数", findings: "发现项",
    severity: { error: "错误", warning: "警告", info: "提示" },
    category: { conflict: "冲突", budget: "预算", scope: "作用域", clarity: "清晰度", hygiene: "结构与规范" },
    always: "常驻 token", total: "总 token", limit: "单文件 token 上限", conflicts: "冲突数",
    suggestion: "修复建议", fix: "修复示例", related: "关联位置",
    empty: "未发现问题。", hidden: "未展示的发现项",
  },
};

function summaryLines(report: AuditReport, locale: Locale): string[] {
  const t = labels[locale];
  const { summary, budget } = report;
  return [
    t.title,
    t.score + " " + report.score + "/100 · " + t.grade + " " + report.grade,
    [
      t.files + " " + summary.fileCount, t.findings + " " + summary.totalFindings,
      t.severity.error + " " + summary.errors, t.severity.warning + " " + summary.warnings,
      t.severity.info + " " + summary.infos, t.conflicts + " " + report.conflicts.length,
    ].join(" · "),
    report.categories.map(item => t.category[item.category] + " " + item.score + "/100").join(" · "),
    [
      t.always + " " + budget.alwaysOnTokens + "/" + budget.alwaysOnBudget,
      t.total + " " + budget.totalTokens + "/" + budget.totalBudget, t.limit + " " + budget.maxFileTokens,
    ].join(" · "),
  ];
}

function advice(item: AuditFinding, locale: Locale) {
  return locale === "zh"
    ? { title: item.titleZh, message: item.messageZh, recommendation: item.recommendationZh, fix: item.fixZh }
    : item;
}

// Filenames, globs and diagnostics can contain terminal controls or markup.
function plain(value: string): string {
  return value.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
}

function location({ file, line }: SourceLocation): string {
  return plain(file) + ":" + line;
}

function visibleFindings(report: AuditReport, { minSeverity = "info", maxFindings }: FormatAuditOptions) {
  const eligible = report.findings.filter(item => severityRank[item.severity] >= severityRank[minSeverity]);
  return maxFindings === undefined ? eligible : eligible.slice(0, Math.max(0, maxFindings));
}

function conclusion(report: AuditReport, visible: number, locale: Locale): string {
  const total = report.summary.totalFindings;
  if (!total) return labels[locale].empty;
  return visible < total ? labels[locale].hidden + " " + (total - visible) : "";
}

const colors: Record<Severity, number> = { error: 31, warning: 33, info: 36 };

export function formatAuditText(report: AuditReport, options: FormatAuditOptions = {}): string {
  const { locale = "en", color = false } = options;
  const t = labels[locale];
  const lines = summaryLines(report, locale);
  const visible = visibleFindings(report, options);
  for (const item of visible) {
    const { title, message, recommendation, fix } = advice(item, locale);
    const level = t.severity[item.severity];
    const badge = color ? "\x1b[" + colors[item.severity] + "m" + level + "\x1b[0m" : level;
    lines.push("", "[" + badge + "] " + item.ruleId + " " + title + " · " + location(item.location));
    if (item.related.length) lines.push("  " + t.related + " · " + item.related.map(location).join(", "));
    lines.push("  " + plain(message), "  " + t.suggestion + " · " + recommendation, "  " + t.fix);
    for (const line of fix.split("\n")) lines.push("    " + plain(line));
  }
  const note = conclusion(report, visible.length, locale);
  if (note) lines.push("", note);
  return lines.join("\n");
}

function markdown(value: string): string {
  return plain(value).replace(/[\\\x60*_[\]<>|~]/g, "\\$&");
}

function code(value: string, block = false): string {
  // Use a longer delimiter than every embedded run, including in file names.
  let length = block ? 3 : 1;
  for (const run of value.matchAll(/\x60+/g)) length = Math.max(length, run[0].length + 1);
  const fence = "\x60".repeat(length);
  const padding = block ? "\n" : /^\x60|\x60$/.test(value) ? " " : "";
  return fence + padding + value + padding + fence;
}

export function formatAuditMarkdown(report: AuditReport, options: FormatAuditOptions = {}): string {
  const { locale = "en" } = options;
  const t = labels[locale];
  const [title, ...summary] = summaryLines(report, locale);
  const lines = ["# " + title, ...summary];
  const visible = visibleFindings(report, options);
  for (const item of visible) {
    const adviceText = advice(item, locale);
    lines.push(
      "## " + t.severity[item.severity] + " · " + item.ruleId + " · " + adviceText.title,
      code(location(item.location)),
    );
    if (item.related.length) {
      lines.push(t.related + " · " + item.related.map(place => code(location(place))).join(", "));
    }
    lines.push(markdown(adviceText.message), "**" + t.suggestion + "** · " + markdown(adviceText.recommendation),
      "**" + t.fix + "**", code(adviceText.fix, true));
  }
  const note = conclusion(report, visible.length, locale);
  if (note) lines.push(note);
  return lines.join("\n\n");
}

export function formatAuditJson(report: AuditReport): string {
  return JSON.stringify(report, null, 2);
}
