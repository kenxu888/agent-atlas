/// <reference types="vitest/importMeta" />
import {
  buildScopeTopology,
  formatTopologyMermaid,
} from "../src/index.js";
import { normalizeRuleWorkspace } from "@agent-atlas/core";

const { describe, expect, it } = import.meta.vitest!;

describe("scope topology", () => {
  it("builds scope, rule, and client layers with risk metadata", () => {
    const workspace = normalizeRuleWorkspace([
      { path: "AGENTS.md", content: "# Root\nUse npm." },
      { path: "apps/web/AGENTS.md", content: "# Web\nUse pnpm." },
      {
        path: ".cursor/rules/types.mdc",
        content: "---\nglobs: src/**/*.ts\n---\n# Types\nUse TypeScript.",
      },
      { path: ".kiro/steering/manual.md", content: "---\ninclusion: manual\n---\n# Manual\nUse npm." },
    ]);
    const graph = buildScopeTopology(workspace, [{
      ruleId: "AA-TOK-001",
      severity: "error",
      location: { file: ".cursor\\rules\\types.mdc", line: 2 },
      title: "token finding",
    }, {
      ruleId: "AA-CONF-001",
      severity: "warning",
      location: { file: "AGENTS.md", line: 2 },
    }]);

    expect(graph.nodes.filter(node => node.layer === 0).map(node => node.id)).toEqual(expect.arrayContaining([
      "scope:global", "scope:dir:apps/web", "scope:glob:src/**/*.ts", "scope:manual",
    ]));
    const rule = graph.nodes.find(node => node.id === "rule:cursor-mdc:.cursor/rules/types.mdc");
    expect(rule).toMatchObject({ layer: 1, path: ".cursor/rules/types.mdc", findingCount: 1, severity: "error" });
    expect(rule?.hasConflict).toBe(false);
    expect(graph.nodes.find(node => node.id === "rule:agents-md:AGENTS.md")?.hasConflict).toBe(true);
    expect(graph.nodes.find(node => node.id === "rule:agents-md:apps/web/AGENTS.md")?.hasConflict).toBe(true);
    expect(graph.nodes.filter(node => node.layer === 2).map(node => node.format)).toEqual(
      expect.arrayContaining(["agents-md", "cursor-mdc", "kiro"]),
    );
    expect(graph.edges.some(edge => edge.relation === "applies-to" && edge.highRisk)).toBe(true);
    expect(graph.edges.some(edge => edge.relation === "loaded-by")).toBe(true);
    const cursorClient = graph.nodes.find(node => node.id === "client:cursor-mdc");
    expect(cursorClient).toMatchObject({ findingCount: 1, severity: "error" });
  });

  it("escapes labels before producing Mermaid source", () => {
    const workspace = normalizeRuleWorkspace([{
      path: ".cursor/rules/quote\"[rule].mdc",
      content: "# A [quoted] rule\nUse npm.",
    }]);
    const mermaid = formatTopologyMermaid(buildScopeTopology(workspace));
    expect(mermaid).toContain("flowchart TD");
    expect(mermaid).toContain("&quot;");
    expect(mermaid).toContain("&#91;");
    expect(mermaid).not.toContain("quote\"[rule]");
  });

  it("keeps deterministic layer order and translated edge labels", () => {
    const workspace = normalizeRuleWorkspace([
      { path: "AGENTS.md", content: "# Root" },
      { path: ".kiro/steering/manual.md", content: "---\ninclusion: manual\n---\n# Manual" },
      { path: ".windsurf/rules/model.md", content: "---\ntrigger: model_decision\n---\n# Model" },
    ]);
    const graph = buildScopeTopology(workspace);
    const layers = graph.nodes.map(node => node.layer);
    expect(layers).toEqual([...layers].sort((a, b) => a - b));
    const applies = graph.edges.filter(edge => edge.relation === "applies-to");
    expect(applies.map(edge => edge.labelZh)).toEqual(expect.arrayContaining(["始终启用", "仅手动启用", "模型决定"]));
    expect(formatTopologyMermaid(graph, "zh")).toContain("仅手动启用");
  });

  it("uses a diagnostic glob bucket when a glob trigger has no patterns", () => {
    const workspace = normalizeRuleWorkspace([{
      path: ".windsurf/rules/empty.md",
      content: "---\ntrigger: glob\n---\n# Empty",
    }]);
    const graph = buildScopeTopology(workspace);
    expect(graph.nodes.some(node => node.id === "scope:glob:<none>")).toBe(true);
  });

  it("maps a conflict finding to the document and client by location only", () => {
    const workspace = normalizeRuleWorkspace([{ path: "rules/one.md", content: "# One\nUse npm." }]);
    const graph = buildScopeTopology(workspace, [{
      ruleId: "AA-CONF-001",
      severity: "warning",
      location: { file: ".\\rules\\one.md", line: 2 },
    }]);
    expect(graph.nodes.find(node => node.type === "rule")?.findingCount).toBe(1);
    expect(graph.nodes.find(node => node.type === "rule")?.hasConflict).toBe(true);
    expect(graph.nodes.find(node => node.type === "client")?.findingCount).toBe(1);
    expect(graph.edges.find(edge => edge.relation === "applies-to")?.highRisk).toBe(true);
  });

  it("does not map a finding whose location belongs to another path", () => {
    const workspace = normalizeRuleWorkspace([{ path: "rules/one.md", content: "# One" }]);
    const graph = buildScopeTopology(workspace, [{
      ruleId: "AA-TOK-001",
      severity: "error",
      location: { file: "rules/two.md", line: 1 },
    }]);
    expect(graph.nodes.find(node => node.type === "rule")?.findingCount).toBe(0);
    expect(graph.nodes.find(node => node.type === "client")?.findingCount).toBe(0);
  });
});
