import type { NormalizedRuleDoc, NormalizedRuleWorkspace, SourceLocation } from "@agent-atlas/core";
import { at, type Emit } from "./internal.js";
import type { AuditOptions, TokenBudgetStatus } from "./types.js";

interface Occurrence extends SourceLocation {
  section: string;
}

function checkDuplicates(docs: readonly NormalizedRuleDoc[], emit: Emit) {
  if (docs.length < 2) return;
  const copies = new Map<string, Map<string, Occurrence>>();
  const normalize = (text: string) => text.trim().replace(/\s+/gu, " ");

  for (const doc of docs) {
    const lines = doc.body.split("\n");
    for (const section of doc.sections) {
      const full = normalize(section.body);
      if (full.length <= 40) continue;
      const start = section.startLine - doc.bodyStartLine + Number(section.level > 0);
      const end = section.endLine - doc.bodyStartLine;
      let first = start;
      while (first <= end && !lines[first]?.trim()) first++;

      function record(text: string, index: number) {
        if (!/^.{41}/u.test(text)) return;
        const files = copies.get(text) ?? new Map<string, Occurrence>();
        if (!files.has(doc.path)) files.set(doc.path, {
          file: doc.path, line: doc.bodyStartLine + index, section: full,
        });
        copies.set(text, files);
      }

      record(full, first);
      let paragraph = first;
      for (let i = first; i <= end + 1; i++) {
        if (i <= end && lines[i]?.trim()) continue;
        if (i > paragraph) record(normalize(lines.slice(paragraph, i).join("\n")), paragraph);
        paragraph = i + 1;
      }
    }
  }

  for (const [text, files] of copies) {
    if (files.size < 2) continue;
    const occurrences = [...files.values()];
    // Don't charge each paragraph again when the entire section was repeated.
    if (occurrences.every(item => item.section !== text && item.section === occurrences[0]!.section)) continue;
    const [location, ...related] = occurrences.map(({ file, line }) => ({ file, line }));
    emit("AA-BUD-005", location!, {
      related, detail: files.size + " files", detailZh: files.size + " 个文件",
    });
  }
}

function budgetLimit(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function auditBudget(
  workspace: NormalizedRuleWorkspace, options: AuditOptions, emit: Emit,
): TokenBudgetStatus {
  const { docs, alwaysOnTokens, totalTokens } = workspace;
  const alwaysOnBudget = budgetLimit(options.alwaysOnBudget, 4000);
  const maxFileTokens = budgetLimit(options.maxFileTokens, 1500);
  const totalBudget = budgetLimit(options.totalBudget, 10000);
  const budget: TokenBudgetStatus = {
    alwaysOnTokens, alwaysOnBudget, overAlwaysOn: alwaysOnTokens > alwaysOnBudget,
    totalTokens, totalBudget, overTotal: totalTokens > totalBudget,
    maxFileTokens, oversizedFiles: [],
  };

  let largest: NormalizedRuleDoc | undefined;
  let largestAlways: NormalizedRuleDoc | undefined;
  for (const doc of docs) {
    const { total, codeBlocks } = doc.tokens;
    if (!largest || largest.tokens.total < total) largest = doc;
    if (total > maxFileTokens) {
      budget.oversizedFiles.push({ file: doc.path, tokens: total });
      emit("AA-BUD-002", at(doc), { detail: total + " / " + maxFileTokens });
    }
    if (doc.trigger !== "always") continue;
    if (!largestAlways || largestAlways.tokens.total < total) largestAlways = doc;
    if (codeBlocks >= 250 && codeBlocks * 100 > total * 45) {
      emit("AA-BUD-004", at(doc, doc.bodyStartLine), { detail: codeBlocks + " / " + total });
    }
  }

  // Anchor workspace totals to the largest contributor.
  if (budget.overAlwaysOn && largestAlways) {
    emit("AA-BUD-001", at(largestAlways), { detail: alwaysOnTokens + " / " + alwaysOnBudget });
  }
  if (budget.overTotal && largest) {
    emit("AA-BUD-003", at(largest), { detail: totalTokens + " / " + totalBudget });
  }
  checkDuplicates(docs, emit);
  return budget;
}
