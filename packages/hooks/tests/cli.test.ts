/// <reference types="vitest/importMeta" />
import { mkdirSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { syncFromCanonical } from "@agent-atlas/templates";
import {
  HOOKS_VERSION, checkGitHookStatus, generateCiWorkflow, runHooksCli, type HooksCliIo,
} from "../src/index.js";
import { fixture } from "./fixture.js";

const { it, expect, beforeEach, afterEach } = import.meta.vitest!;
let repo: ReturnType<typeof fixture>;
beforeEach(() => { repo = fixture(); });
afterEach(() => repo.cleanup());

async function run(args: string[], cwd: HooksCliIo["cwd"] = repo.root) {
  let stdout = "";
  let stderr = "";
  const code = await runHooksCli(args, {
    cwd,
    stdout: text => { stdout += text; },
    stderr: { write(text) { stderr += text; } },
  });
  return { code, stdout, stderr };
}

it("supports help and version without requiring a repository", async () => {
  for (const args of [[], ["--help"], ["install", "-h"]]) {
    const result = await run(args);
    expect(result.code).toBe(0);
    for (const name of ["install", "uninstall", "status", "drift", "ci-workflow"]) {
      expect(result.stdout).toContain(name);
    }
  }
  expect(await run(["--version"])).toEqual({ code: 0, stdout: HOOKS_VERSION + "\n", stderr: "" });
  expect(readdirSync(repo.root)).toEqual([]);
});

it("installs, updates, checks and removes the default hook with injected I/O", async () => {
  const original = "#!/bin/sh\necho custom\n";
  const path = repo.put(".git/hooks/pre-commit", original);
  expect(await run(["status"])).toMatchObject({ code: 1, stdout: expect.stringContaining("not installed") });
  const installed = await run(["install", "--fail-on", "warning", "--staged-only"], () => repo.root);
  expect(installed).toMatchObject({ code: 0, stderr: "", stdout: expect.stringContaining(path) });
  expect(readFileSync(path, "utf8")).toContain("git diff --cached");
  expect(readFileSync(path, "utf8")).toContain("--fail-on warning");
  expect(await run(["status"])).toMatchObject({ code: 0, stdout: expect.stringContaining("installed") });
  const update = await run(["install", "--command", "npm run audit"]);
  expect(update).toMatchObject({ code: 0, stdout: expect.stringContaining("updated") });
  expect(readFileSync(path, "utf8")).toContain("npm run audit");
  expect(readFileSync(path, "utf8")).not.toContain("git diff --cached");
  expect((await run(["uninstall"])).code).toBe(0);
  expect(readFileSync(path, "utf8")).toBe(original);
  expect((await run(["uninstall"])).code).toBe(0);
});

it("uses the selected repository and pre-push hook", async () => {
  const dir = join(repo.root, "child");
  mkdirSync(join(dir, ".git"), { recursive: true });
  expect((await run(["install", "child", "--hook", "pre-push"])).code).toBe(0);
  expect(checkGitHookStatus(dir).installed).toBe(false);
  expect((await run(["status", "--repo", "child", "--hook-type=pre-push"])).code).toBe(0);
  expect((await run(["uninstall", "--hook=pre-push", "child"])).code).toBe(0);
  expect(checkGitHookStatus(dir, { hookType: "pre-push" }).exists).toBe(false);
});

it("reports missing, clean, edited and stale targets without writing any rules", async () => {
  const canonical = { path: "AGENTS.md", content: "# Base\nRun checks.\n" };
  repo.put(canonical.path, canonical.content);
  const args = ["drift", "--format", "json"];
  const missing = await run(args);
  expect(missing.code).toBe(1);
  expect(JSON.parse(missing.stdout).summary.missing).toBe(4);
  expect(readdirSync(repo.root)).toEqual(["AGENTS.md"]);
  const plan = syncFromCanonical([canonical], { targets: ["claude-md", "cursor-mdc", "copilot", "windsurf"] });
  for (const file of plan.files) repo.put(file.path, file.content);
  const synced = await run(["drift"]);
  expect(synced).toMatchObject({ code: 0, stdout: expect.stringContaining("in-sync 4") });
  const path = repo.put("CLAUDE.md", plan.files[0]!.content + "Edited.");
  const modified = await run(["drift", "--targets", "claude-md", "--locale", "zh", "--format", "markdown"]);
  expect(modified).toMatchObject({ code: 1, stderr: "", stdout: expect.stringContaining("| 已修改 |") });
  expect(readFileSync(path, "utf8")).toContain("Edited.");
  repo.put(canonical.path, "# Base\nRun different checks.");
  const stale = await run(args);
  expect(stale.code).toBe(1);
  expect(JSON.parse(stale.stdout).summary.drifted).toBe(4);
});

it("discovers canonical rules in sorted order and respects explicit sources and sync options", async () => {
  const a = { path: ".agent-atlas/rules/a.md", content: "# A\nFirst." };
  const b = { path: ".agent-atlas/rules/b.md", content: "# B\nSecond." };
  for (const file of [b, a]) repo.put(file.path, file.content);
  repo.put(".agent-atlas/rules/ignore.txt", "ignored");
  const plan = syncFromCanonical([a, b], { targets: ["skill-md"], merge: true, locale: "zh", preserveMetadata: true });
  for (const file of plan.files) repo.put(file.path, file.content);
  const args = ["drift", "--targets=skill-md", "--merge", "--locale=zh", "--preserve-metadata", "--format=json"];
  for (const extra of [[], [a.path, b.path], ["--canonical", a.path, "--source", b.path]]) {
    const result = await run([...args, ...extra]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ sourceFiles: [a.path, b.path], summary: { inSync: 1 } });
  }
});

