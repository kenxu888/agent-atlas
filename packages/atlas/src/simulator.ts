import {
  evaluateRuleScope,
  normalizePath,
  type AgentFormat,
  type NormalizedRuleDoc,
  type NormalizedRuleWorkspace,
} from "@agent-atlas/core";
import { detectDirectiveConflicts, roundPercent } from "./conflicts.js";
import type {
  DirectiveConflict,
  Locale,
  MatchedScopeDoc,
  ScopeSimulationResult,
  SimulateOptions,
} from "./types.js";

function usableBudget(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) return 4000;
  return value;
}

function globSpecificity(patterns: readonly string[]): { literalSegments: number; wildcardCount: number } {
  let best = { literalSegments: 0, wildcardCount: Number.MAX_SAFE_INTEGER };
  for (const pattern of patterns) {
    const segments = pattern.replace(/^!/, "").split("/").filter(Boolean);
    const literalSegments = segments.filter(segment => !/[*?[\]{}]/.test(segment)).length;
    const wildcardCount = (pattern.match(/\*\*|\*|\?|\[[^\]]*\]|\{[^}]*\}/g) ?? []).length;
    if (literalSegments > best.literalSegments ||
        (literalSegments === best.literalSegments && wildcardCount < best.wildcardCount)) {
      best = { literalSegments, wildcardCount };
    }
  }
  return best;
}

function specificity(item: { doc: NormalizedRuleDoc; reason: MatchedScopeDoc["reason"]; matchedGlobs?: readonly string[] }): [number, number, number, string] {
  if (item.matchedGlobs?.length || item.reason === "glob") {
    const glob = globSpecificity(item.matchedGlobs ?? []);
    return [0, -glob.literalSegments, glob.wildcardCount, item.doc.path];
  }
  if (item.reason === "directory") return [1, -item.doc.directory.split("/").filter(Boolean).length, 0, item.doc.path];
  if (item.reason === "always") return [2, 0, 0, item.doc.path];
  if (item.reason === "model-decision") return [3, 0, 0, item.doc.path];
  return [4, 0, 0, item.doc.path];
}

function compareMatches(a: MatchedScopeDoc, b: MatchedScopeDoc): number {
  const left = specificity(a);
  const right = specificity(b);
  if (left[0] < right[0]) return -1;
  if (left[0] > right[0]) return 1;
  if (left[1] < right[1]) return -1;
  if (left[1] > right[1]) return 1;
  if (left[2] < right[2]) return -1;
  if (left[2] > right[2]) return 1;
  return left[3] < right[3] ? -1 : left[3] > right[3] ? 1 : 0;
}

export function simulateFileScope(
  workspace: NormalizedRuleWorkspace,
  filePath: string,
  options: SimulateOptions = {},
): ScopeSimulationResult {
  const normalizedPath = normalizePath(filePath);
  const formats = options.formats ? new Set(options.formats) : undefined;
  const scopeOptions = {
    includeManual: options.includeManual === true,
    includeModelDecision: options.includeModelDecision === true,
  };
  const matched: MatchedScopeDoc[] = [];
  for (const doc of workspace.docs) {
    if (formats && !formats.has(doc.format)) continue;
    const evaluation = evaluateRuleScope(doc, normalizedPath, scopeOptions);
    if (!evaluation.matched) continue;
    const reason = evaluation.reason === "none" ? doc.trigger : evaluation.reason;
    matched.push({
      doc,
      reason,
      matchedGlobs: [...evaluation.matchedGlobs],
      tokens: doc.tokens.total,
      sharePercent: 0,
    });
  }
  matched.sort(compareMatches);
  const totalTokens = matched.reduce((sum, item) => sum + item.tokens, 0);
  for (const item of matched) {
    item.sharePercent = totalTokens ? roundPercent(item.tokens / totalTokens * 100) : 0;
  }
  const activeClients: AgentFormat[] = [];
  const seenFormats = new Set<AgentFormat>();
  const activeDirectives = [] as MatchedScopeDoc["doc"]["directives"];
  for (const item of matched) {
    if (!seenFormats.has(item.doc.format)) {
      seenFormats.add(item.doc.format);
      activeClients.push(item.doc.format);
    }
    activeDirectives.push(...item.doc.directives);
  }
  const budgetLimit = usableBudget(options.tokenBudget);
  const budgetPercent = budgetLimit ? roundPercent(totalTokens / budgetLimit * 100) : (totalTokens > 0 ? 100 : 0);
  const result: ScopeSimulationResult = {
    filePath: normalizedPath,
    matchedDocs: matched,
    unmatchedCount: workspace.docs.length - matched.length,
    activeClients,
    totalTokens,
    budgetLimit,
    budgetPercent,
    overBudget: totalTokens > budgetLimit,
    activeDirectives,
    activeConflicts: detectDirectiveConflicts(activeDirectives),
  };
  return result;
}

