import { linkSync, mkdirSync, symlinkSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_FORMATS, detectAgentFormat } from "@agent-atlas/core";
import { parseSyncHeader, TEMPLATE_CATALOG } from "@agent-atlas/templates";
import { discoverRuleFiles } from "../src/index.js";
import { fixture } from "./fixtures.js";

const source = "# Conventions\n\nRun npm test before review.";
const scoped = '---\nglobs: "src/**/*.ts"\nalwaysApply: false\n---\n# Type checks\nRun npm test.';

describe("convert", () => {
  it.each(AGENT_FORMATS)("discovers Comate rules and writes $id only with --write", async ({ id }) => {
    const repo = fixture({ "input/.comate/rules/check.mdr": source, "input/README.md": "ignored" });
    const args = ["convert", "input", "--to", id, "--out", "result"];
    const preview = await repo.run(args);
    expect(preview.code).toBe(0);
    expect(preview.stdout).toContain(source);
    expect(repo.has("result")).toBe(false);
    const result = await repo.run([...args, "--write"]);
    expect(result.code).toBe(0);
    const files = await discoverRuleFiles(repo.path("result"));
    expect(files).toHaveLength(1);
    const file = files[0]!;
    expect(detectAgentFormat(file.path, file.content)).toBe(id);
    expect(file.content).toContain(source);
    expect(file.content).not.toContain("ignored");
    expect(result.stdout).toContain("result/" + file.path);
  });

  it.each([
    ["antigravity", "trigger: glob"], ["qoder", "trigger: glob"],
    ["comate", "alwaysApply: false"], ["augment", "type: agent_requested"],
  ])("preserves glob scope in native %s frontmatter", async (target, field) => {
    const repo = fixture({ ".comate/rules/types.mdr": scoped });
    const result = await repo.run(["convert", ".", "--to", target]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(field);
    expect(result.stdout).toContain("src/**/*.ts");
  });

  it("merges multiple inputs and allows recovery metadata on request", async () => {
    const repo = fixture({ "AGENTS.md": source, "scope.mdc": scoped });
    const args = ["convert", "AGENTS.md", "scope.mdc", "--to", "cursor-mdc", "--merge", "--locale=zh"];
    const plain = await repo.run(args);
    expect(plain.stdout).toContain(".cursor/rules/rules.mdc");
    expect(plain.stdout).toContain("# Type checks");
    expect(plain.stdout).toContain("# Conventions");
    expect(plain.stdout).not.toContain("<!-- agent-atlas ");
    expect(plain.stderr).toContain("匹配范围");
    expect((await repo.run([...args, "--preserve-metadata"])).stdout).toContain("<!-- agent-atlas ");
  });

  it("scans multiple input directories without losing nested rule paths", async () => {
    const repo = fixture({
      "app/.goosehints": "Check the UI.", "lib/.comate/rules/types.mdr": "Check types.",
      "lib/guide.md": "Documentation",
    });
    const result = await repo.run(["convert", "app", "lib", "--to=zed", "--merge"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Check the UI.");
    expect(result.stdout).toContain("Check types.");
    expect(result.stdout).not.toContain("Documentation");
  });

  it("retains directory scope for a named nested rule and supports absolute in-tree output paths", async () => {
    const repo = fixture({ "lib/AGENTS.md": source });
    const result = await repo.run(["convert", "lib/AGENTS.md", "--to", "gemini-md", "--out", repo.path("out"), "--write"]);
    expect(result.code).toBe(0);
    expect(repo.read("out/lib/GEMINI.md")).toBe(source);
  });

  it("rejects empty conversion sources without creating output", async () => {
    const repo = fixture({ "docs/guide.md": "ordinary Markdown" });
    expect((await repo.run(["convert", "docs", "--to=kiro", "--write"])).code).toBe(2);
    expect(repo.has(".kiro")).toBe(false);
  });
});

describe("sync", () => {
  it("discovers extensionless sources and writes a readable rule for each of the 24 targets", async () => {
    const sources = [".augment-guidelines", ".goosehints", ".rules"];
    const repo = fixture(Object.fromEntries(sources.map(path => ["input/" + path, "Follow " + path])));
    const targets = AGENT_FORMATS.map(format => format.id);
    const result = await repo.run(["sync", "input", "--targets", targets.join(","), "--merge", "--write", "--out=out"]);
    expect(result.code).toBe(0);
    const files = await discoverRuleFiles(repo.path("out"));
    expect(files).toHaveLength(24);
    expect(files.map(file => detectAgentFormat(file.path)).sort()).toEqual(targets.sort());
    for (const file of files) {
      expect(parseSyncHeader(file.content)?.sources).toEqual(sources);
      for (const path of sources) expect(file.content).toContain("Follow " + path);
    }
  });

  it("falls back to root AGENTS.md regardless of case when no canonical Markdown exists", async () => {
    const repo = fixture({
      "aGeNtS.Md": source, ".agent-atlas/rules/sub/other.txt": "ignored", "lib/AGENTS.md": "ignored",
    });
    const preview = await repo.run(["sync"]);
    expect(preview.code).toBe(0);
    expect(preview.stdout).toContain(source);
    expect(preview.stdout).not.toContain("ignored");
    expect(repo.has("CLAUDE.md")).toBe(false);
    expect((await repo.run(["sync", "--write", "--out=generated"])).code).toBe(0);
    const files = await discoverRuleFiles(repo.path("generated"));
    expect(files.map(file => detectAgentFormat(file.path)).sort()).toEqual(["claude-md", "copilot", "cursor-mdc", "windsurf"]);
    const headers = files.map(file => parseSyncHeader(file.content));
    expect(headers[0]?.sources).toEqual(["aGeNtS.Md"]);
    expect(headers.every(header => header?.hash === headers[0]?.hash)).toBe(true);
    expect(files.every(file => file.content.includes(source))).toBe(true);
  });

  it("keeps using canonical Markdown after generating a root AGENTS.md", async () => {
    const path = ".agent-atlas/rules/main.md";
    const repo = fixture({ [path]: "# Initial" });
    const args = ["sync", "--targets=agents-md,claude-md", "--write"];
    expect((await repo.run(args)).code).toBe(0);
    expect(repo.read("AGENTS.md")).toContain("# Initial");

    repo.put(path, "# Updated");
    expect((await repo.run(args)).code).toBe(0);
    for (const output of ["AGENTS.md", "CLAUDE.md"]) {
      const content = repo.read(output);
      expect(parseSyncHeader(content)?.sources).toEqual([path]);
      expect(content).toContain("# Updated");
      expect(content).not.toContain("# Initial");
    }
  });

  it("merges top-level and nested canonical Markdown in path order, skipping links and generated files", async () => {
    const repo = fixture({
      "AGENTS.md": "exclude",
      ".agent-atlas/rules/z.md": "# Last", ".agent-atlas/rules/a.md": "# First",
      ".agent-atlas/rules/frontend/ui.md": "# UI", ".agent-atlas/rules/frontend/common/base.MD": "# Base",
      ".agent-atlas/rules/other.txt": "exclude", ".agent-atlas/rules/frontend/Dist/other.md": "exclude",
      "../outside/linked.md": "exclude",
    });
    symlinkSync(repo.path("../outside"), repo.path(".agent-atlas/rules/frontend/linked"), "junction");
    const result = await repo.run(["sync", "--targets", "claude-md, claude-md", "--merge", "--write"]);
    expect(result.code).toBe(0);
    const file = repo.read("CLAUDE.md");
    expect(parseSyncHeader(file)?.sources).toEqual([
      ".agent-atlas/rules/a.md", ".agent-atlas/rules/frontend/common/base.MD",
      ".agent-atlas/rules/frontend/ui.md", ".agent-atlas/rules/z.md",
    ]);
    expect(file).toContain("# First\n\n# Base\n\n# UI\n\n# Last");
    expect(file).not.toContain("exclude");
  });

  it("prefers a nested-only canonical tree to root AGENTS.md and preserves its original spelling", async () => {
    const path = ".Agent-Atlas/Rules/frontend/ui.md";
    const repo = fixture({ [path]: "# UI", "AGENTS.md": "exclude" });
    const result = await repo.run(["sync", "--targets=claude-md", "--merge", "--write"]);
    expect(result.code).toBe(0);
    const output = repo.read("CLAUDE.md");
    expect(parseSyncHeader(output)?.sources).toEqual([path]);
    expect(output).toContain("# UI");
    expect(output).not.toContain("exclude");
  });

  it.each([".agent-atlas", ".agent-atlas/rules"])("does not follow a linked %s directory", async link => {
    const repo = fixture({ "agents.md": source, "../outside/rules/frontend/ui.md": "exclude" });
    if (link === ".agent-atlas/rules") mkdirSync(repo.path(".agent-atlas"));
    symlinkSync(repo.path("../outside"), repo.path(link), "junction");
    const result = await repo.run(["sync", "--targets=claude-md"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(source);
    expect(result.stdout).not.toContain("exclude");
  });

  it("honors explicit sources, metadata, header removal, and dry-run precedence", async () => {
    const repo = fixture({ "AGENTS.md": "unused", ".agent-atlas/rules/unused.md": "unused", "check.mdc": scoped });
    const args = ["sync", "check.mdc", "--targets=agents-md", "--write", "--out=preview",
      "--no-header", "--preserve-metadata", "--locale=zh"];
    const preview = await repo.run([...args, "--dry-run"]);
    expect(preview.code).toBe(0);
    expect(preview.stdout).toContain("<!-- agent-atlas ");
    expect(preview.stderr).toContain("匹配范围");
    expect(repo.has("preview")).toBe(false);
    expect((await repo.run(args)).code).toBe(0);
    expect(repo.read("preview/AGENTS.md")).toContain("# Type checks");
    expect(parseSyncHeader(repo.read("preview/AGENTS.md"))).toBeUndefined();
  });

  it("fails clearly when no canonical input is available", async () => {
    const result = await fixture({ "CLAUDE.md": source }).run(["sync", "--write"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("AGENTS.md");
  });
});

describe("init", () => {
  it("prints the complete bilingual catalog as JSON without scaffolding files", async () => {
    const repo = fixture();
    const result = await repo.run(["init", "--list", "--format", "json", "--locale=zh", "--write"]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toEqual(TEMPLATE_CATALOG);
    expect(repo.has("AGENTS.md")).toBe(false);
  });

  it("accepts explicit text output and rejects unsupported list formats", async () => {
    const { run } = fixture();
    expect(await run(["init", "--list", "--format=text"])).toEqual(await run(["init", "--list"]));
    expect((await run(["init", "--list", "--format=markdown"])).code).toBe(2);
  });

  it("lists all ten templates in either locale without writing", async () => {
    const repo = fixture();
    const en = await repo.run(["init", "--list"]);
    const zh = await repo.run(["init", "--list", "--locale=zh", "--write"]);
    expect(en.stdout.trim().split("\n")).toHaveLength(10);
    for (const template of TEMPLATE_CATALOG) {
      expect(en.stdout).toContain(template.name);
      expect(zh.stdout).toContain(template.nameZh);
    }
    expect(repo.has("AGENTS.md")).toBe(false);
  });

  it("previews a default project and renders localized placeholders into a merged rule", async () => {
    const repo = fixture();
    expect((await repo.run(["init"])).stdout).toContain("AGENTS.md");
    expect(repo.has("AGENTS.md")).toBe(false);
    const result = await repo.run(["init", "--templates", "typescript,nodejs", "--project", "星图",
      "--pm", "pnpm", "--test", "node --test", "--to=cursor-mdc", "--locale=zh", "--out=rules", "--write", "--merge"]);
    expect(result.code).toBe(0);
    const content = repo.read("rules/.cursor/rules/rules.mdc");
    for (const item of ["星图", "pnpm", "node --test", "TypeScript 类型安全", "Node.js"]) expect(content).toContain(item);
  });
});

describe("workspace write boundary", () => {
  it.each([
    { args: ["init"], out: "../repo-backup" },
    { args: ["sync"], out: "child/../../repo-backup" },
    { args: ["convert", "AGENTS.md", "--to=kiro"], out: "..\\repo-backup" },
  ])("rejects traversal through $out", async ({ args, out }) => {
    const repo = fixture({ "AGENTS.md": source });
    const result = await repo.run([...args, "--write", "--out", out]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("outside");
    expect(repo.has("../repo-backup")).toBe(false);
  });

  it("does not create missing parents beyond a junction", async () => {
    const repo = fixture();
    mkdirSync(repo.path("../outside"));
    symlinkSync(repo.path("../outside"), repo.path("jump"), "junction");
    const result = await repo.run(["init", "--write", "--out=jump/deep/path"]);
    expect(result.code).toBe(2);
    expect(repo.has("../outside/deep")).toBe(false);
  });

  it("checks every generated path before replacing an earlier valid file", async () => {
    const repo = fixture({ "AGENTS.md": source, "out/CLAUDE.md": "untouched" });
    mkdirSync(repo.path("../outside"));
    symlinkSync(repo.path("../outside"), repo.path("out/.cursor"), "junction");
    const result = await repo.run(["sync", "--write", "--out=out", "--targets=claude-md,cursor-mdc"]);
    expect(result.code).toBe(2);
    expect(repo.read("out/CLAUDE.md")).toBe("untouched");
    expect(repo.has("../outside/rules")).toBe(false);
  });

  it("rejects a link at the output filename", async () => {
    const repo = fixture();
    mkdirSync(repo.path("../outside"));
    symlinkSync(repo.path("../outside"), repo.path("AGENTS.md"), "junction");
    expect((await repo.run(["init", "--write"])).code).toBe(2);
  });

  it("replaces existing hard links without modifying their other names", async () => {
    const repo = fixture({ "../original.md": "keep" });
    linkSync(repo.path("../original.md"), repo.path("AGENTS.md"));
    expect((await repo.run(["init", "--write"])).code).toBe(0);
    expect(repo.read("../original.md")).toBe("keep");
    expect(repo.read("AGENTS.md")).toContain("# Git change review");
  });
});
