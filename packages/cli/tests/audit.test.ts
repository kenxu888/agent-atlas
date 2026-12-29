import { symlinkSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_FORMATS, detectAgentFormat } from "@agent-atlas/core";
import { CLI_VERSION, collectExistingFiles, discoverRuleFiles, runCli } from "../src/index.js";
import { fixture } from "./fixtures.js";

describe("CLI options", () => {
  it("lists all ten commands and format names with both help flags and no arguments", async () => {
    const { run } = fixture();
    const result = await run([]);
    expect(result.code).toBe(0);
    for (const name of ["audit", "convert", "sync", "simulate", "budget", "graph", "diff", "init", "rules", "ui"]) {
      expect(result.stdout).toContain("agent-atlas " + name);
    }
    for (const format of AGENT_FORMATS) expect(result.stdout).toContain(format.id);
    expect(await run(["-h"])).toEqual(result);
    expect(await run(["--help"])).toEqual(result);
    expect((await run(["convert", "--help"])).code).toBe(0);
  });

  it("wraps the 24 client format IDs at 85 columns without splitting or reordering them", async () => {
    const result = await fixture().run(["--help"]);
    expect(result.code).toBe(0);
    const lines = result.stdout.split("\n");
    const section = lines.slice(lines.findIndex(line => line.startsWith("Client formats")),
      lines.findIndex(line => line.startsWith("Default sync targets")));
    expect(section.length).toBeGreaterThan(1);
    for (const line of section) expect(line.length).toBeLessThanOrEqual(85);
    const ids = section.join(" ").slice("Client formats".length).trim().split(/,\s+/);
    expect(ids).toHaveLength(24);
    expect(ids).toEqual(AGENT_FORMATS.map(format => format.id));
  });

  it("prints the version to either a stream or callback", async () => {
    expect(CLI_VERSION).toBe("0.1.0");
    let stream = "";
    expect(await runCli(["-v"], { stdout: { write: text => { stream += text; } } })).toBe(0);
    expect(stream).toBe(CLI_VERSION + "\n");
    expect((await fixture().run(["--version"])).stdout).toBe(stream);
  });

  it.each([
    ["unknown"], ["audit", "--unknown"], ["audit", "--format"], ["audit", "--fail-on", "info"],
    ["audit", "--min-severity", "high"], ["budget", "--total-budget", "3.5"], ["budget", "--max-file-tokens=-1"],
    ["simulate"], ["simulate", "src.ts", "--formats", "other"], ["graph", "--format", "text"],
    ["diff", "one"], ["convert", "a.md"], ["convert", "--to", "cline"], ["convert", "a.md", "--to=other"],
    ["init", "--templates", "other"], ["sync", "--targets", "claude-md,"], ["rules", "--locale", "xx"],
    ["rules", "--write"], ["rules", "extra"], ["audit", "missing.md"], ["ui", "--port=65536"],
  ].map(args => ({ args })))("reports usage or input errors for $args", async ({ args }) => {
    const result = await fixture().run(args);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/^agent-atlas: .+/);
  });
});

describe("discovery", () => {
  it("recognizes all 24 clients, nested rules and aliases, without loading ordinary files", async () => {
    const rules = [
      ...AGENT_FORMATS.map(info => info.defaultPath),
      "lib/AGENTS.override.md", "lib/CLAUDE.local.md", ".claude/rules/test.md",
      ".cursor/rules/deep/check.mdc", ".github/instructions/lib.instructions.md", ".roo/rules/docs.md",
      ".cursorrules", ".windsurfrules", ".agent-atlas/rules/a.md",
      ".agent/rules/style.md", ".codebuddy/rules.md", ".codebuddy/rules/test.md",
      ".codebuddy/skills/review/SKILL.md", ".hermes/SOUL.md", "AGENTS.local.md",
      ".lingma/rules/check.md", ".comate/rules/check.mdr", "lib/check.mdr",
      ".junie/AGENTS.md", ".junie/guidelines/style.md", ".augment/rules/check.mdc",
      ".augment-guidelines", ".augment-guidelines.md",
    ];
    const repo = fixture(Object.fromEntries(rules.map(path => [path, "Rule " + path])));
    repo.put("README.md", "Documentation");
    repo.put("lib/example.ts", "example");
    for (const ignore of [".git", "node_modules", "dist", "build", ".next", "coverage"]) {
      repo.put("lib/" + ignore + "/AGENTS.md", "ignored");
    }
    repo.put("../sibling/AGENTS.md", "ignored");
    symlinkSync(repo.path("../sibling"), repo.path("linked"), "junction");
    symlinkSync(repo.cwd, repo.path("cycle"), "junction");
    const found = await discoverRuleFiles(repo.cwd);
    expect(found.map(file => file.path)).toEqual(rules.sort());
    expect(found.every(file => file.content === "Rule " + file.path)).toBe(true);
    expect(new Set(found.map(file => detectAgentFormat(file.path))).size).toBe(24);
    expect(await collectExistingFiles(repo.cwd)).toEqual([...rules, "lib/example.ts", "README.md"].sort());
  });

  it("accepts a standalone legacy Cline file and empty trees", async () => {
    const repo = fixture();
    expect(await discoverRuleFiles(repo.cwd)).toEqual([]);
    repo.put(".clinerules", "Run npm test.");
    expect(await discoverRuleFiles(repo.cwd)).toEqual([{ path: ".clinerules", content: "Run npm test." }]);
  });
});

