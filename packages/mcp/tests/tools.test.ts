import { describe, expect, it } from "vitest";
import { auditRuleFiles } from "@agent-atlas/auditor";
import { AGENT_FORMATS, convertRuleFiles, detectAgentFormat } from "@agent-atlas/core";
import { renderTemplate, syncFromCanonical } from "@agent-atlas/templates";
import { createMcpServer } from "../src/index.js";

const server = createMcpServer();
const files = [
  { path: "AGENTS.md", content: "# Project\n- Use npm.\n- Run tests before submitting." },
  { path: ".cursor/rules/types.mdc", content: "---\nglobs: src/**/*.ts\n---\n- Enable strict checking." },
];

function invoke(name: string, args?: unknown) {
  return server.handleRequest({
    jsonrpc: "2.0", id: "tool", method: "tools/call", params: { name, arguments: args },
  });
}

function call(name: string, args?: unknown) {
  const response = invoke(name, args);
  expect(response).toMatchObject({ jsonrpc: "2.0", id: "tool", result: { structuredContent: expect.any(Object) } });
  const { result } = JSON.parse(JSON.stringify(response));
  expect(result.content).toHaveLength(2);
  expect(result.content.every((block: { type: string; text: string }) =>
    block.type === "text" && block.text.length > 0)).toBe(true);
  expect(JSON.parse(result.content[1].text)).toEqual(result.structuredContent);
  return { data: result.structuredContent, text: result.content[0].text };
}