it("uses a nested canonical rule before root AGENTS.md and detects edits to it", async () => {
  const source = { path: ".agent-atlas/rules/sub/rule.md", content: "# Shared\nCheck changes." };
  repo.put("AGENTS.md", "Fallback only.");
  repo.put(source.path, source.content);
  const plan = syncFromCanonical([source], { targets: ["antigravity"] });
  for (const file of plan.files) repo.put(file.path, file.content);
  const args = ["drift", "--targets=antigravity", "--format=json"];
  const clean = await run(args);
  expect(clean).toMatchObject({ code: 0, stderr: "" });
  expect(JSON.parse(clean.stdout)).toMatchObject({
    sourceFiles: [source.path], sourceHash: plan.sourceHash, summary: { inSync: 1 },
  });
  repo.put(source.path, source.content + "\nRun tests.");
  const changed = await run(args);
  expect(changed.code).toBe(1);
  expect(JSON.parse(changed.stdout).summary.drifted).toBe(1);
});

it("sorts all canonical Markdown paths together and skips linked files and directories", async () => {
  const store = ".agent-atlas/rules/";
  const sources = ["sub.md", "sub/deep/a.MD", "sub/rule.md", "z.md"].map(path => ({
    path: store + path, content: "# " + path,
  }));
  for (const file of [...sources].reverse()) repo.put(file.path, file.content);
  repo.put(store + "sub/ignore.txt", "Ignored.");
  const ignored = repo.put("other/extra.md", "Ignored.");
  symlinkSync(join(repo.root, "other"), join(repo.root, store, "sub/link"), process.platform === "win32" ? "junction" : "dir");
  if (process.platform !== "win32") symlinkSync(ignored, join(repo.root, store, "linked.md"));
  const plan = syncFromCanonical(sources, { targets: ["qoder"], merge: true });
  for (const file of plan.files) repo.put(file.path, file.content);
  const result = await run(["drift", "--targets=qoder", "--merge", "--format=json"]);
  expect(result).toMatchObject({ code: 0, stderr: "" });
  expect(JSON.parse(result.stdout)).toMatchObject({ sourceFiles: plan.sourceFiles, sourceHash: plan.sourceHash });
});

it.each([".agent-atlas", ".agent-atlas/rules"])("ignores a linked %s when selecting default sources", async path => {
  repo.put("AGENTS.md", "# Fallback");
  repo.put("other/rules/extra.md", "# Ignored");
  if (path === ".agent-atlas/rules") mkdirSync(join(repo.root, ".agent-atlas"));
  const target = path === ".agent-atlas" ? "other" : "other/rules";
  symlinkSync(join(repo.root, target), join(repo.root, path), process.platform === "win32" ? "junction" : "dir");
  const result = await run(["drift", "--format=json"]);
  expect(JSON.parse(result.stdout).sourceFiles).toEqual(["AGENTS.md"]);
});

