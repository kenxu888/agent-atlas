import { describe, expect, it } from "vitest";
import { RULE_CATALOG } from "@agent-atlas/auditor";
import { AGENT_FORMATS } from "@agent-atlas/core";
import { fixture } from "./fixtures.js";

const rules = {
  "repo/AGENTS.md": "Use npm. Run npm test.",
  "repo/lib/CLAUDE.md": "Use pnpm. Run pnpm test.",
  "repo/.cursor/rules/src.mdc": '---\nglobs: "lib/**/*.ts"\nalwaysApply: false\n---\nRun tsc.',
  "repo/.windsurf/rules/task.md": "---\ntrigger: manual\n---\nRun npm test.",
  "repo/.agents/skills/review/SKILL.md": "---\nname: review\ndescription: Review changes\n---\nReview the diff.",
};

it("reports the same 24 formats across audit, budget, simulate, graph and diff", async () => {
  const repo = fixture({ "before/README.md": "Documentation", "after/docs/guide.md": "Documentation" });
  for (const { defaultPath, id } of AGENT_FORMATS) repo.put("after/" + defaultPath, "Review " + id);
  const formats = AGENT_FORMATS.map(({ id }) => id).sort();
  async function report(...args: string[]) {
    const result = await repo.run([...args, "--format=json"]);
    expect(result.code, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  }

  expect((await report("audit", "after", "--fail-on=none")).summary.fileCount).toBe(24);
  const { files } = await report("budget", "after");
  expect(files.map((file: { format: string }) => file.format).sort()).toEqual(formats);
  const sim = await report("simulate", "src/main.ts", "--dir=after", "--include-model");
  expect(sim.activeClients.sort()).toEqual(formats);
  const { nodes } = await report("graph", "after");
  const clients = nodes.filter((node: { type: string }) => node.type === "client");
  expect(clients.map((node: { format: string }) => node.format).sort()).toEqual(formats);
  expect((await report("diff", "before", "after")).addedFiles)
    .toEqual(AGENT_FORMATS.map(({ defaultPath }) => defaultPath).sort());
});

describe("simulate", () => {
  it("preserves all frontmatter field line numbers in JSON", async () => {
    const { run } = fixture(rules);
    const result = await run(["simulate", "lib/file.ts", "--dir=repo", "--formats=cursor-mdc", "--format", "json"]);
    expect(result.code).toBe(0);
    const { matchedDocs } = JSON.parse(result.stdout);
    expect(matchedDocs).toHaveLength(1);
    expect(matchedDocs[0].doc.frontmatter.lineMap).toEqual({ globs: 2, alwaysApply: 3 });
  });

  it("matches directory and glob scopes, reports conflicts and budget status", async () => {
    const repo = fixture(rules);
    const result = await repo.run(["simulate", "lib/file.ts", "--dir", "repo", "--budget", "1", "--format=json"]);
    expect(result.code).toBe(0);
    const sim = JSON.parse(result.stdout);
    expect(sim).toMatchObject({ filePath: "lib/file.ts", unmatchedCount: 2, budgetLimit: 1, overBudget: true });
    expect(sim.activeClients).toEqual(["cursor-mdc", "claude-md", "agents-md"]);
    expect(sim.activeConflicts[0].key).toBe("package-manager");
  });

  it("filters clients and only includes manual and model decisions on request", async () => {
    const repo = fixture(rules);
    const args = ["simulate", repo.path("repo/lib/file.ts"), "--dir=repo", "--formats", "windsurf,skill-md", "--format=json"];
    expect(JSON.parse((await repo.run(args)).stdout).matchedDocs).toEqual([]);
    const result = await repo.run([...args, "--include-manual", "--include-model"]);
    const sim = JSON.parse(result.stdout);
    expect(sim.filePath).toBe("lib/file.ts");
    expect(sim.activeClients.sort()).toEqual(["skill-md", "windsurf"]);
    expect(sim.matchedDocs).toHaveLength(2);
  });

  it("formats text and localized Markdown for a path that does not exist yet", async () => {
    const { run } = fixture(rules);
    const args = ["simulate", "future.ts", "--dir=repo"];
    expect((await run(args)).stdout).toContain("Matched rules: 1");
    const md = await run([...args, "--locale=zh", "--format=markdown"]);
    expect(md.stdout).toContain("上下文 Token");
    expect(md.stdout).toContain("AGENTS.md");
    expect(md.stdout).not.toContain("CLAUDE.md");
  });
});

describe("budget", () => {
  it("reports overall and per-file usage, code share and status, including empty files", async () => {
    const { run } = fixture({
      "project/AGENTS.md": "# Run\n\n~~~sh\nnpm test\n~~~\n", "project/CLAUDE.md": "",
      "project/.windsurf/rules/manual.md": "---\ntrigger: manual\n---\nRun tsc.",
    });
    const args = ["budget", "project", "--max-file-tokens=1", "--always-on-budget=0", "--total-budget=0"];
    const result = await run([...args, "--format=json"]);
    expect(result.code).toBe(0);
    const { budget, files } = JSON.parse(result.stdout);
    expect(budget).toMatchObject({ overAlwaysOn: true, overTotal: true, maxFileTokens: 1 });
    expect(budget.totalTokens).toBeGreaterThan(budget.alwaysOnTokens);
    expect(files).toHaveLength(3);
    expect(files[1]).toMatchObject({ path: "AGENTS.md", tokens: budget.alwaysOnTokens, overBudget: true });
    expect(files[1].codeBlockPercent).toBeGreaterThan(0);
    expect(files[2]).toMatchObject({ path: "CLAUDE.md", tokens: 0, codeBlockPercent: 0, overBudget: false });
    const text = (await run(args)).stdout;
    expect(text).toContain("Always-on tokens");
    expect(text).toContain("OVER");
    expect(text).toContain("OK");
    expect(text).toContain(files[1].codeBlockPercent + "%");
    const zh = (await run([...args, "--locale=zh"])).stdout;
    expect(zh).toContain("代码块占比");
    expect(zh).toContain("超出预算");
  });

  it("accepts an empty directory", async () => {
    const result = await fixture().run(["budget", "--format", "json"]);
    expect(JSON.parse(result.stdout)).toMatchObject({ budget: { totalTokens: 0, overTotal: false }, files: [] });
  });
});

describe("graph", () => {
  it("produces linked scope, rule and client layers annotated with audit findings", async () => {
    const result = await fixture(rules).run(["graph", "repo", "--format=json"]);
    expect(result.code).toBe(0);
    const { nodes, edges } = JSON.parse(result.stdout);
    for (const layer of [0, 1, 2]) expect(nodes).toContainEqual(expect.objectContaining({ layer }));
    expect(nodes).toContainEqual(expect.objectContaining({ type: "rule", hasConflict: true, severity: "error" }));
    expect(edges).toContainEqual(expect.objectContaining({ relation: "loaded-by" }));
    expect(edges).toContainEqual(expect.objectContaining({ relation: "applies-to" }));
  });

  it("renders localized Mermaid by default", async () => {
    const { run } = fixture(rules);
    const result = await run(["graph", "repo", "--locale=zh"]);
    expect(result.stdout).toMatch(/^flowchart TD/);
    expect(result.stdout).toContain("-->");
    expect(result.stdout).toContain("通用代理规则");
  });
});

describe("diff", () => {
  const files = {
    "before/AGENTS.md": "Use npm.", "before/GEMINI.md": "Check the build.",
    "after/AGENTS.md": "Use pnpm.\n" + "Report every change. ".repeat(300),
    "after/CLAUDE.md": "Run pnpm test.",
  };

  it("compares relative paths and detects directive changes and budget regressions", async () => {
    const result = await fixture(files).run(["diff", "before", "after", "--format=json"]);
    expect(result.code).toBe(0);
    const diff = JSON.parse(result.stdout);
    expect(diff.addedFiles).toEqual(["CLAUDE.md"]);
    expect(diff.removedFiles).toEqual(["GEMINI.md"]);
    expect(diff.modifiedFiles[0].path).toBe("AGENTS.md");
    expect(diff.alwaysOnTokenDelta).toBeGreaterThan(500);
    expect(diff.hasBudgetRegression).toBe(true);
    expect(diff.addedDirectives).toContainEqual(expect.objectContaining({ value: "pnpm" }));
    expect(diff.removedDirectives).toContainEqual(expect.objectContaining({ value: "npm" }));
  });

  it("renders text and localized Markdown", async () => {
    const { run } = fixture(files);
    expect((await run(["diff", "before", "after"])).stdout).toContain("Budget regression: yes");
    const md = await run(["diff", "before", "after", "--locale", "zh", "--format=markdown"]);
    expect(md.stdout).toContain("## 规则工作区 Diff");
    expect(md.stdout).toContain("预算回归");
  });
});

it("lists all 24 audit definitions in English, Chinese and JSON", async () => {
  const { run } = fixture();
  const result = await run(["rules", "--format=json"]);
  expect(result.code).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual(RULE_CATALOG);
  const en = (await run(["rules"])).stdout;
  const zh = (await run(["rules", "--locale=zh"])).stdout;
  expect(en.trim().split("\n")).toHaveLength(24);
  for (const item of RULE_CATALOG) {
    expect(en).toContain(item.title);
    expect(zh).toContain(item.titleZh);
    expect(zh).toContain(item.id);
  }
});
