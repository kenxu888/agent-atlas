/// <reference types="vitest/importMeta" />
import {
  diffRuleFiles,
  diffRuleWorkspaces,
  formatDiffMarkdown,
  formatDiffText,
} from "../src/index.js";
import type { NormalizedRuleWorkspace } from "@agent-atlas/core";

const { describe, expect, it } = import.meta.vitest!;

function syntheticWorkspace(totalTokens: number, alwaysOnTokens = 0): NormalizedRuleWorkspace {
  return { docs: [], totalTokens, alwaysOnTokens, formatCounts: {}, diagnostics: [] };
}

describe("rule workspace diff", () => {
  it("reports files, tokens, sections, triggers, globs, and directives", () => {
    const before = [
      { path: "AGENTS.md", content: "# Root\nUse npm." },
      { path: ".cursor/rules/old.mdc", content: "---\nglobs: src/**\n---\n# Old\nUse jest." },
      { path: ".cursor/rules/change.mdc", content: "---\nalwaysApply: false\nglobs: src/**\n---\n# Before\nUse npm." },
    ];
    const after = [
      { path: "AGENTS.md", content: "# Root\nUse pnpm.\nMore guidance." },
      { path: ".cursor/rules/new.mdc", content: "---\nglobs: tests/**\n---\n# New\nUse vitest." },
      { path: ".cursor/rules/change.mdc", content: "---\nalwaysApply: true\nglobs: tests/**\n---\n# After\nUse npm." },
    ];
    const diff = diffRuleFiles(before, after);
    expect(diff.addedFiles).toEqual([".cursor/rules/new.mdc"]);
    expect(diff.removedFiles).toEqual([".cursor/rules/old.mdc"]);
    expect(diff.modifiedFiles).toHaveLength(2);
    expect(diff.modifiedFiles.some(item => item.path === "AGENTS.md" && typeof item.tokenDelta === "number")).toBe(true);
    const changed = diff.modifiedFiles.find(item => item.path === ".cursor/rules/change.mdc");
    expect(changed).toMatchObject({
      triggerChanged: true,
      globsAdded: ["tests/**"],
      globsRemoved: ["src/**"],
      sectionsAdded: ["After"],
      sectionsRemoved: ["Before"],
    });
    expect(diff.addedDirectives.some(item => item.value === "pnpm")).toBe(true);
    expect(diff.removedDirectives.some(item => item.value === "npm")).toBe(true);
    expect(diff.addedDirectives.some(item => item.value === "vitest")).toBe(true);
    expect(diff.removedDirectives.some(item => item.value === "jest")).toBe(true);
  });

  it("formats the report in English and Chinese Markdown", () => {
    const diff = diffRuleFiles(
      [{ path: "AGENTS.md", content: "# Root\nUse npm." }],
      [{ path: "AGENTS.md", content: "# Root\nUse pnpm." }],
    );
    const text = formatDiffText(diff);
    const markdown = formatDiffMarkdown(diff, "zh");
    expect(text).toContain("Rule workspace diff");
    expect(text).toContain("Directives added/removed");
    expect(markdown).toContain("规则工作区 Diff");
    expect(markdown).toContain("常驻 Token");
    expect(markdown).toContain("预算回归");
  });

  it("returns an empty report when workspaces do not change", () => {
    const diff = diffRuleFiles([], []);
    expect(diff).toMatchObject({
      addedFiles: [],
      removedFiles: [],
      modifiedFiles: [],
      totalTokenDelta: 0,
      alwaysOnTokenDelta: 0,
      addedDirectives: [],
      removedDirectives: [],
      hasBudgetRegression: false,
    });
  });

  it.each([
    ["always-on +500", syntheticWorkspace(1000, 1000), syntheticWorkspace(1500, 1500), false],
    ["always-on +501", syntheticWorkspace(1000, 1000), syntheticWorkspace(1501, 1501), true],
    ["total +1500", syntheticWorkspace(1000), syntheticWorkspace(2500), false],
    ["total +1501", syntheticWorkspace(1000), syntheticWorkspace(2501), true],
  ] as const)("applies the budget regression boundary for %s", (_name, before, after, expected) => {
    expect(diffRuleWorkspaces(before, after).hasBudgetRegression).toBe(expected);
  });

  it("counts duplicate directive additions as a multiset change", () => {
    const diff = diffRuleFiles(
      [{ path: "AGENTS.md", content: "# Rules\nUse npm." }],
      [{ path: "AGENTS.md", content: "# Rules\nUse npm.\nUse npm." }],
    );
    expect(diff.addedDirectives.filter(item => item.value === "npm")).toHaveLength(1);
    expect(diff.removedDirectives).toHaveLength(0);
  });

  it("escapes pipe characters in Markdown path cells", () => {
    const diff = diffRuleFiles(
      [{ path: "rules/a|b.md", content: "# Before" }],
      [{ path: "rules/a|b.md", content: "# After\nMore" }],
    );
    expect(formatDiffMarkdown(diff)).toContain("rules/a\\|b.md");
  });

  it("uses Chinese empty markers for empty Markdown lists", () => {
    const markdown = formatDiffMarkdown(diffRuleFiles([], []), "zh");
    expect(markdown.match(/- 无/g)?.length).toBeGreaterThanOrEqual(2);
    expect(markdown).not.toContain("- None");
  });

  it("keeps bilingual text formatting available for an unchanged report", () => {
    const diff = diffRuleFiles([], []);
    expect(formatDiffText(diff, "en")).toContain("Rule workspace diff");
    expect(formatDiffText(diff, "zh")).toContain("规则工作区 Diff");
  });
});
