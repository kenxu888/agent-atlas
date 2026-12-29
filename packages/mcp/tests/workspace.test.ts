import {
  mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
  it("discovers all ten formats while ignoring ordinary files and generated directories", () => {
    const paths = [
      "AGENTS.md", "app/CLAUDE.md", ".cursor/rules/check.mdc", ".github/copilot-instructions.md",
      ".windsurf/rules/tests.md", ".clinerules/code.md", "GEMINI.md", ".trae/rules/web.md",
      ".kiro/steering/api.md", ".agents/skills/docs/SKILL.md",
    ];
    for (const path of paths) rule(path);
    for (const dir of [".git", "node_modules", "dist", "build", ".next", "coverage"]) rule(dir + "/AGENTS.md");
    rule("README.md");
    const { structuredContent } = callMcpTool("token_budget", { workspaceDir: "." }, { allowedRoot });
    const { files } = JSON.parse(JSON.stringify(structuredContent));
    expect(files.map((file: { path: string }) => file.path)).toEqual(paths.sort());
    expect(new Set(files.map((file: { format: string }) => file.format)).size).toBe(10);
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
