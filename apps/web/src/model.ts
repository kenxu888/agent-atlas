import {
  convertRuleWorkspace, normalizeRuleWorkspace, type AgentFormat, type ConversionNote, type ConvertedFile,
  type Locale, type NormalizedRuleWorkspace, type RuleFileInput, type Severity,
} from "@agent-atlas/core";
import { auditRuleWorkspace, type AuditReport } from "@agent-atlas/auditor";
import { buildScopeTopology, diffRuleFiles, formatTopologyMermaid, simulateFileScope } from "@agent-atlas/atlas";
import { composeTemplates, syncFromCanonical, type TemplateId } from "@agent-atlas/templates";
import { initialFiles, loadPreset, rulePath, samplePaths, splitDemo, type Preset } from "./presets.js";

export type View = "audit" | "convert" | "atlas" | "diff";
export type Source = Preset | "local";
export type Filter = "all" | Severity;
export type Theme = "light" | "dark";
export type Parameters = { projectName: string; packageManager: string; testCommand: string };

interface Draft {
  files: RuleFileInput[];
  selected: number;
  baseline: RuleFileInput[];
}

export interface Workbench extends Draft {
  source: Source;
  drafts: Map<Source, Draft>;
  locale: Locale;
  theme: Theme;
  view: View;
  filter: Filter;
  spotlight: number;
  mode: "sync" | "convert";
  targets: AgentFormat[];
  merge: boolean;
  header: boolean;
  preview: number;
  templates: TemplateId[];
  params: Parameters;
  path: string;
  manual: boolean;
  model: boolean;
  inspect: number;
  demo: boolean;
}

function draft(files: RuleFileInput[]): Draft {
  return { files, selected: 0, baseline: snapshot(files) };
}

export function snapshot(files: readonly RuleFileInput[]): RuleFileInput[] {
  return files.map(file => ({ ...file }));
}

export function createWorkbench(
  initial: unknown = (globalThis as { __AGENT_ATLAS_INITIAL__?: unknown }).__AGENT_ATLAS_INITIAL__,
  preferences: { theme?: string | null; locale?: string | null } = {},
): Workbench {
  const local = initialFiles(initial);
  return {
    ...draft(local ?? loadPreset("conflicts")), source: local ? "local" : "conflicts", drafts: new Map(),
    view: "audit", filter: "all", spotlight: 0,
    locale: preferences.locale === "en" ? "en" : "zh",
    theme: preferences.theme === "dark" ? "dark" : "light",
    mode: "sync", targets: ["claude-md", "cursor-mdc", "copilot"], merge: false, header: true, preview: 0,
    templates: ["typescript"], params: { projectName: "", packageManager: "", testCommand: "" },
    path: samplePaths[0]!, manual: false, model: false, inspect: -1, demo: false,
  };
}

export function switchWorkspace(state: Workbench, source: Source) {
  if (source === state.source) return;
  const { files, selected, baseline } = state;
  state.drafts.set(state.source, { files, selected, baseline });
  const next = state.drafts.get(source) ?? (source !== "local" && draft(loadPreset(source)));
  if (!next) return;
  Object.assign(state, next, { source, filter: "all", spotlight: 0, preview: 0, inspect: -1, demo: false });
}

export function addFile(state: Workbench, name: string, content = "") {
  const path = rulePath(name);
  if (!path || state.files.some(file => file.path === path)) return false;
  state.selected = state.files.push({ path, content }) - 1;
  state.preview = 0;
  state.inspect = -1;
  return true;
}

export function deleteFile(state: Workbench) {
  state.files.splice(state.selected, 1);
  state.selected = Math.max(0, Math.min(state.selected, state.files.length - 1));
  state.preview = 0;
  state.inspect = -1;
}

function heatmap(workspace: NormalizedRuleWorkspace, budget: AuditReport["budget"], always: boolean) {
  const tokens = always ? budget.alwaysOnTokens : budget.totalTokens;
  const limit = always ? budget.alwaysOnBudget : budget.totalBudget;
  let start = 0;
  const segments = workspace.docs.flatMap((doc, index) => {
    if (always && doc.trigger !== "always") return [];
    const amount = doc.tokens.total;
    const ratio = amount / budget.maxFileTokens;
    const level = ratio > 1 ? "hot" : ratio >= .75 ? "warm" : ratio >= .4 ? "cool" : "low";
    const item = { index, path: doc.path, tokens: amount, start, level };
    start += amount;
    return [item];
  });
  return { tokens, limit, segments, percent: tokens / limit * 100, over: tokens > limit };
}

export function auditState(state: Pick<Workbench, "files" | "filter" | "spotlight">) {
  const workspace = normalizeRuleWorkspace(state.files);
  const report = auditRuleWorkspace(workspace);
  const findings = report.findings.filter(item => state.filter === "all" || state.filter === item.severity);
  const conflictIndex = state.spotlight % (report.conflicts.length || 1);
  return {
    workspace, report, findings, conflictIndex, conflict: report.conflicts[conflictIndex],
    always: heatmap(workspace, report.budget, true), total: heatmap(workspace, report.budget, false),
  };
}

export type AuditState = ReturnType<typeof auditState>;

export function conversionState(state: Workbench) {
  const { files, selected, mode, targets, merge, locale, header } = state;
  const output: ConvertedFile[] = [];
  const notes: ConversionNote[] = [];
  const source = files[selected];
  if (mode === "sync" && source) {
    const plan = syncFromCanonical([source], { targets, merge, locale, includeSyncHeader: header });
    output.push(...plan.files);
    notes.push(...plan.notes);
  } else if (mode === "convert") {
    const workspace = normalizeRuleWorkspace(files);
    for (const target of targets) {
      const result = convertRuleWorkspace(workspace, { target, merge, locale });
      output.push(...result.files);
      notes.push(...result.notes);
    }
  }
  const index = Math.min(state.preview, Math.max(0, output.length - 1));
  return { output, index, current: output[index], notes, tokens: output.reduce((sum, file) => sum + file.tokens, 0) };
}

export function templateState(state: Workbench) {
  return composeTemplates(state.templates, {
    ...state.params, locale: state.locale, target: "agents-md", merge: true,
  }).files[0];
}

export function applyTemplate(state: Workbench) {
  const template = templateState(state);
  if (!template) return;
  const index = state.files.findIndex(file => file.path === template.path);
  if (index < 0) addFile(state, template.path, template.content);
  else {
    const target = state.files[index]!;
    if (target.content) target.content += "\n\n";
    target.content += template.content;
    state.selected = index;
  }
  state.filter = "all";
  state.view = "audit";
  state.preview = 0;
}

export function simulationState(state: Workbench, workspace = normalizeRuleWorkspace(state.files)) {
  return simulateFileScope(workspace, state.path.trim(), {
    includeManual: state.manual, includeModelDecision: state.model,
  });
}

export function atlasState(state: Workbench) {
  const workspace = normalizeRuleWorkspace(state.files);
  const graph = buildScopeTopology(workspace, auditRuleWorkspace(workspace).findings);
  const selected = graph.nodes[state.inspect];
  const connections = graph.edges.filter(edge => edge.from === selected?.id || edge.to === selected?.id);
  const neighbors = graph.nodes.filter(item => item !== selected &&
    connections.some(edge => edge.to === item.id || edge.from === item.id));
  return {
    simulation: simulationState(state, workspace), graph, selected, neighbors,
    mermaid: formatTopologyMermaid(graph, state.locale),
  };
}

export function diffState(state: Workbench) {
  const { before, after } = state.demo ? splitDemo() : { before: state.baseline, after: state.files };
  return diffRuleFiles(before, after);
}