describe("audit", () => {
  it("builds the correct link inventory relative to a scanned directory or named file", async () => {
    const repo = fixture({
      "repo/AGENTS.md": "Run npm test. [read](./notes.md) [unknown](./gone.md)",
      "repo/notes.md": "# Notes",
      "repo/src/index.ts": "example",
      "repo/lib/CLAUDE.md": "Run npm test. [code](../src/index.ts)",
      "gone.md": "different directory",
    });
    for (const targets of [["repo"], ["repo/AGENTS.md"], ["repo", "repo/lib/CLAUDE.md"]]) {
      const result = await repo.run(["audit", ...targets, "--format=json"]);
      expect(result.code).toBe(0);
      const { summary, findings } = JSON.parse(result.stdout);
      expect(summary.fileCount).toBe(targets[0] === "repo" ? 2 : 1);
      const links = findings.filter((item: { ruleId: string }) => item.ruleId === "AA-CLR-005");
      expect(links).toHaveLength(1);
      expect(links[0].message).toContain("gone.md");
    }
  });

  it("audits arbitrary named input and honors the option terminator", async () => {
    const repo = fixture({ "-custom.md": "Run npm test. [missing](missing.txt)" });
    const result = await repo.run(["audit", "--", "-custom.md"], { cwd: () => repo.cwd });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("AA-CLR-005");
  });

  it("returns 1 for errors by default, respects none, and applies ignores before scoring", async () => {
    const repo = fixture({ "AGENTS.md": "Use npm. Run npm test.", "CLAUDE.md": "Use pnpm. Run pnpm test." });
    const result = await repo.run(["audit", "--format", "json"]);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).conflicts[0].ruleId).toBe("AA-CONF-001");
    expect((await repo.run(["audit", "--fail-on", "warning"])).code).toBe(1);
    expect((await repo.run(["audit", "--fail-on=none"])).code).toBe(0);
    const ignored = await repo.run(["audit", "--ignore", "AA-CONF-001, AA-CLR-005"]);
    expect(ignored.code).toBe(0);
    expect(ignored.stdout).not.toContain("AA-CONF-001");
  });

  it("separates severity filtering from the warning threshold", async () => {
    const repo = fixture({ "AGENTS.md": "# Tests\nRun npm test before review." });
    const args = ["audit", "--max-file-tokens", "1", "--min-severity", "error", "--format", "json"];
    expect((await repo.run(args)).code).toBe(0);
    const result = await repo.run([...args, "--fail-on=warning"]);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ summary: { errors: 0, warnings: 1 }, findings: [] });
  });

  it("applies all three budgets, including zero, and emits localized Markdown", async () => {
    const repo = fixture({ "AGENTS.md": "Run npm test before merging." });
    const result = await repo.run(["audit", "--format", "markdown", "--locale", "zh",
      "--always-on-budget=0", "--max-file-tokens=0", "--total-budget=0"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("# Agent Atlas 审计报告");
    for (const rule of ["AA-BUD-001", "AA-BUD-002", "AA-BUD-003"]) expect(result.stdout).toContain(rule);
  });

  it("keeps text color controllable through the environment and --no-color", async () => {
    const repo = fixture({ "AGENTS.md": "Run npm test before merging." });
    const args = ["audit", "--total-budget=1"];
    const env = { FORCE_COLOR: "1" };
    expect((await repo.run(args, { env })).stdout).toContain("\x1b[");
    expect((await repo.run([...args, "--no-color"], { env })).stdout).not.toContain("\x1b[");
    expect((await repo.run(args, { env: { ...env, NO_COLOR: "1" } })).stdout).not.toContain("\x1b[");
  });
});
