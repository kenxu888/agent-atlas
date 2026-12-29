import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { EOL } from "node:os";
import { formatAuditMarkdown, type AuditFinding, type AuditReport } from "@agent-atlas/auditor";
import type { Locale } from "@agent-atlas/core";

export function escapeData(value: string): string {
  return value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function escapeProperty(value: string): string {
  return escapeData(value).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

export function formatWorkflowAnnotation(finding: AuditFinding, locale: Locale = "en"): string {
  const command = finding.severity === "info" ? "notice" : finding.severity;
  const { file, line } = finding.location;
  const title = finding.ruleId + " " + (locale === "zh" ? finding.titleZh : finding.title);
  const message = locale === "zh" ? finding.messageZh : finding.message;
  return `::${command} file=${escapeProperty(file)},line=${line},title=${escapeProperty(title)}::${escapeData(message)}`;
}

function append(path: string, text: string): void {
  try {
    fs.appendFileSync(path, text, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
    // Some Windows runners allow a descriptor opened explicitly for append.
    const fd = fs.openSync(path, "a");
    try {
      const bytes = Buffer.from(text);
      let offset = 0;
      while (offset < bytes.length) {
        const written = fs.writeSync(fd, bytes, offset, bytes.length - offset);
        if (!written) throw new Error("Could not append to the workflow file.");
        offset += written;
      }
    } finally {
      fs.closeSync(fd);
    }
  }
}

export function writeGitHubOutputs(outputPath: string, values: Record<string, string | number | boolean>): void {
  const lines: string[] = [];
  const used = new Set<string>();
  for (const [name, raw] of Object.entries(values)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name)) throw new Error("Invalid workflow output name.");
    const value = String(raw);
    let delimiter: string;
    do {
      delimiter = "EOF_" + randomUUID();
    } while (used.has(delimiter) || value.includes(delimiter));
    used.add(delimiter);
    lines.push(name + "<<" + delimiter, value, delimiter);
  }
  if (lines.length) append(outputPath, lines.join(EOL) + EOL);
}

export function appendStepSummary(summaryPath: string, markdown: string): void {
  append(summaryPath, markdown.endsWith("\n") ? markdown : markdown + EOL);
}

export function truncatePrComment(comment: string): string {
  const limit = 65_000;
  if (comment.length <= limit) return comment;
  const note = "\n\n---\n\nComment truncated. See the full report in `report-json`." +
    "\n\n评论已截断。完整报告请查看 `report-json`。";
  const end = limit - note.length;
  // Prefer a nearby paragraph break. A single long line may split a surrogate pair.
  const paragraph = comment.lastIndexOf("\n\n", end);
  const cut = paragraph > end - 1_000 ? paragraph : end;
  return comment.slice(0, cut).replace(/[\uD800-\uDBFF]$/, "").trimEnd() + note;
}

export function formatStepSummary(report: AuditReport, locale: Locale, largestFile: number): string {
  const { budget } = report;
  const zh = locale === "zh";
  const empty = zh ? "扫描目录下未发现任何 AI Agent 规则文件。" : "No AI agent rule files found in the scanned directory.";
  return [
    formatAuditMarkdown(report, { locale, maxFindings: 20 }),
    "",
    ...(report.summary.fileCount === 0 ? ["> " + empty, ""] : []),
    zh ? "## Token 预算" : "## Token budget",
    "",
    zh ? "| 范围 | 已使用 | 上限 |" : "| Scope | Used | Limit |",
    "| --- | ---: | ---: |",
    `| ${zh ? "常驻规则" : "Always-on"} | ${budget.alwaysOnTokens} | ${budget.alwaysOnBudget} |`,
    `| ${zh ? "最大单文件" : "Largest file"} | ${largestFile} | ${budget.maxFileTokens} |`,
    `| ${zh ? "总计" : "Total"} | ${budget.totalTokens} | ${budget.totalBudget} |`,
  ].join("\n");
}
