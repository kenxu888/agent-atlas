import {
  normalizeRuleWorkspace,
  type NormalizedRuleDoc,
  type NormalizedRuleWorkspace,
  type RuleFileInput,
} from "@agent-atlas/core";
import type { Locale, RuleDiffReport, RuleFileChange } from "./types.js";

function setDifference(after: readonly string[], before: readonly string[]): string[] {
  const previous = new Set(before);
  return after.filter(item => !previous.has(item));
}

function documentSignature(doc: NormalizedRuleDoc): string {
  return JSON.stringify({
    format: doc.format,
    trigger: doc.trigger,
    globs: doc.globs,
    title: doc.title,
    description: doc.description,
    body: doc.body,
    frontmatter: doc.frontmatter?.raw,
    directives: doc.directives.map(item => item.id),
  });
}

function changeFor(path: string, before: NormalizedRuleDoc, after: NormalizedRuleDoc): RuleFileChange {
  const beforeSections = before.sections.map(section => section.heading);
  const afterSections = after.sections.map(section => section.heading);
  return {
    path,
    tokenDelta: after.tokens.total - before.tokens.total,
    triggerChanged: before.trigger !== after.trigger,
    globsAdded: setDifference(after.globs, before.globs),
    globsRemoved: setDifference(before.globs, after.globs),
    sectionsAdded: setDifference(afterSections, beforeSections),
    sectionsRemoved: setDifference(beforeSections, afterSections),
  };
}

function directiveFingerprint(directive: NormalizedRuleDoc["directives"][number]): string {
  return [directive.file, directive.category, directive.key, directive.value, directive.polarity].join("\u0001");
}

function directiveDiff(
  before: NormalizedRuleWorkspace,
  after: NormalizedRuleWorkspace,
): { added: NormalizedRuleDoc["directives"]; removed: NormalizedRuleDoc["directives"] } {
  const beforeGroups = new Map<string, NormalizedRuleDoc["directives"]>();
  const afterGroups = new Map<string, NormalizedRuleDoc["directives"]>();
  for (const doc of before.docs) {
    for (const directive of doc.directives) {
      const group = beforeGroups.get(directiveFingerprint(directive)) ?? [];
      group.push(directive);
      beforeGroups.set(directiveFingerprint(directive), group);
    }
  }
  for (const doc of after.docs) {
    for (const directive of doc.directives) {
      const group = afterGroups.get(directiveFingerprint(directive)) ?? [];
      group.push(directive);
      afterGroups.set(directiveFingerprint(directive), group);
    }
  }
  const added: NormalizedRuleDoc["directives"] = [];
  const removed: NormalizedRuleDoc["directives"] = [];
  const keys = new Set([...beforeGroups.keys(), ...afterGroups.keys()]);
  for (const key of keys) {
    const previous = beforeGroups.get(key) ?? [];
    const current = afterGroups.get(key) ?? [];
    if (current.length > previous.length) added.push(...current.slice(previous.length));
    if (previous.length > current.length) removed.push(...previous.slice(current.length));
  }
  return { added, removed };
}

export function diffRuleWorkspaces(
  before: NormalizedRuleWorkspace,
  after: NormalizedRuleWorkspace,
): RuleDiffReport {
  const beforeByPath = new Map(before.docs.map(doc => [doc.path, doc]));
  const afterByPath = new Map(after.docs.map(doc => [doc.path, doc]));
  const addedFiles = [...afterByPath.keys()].filter(path => !beforeByPath.has(path)).sort();
  const removedFiles = [...beforeByPath.keys()].filter(path => !afterByPath.has(path)).sort();
  const modifiedFiles: RuleFileChange[] = [];
  for (const [path, beforeDoc] of beforeByPath) {
    const afterDoc = afterByPath.get(path);
    if (!afterDoc || documentSignature(beforeDoc) === documentSignature(afterDoc)) continue;
    modifiedFiles.push(changeFor(path, beforeDoc, afterDoc));
  }
  modifiedFiles.sort((a, b) => a.path.localeCompare(b.path));

  const directives = directiveDiff(before, after);
  const addedDirectives = directives.added.sort((a, b) => a.id.localeCompare(b.id));
  const removedDirectives = directives.removed.sort((a, b) => a.id.localeCompare(b.id));
  const beforeTotalTokens = before.totalTokens;
  const afterTotalTokens = after.totalTokens;
  const beforeAlwaysOnTokens = before.alwaysOnTokens;
  const afterAlwaysOnTokens = after.alwaysOnTokens;
  const totalTokenDelta = afterTotalTokens - beforeTotalTokens;
  const alwaysOnTokenDelta = afterAlwaysOnTokens - beforeAlwaysOnTokens;
  return {
    addedFiles,
    removedFiles,
    modifiedFiles,
    beforeTotalTokens,
    afterTotalTokens,
    totalTokenDelta,
    beforeAlwaysOnTokens,
    afterAlwaysOnTokens,
    alwaysOnTokenDelta,
    addedDirectives,
    removedDirectives,
    hasBudgetRegression: alwaysOnTokenDelta > 500 || totalTokenDelta > 1500,
  };
}

