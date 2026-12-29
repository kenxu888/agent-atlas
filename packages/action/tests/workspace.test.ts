/// <reference types="vitest/importMeta" />
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { AGENT_FORMATS } from "@agent-atlas/core";
import { resolveScanDirectory, runAction } from "../src/index.js";
import { scanWorkspace } from "../src/workspace.js";
import { cleanup, fixture, readOutputs } from "./fixtures.js";

const { it, expect, afterEach } = import.meta.vitest!;
afterEach(cleanup);

it("resolves canonical directories and distinguishes ..names from parent traversal", () => {
  const { root } = fixture({ "repo/..notes/guide.md": "", "repo-other/AGENTS.md": "" });
  const repo = join(root, "repo");
  expect(resolveScanDirectory(repo, ".")).toBe(realpathSync(repo));
  expect(resolveScanDirectory(repo, "a/../..notes")).toBe(realpathSync(join(repo, "..notes")));
  expect(() => resolveScanDirectory(repo, "../repo-other")).toThrow(/outside the workspace/);
  expect(() => resolveScanDirectory(repo, "..")).toThrow(/outside the workspace/);
  expect(() => resolveScanDirectory(repo, join(root, "repo-other"))).toThrow(/relative/);
  expect(() => resolveScanDirectory(repo, "..notes/guide.md")).toThrow(/directory/);
  expect(() => resolveScanDirectory(repo, "missing")).toThrow();
});

it("checks the real root and target, rejecting a linked ancestor that escapes the workspace", () => {
  const { root } = fixture({ "repo/inside/AGENTS.md": "", "outside/nested/AGENTS.md": "" });
  const repo = join(root, "repo");
  const alias = join(root, "alias");
  symlinkSync(repo, alias, "junction");
  symlinkSync(join(root, "outside"), join(repo, "escape"), "junction");
  expect(resolveScanDirectory(alias, "inside")).toBe(realpathSync(join(repo, "inside")));
  expect(() => resolveScanDirectory(alias, "escape")).toThrow(/outside the workspace/);
  expect(() => resolveScanDirectory(alias, "escape/nested")).toThrow(/outside the workspace/);
});

it("never follows linked directories, cycles or linked rule files during discovery", () => {
  const { root } = fixture({ "repo/AGENTS.md": "Run npm test.", "outside/CLAUDE.md": "Use pnpm." });
  const repo = join(root, "repo");
  symlinkSync(join(root, "outside"), join(repo, "linked"), "junction");
  symlinkSync(repo, join(repo, "loop"), "junction");
  if (process.platform !== "win32") symlinkSync(join(root, "outside/CLAUDE.md"), join(repo, "SKILL.md"));
  const scan = scanWorkspace(repo, "");
  expect(scan.existingFiles).toEqual(["AGENTS.md"]);
  expect(scan.rules.map(rule => rule.path)).toEqual(["AGENTS.md"]);
});

it("discovers all 24 formats, nested rules and legacy files without auditing arbitrary Markdown", () => {
  const paths = [
    ...AGENT_FORMATS.map(format => format.defaultPath),
    "app/AGENTS.override.md", "app/CLAUDE.local.md", ".claude/rules/nested/tasks.md",
    ".cursor/rules/nested/main.mdc", ".cursorrules", ".windsurfrules", "app/.clinerules",
    ".roo/rules/ui.md", ".github/instructions/ui.instructions.md", "nested/SKILL.md",
    ".agent-atlas/rules/shared.md", ".codebuddy/rules.md", ".hermes/SOUL.md", "app/AGENTS.local.md",
    ".lingma/rules/ui/a.md", ".comate/rules/a.mdr", "app/review.mdr", ".junie/AGENTS.md",
    ".augment/rules/ui/a.mdc", ".augment-guidelines", ".agent/rules/ui/a.md", ".codebuddy/skills/review/SKILL.md",
  ];
  const other = [
    "README.md", "docs/guide.md", ".cursor/notes.md", ".junie/notes.md", ".codebuddy/notes.md",
    ".agent-atlas/README.md", "docs/rules.md", ".comate/rules/a.txt", "src/app.ts", "test.txt",
  ];
  const skipped = [".git", "node_modules", "dist", "build", ".next", "coverage"];
  const excluded = skipped.flatMap(name => [name + "/AGENTS.md", "app/" + name + "/file.txt"]);
  const { root } = fixture(Object.fromEntries([...paths, ...other, ...excluded].map(path => [path, "Run npm test."])));
  const scan = scanWorkspace(root, "");
  expect(scan.rules.map(rule => rule.path).sort()).toEqual(paths.sort());
  const formats = new Map(scan.rules.map(rule => [rule.path, rule.format]));
  expect(AGENT_FORMATS).toHaveLength(24);
  for (const { id, defaultPath } of AGENT_FORMATS) expect(formats.get(defaultPath), defaultPath).toBe(id);
  expect(scan.existingFiles.sort()).toEqual([...paths, ...other].sort());
  expect(scan.rules.every(rule => rule.content === "Run npm test.")).toBe(true);
});

