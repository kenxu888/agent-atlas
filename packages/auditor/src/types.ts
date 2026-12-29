import type { ExtractedDirective, Locale, Severity, SourceLocation } from "@agent-atlas/core";

export type AuditCategory = "conflict" | "budget" | "scope" | "clarity" | "hygiene";
export type AuditGrade = "A" | "B" | "C" | "D" | "F";

interface AuditAdvice {
  title: string;
  titleZh: string;
  message: string;
  messageZh: string;
  recommendation: string;
  recommendationZh: string;
  /** Example replacement or content to move into a separate rule. */
  fix: string;
  fixZh: string;
}

export interface AuditRuleDefinition extends AuditAdvice {
  id: string;
  category: AuditCategory;
  severity: Severity;
  penalty: number;
  /** Maximum deduction for all occurrences of this rule in one workspace. */
  cap: number;
}

export interface AuditFinding extends AuditAdvice {
  ruleId: string;
  category: AuditCategory;
  severity: Severity;
  location: SourceLocation;
  related: SourceLocation[];
  /** Actual deduction after the per-rule cap. */
  penalty: number;
}

// Keep the evidence needed to compare instructions without copying raw source lines.
type ConflictSide = Pick<ExtractedDirective, "file" | "line" | "value" | "polarity">;

export interface RuleConflict {
  ruleId: string;
  key: string;
  left: ConflictSide;
  right: ConflictSide;
}

export interface CategoryScore {
  category: AuditCategory;
  score: number;
  penalty: number;
  findingCount: number;
}

export interface AuditSummary {
  fileCount: number;
  totalFindings: number;
  errors: number;
  warnings: number;
  infos: number;
}

export interface TokenBudgetStatus {
  alwaysOnTokens: number;
  alwaysOnBudget: number;
  overAlwaysOn: boolean;
  totalTokens: number;
  totalBudget: number;
  overTotal: boolean;
  maxFileTokens: number;
  oversizedFiles: { file: string; tokens: number }[];
}

export interface AuditOptions {
  alwaysOnBudget?: number;
  maxFileTokens?: number;
  totalBudget?: number;
  existingFiles?: readonly string[];
  ignoreRules?: readonly string[];
  /** Only filters findings. Scoring, counts and conflict evidence are preserved. */
  minSeverity?: Severity;
}

export interface AuditReport {
  score: number;
  grade: AuditGrade;
  categories: CategoryScore[];
  summary: AuditSummary;
  budget: TokenBudgetStatus;
  conflicts: RuleConflict[];
  findings: AuditFinding[];
}

export interface FormatAuditOptions {
  locale?: Locale;
  color?: boolean;
  minSeverity?: Severity;
  maxFindings?: number;
}
