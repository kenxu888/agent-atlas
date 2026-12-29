import type {
  AgentFormat, ExtractedDirective, Locale, NormalizedRuleDoc, Severity, SourceLocation,
} from "@agent-atlas/core";

/** A finding reference accepted structurally from any audit package. */
export interface AtlasFindingRef {
  ruleId: string;
  severity: Severity;
  location: SourceLocation;
  title?: string;
  titleZh?: string;
}

export type { AgentFormat, ExtractedDirective, Locale, NormalizedRuleDoc, Severity, SourceLocation };

export interface DirectiveConflict {
  /** The semantic directive key, such as package-manager or indentation. */
  key: string;
  category: ExtractedDirective["category"];
  directives: ExtractedDirective[];
  values: string[];
  polarities: ExtractedDirective["polarity"][];
  message: string;
  messageZh: string;
}

export interface ScopeNodeBase {
  id: string;
  layer: 0 | 1 | 2;
  type: "scope" | "rule" | "client";
  label: string;
  labelZh: string;
}

export interface ScopeNode extends ScopeNodeBase {
  /** Scope bucket kind for layer 0 nodes. */
  scopeKind?: "global" | "directory" | "glob" | "manual" | "model";
  path?: string;
  pattern?: string;
  format?: AgentFormat;
  trigger?: NormalizedRuleDoc["trigger"];
  tokens?: number;
  findingCount?: number;
  severity?: Severity;
  hasConflict?: boolean;
  globs?: string[];
  docCount?: number;
  totalTokens?: number;
}

export interface ScopeEdge {
  from: string;
  to: string;
  relation: "applies-to" | "loaded-by";
  label: string;
  labelZh: string;
  highRisk?: boolean;
}

export interface ScopeTopologyGraph {
  nodes: ScopeNode[];
  edges: ScopeEdge[];
}

export interface MatchedScopeDoc {
  doc: NormalizedRuleDoc;
  reason: NormalizedRuleDoc["trigger"] | "directory";
  matchedGlobs: string[];
  tokens: number;
  sharePercent: number;
}

export interface ScopeSimulationResult {
  filePath: string;
  matchedDocs: MatchedScopeDoc[];
  unmatchedCount: number;
  activeClients: AgentFormat[];
  totalTokens: number;
  budgetLimit: number;
  budgetPercent: number;
  overBudget: boolean;
  activeDirectives: ExtractedDirective[];
  activeConflicts: DirectiveConflict[];
}

export interface SimulateOptions {
  formats?: readonly AgentFormat[];
  includeManual?: boolean;
  includeModelDecision?: boolean;
  tokenBudget?: number;
}

export interface RuleFileChange {
  path: string;
  tokenDelta: number;
  triggerChanged: boolean;
  globsAdded: string[];
  globsRemoved: string[];
  sectionsAdded: string[];
  sectionsRemoved: string[];
}

export interface RuleDiffReport {
  addedFiles: string[];
  removedFiles: string[];
  modifiedFiles: RuleFileChange[];
  beforeTotalTokens: number;
  afterTotalTokens: number;
  totalTokenDelta: number;
  beforeAlwaysOnTokens: number;
  afterAlwaysOnTokens: number;
  alwaysOnTokenDelta: number;
  addedDirectives: ExtractedDirective[];
  removedDirectives: ExtractedDirective[];
  hasBudgetRegression: boolean;
}
