import type { NormalizedRuleDoc, Severity, SourceLocation } from "@agent-atlas/core";
import type { RuleId } from "./catalog.js";
import type { RuleConflict } from "./types.js";

export type Emit = (id: RuleId, location: SourceLocation, details?: {
  detail?: string;
  detailZh?: string;
  fix?: string;
  fixZh?: string;
  related?: SourceLocation[];
  conflict?: RuleConflict;
}) => void;

export function at(doc: NormalizedRuleDoc, line = 1): SourceLocation {
  return { file: doc.path, line };
}

export function fieldLine(doc: NormalizedRuleDoc, ...fields: string[]): number {
  for (const field of fields) {
    const line = doc.frontmatter?.lineMap.get(field);
    if (line) return line;
  }
  return 1;
}

export const severityRank: Record<Severity, number> = { error: 2, warning: 1, info: 0 };