export function simulateMultiplePaths(
  workspace: NormalizedRuleWorkspace,
  filePaths: readonly string[],
  options: SimulateOptions = {},
): ScopeSimulationResult[] {
  return filePaths.map(filePath => simulateFileScope(workspace, filePath, options));
}

function reasonLabel(reason: MatchedScopeDoc["reason"], locale: Locale): string {
  if (locale === "zh") {
    switch (reason) {
      case "glob": return "Glob";
      case "directory": return "目录继承";
      case "always": return "始终启用";
      case "model-decision": return "模型决定";
      case "manual": return "手动启用";
    }
  }
  return reason === "model-decision" ? "model decision" : reason;
}

function conflictMessage(conflict: DirectiveConflict, locale: Locale): string {
  return locale === "zh" ? conflict.messageZh : conflict.message;
}

export function formatSimulationText(sim: ScopeSimulationResult, locale: Locale = "en"): string {
  const zh = locale === "zh";
  const lines = [
    zh ? `文件路径：${sim.filePath}` : `File path: ${sim.filePath}`,
    zh ? `命中规则：${sim.matchedDocs.length}，未命中：${sim.unmatchedCount}` :
      `Matched rules: ${sim.matchedDocs.length}, unmatched: ${sim.unmatchedCount}`,
    zh ? `上下文 Token：${sim.totalTokens} / ${sim.budgetLimit}（${sim.budgetPercent}%）${sim.overBudget ? "超出预算" : ""}` :
      `Context tokens: ${sim.totalTokens} / ${sim.budgetLimit} (${sim.budgetPercent}%)${sim.overBudget ? " over budget" : ""}`,
  ];
  if (sim.matchedDocs.length) {
    lines.push(zh ? "规则明细：" : "Rules:");
    for (const item of sim.matchedDocs) {
      const globs = item.matchedGlobs.length ? ` [${item.matchedGlobs.join(", ")}]` : "";
      lines.push(`- ${item.doc.path} | ${reasonLabel(item.reason, locale)}${globs} | ${item.tokens} tokens | ${item.sharePercent}%`);
    }
  }
  if (sim.activeClients.length) {
    lines.push(zh ? `活动客户端：${sim.activeClients.join(", ")}` : `Active clients: ${sim.activeClients.join(", ")}`);
  }
  if (sim.activeDirectives.length) {
    lines.push(zh ? "活动指令：" : "Active directives:");
    for (const directive of sim.activeDirectives) {
      lines.push(`- ${directive.category}/${directive.key} = ${directive.value} (${directive.polarity})`);
    }
  }
  if (sim.activeConflicts.length) {
    lines.push(zh ? "活动冲突：" : "Active conflicts:");
    for (const conflict of sim.activeConflicts) lines.push(`- ${conflictMessage(conflict, locale)}`);
  } else {
    lines.push(zh ? "活动冲突：无" : "Active conflicts: none");
  }
  return lines.join("\n");
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function formatSimulationMarkdown(sim: ScopeSimulationResult, locale: Locale = "en"): string {
  const zh = locale === "zh";
  const lines = [
    `## ${zh ? "文件作用域模拟" : "File Scope Simulation"}`,
    "",
    `- **${zh ? "文件路径" : "File path"}**: ${markdownCell(sim.filePath)}`,
    `- **${zh ? "上下文 Token" : "Context tokens"}**: ${sim.totalTokens} / ${sim.budgetLimit} (${sim.budgetPercent}%)${sim.overBudget ? ` **${zh ? "超出预算" : "over budget"}**` : ""}`,
    `- **${zh ? "未命中规则" : "Unmatched rules"}**: ${sim.unmatchedCount}`,
    "",
    `| ${zh ? "规则" : "Rule"} | ${zh ? "原因" : "Reason"} | ${zh ? "Token" : "Tokens"} | ${zh ? "占比" : "Share"} |`,
    "| --- | --- | ---: | ---: |",
  ];
  for (const item of sim.matchedDocs) {
    const globs = item.matchedGlobs.length ? ` (${item.matchedGlobs.join(", ")})` : "";
    lines.push(`| ${markdownCell(item.doc.path)} | ${markdownCell(reasonLabel(item.reason, locale) + globs)} | ${item.tokens} | ${item.sharePercent}% |`);
  }
  lines.push("", `### ${zh ? "活动冲突" : "Active conflicts"}`);
  if (sim.activeConflicts.length) {
    for (const conflict of sim.activeConflicts) lines.push(`- ${markdownCell(conflictMessage(conflict, locale))}`);
  } else lines.push(zh ? "无" : "None");
  lines.push("", `### ${zh ? "活动指令" : "Active directives"}`);
  if (sim.activeDirectives.length) {
    for (const directive of sim.activeDirectives) {
      lines.push(`- ${markdownCell(`${directive.category}/${directive.key} = ${directive.value} (${directive.polarity})`)}`);
    }
  } else lines.push(zh ? "无" : "None");
  return lines.join("\n");
}
