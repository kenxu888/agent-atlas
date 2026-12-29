import type { ExtractedDirective } from "@agent-atlas/core";
import type { DirectiveConflict } from "./types.js";

function round(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

/**
 * Finds contradictions in a set of directives. Grouping is semantic, so two
 * unrelated git or security instructions do not become a conflict merely
 * because they came from different rule documents.
 */
export function detectDirectiveConflicts(directives: readonly ExtractedDirective[]): DirectiveConflict[] {
  const groups = new Map<string, ExtractedDirective[]>();
  for (const directive of directives) {
    const key = `${directive.category}:${directive.key}`;
    const group = groups.get(key) ?? [];
    group.push(directive);
    groups.set(key, group);
  }

  const conflicts: DirectiveConflict[] = [];
  for (const group of groups.values()) {
    const values = round(group.map(item => item.value));
    const polarities = [...new Set(group.map(item => item.polarity))];
    const positive = group.filter(item => item.polarity === "require" || item.polarity === "prefer");
    const positiveValues = new Set(positive.map(item => item.value));
    const forbiddenValues = new Set(group.filter(item => item.polarity === "forbid").map(item => item.value));
    const sameValuePolarityClash = [...positiveValues].some(value => forbiddenValues.has(value));
    const multiplePositiveValues = positiveValues.size > 1;
    if (!sameValuePolarityClash && !multiplePositiveValues) continue;
    const first = group[0]!;
    const key = first.key;
    const renderedValues = values.join(", ");
    const renderedPolarity = polarities.join(", ");
    conflicts.push({
      key,
      category: first.category,
      directives: [...group],
      values,
      polarities,
      message: `Conflicting ${key} directives: ${renderedValues} (${renderedPolarity})`,
      messageZh: `${key} 指令存在冲突：${renderedValues}（${renderedPolarity}）`,
    });
  }
  return conflicts.sort((a, b) => a.key.localeCompare(b.key));
}

export function severityRank(severity: "error" | "warning" | "info"): number {
  return severity === "error" ? 3 : severity === "warning" ? 2 : 1;
}

export function roundPercent(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}
