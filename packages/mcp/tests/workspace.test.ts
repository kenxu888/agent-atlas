import {
  mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AGENT_FORMATS, type ConvertRuleResult } from "@agent-atlas/core";
import { callMcpTool, createMcpServer } from "../src/index.js";

const tests = realpathSync(fileURLToPath(new URL(".", import.meta.url)));
let fixture: string;
let allowedRoot: string;

function rule(path: string, content = "Run checks.") {
  const file = join(allowedRoot, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

beforeEach(() => {
  fixture = mkdtempSync(join(tests, "workspace-"));
  allowedRoot = join(fixture, "project");
  rule("AGENTS.md");
  mkdirSync(allowedRoot + "-other");
  writeFileSync(join(allowedRoot + "-other", "CLAUDE.md"), "Different project.");
});

afterEach(() => {
  const root = realpathSync(fixture);
  if (dirname(root) !== tests || !root.startsWith(join(tests, "workspace-"))) throw new Error("Unexpected fixture");
  rmSync(root, { recursive: true, force: true });
});

describe("workspaceDir", () => {
  it("discovers all 24 formats for audit, budget, simulation and conversion", () => {
    const expected = AGENT_FORMATS.map(({ defaultPath, id }) => ({ path: defaultPath, format: id }));
    const formats = expected.map(({ format }) => format);
    for (const { path, format } of expected) rule(path, "Review " + format);
    for (const dir of [".git", "node_modules", "dist", "build", ".next", "coverage"]) rule(dir + "/AGENTS.md");
    rule("README.md");
    rule("docs/guide.md");
    const input = { workspaceDir: "." };
    const options = { allowedRoot };
    const budget = callMcpTool("token_budget", input, options);
    expect(budget.structuredContent).toMatchObject({
      files: expect.arrayContaining(expected.map(file => expect.objectContaining(file))),
    });
    expect(callMcpTool("audit_rules", input, options).structuredContent)
      .toMatchObject({ summary: { fileCount: 24 } });
    const sim = callMcpTool("simulate_file_scope", {
      ...input, filePath: "src/main.ts", formats, includeModelDecision: true,
    }, options);
    expect(sim.structuredContent).toMatchObject({ activeClients: expect.arrayContaining(formats), unmatchedCount: 0 });
    const converted = callMcpTool("convert_rules", { ...input, target: "workbuddy", merge: true }, options);
    const { files } = converted.structuredContent as ConvertRuleResult;
    expect(files).toMatchObject([{ path: "CODEBUDDY.md" }]);
    for (const id of formats) expect(files[0]!.content).toContain("Review " + id);
  });

  it("recognizes aliases and gives client folders priority over generic filenames", () => {
    const aliases = [
      { path: ".augment-guidelines", format: "augment" },
      { path: ".augment/rules/review.mdc", format: "augment" },
      { path: ".codebuddy/skills/docs/SKILL.md", format: "skill-md" },
      { path: ".comate/rules/check.mdr", format: "comate" },
      { path: ".dsh/AGENTS.md", format: "deepseek-dsh" },
      { path: ".junie/AGENTS.md", format: "junie" },
      { path: ".lingma/rules/api.md", format: "qoder" },
      { path: "lib/.agent-atlas/rules/team.md", format: "agents-md" },
    ];
    for (const { path } of aliases) rule("app/" + path);
    const budget = callMcpTool("token_budget", { workspaceDir: "app" }, { allowedRoot });
    expect(budget.structuredContent).toMatchObject({ files: aliases });
    const plan = callMcpTool("sync_from_source", {
      workspaceDir: "app", targets: ["goose"], merge: true,
    }, { allowedRoot });
    expect(plan.structuredContent).toMatchObject({
      sourceFiles: aliases.map(({ path }) => path), files: [{ path: ".goosehints" }],
    });
  });

  it("resolves relative and absolute paths beneath the root", () => {
    rule("app/AGENTS.md");
    const options = { allowedRoot };
    for (const workspaceDir of ["app", join(allowedRoot, "app")]) {
      const report = callMcpTool("audit_rules", { workspaceDir }, options);
      expect(report.structuredContent).toMatchObject({ summary: { fileCount: 1 } });
      const sim = callMcpTool("simulate_file_scope", { workspaceDir, filePath: "a.ts" }, options);
      expect(sim.structuredContent).toMatchObject({ activeClients: ["agents-md"] });
      const conversion = callMcpTool("convert_rules", { workspaceDir, target: "gemini-md" }, options);
      expect(conversion.structuredContent).toMatchObject({ files: [{ path: "GEMINI.md" }] });
    }
  });

  it("uses only canonical sources for a dry run and never creates or changes files", () => {
    rule("CLAUDE.md", "Keep this file.");
    const sync = () => callMcpTool("sync_from_source", {
      workspaceDir: ".", targets: ["claude-md", "gemini-md"],
    }, { allowedRoot }).structuredContent;
    expect(sync()).toMatchObject({ sourceFiles: ["AGENTS.md"] });
    rule(".agent-atlas/rules/first.md");
    expect(sync()).toMatchObject({ sourceFiles: [".agent-atlas/rules/first.md"] });
    expect(readFileSync(join(allowedRoot, "CLAUDE.md"), "utf8")).toBe("Keep this file.");
    expect(readdirSync(allowedRoot).sort()).toEqual([".agent-atlas", "AGENTS.md", "CLAUDE.md"]);
  });

  it("prefers sorted nested canonical rules over a case-insensitive root AGENTS.md", () => {
    const sync = () => callMcpTool("sync_from_source", {
      workspaceDir: "app", targets: ["claude-md"], merge: true,
    }, { allowedRoot }).structuredContent;
    rule("app/aGeNtS.Md");
    rule("app/lib/AGENTS.md");
    expect(sync()).toMatchObject({ sourceFiles: ["aGeNtS.Md"] });
    rule("app/.agent-atlas/rules/frontend/ui.md");
    rule("app/.agent-atlas/rules/frontend/common/base.MD");
    rule("app/.agent-atlas/rules/frontend/Dist/other.md");
    expect(sync()).toMatchObject({ sourceFiles: [
      ".agent-atlas/rules/frontend/common/base.MD", ".agent-atlas/rules/frontend/ui.md",
    ] });
  });

  it("rejects traversal, prefix siblings, missing paths and files without exposing absolute paths", () => {
    const server = createMcpServer({ allowedRoot });
    for (const workspaceDir of ["..", "../project-other", allowedRoot + "-other", "missing", "AGENTS.md"]) {
      const response = server.handleRequest({
        jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "audit_rules", arguments: { workspaceDir } },
      });
      expect(response).toMatchObject({ error: { code: -32602 } });
      expect(JSON.stringify(response)).not.toContain("workspace-");
    }
  });

  it("checks real paths for the requested directory and skips linked children", () => {
    const link = join(allowedRoot, "link");
    symlinkSync(allowedRoot + "-other", link, process.platform === "win32" ? "junction" : "dir");
    expect(() => callMcpTool("audit_rules", { workspaceDir: "link" }, { allowedRoot })).toThrow(/allowed root/);
    expect(callMcpTool("audit_rules", { workspaceDir: "." }, { allowedRoot }).structuredContent)
      .toMatchObject({ summary: { fileCount: 1 } });
  });
});
