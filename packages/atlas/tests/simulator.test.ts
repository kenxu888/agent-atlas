/// <reference types="vitest/importMeta" />
import {
  formatSimulationMarkdown,
  formatSimulationText,
  simulateFileScope,
  simulateMultiplePaths,
} from "../src/index.js";
import { normalizeRuleWorkspace } from "@agent-atlas/core";

const { describe, expect, it } = import.meta.vitest!;

describe("file scope simulator", () => {
  const workspace = normalizeRuleWorkspace([
    { path: "src/AGENTS.md", content: "# Source\nUse npm and 2 spaces." },
    {
      path: ".cursor/rules/types.mdc",
      content: "---\nglobs: src/**/*.ts, !src/generated/**\n---\n# Types\nUse pnpm and 4 spaces.",
    },
    { path: ".kiro/steering/manual.md", content: "---\ninclusion: manual\n---\n# Manual\nUse yarn." },
    { path: ".windsurf/rules/context.md", content: "---\ntrigger: model_decision\n---\n# Context\nUse bun." },
  ]);

  it("orders nested directory and explicit glob matches and computes budget share", () => {
    const sim = simulateFileScope(workspace, "src\\main.ts", { tokenBudget: 1 });
    expect(sim.filePath).toBe("src/main.ts");
    expect(sim.matchedDocs.map(item => item.doc.path)).toEqual([
      ".cursor/rules/types.mdc", "src/AGENTS.md",
    ]);
    expect(sim.matchedDocs[0]?.matchedGlobs).toEqual(["src/**/*.ts"]);
    expect(sim.totalTokens).toBeGreaterThan(0);
    expect(sim.budgetPercent).toBeGreaterThan(100);
    expect(sim.overBudget).toBe(true);
    expect(sim.activeClients).toEqual(["cursor-mdc", "agents-md"]);
    expect(sim.activeConflicts.some(conflict => conflict.key === "package-manager")).toBe(true);
    expect(sim.activeConflicts.some(conflict => conflict.key === "indentation")).toBe(true);
  });

  it("keeps conflicts isolated to active rules and opts into manual/model rules", () => {
    const outside = simulateFileScope(workspace, "docs/readme.md");
    expect(outside.matchedDocs).toHaveLength(0);
    expect(outside.activeConflicts).toHaveLength(0);

    const optedIn = simulateFileScope(workspace, "src/readme.md", {
      includeManual: true,
      includeModelDecision: true,
    });
    expect(optedIn.matchedDocs.map(item => item.doc.path)).toEqual([
      "src/AGENTS.md", ".windsurf/rules/context.md", ".kiro/steering/manual.md",
    ]);
    expect(optedIn.activeConflicts.some(conflict => conflict.key === "package-manager")).toBe(true);
    expect(optedIn.activeDirectives.length).toBeGreaterThan(0);
  });

  it("supports multiple paths and both formatters", () => {
    const sims = simulateMultiplePaths(workspace, ["src/main.ts", "src/generated/main.ts"]);
    expect(sims).toHaveLength(2);
    expect(sims[1]?.matchedDocs).toHaveLength(1);
    const text = formatSimulationText(sims[0]!);
    const markdown = formatSimulationMarkdown(sims[0]!, "zh");
    expect(text).toContain("Context tokens");
    expect(text).toContain("Active conflicts");
    expect(markdown).toContain("文件作用域模拟");
    expect(markdown).toContain("活动指令");
  });

  it("prioritizes the deepest inherited directory before its parents", () => {
    const nested = normalizeRuleWorkspace([
      { path: "AGENTS.md", content: "# Root\nUse npm." },
      { path: "apps/AGENTS.md", content: "# Apps\nUse pnpm." },
      { path: "apps/web/src/AGENTS.md", content: "# Source\nUse yarn." },
    ]);
    const sim = simulateFileScope(nested, "apps/web/src/main.ts");
    expect(sim.matchedDocs.map(item => item.doc.path)).toEqual([
      "apps/web/src/AGENTS.md", "apps/AGENTS.md", "AGENTS.md",
    ]);
  });

  it("orders simultaneous glob matches by literal segments and wildcard count", () => {
    const globs = normalizeRuleWorkspace([
      { path: ".cursor/rules/any.mdc", content: "---\nglobs: **/*.ts\n---\n# Any\nUse npm." },
      { path: ".cursor/rules/src.mdc", content: "---\nglobs: src/**/*.ts\n---\n# Src\nUse pnpm." },
      { path: ".cursor/rules/component.mdc", content: "---\nglobs: src/components/*.ts\n---\n# Component\nUse yarn." },
    ]);
    const sim = simulateFileScope(globs, "src/components/button.ts");
    expect(sim.matchedDocs.map(item => item.doc.path)).toEqual([
      ".cursor/rules/component.mdc", ".cursor/rules/src.mdc", ".cursor/rules/any.mdc",
    ]);
  });

  it("uses doc.path as the deterministic tie breaker for equal globs", () => {
    const globs = normalizeRuleWorkspace([
      { path: ".cursor/rules/z.mdc", content: "---\nglobs: src/*.ts\n---\n# Z" },
      { path: ".cursor/rules/a.mdc", content: "---\nglobs: src/*.ts\n---\n# A" },
    ]);
    const sim = simulateFileScope(globs, "src/main.ts");
    expect(sim.matchedDocs.map(item => item.doc.path)).toEqual([
      ".cursor/rules/a.mdc", ".cursor/rules/z.mdc",
    ]);
  });

  it("filters active documents and clients by requested formats", () => {
    const sim = simulateFileScope(workspace, "src/main.ts", { formats: ["agents-md"] });
    expect(sim.matchedDocs.map(item => item.doc.format)).toEqual(["agents-md"]);
    expect(sim.activeClients).toEqual(["agents-md"]);
    expect(sim.unmatchedCount).toBe(workspace.docs.length - 1);
  });

  it("marks a zero budget as fully consumed when tokens are present", () => {
    const sim = simulateFileScope(workspace, "src/main.ts", { tokenBudget: 0 });
    expect(sim.budgetLimit).toBe(0);
    expect(sim.budgetPercent).toBe(100);
    expect(sim.overBudget).toBe(true);
  });

  it.each([NaN, Infinity, -1])( "falls back to the default budget for invalid value %s", value => {
    const sim = simulateFileScope(workspace, "src/main.ts", { tokenBudget: value });
    expect(sim.budgetLimit).toBe(4000);
  });

  it("keeps a negative glob exclusion from activating a rule", () => {
    const sim = simulateFileScope(workspace, "src/generated/main.ts");
    expect(sim.matchedDocs.some(item => item.doc.path === ".cursor/rules/types.mdc")).toBe(false);
    expect(sim.matchedDocs.map(item => item.doc.path)).toEqual(["src/AGENTS.md"]);
  });

  it("does not activate manual or model rules without explicit options", () => {
    const sim = simulateFileScope(workspace, "src/readme.md");
    expect(sim.matchedDocs.map(item => item.doc.path)).toEqual(["src/AGENTS.md"]);
  });

  it("activates manual and model rules only when opted in", () => {
    const sim = simulateFileScope(workspace, "src/readme.md", {
      includeManual: true,
      includeModelDecision: true,
    });
    expect(sim.matchedDocs.map(item => item.doc.path)).toEqual([
      "src/AGENTS.md", ".windsurf/rules/context.md", ".kiro/steering/manual.md",
    ]);
  });

  it("normalizes every path in simulateMultiplePaths", () => {
    const sims = simulateMultiplePaths(workspace, ["src\\main.ts", "src\\readme.md"]);
    expect(sims.map(item => item.filePath)).toEqual(["src/main.ts", "src/readme.md"]);
  });

  it("renders English simulation text with budget and conflict details", () => {
    const sim = simulateFileScope(workspace, "src/main.ts");
    const text = formatSimulationText(sim, "en");
    expect(text).toContain("File path: src/main.ts");
    expect(text).toContain("Context tokens:");
    expect(text).toContain("Active conflicts:");
  });

  it("renders Chinese simulation text and Markdown", () => {
    const sim = simulateFileScope(workspace, "src/main.ts");
    expect(formatSimulationText(sim, "zh")).toContain("文件路径");
    expect(formatSimulationMarkdown(sim, "zh")).toContain("文件作用域模拟");
  });
});