describe("MCP tools", () => {
  it.each(AGENT_FORMATS)("converts rules and renders templates for $id", ({ id }) => {
    const { data } = call("convert_rules", { files, target: id, merge: true });
    expect(data).toMatchObject({ target: id, files: [{ format: id }] });
    expect(detectAgentFormat(data.files[0].path)).toBe(id);
    expect(data.files[0].content).toContain("Enable strict checking.");
    const { rendered } = call("list_templates", { target: id, renderId: "typescript" }).data;
    expect(rendered.format).toBe(id);
    expect(detectAgentFormat(rendered.path)).toBe(id);
  });

  it("previews a single sync to all 24 targets", () => {
    const targets = AGENT_FORMATS.map(({ id }) => id);
    const inputs = AGENT_FORMATS.map(({ id, defaultPath }) => ({ path: defaultPath, format: id, content: id }));
    const { data } = call("sync_from_source", { files: inputs, targets, merge: true });
    expect(data.sourceFiles).toEqual(inputs.map(file => file.path));
    expect(data.files).toHaveLength(24);
    expect(data.files.map((file: { path: string }) => detectAgentFormat(file.path))).toEqual(targets);
  });

  it("audits budgets and honors ignoreRules, severity and locale", () => {
    const options = { alwaysOnBudget: 0, maxFileTokens: 1, totalBudget: 2,
      ignoreRules: ["AA-BUD-001"], minSeverity: "warning" as const };
    const { data, text } = call("audit_rules", { files, ...options, locale: "zh" });
    expect(text).toContain("审计报告");
    expect(data).toEqual(auditRuleFiles(files, options));
    expect(data.summary.fileCount).toBe(2);
    expect(data.budget).toMatchObject({ overTotal: true, overAlwaysOn: true });
    expect(data.findings).not.toContainEqual(expect.objectContaining({ ruleId: "AA-BUD-001" }));
  });

  it("simulates scope, preserves frontmatter locations and applies the format filter", () => {
    const { data, text } = call("simulate_file_scope", {
      filePath: "src/app/main.ts", files, formats: ["cursor-mdc"], locale: "zh", tokenBudget: 0,
    });
    expect(text).toContain("命中规则");
    expect(data).toMatchObject({
      filePath: "src/app/main.ts", activeClients: ["cursor-mdc"], overBudget: true,
      unmatchedCount: 1, matchedDocs: [{
        reason: "glob", matchedGlobs: ["src/**/*.ts"], doc: { frontmatter: { lineMap: { globs: 2 } } },
      }],
    });
    expect(call("simulate_file_scope", { files, filePath: "docs/readme.md" }).data.activeClients).toEqual(["agents-md"]);
  });

  it("can explicitly include manual and model-selected rules", () => {
    const input = { filePath: "src/main.ts", files: [
      { path: ".cursor/rules/manual.mdc", content: "---\nalwaysApply: false\n---\nReview changes." },
      { path: ".agents/skills/check/SKILL.md", content: "# Check\nRun tests." },
    ] };
    expect(call("simulate_file_scope", input).data.matchedDocs).toHaveLength(0);
    const result = call("simulate_file_scope", { ...input, includeManual: true, includeModelDecision: true });
    expect(result.data.matchedDocs).toHaveLength(2);
  });

  it("converts in memory with merge and metadata options", () => {
    const options = { target: "claude-md" as const, merge: true, preserveMetadata: false, locale: "en" as const };
    const { data, text } = call("convert_rules", { files, ...options });
    expect(data).toEqual(convertRuleFiles(files, options));
    expect(text).toContain(options.target);
    expect(data.files[0].content).toContain("Use npm");
  });

  it("returns the budget status and per-file token breakdowns", () => {
    const { data } = call("token_budget", { files, alwaysOnBudget: 0, maxFileTokens: 1, totalBudget: 0 });
    expect(data.budget).toMatchObject({ overAlwaysOn: true, overTotal: true, maxFileTokens: 1 });
    expect(data.budget.oversizedFiles).toHaveLength(2);
    const [first, second] = data.files;
    expect(first).toMatchObject({ path: "AGENTS.md", tokens: data.budget.alwaysOnTokens, trigger: "always" });
    expect(second.tokens).toBe(second.breakdown.total);
    expect(first.tokens + second.tokens).toBe(data.budget.totalTokens);
    expect(second.breakdown.frontmatter).toBeGreaterThan(0);
  });

  it("localizes all three budget lines while keeping English as default and JSON unchanged", () => {
    const input = { files, alwaysOnBudget: 11, maxFileTokens: 1, totalBudget: 22 };
    const english = call("token_budget", { ...input, locale: "en" });
    const chinese = call("token_budget", { ...input, locale: "zh" });
    expect(call("token_budget", input)).toEqual(english);
    expect(chinese.data).toEqual(english.data);
    const { alwaysOnTokens, totalTokens } = english.data.budget;
    expect(english.text.split("\n")).toEqual([
      "Always-on tokens " + alwaysOnTokens + " / 11", "Total tokens " + totalTokens + " / 22", "Oversized files 2",
    ]);
    expect(chinese.text.split("\n")).toEqual([
      "常驻 Token " + alwaysOnTokens + " / 11", "总 Token " + totalTokens + " / 22", "超限文件数 2",
    ]);
  });

  it.each([true, false])("produces a multi-format sync plan with includeSyncHeader=%s", includeSyncHeader => {
    const options = { targets: ["claude-md", "gemini-md"] as const,
      includeSyncHeader, merge: true, preserveMetadata: false, locale: "zh" as const };
    const { data, text } = call("sync_from_source", { files, ...options });
    expect(data).toEqual(syncFromCanonical(files, options));
    expect(data.files).toHaveLength(2);
    expect(data.files[0].content.includes("agent-atlas-sync")).toBe(includeSyncHeader);
    expect(text).toContain("未写入");
  });

  it("lists templates without arguments and filters by category and query", () => {
    expect(call("list_templates").data.templates.length).toBeGreaterThan(1);
    const { data, text } = call("list_templates", { category: "language", query: "tYpEsCriPt", locale: "zh" });
    expect(data.templates).toMatchObject([{ id: "typescript", category: "language" }]);
    expect(text).toContain("类型安全");
    expect(call("list_templates", { category: "infra", query: "typescript" }).data.templates).toEqual([]);
  });

  it("renders a localized template with supplied project settings", () => {
    const options = {
      target: "cursor-mdc" as const, locale: "zh" as const, projectName: "示例项目",
      packageManager: "pnpm", testCommand: "pnpm verify",
    };
    const { data } = call("list_templates", { renderId: "typescript", ...options });
    expect(data.rendered).toEqual(renderTemplate("typescript", options));
    expect(data.rendered.content).toContain("示例项目");
    expect(data.rendered.content).toContain("pnpm verify");
  });

  it.each([
    ["unknown", {}], ["audit_rules", {}], ["audit_rules", { files, workspaceDir: "." }],
    ["audit_rules", { files: [{ path: "a" }] }], ["audit_rules", { files, minSeverity: "all" }],
    ["audit_rules", { files, ignoreRules: [1] }], ["token_budget", { files, totalBudget: -1 }],
    ["token_budget", { files, maxFileTokens: 1.5 }], ["token_budget", { files, unexpected: 2 }],
    ["token_budget", { files, locale: "other" }],
    ["simulate_file_scope", { files }], ["simulate_file_scope", { files, filePath: "a", formats: ["foo"] }],
    ["convert_rules", { files, target: "missing" }], ["convert_rules", { files, target: "cline", merge: 1 }],
    ["sync_from_source", { files, targets: [] }], ["sync_from_source", { files, targets: ["other"] }],
    ["list_templates", { renderId: "missing" }], ["list_templates", null], ["list_templates", { locale: "other" }],
  ] as const)("rejects invalid arguments to %s (%#)", (name, args) => {
    expect(invoke(name, args)).toMatchObject({ id: "tool", error: { code: -32602 } });
  });
});
