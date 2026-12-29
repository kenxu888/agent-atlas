import {
  formatInfo,
  normalizePath,
  type AgentFormat,
  type NormalizedRuleDoc,
  type NormalizedRuleWorkspace,
  type Severity,
} from "@agent-atlas/core";
import { detectDirectiveConflicts, severityRank } from "./conflicts.js";
import type { AtlasFindingRef, Locale, ScopeEdge, ScopeNode, ScopeTopologyGraph } from "./types.js";

function scopeForDoc(doc: NormalizedRuleDoc): Array<{
  id: string;
  kind: ScopeNode["scopeKind"];
  label: string;
  labelZh: string;
  pattern?: string;
}> {
  if (doc.trigger === "manual") {
    return [{ id: "scope:manual", kind: "manual", label: "Manual Only", labelZh: "仅手动启用" }];
  }
  if (doc.trigger === "model-decision") {
    return [{ id: "scope:model", kind: "model", label: "Model Decision", labelZh: "模型决定" }];
  }
  if (doc.trigger === "glob" && doc.globs.length) {
    return doc.globs.map(pattern => ({
      id: `scope:glob:${pattern}`,
      kind: "glob" as const,
      label: `Glob: ${pattern}`,
      labelZh: `Glob：${pattern}`,
      pattern,
    }));
  }
  if (doc.trigger === "glob") {
    return [{
      id: "scope:glob:<none>",
      kind: "glob",
      label: "Glob: (no pattern)",
      labelZh: "Glob：（无模式）",
      pattern: "",
    }];
  }
  if (doc.directory && doc.trigger === "always") {
    return [{
      id: `scope:dir:${doc.directory}`,
      kind: "directory",
      label: `Directory: ${doc.directory}`,
      labelZh: `目录：${doc.directory}`,
    }];
  }
  return [{ id: "scope:global", kind: "global", label: "Global / All Files", labelZh: "全局 / 所有文件" }];
}

function mostSevere(findings: readonly AtlasFindingRef[]): Severity | undefined {
  let result: Severity | undefined;
  for (const finding of findings) {
    if (!result || severityRank(finding.severity) > severityRank(result)) result = finding.severity;
  }
  return result;
}

function findingsForDoc(doc: NormalizedRuleDoc, findings: readonly AtlasFindingRef[]): AtlasFindingRef[] {
  return findings.filter(finding => normalizePath(finding.location.file) === doc.path);
}

function isConflictFinding(finding: AtlasFindingRef): boolean {
  return /^AA-CONF?-/i.test(finding.ruleId);
}

function triggerLabel(trigger: NormalizedRuleDoc["trigger"], globs: readonly string[], locale: Locale): string {
  const translated = locale === "zh" ? {
    always: "始终启用",
    glob: "Glob",
    manual: "仅手动启用",
    "model-decision": "模型决定",
  }[trigger] : trigger;
  return globs.length ? `${translated} ${globs.join(", ")}` : translated;
}