export function diffRuleFiles(
  beforeFiles: readonly RuleFileInput[],
  afterFiles: readonly RuleFileInput[],
): RuleDiffReport {
  return diffRuleWorkspaces(normalizeRuleWorkspace(beforeFiles), normalizeRuleWorkspace(afterFiles));
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

export function formatDiffText(diff: RuleDiffReport, locale: Locale = "en"): string {
  const zh = locale === "zh";
  const lines = [
    zh ? "规则工作区 Diff" : "Rule workspace diff",
    zh ? `新增文件：${diff.addedFiles.length}` : `Added files: ${diff.addedFiles.length}`,
    zh ? `删除文件：${diff.removedFiles.length}` : `Removed files: ${diff.removedFiles.length}`,
    zh ? `修改文件：${diff.modifiedFiles.length}` : `Modified files: ${diff.modifiedFiles.length}`,
    zh ? `总 Token：${diff.beforeTotalTokens} → ${diff.afterTotalTokens}（${signed(diff.totalTokenDelta)}）` :
      `Total tokens: ${diff.beforeTotalTokens} -> ${diff.afterTotalTokens} (${signed(diff.totalTokenDelta)})`,
    zh ? `常驻 Token：${diff.beforeAlwaysOnTokens} → ${diff.afterAlwaysOnTokens}（${signed(diff.alwaysOnTokenDelta)}）` :
      `Always-on tokens: ${diff.beforeAlwaysOnTokens} -> ${diff.afterAlwaysOnTokens} (${signed(diff.alwaysOnTokenDelta)})`,
    zh ? `指令新增/删除：${diff.addedDirectives.length}/${diff.removedDirectives.length}` :
      `Directives added/removed: ${diff.addedDirectives.length}/${diff.removedDirectives.length}`,
    zh ? `预算回归：${diff.hasBudgetRegression ? "是" : "否"}` :
      `Budget regression: ${diff.hasBudgetRegression ? "yes" : "no"}`,
  ];
  if (diff.addedFiles.length) lines.push(`${zh ? "新增" : "Added"}: ${diff.addedFiles.join(", ")}`);
  if (diff.removedFiles.length) lines.push(`${zh ? "删除" : "Removed"}: ${diff.removedFiles.join(", ")}`);
  for (const change of diff.modifiedFiles) {
    const details = [
      `tokens ${signed(change.tokenDelta)}`,
      ...(change.triggerChanged ? [zh ? "触发器已变更" : "trigger changed"] : []),
      ...(change.globsAdded.length ? [`+glob ${change.globsAdded.join(", ")}`] : []),
      ...(change.globsRemoved.length ? [`-glob ${change.globsRemoved.join(", ")}`] : []),
      ...(change.sectionsAdded.length ? [`+section ${change.sectionsAdded.join(", ")}`] : []),
      ...(change.sectionsRemoved.length ? [`-section ${change.sectionsRemoved.join(", ")}`] : []),
    ];
    lines.push(`- ${change.path}: ${details.join(", ")}`);
  }
  return lines.join("\n");
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function markdownList(items: readonly string[], emptyLabel: string): string {
  return items.length ? items.map(item => `- ${markdownCell(item)}`).join("\n") : `- ${emptyLabel}`;
}

export function formatDiffMarkdown(diff: RuleDiffReport, locale: Locale = "en"): string {
  const zh = locale === "zh";
  const lines = [
    `## ${zh ? "规则工作区 Diff" : "Rule Workspace Diff"}`,
    "",
    `| ${zh ? "指标" : "Metric"} | ${zh ? "之前" : "Before"} | ${zh ? "之后" : "After"} | ${zh ? "变化" : "Delta"} |`,
    "| --- | ---: | ---: | ---: |",
    `| ${zh ? "总 Token" : "Total tokens"} | ${diff.beforeTotalTokens} | ${diff.afterTotalTokens} | ${signed(diff.totalTokenDelta)} |`,
    `| ${zh ? "常驻 Token" : "Always-on tokens"} | ${diff.beforeAlwaysOnTokens} | ${diff.afterAlwaysOnTokens} | ${signed(diff.alwaysOnTokenDelta)} |`,
    "",
    `- **${zh ? "新增文件" : "Added files"}**: ${diff.addedFiles.length}`,
    markdownList(diff.addedFiles, zh ? "无" : "None"),
    `- **${zh ? "删除文件" : "Removed files"}**: ${diff.removedFiles.length}`,
    markdownList(diff.removedFiles, zh ? "无" : "None"),
    `- **${zh ? "修改文件" : "Modified files"}**: ${diff.modifiedFiles.length}`,
  ];
  for (const change of diff.modifiedFiles) {
    lines.push(`  - ${markdownCell(change.path)} (${signed(change.tokenDelta)} tokens)`);
  }
  lines.push(
    `- **${zh ? "新增指令" : "Added directives"}**: ${diff.addedDirectives.length}`,
    `- **${zh ? "删除指令" : "Removed directives"}**: ${diff.removedDirectives.length}`,
    `- **${zh ? "预算回归" : "Budget regression"}**: ${diff.hasBudgetRegression ? (zh ? "是" : "yes") : (zh ? "否" : "no")}`,
  );
  return lines.join("\n");
}