it.each([
  [".dsh", "AGENTS.md", "deepseek-dsh"],
  [".junie", "AGENTS.md", "junie"],
  [".augment/rules", "nested/a.mdc", "augment"],
  [".comate/rules", "a.mdr", "comate"],
  [".agent-atlas/rules", "shared.md", "agents-md"],
  [".lingma/rules", "ui/a.md", "qoder"],
] as const)("uses the %s prefix to classify %s as %s while retaining scan-relative paths", (dir, path, format) => {
  const content = "Run npm test.";
  const { root } = fixture({ [dir + "/" + path]: content });
  expect(scanWorkspace(join(root, dir), dir + "/").rules).toEqual([{ path, format, content }]);
});

it("recognizes five new client formats inside the selected subdirectory", async () => {
  const formats = {
    ".dsh/AGENTS.md": "deepseek-dsh", "SOUL.md": "hermes", "CODEBUDDY.md": "workbuddy",
    "QWEN.md": "qwen-code", ".comate/rules/ui.mdr": "comate",
  };
  const dir = "packages/ui";
  const { root, env } = fixture({
    "AGENTS.md": "Outside the selected directory.",
    "packages/ui/README.md": "Ordinary Markdown.",
    ...Object.fromEntries(Object.keys(formats).map(path => [dir + "/" + path, "Run npm test."])),
  });
  const scan = scanWorkspace(join(root, dir), dir + "/");
  expect(Object.fromEntries(scan.rules.map(rule => [rule.path, rule.format]))).toEqual(formats);
  expect(await runAction({ env: { ...env, INPUT_PATH: dir } })).toBe(0);
  expect(JSON.parse(readOutputs(env.GITHUB_OUTPUT)["report-json"]!).summary.fileCount).toBe(5);
});

it("uses scan-relative inventories for links but workspace-relative annotation paths", async () => {
  const { env } = fixture({
    "AGENTS.md": "Ignored root rule.",
    "app/docs/AGENTS.md": [
      "Run npm test.", "[Guide](./guide.md#setup)", "[Plan](../a%20plan.md)", "See `src/main.ts`.",
      "[Missing](./absent.md)", "[Skipped](../dist/output.js)",
    ].join("\n"),
    "app/docs/guide.md": "", "app/a plan.md": "", "app/src/main.ts": "", "app/dist/output.js": "",
  });
  const logs: string[] = [];
  expect(await runAction({ env: { ...env, INPUT_PATH: "app" }, log: line => logs.push(line) })).toBe(0);
  const report = JSON.parse(readOutputs(env.GITHUB_OUTPUT)["report-json"]!);
  expect(report.summary).toMatchObject({ fileCount: 1, infos: 2 });
  expect(report.findings).toMatchObject([
    { ruleId: "AA-CLR-005", location: { file: "docs/AGENTS.md", line: 5 } },
    { ruleId: "AA-CLR-005", location: { file: "docs/AGENTS.md", line: 6 } },
  ]);
  expect(logs[0]).toContain("::notice file=app/docs/AGENTS.md,line=5,");
  expect(logs[1]).toContain("dist/output.js");
});

it("recognizes the rule format when the scan starts in the client's rules directory", async () => {
  const { env } = fixture({ ".claude/rules/ui.md": "Run npm test." });
  await runAction({ env: { ...env, INPUT_PATH: ".claude/rules" } });
  const report = JSON.parse(readOutputs(env.GITHUB_OUTPUT)["report-json"]!);
  expect(report.summary.fileCount).toBe(1);
});