it("rejects traversal and directory links leaving the selected repository", async () => {
  const dir = join(repo.root, "selected");
  mkdirSync(dir);
  repo.put("other/AGENTS.md", "Outside the selected folder.");
  symlinkSync(join(repo.root, "other"), join(dir, "linked"), process.platform === "win32" ? "junction" : "dir");
  for (const path of ["../other/AGENTS.md", "linked/AGENTS.md"]) {
    expect(await run(["drift", path], dir)).toMatchObject({
      code: 2, stdout: "", stderr: expect.stringContaining("outside"),
    });
  }
});

it("prints CI YAML with the same defaults and overrides as the library", async () => {
  expect(await run(["ci-workflow"])).toEqual({ code: 0, stdout: generateCiWorkflow(), stderr: "" });
  const result = await run([
    "ci-workflow", "--fail-on", "none", "--branches", "main, release/*", "--no-comment-pr", "--locale", "zh",
    "--always-on-budget", "3000", "--max-file-tokens=1200", "--total-budget", "5000",
  ]);
  expect(result.code).toBe(0);
  expect(result.stdout).toBe(generateCiWorkflow({
    failOn: "none", branches: ["main", "release/*"], commentPr: false, locale: "zh",
    alwaysOnBudget: 3000, maxFileTokens: 1200, totalBudget: 5000,
  }));
  expect(readdirSync(repo.root)).toEqual([]);
});

it("passes the scan path and CSV rule IDs to the Action with explicit PR comments", async () => {
  const result = await run([
    "ci-workflow", "--path", "apps/client ui", "--ignore-rules=AA-BUD-001, AA-CLR-005", "--comment-pr",
  ]);
  expect(result).toEqual({
    code: 0, stderr: "",
    stdout: generateCiWorkflow({ path: "apps/client ui", ignoreRules: ["AA-BUD-001", "AA-CLR-005"], commentPr: true }),
  });
  const help = await run(["ci-workflow", "--help"]);
  for (const option of ["--path", "--ignore-rules", "--comment-pr", "--no-comment-pr"]) {
    expect(help.stdout).toContain(option);
  }
});

it.each([
  ["--comment-pr", "--no-comment-pr"], ["--no-comment-pr", "--comment-pr"],
])("rejects conflicting comment settings in either order (%#)", async (first, second) => {
  const result = await run(["ci-workflow", first, second]);
  expect(result).toMatchObject({ code: 2, stdout: "" });
  expect(result.stderr).toContain("--comment-pr");
  expect(result.stderr).toContain("--no-comment-pr");
});

it.each([
  ["--path", "rules\njobs:"], ["--path", "src/${{ github.ref }}"],
  ["--ignore-rules", "AA-BUD-001,\nAA-BUD-002"], ["--ignore-rules", "AA-BUD-001,${{ github.ref }}"],
])("rejects unsafe workflow input without printing YAML (%#)", async (option, value) => {
  const result = await run(["ci-workflow", option, value]);
  expect(result).toMatchObject({ code: 2, stdout: "" });
  expect(result.stderr).toContain(option.slice(2));
});

it.each([
  ["unknown"], ["install"], ["install", "--hook", "post-commit"], ["install", "--fail-on", "none"],
  ["install", "--command"], ["uninstall", "--staged-only"], ["status", "one", "two"],
  ["drift"], ["drift", "--targets", "other"], ["drift", "--format", "html"], ["drift", "--locale", "bad"],
  ["ci-workflow", "--total-budget", "3.5"], ["ci-workflow", "--fail-on", "info"], ["ci-workflow", "--unknown"],
])("returns a diagnostic without writing files for invalid invocation %#", async (...args) => {
  const result = await run(args);
  expect(result).toMatchObject({ code: 2, stdout: "" });
  expect(result.stderr.trim().length).toBeGreaterThan(0);
  expect(readdirSync(repo.root)).toEqual([]);
});
