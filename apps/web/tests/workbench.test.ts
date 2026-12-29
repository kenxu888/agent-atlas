import { describe, expect, it, vi } from "vitest";
import { AGENT_FORMATS, estimateTokens } from "@agent-atlas/core";
import { parseSyncHeader, TEMPLATE_CATALOG } from "@agent-atlas/templates";
import {
  addFile, applyTemplate, atlasState, auditState, conversionState, createWorkbench, deleteFile, diffState,
  initialFiles, loadPreset, presets, rulePath, samplePaths, simulationState, snapshot, switchWorkspace,
  templateState, topologySvg,
} from "../src/index.js";

describe("workspace sources", () => {
  it("starts with four distinct presets, a Chinese interface and pearlescent glass", () => {
    const state = createWorkbench();
    expect(Object.keys(presets)).toHaveLength(4);
    expect(state).toMatchObject({ locale: "zh", theme: "light", view: "audit", source: "conflicts" });
    expect(state.files).toEqual(loadPreset("conflicts"));
    state.files[0]!.content = "";
    expect(loadPreset("conflicts")[0]!.content).not.toBe("");
  });

  it("loads a clean monorepo and detects each of the 10 native formats", () => {
    const state = createWorkbench();
    switchWorkspace(state, "clean");
    expect(auditState(state).report).toMatchObject({ grade: "A", score: 100, findings: [] });
    switchWorkspace(state, "clients");
    const { formatCounts } = auditState(state).workspace;
    expect(Object.keys(formatCounts)).toHaveLength(10);
    for (const { id } of AGENT_FORMATS) expect(formatCounts[id]).toBe(1);
  });

  it("prioritizes the CLI global, isolates input objects and keeps drafts when switching", () => {
    const local = { files: [{ path: "docs\\rules.md", format: "copilot", content: "original" }] };
    vi.stubGlobal("__AGENT_ATLAS_INITIAL__", local);
    try {
      const state = createWorkbench();
      expect(state.source).toBe("local");
      expect(state.files[0]).toEqual({ ...local.files[0], path: "docs/rules.md" });
      state.files[0]!.content = "draft";
      switchWorkspace(state, "clean");
      switchWorkspace(state, "local");
      expect(state.files[0]!.content).toBe("draft");
      expect(local.files[0]!.content).toBe("original");
      expect(state.baseline[0]!.content).toBe("original");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ignores malformed records and invalid formats, coalesces paths, and preserves empty files", () => {
    expect(initialFiles({ files: [
      1, null, { path: "a.md" }, { path: "b.md", content: 1 },
      { path: "../c.md", content: "x" }, { path: "dir/x.md", content: "first" },
      { path: "./dir/x.md", content: "", format: "unknown" },
    ] })).toEqual([{ path: "dir/x.md", content: "" }]);
    expect(createWorkbench({ files: [false] }).source).toBe("conflicts");
    expect(createWorkbench({ files: [] })).toMatchObject({ source: "local", files: [] });
  });

  it("adds relative paths, rejects collisions and keeps selection valid after deleting the last file", () => {
    const state = createWorkbench({ files: [] });
    for (const path of ["", ".", "../x", "/absolute.md", "\\server", "folder/../../x.md"]) {
      expect(rulePath(path)).toBe("");
    }
    expect(addFile(state, "a/../AGENTS.md")).toBe(true);
    expect(addFile(state, "./AGENTS.md")).toBe(false);
    expect(addFile(state, ".cursor/rules/ui.mdc", "## Test")).toBe(true);
    expect(state.selected).toBe(1);
    deleteFile(state);
    expect(state.selected).toBe(0);
    deleteFile(state);
    expect(state.selected).toBe(0);
    expect(auditState(state).total.segments).toEqual([]);
    expect(conversionState(state).current).toBeUndefined();
  });
});

describe("live audit", () => {
  it("uses auditor thresholds and points to real conflicting lines in both files", () => {
    const state = createWorkbench();
    const { report, conflict, always, total } = auditState(state);
    expect(report.categories.map(item => item.category)).toEqual(["conflict", "budget", "scope", "clarity", "hygiene"]);
    expect(report.score).toBeLessThan(100);
    expect(always.limit).toBe(4000);
    expect(total.limit).toBe(10000);
    expect(always.over).toBe(true);
    expect(always.percent).toBeGreaterThan(100);
    expect(conflict?.key).toBe("package-manager");
    for (const side of [conflict!.left, conflict!.right]) {
      const text = state.files.find(file => file.path === side.file)!.content;
      expect(text.split("\n")[side.line - 1]).toContain(side.value);
    }
  });

  it("uses contiguous file segments without counting scoped tokens as always-on", () => {
    const { total, always } = auditState(createWorkbench());
    expect(always.segments.some(item => item.path.endsWith(".mdc"))).toBe(false);
    expect(total.segments.map(segment => segment.level)).toEqual(["low", "cool", "warm", "hot"]);
    for (const row of [always, total]) {
      let offset = 0;
      for (const part of row.segments) {
        expect(part.start).toBe(offset);
        offset += part.tokens;
      }
      expect(offset).toBe(row.tokens);
    }
  });

  it.each(["info", "error", "warning"] as const)("filters %s findings without changing scores or totals", severity => {
    const state = createWorkbench();
    const before = auditState(state);
    state.filter = severity;
    const after = auditState(state);
    expect(after.report).toEqual(before.report);
    expect(after.findings.length).toBeGreaterThan(0);
    for (const finding of after.findings) {
      expect(finding.severity).toBe(severity);
      expect(finding.fixZh.length).toBeGreaterThan(0);
      expect(finding.fix.length).toBeGreaterThan(0);
    }
  });

  it("recomputes scores, conflict evidence, and both budgets after edits", () => {
    const state = createWorkbench();
    const before = auditState(state);
    state.files[1]!.content = state.files[1]!.content.replace("Use npm", "Use pnpm");
    state.spotlight = 10;
    const after = auditState(state);
    expect(after.conflict).toBeUndefined();
    expect(after.report.score).toBeGreaterThan(before.report.score);
    state.files[0]!.content = "sample ".repeat(11000);
    expect(auditState(state).total.over).toBe(true);
  });
});

describe("conversion and composition", () => {
  it("syncs just the selected canonical file to every client with recoverable headers", () => {
    const state = createWorkbench();
    state.selected = 1;
    state.targets = AGENT_FORMATS.map(format => format.id);
    const { output, tokens } = conversionState(state);
    expect(output.map(file => file.format)).toEqual(state.targets);
    expect(tokens).toBe(output.reduce((sum, file) => sum + estimateTokens(file.content), 0));
    for (const file of output) {
      expect(parseSyncHeader(file.content)?.sources).toEqual([state.files[1]!.path]);
      expect(file.content).not.toContain("Workspace rules");
    }
    state.header = false;
    expect(conversionState(state).output.every(file => !parseSyncHeader(file.content))).toBe(true);
  });

  it("merges a whole workspace, selects preview tabs and handles no targets", () => {
    const state = createWorkbench({ files: loadPreset("clean") });
    state.mode = "convert";
    state.targets = ["cursor-mdc"];
    state.preview = 1;
    const split = conversionState(state);
    expect(split.output).toHaveLength(3);
    expect(split.current).toEqual(split.output[1]);
    state.merge = true;
    const merged = conversionState(state);
    expect(merged.output).toHaveLength(1);
    expect(merged.current?.content).toContain("semantic HTML");
    expect(merged.current?.content).toContain("pure functions");
    expect(merged.notes.length).toBeGreaterThan(0);
    state.targets = [];
    expect(conversionState(state)).toMatchObject({ output: [], tokens: 0, index: 0 });
  });

  it.each(["zh", "en"] as const)("renders all ten %s template headings with user parameters", locale => {
    const state = createWorkbench();
    state.locale = locale;
    state.templates = TEMPLATE_CATALOG.map(item => item.id);
    state.params = { projectName: "Pilot", packageManager: "pnpm", testCommand: "pnpm run verify" };
    const output = templateState(state)!;
    expect(TEMPLATE_CATALOG).toHaveLength(10);
    for (const item of TEMPLATE_CATALOG) expect(output.content).toContain(locale === "zh" ? item.nameZh : item.name);
    for (const param of Object.values(state.params)) expect(output.content).toContain(param);
    expect(output.tokens).toBe(estimateTokens(output.content));
  });

  it("appends composed rules without overwriting the current root file or baseline", () => {
    const state = createWorkbench({ files: [] });
    state.view = "convert";
    state.templates = [];
    applyTemplate(state);
    expect(state.files).toEqual([]);
    state.templates = ["rust"];
    applyTemplate(state);
    const rust = state.files[0]!.content;
    state.templates = ["python"];
    applyTemplate(state);
    expect(state.files).toEqual([{ path: "AGENTS.md", content: rust + "\n\n" + templateState(state)!.content }]);
    expect(state.view).toBe("audit");
    expect(state.baseline).toEqual([]);
  });
});

describe("scope simulation and graph", () => {
  it("sorts by specificity, honors exclusions and distributes context across matches", () => {
    const state = createWorkbench({ files: loadPreset("skills") });
    state.path = samplePaths[1]!;
    const result = simulationState(state);
    expect(result.matchedDocs.map(item => item.reason)).toEqual(["glob", "directory", "always"]);
    expect(result.matchedDocs[0]!.matchedGlobs).toEqual(["src/**/*.ts"]);
    expect(result.matchedDocs.reduce((sum, item) => sum + item.sharePercent, 0)).toBeCloseTo(100, 0);
    expect(result.totalTokens).toBe(result.matchedDocs.reduce((sum, item) => sum + item.tokens, 0));
    state.path = samplePaths[2]!;
    expect(simulationState(state).matchedDocs.map(item => item.reason)).toEqual(["always"]);
  });

  it("only reports conflicts active on the current path", () => {
    const state = createWorkbench();
    expect(simulationState(state).activeConflicts.map(item => item.key)).toEqual(["package-manager"]);
    expect(simulationState(state).overBudget).toBe(true);
    state.path = "docs/README.md";
    expect(simulationState(state).activeConflicts).toHaveLength(0);
    expect(auditState(state).report.conflicts).toHaveLength(1);
  });

  it("activates model and manual rules independently", () => {
    const state = createWorkbench({ files: loadPreset("skills") });
    expect(simulationState(state).activeClients).toEqual(["agents-md"]);
    state.model = true;
    expect(simulationState(state).activeClients).toEqual(["agents-md", "skill-md"]);
    state.manual = true;
    const result = simulationState(state);
    expect(result.activeClients).toContain("windsurf");
    expect(result.activeConflicts).toHaveLength(1);
    expect(result.unmatchedCount).toBe(2);
  });

  it("renders all three layers with keyboard targets, curved risk edges and localized Mermaid", () => {
    const state = createWorkbench();
    state.inspect = 0;
    const { graph, selected, neighbors, mermaid } = atlasState(state);
    expect(new Set(graph.nodes.map(item => item.layer))).toEqual(new Set([0, 1, 2]));
    expect(selected?.type).toBe("scope");
    expect(neighbors.map(item => item.path)).toContain("AGENTS.md");
    const svg = topologySvg(graph, "zh", 0).value;
    expect(svg.match(/data-action="inspect"/g)).toHaveLength(graph.nodes.length);
    expect(svg.match(/tabindex="0"/g)).toHaveLength(graph.nodes.length);
    expect(svg.match(/ C /g)).toHaveLength(graph.edges.length);
    expect(svg).toContain("high-risk");
    expect(svg).toContain('aria-pressed="true"');
    expect(mermaid).toContain("flowchart TD");
    expect(mermaid).toContain("全局");
    state.locale = "en";
    expect(atlasState(state).mermaid).toContain("Global / All Files");
  });
});

describe("baseline comparison", () => {
  it("remembers a snapshot and detects additions, removals, changed directives and budget regression", () => {
    const state = createWorkbench({ files: loadPreset("clean") });
    expect(diffState(state).totalTokenDelta).toBe(0);
    state.baseline = snapshot(state.files);
    state.files[0]!.content = "Use npm.\n" + "detail ".repeat(630);
    state.files.pop();
    addFile(state, "CLAUDE.md", "Use npm test.");
    const report = diffState(state);
    expect(report.addedFiles).toEqual(["CLAUDE.md"]);
    expect(report.removedFiles).toEqual(["packages/core/AGENTS.md"]);
    expect(report.modifiedFiles[0]?.path).toBe("AGENTS.md");
    expect(report.removedDirectives.some(item => item.value === "pnpm")).toBe(true);
    expect(report.addedDirectives.some(item => item.value === "npm")).toBe(true);
    expect(report.alwaysOnTokenDelta).toBeGreaterThan(500);
    expect(report.hasBudgetRegression).toBe(true);
    state.baseline = snapshot(state.files);
    expect(diffState(state)).toMatchObject({ modifiedFiles: [], totalTokenDelta: 0, hasBudgetRegression: false });
  });

  it("can trigger a total-only regression", () => {
    const state = createWorkbench({ files: [] });
    addFile(state, "rules.mdc", "---\nglobs: '**/*.ts'\n---\n" + "detail ".repeat(1600));
    expect(diffState(state)).toMatchObject({ alwaysOnTokenDelta: 0, hasBudgetRegression: true });
  });

  it("previews the split demo without touching the draft", () => {
    const state = createWorkbench({ files: [] });
    state.demo = true;
    const report = diffState(state);
    expect(report.totalTokenDelta).toBeLessThan(0);
    expect(report.alwaysOnTokenDelta).toBeLessThan(0);
    expect(report.hasBudgetRegression).toBe(false);
    expect(report.modifiedFiles.length).toBeGreaterThan(0);
    state.demo = false;
    expect(diffState(state).totalTokenDelta).toBe(0);
  });
});