/** Build the scope bucket, rule document, and client format layers. */
export function buildScopeTopology(
  workspace: NormalizedRuleWorkspace,
  findings: readonly AtlasFindingRef[] = [],
): ScopeTopologyGraph {
  const edges: ScopeEdge[] = [];
  const scopeNodes = new Map<string, ScopeNode>();
  const ruleNodes: ScopeNode[] = [];
  const clientNodes: ScopeNode[] = [];
  const clientDocs = new Map<AgentFormat, NormalizedRuleDoc[]>();
  const allDirectives = workspace.docs.flatMap(doc => doc.directives);
  const conflicts = detectDirectiveConflicts(allDirectives);
  const conflictFiles = new Set(
    conflicts.flatMap(conflict => conflict.directives.map(directive => normalizePath(directive.file))),
  );

  for (const doc of workspace.docs) {
    const docFindings = findingsForDoc(doc, findings);
    const severity = mostSevere(docFindings);
    const hasConflict = conflictFiles.has(doc.path) || docFindings.some(isConflictFinding);
    const ruleNode: ScopeNode = {
      id: `rule:${doc.id}`,
      layer: 1,
      type: "rule",
      label: doc.path,
      labelZh: doc.path,
      path: doc.path,
      format: doc.format,
      trigger: doc.trigger,
      tokens: doc.tokens.total,
      findingCount: docFindings.length,
      severity,
      hasConflict,
      globs: [...doc.globs],
    };
    ruleNodes.push(ruleNode);

    for (const scope of scopeForDoc(doc)) {
      if (!scopeNodes.has(scope.id)) {
        const scopeNode: ScopeNode = {
          id: scope.id,
          layer: 0,
          type: "scope",
          label: scope.label,
          labelZh: scope.labelZh,
          scopeKind: scope.kind,
          pattern: scope.pattern,
        };
        scopeNodes.set(scope.id, scopeNode);
      }
      const highRisk = severity === "error" || hasConflict;
      edges.push({
        from: scope.id,
        to: ruleNode.id,
        relation: "applies-to",
        label: triggerLabel(doc.trigger, doc.globs, "en"),
        labelZh: triggerLabel(doc.trigger, doc.globs, "zh"),
        highRisk,
      });
    }
    const docs = clientDocs.get(doc.format) ?? [];
    docs.push(doc);
    clientDocs.set(doc.format, docs);
  }

  for (const [format, docs] of clientDocs) {
    const clientFindings = docs.flatMap(doc => findingsForDoc(doc, findings));
    const severity = mostSevere(clientFindings);
    const clientNode: ScopeNode = {
      id: `client:${format}`,
      layer: 2,
      type: "client",
      label: formatInfo(format).label,
      labelZh: formatInfo(format).labelZh,
      format,
      docCount: docs.length,
      totalTokens: docs.reduce((sum, doc) => sum + doc.tokens.total, 0),
      findingCount: clientFindings.length,
      severity,
    };
    clientNodes.push(clientNode);
    for (const doc of docs) {
      edges.push({
        from: `rule:${doc.id}`,
        to: clientNode.id,
        relation: "loaded-by",
        label: formatInfo(format).label,
        labelZh: formatInfo(format).labelZh,
      });
    }
  }
  return { nodes: [...scopeNodes.values(), ...ruleNodes, ...clientNodes], edges };
}

function mermaidIdentifier(id: string, used: Set<string>): string {
  let base = id.replace(/[^A-Za-z0-9_]/g, "_");
  if (!/^[A-Za-z_]/.test(base)) base = `n_${base}`;
  if (!base) base = "node";
  let result = base;
  let suffix = 2;
  while (used.has(result)) result = `${base}_${suffix++}`;
  used.add(result);
  return result;
}

/** Escape labels and identifiers before putting them in Mermaid source. */
function escapeMermaidLabel(value: string): string {
  return value
    .replace(/;/g, "\u0000")
    .replace(/[\u0001-\u001f\u007f]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/\\/g, "&#92;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r?\n/g, " ")
    .replace(/\[/g, "&#91;")
    .replace(/\]/g, "&#93;")
    .replace(/\|/g, "&#124;")
    .replace(/\u0000/g, "&#59;");
}

export function formatTopologyMermaid(graph: ScopeTopologyGraph, locale: Locale = "en"): string {
  const used = new Set<string>();
  const ids = new Map<string, string>();
  for (const node of graph.nodes) ids.set(node.id, mermaidIdentifier(node.id, used));
  const lines = ["flowchart TD"];
  for (const node of graph.nodes) {
    const id = ids.get(node.id)!;
    const label = locale === "zh" ? node.labelZh : node.label;
    lines.push(`  ${id}["${escapeMermaidLabel(label)}"]`);
  }
  for (const edge of graph.edges) {
    const from = ids.get(edge.from);
    const to = ids.get(edge.to);
    if (!from || !to) continue;
    const label = locale === "zh" ? edge.labelZh : edge.label;
    const risk = edge.highRisk ? " high-risk" : "";
    lines.push(`  ${from} -->|${escapeMermaidLabel(`${label}${risk}`)}| ${to}`);
  }
  return lines.join("\n");
}
