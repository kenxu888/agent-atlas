import { normalizeRuleWorkspace, type NormalizedRuleWorkspace, type RuleFileInput } from "@agent-atlas/core";
import { auditBudget } from "./budget.js";
import { rulesById, type RuleId } from "./catalog.js";
import { auditConflicts } from "./conflicts.js";
import { auditContent } from "./content.js";
import { severityRank, type Emit } from "./internal.js";
import { auditScope } from "./scope.js";
import type {
  AuditCategory, AuditFinding, AuditGrade, AuditOptions, AuditReport, AuditSummary, CategoryScore, RuleConflict,
} from "./types.js";

const categories: AuditCategory[] = ["conflict", "budget", "scope", "clarity", "hygiene"];

// Code-unit order is independent of the browser's locale.
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareFindings(a: AuditFinding, b: AuditFinding): number {
  return severityRank[b.severity] - severityRank[a.severity] ||
    compareText(a.location.file, b.location.file) ||
    a.location.line - b.location.line ||
    compareText(a.ruleId, b.ruleId);
}

function grade(score: number): AuditGrade {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

export function auditRuleWorkspace(workspace: NormalizedRuleWorkspace, options: AuditOptions = {}): AuditReport {
  const ignored = new Set(options.ignoreRules);
  const penalties = new Map<RuleId, number>();
  const findings: AuditFinding[] = [];
  const conflicts: RuleConflict[] = [];
  const summary: AuditSummary = {
    fileCount: workspace.docs.length, totalFindings: 0, errors: 0, warnings: 0, infos: 0,
  };
  const scores = new Map<AuditCategory, CategoryScore>();
  for (const category of categories) {
    scores.set(category, { category, score: 100, penalty: 0, findingCount: 0 });
  }
  let score = 100;

  const emit: Emit = (id, location, details = {}) => {
    if (ignored.has(id)) return;
    const rule = rulesById.get(id)!;
    const previous = penalties.get(id) ?? 0;
    const penalty = Math.min(rule.penalty, rule.cap - previous);
    penalties.set(id, previous + penalty);

    // Each dimension and the workspace start at 100. Caps are per rule,
    // even when the same violation occurs in many different documents.
    const dimension = scores.get(rule.category)!;
    dimension.findingCount++;
    dimension.penalty += penalty;
    dimension.score = Math.max(0, 100 - dimension.penalty);
    score = Math.max(0, score - penalty);
    summary.totalFindings++;
    summary[rule.severity === "error" ? "errors" : rule.severity === "warning" ? "warnings" : "infos"]++;
    if (details.conflict) conflicts.push(details.conflict);

    const { detail, detailZh = detail } = details;
    findings.push({
      ruleId: id, category: rule.category, severity: rule.severity, penalty,
      location, related: details.related ?? [],
      title: rule.title, titleZh: rule.titleZh,
      message: rule.message + (detail ? " " + detail : ""),
      messageZh: rule.messageZh + (detailZh ? " " + detailZh : ""),
      recommendation: rule.recommendation, recommendationZh: rule.recommendationZh,
      fix: details.fix ?? rule.fix, fixZh: details.fixZh ?? details.fix ?? rule.fixZh,
    });
  };

  const scopes = workspace.docs.map(doc => auditScope(doc, emit));
  auditConflicts(workspace.docs, scopes, emit);
  const budget = auditBudget(workspace, options, emit);
  auditContent(workspace.docs, options.existingFiles, emit);

  const minimum = severityRank[options.minSeverity ?? "info"];
  return {
    score, grade: grade(score), summary, categories: [...scores.values()], budget, conflicts,
    findings: findings.filter(item => severityRank[item.severity] >= minimum).sort(compareFindings),
  };
}

export function auditRuleFiles(files: readonly RuleFileInput[], options?: AuditOptions): AuditReport {
  return auditRuleWorkspace(normalizeRuleWorkspace(files), options);
}
