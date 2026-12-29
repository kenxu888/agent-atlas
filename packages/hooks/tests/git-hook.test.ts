/// <reference types="vitest/importMeta" />
import { spawnSync } from "node:child_process";
import {
  chmodSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { AGENT_FORMATS } from "@agent-atlas/core";
import {
  HOOK_MARKER_END, HOOK_MARKER_START, buildHookBlock, checkGitHookStatus, installGitHook,
  resolveGitHooksDir, uninstallGitHook,
} from "../src/index.js";
import { fixture } from "./fixture.js";

const { it, expect, beforeEach, afterEach } = import.meta.vitest!;
let repo: ReturnType<typeof fixture>;
beforeEach(() => { repo = fixture(); });
afterEach(() => repo.cleanup());

function gitDir() {
  const dir = join(repo.root, ".git");
  mkdirSync(dir);
  return dir;
}

it("resolves the default hooks directory and queries it without creating anything", () => {
  const dir = gitDir();
  expect(resolveGitHooksDir(repo.root)).toBe(join(dir, "hooks"));
  expect(checkGitHookStatus(repo.root)).toEqual({
    hookPath: join(dir, "hooks", "pre-commit"), hookType: "pre-commit",
    exists: false, installed: false, executable: false,
  });
  expect(uninstallGitHook(repo.root).removed).toBe(false);
  expect(readdirSync(dir)).toEqual([]);
});

it.each([true, false])("follows a gitdir pointer (relative=%s)", useRelative => {
  const metadata = join(repo.root, "metadata with spaces");
  mkdirSync(metadata);
  repo.put(".git", "gitdir: " + (useRelative ? relative(repo.root, metadata) : metadata) + "\r\n");
  expect(installGitHook(repo.root).hookPath).toBe(join(metadata, "hooks", "pre-commit"));
});

it("shares hooks across linked worktrees, resolving a configured path from the current worktree", () => {
  repo.put(".git", "gitdir: shared/worktrees/client\n");
  repo.put("shared/worktrees/client/commondir", "../..\n");
  expect(resolveGitHooksDir(repo.root)).toBe(join(repo.root, "shared", "hooks"));
  repo.put("shared/config", "[core]\n hooksPath = .custom\n[extensions]\n worktreeConfig = true\n");
  expect(resolveGitHooksDir(repo.root)).toBe(join(repo.root, ".custom"));
  repo.put("shared/worktrees/client/config.worktree", "[core]\n hooksPath = .local\n");
  expect(resolveGitHooksDir(repo.root)).toBe(join(repo.root, ".local"));
});

it("ignores config.worktree until enabled and rejects invalid commondir pointers", () => {
  const dir = gitDir();
  repo.put(".git/config.worktree", "[core]\nhooksPath = disabled");
  expect(resolveGitHooksDir(repo.root)).toBe(join(dir, "hooks"));
  repo.put(".git/commondir", "\n");
  expect(() => installGitHook(repo.root)).toThrow(/commondir/);
});

it("reads only the last core setting, including quoted values, comments and mixed case", () => {
  repo.put(".git/config", [
    "[core]", "hooksPath = old", " [Core] # local", ' HooksPath = "tools/hooks #2; pre" ; comment',
    '[core "other"]', "hooksPath = ignored", "[remote]", "hooksPath = ignored",
  ].join("\r\n"));
  const expected = join(repo.root, "tools/hooks #2; pre");
  expect(resolveGitHooksDir(repo.root)).toBe(expected);
  expect(installGitHook(repo.root).hookPath).toBe(join(expected, "pre-commit"));
  expect(checkGitHookStatus(repo.root).installed).toBe(true);
  expect(uninstallGitHook(repo.root).deleted).toBe(true);
});

it("respects absolute core.hooksPath", () => {
  const hooks = join(repo.root, "hooks dir");
  repo.put(".git/config", "[core]\n  hookspath=" + hooks + " ; comment\n");
  expect(resolveGitHooksDir(repo.root)).toBe(hooks);
});

it("rejects absent metadata and invalid or broken pointers", () => {
  expect(() => installGitHook(repo.root)).toThrow(/Git repository/);
  repo.put(".git", "not a worktree");
  expect(() => resolveGitHooksDir(repo.root)).toThrow(/pointer/);
  repo.put(".git", "gitdir: absent");
  expect(() => installGitHook(repo.root)).toThrow(/metadata/);
  expect(readdirSync(repo.root)).toEqual([".git"]);
});

it("does not silently install elsewhere for a malformed hooksPath", () => {
  repo.put(".git/config", '[core]\nhooksPath = "unfinished');
  expect(() => installGitHook(repo.root)).toThrow(/hooksPath/);
});

it("builds a portable default block and propagates the audit failure", () => {
  expect(HOOK_MARKER_START).toBe("# >>> agent-atlas-hook >>>");
  expect(HOOK_MARKER_END).toBe("# <<< agent-atlas-hook <<<");
  const block = buildHookBlock();
  expect(block.split("\n")).toEqual([
    HOOK_MARKER_START, "(", "  npx --no-install agent-atlas audit --fail-on error", ") || exit $?", HOOK_MARKER_END,
  ]);
  expect(buildHookBlock({ failOn: "warning" })).toContain("--fail-on warning");
  expect(buildHookBlock({ command: "npm run checks" })).not.toContain("npx");
  expect(buildHookBlock({ command: "npm test # local" })).toContain("npm test # local\n) || exit $?");
});

it("creates an executable hook, skips identical writes and deletes only the managed script", () => {
  gitDir();
  const { action, hookPath } = installGitHook(repo.root);
  expect(action).toBe("created");
  expect(readFileSync(hookPath, "utf8")).toBe("#!/bin/sh\n" + buildHookBlock() + "\n");
  if (process.platform !== "win32") expect(statSync(hookPath).mode & 0o777).toBe(0o755);
  expect(checkGitHookStatus(repo.root)).toMatchObject({ exists: true, executable: true, installed: true });
  const stat = statSync(hookPath);
  expect(installGitHook(repo.root)).toMatchObject({ action: "unchanged", changed: false });
  expect(statSync(hookPath).mtimeMs).toBe(stat.mtimeMs);
  expect(uninstallGitHook(repo.root)).toMatchObject({ removed: true, deleted: true });
  expect(existsSync(hookPath)).toBe(false);
  expect(uninstallGitHook(repo.root)).toMatchObject({ removed: false, deleted: false });
});

it("keeps pre-push and pre-commit independent", () => {
  gitDir();
  const options = { hookType: "pre-push" } as const;
  const push = installGitHook(repo.root, options);
  expect(push.hookPath).toBe(join(repo.root, ".git/hooks/pre-push"));
  expect(checkGitHookStatus(repo.root).installed).toBe(false);
  installGitHook(repo.root);
  uninstallGitHook(repo.root, options);
  expect(checkGitHookStatus(repo.root, options).installed).toBe(false);
  expect(checkGitHookStatus(repo.root).installed).toBe(true);
});

it.each([
  "#!/bin/sh\necho before\n", "#!/bin/bash\r\n# 自定义检查\r\n\r\n", "echo no-newline",
  "#!/bin/sh\n\n", "#!/usr/bin/env sh\n", "echo '" + HOOK_MARKER_START + "'\n",
  "echo 'text\u2028" + HOOK_MARKER_START + "\u2028more text'\n",
])("restores the original bytes after appending, updating and uninstalling %j", original => {
  const path = repo.put(".git/hooks/pre-commit", original);
  chmodSync(path, 0o750);
  expect(checkGitHookStatus(repo.root)).toMatchObject({ installed: false, exists: true });
  expect(uninstallGitHook(repo.root).removed).toBe(false);
  expect(installGitHook(repo.root).action).toBe("appended");
  expect(installGitHook(repo.root, { command: "npm run validate" }).action).toBe("updated");
  const updated = readFileSync(path, "utf8");
  expect(updated.startsWith(original)).toBe(true);
  expect(updated).toContain("npm run validate");
  expect(updated).not.toContain("npx");
  expect(installGitHook(repo.root, { command: "npm run validate" }).changed).toBe(false);
  expect(uninstallGitHook(repo.root)).toMatchObject({ removed: true, deleted: false });
  expect(readFileSync(path, "utf8")).toBe(original);
  if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o750);
});

it("updates only the block in the middle, preserving all adjacent user lines", () => {
  const prefix = "#!/bin/sh\r\nrun_first\r\n";
  const suffix = "\r\nrun_last\r\n# keep";
  const path = repo.put(".git/hooks/pre-commit", prefix + buildHookBlock().replace(/\n/g, "\r\n") + "\r\n" + suffix);
  const options = { failOn: "warning" } as const;
  expect(installGitHook(repo.root, options).action).toBe("updated");
  expect(readFileSync(path, "utf8")).toBe(prefix + buildHookBlock(options) + "\r\n" + suffix);
  uninstallGitHook(repo.root);
  expect(readFileSync(path, "utf8")).toBe(prefix + suffix);
});

it.each([
  HOOK_MARKER_START, HOOK_MARKER_END, HOOK_MARKER_END + "\n" + HOOK_MARKER_START,
  buildHookBlock() + "\n" + buildHookBlock(), HOOK_MARKER_START + "\n" + buildHookBlock(),
])("refuses ambiguous markers without touching the file (%#)", broken => {
  const path = repo.put(".git/hooks/pre-commit", "echo user\n" + broken + "\n");
  const original = readFileSync(path);
  expect(() => installGitHook(repo.root)).toThrow(/markers/);
  expect(() => uninstallGitHook(repo.root)).toThrow(/markers/);
  expect(readFileSync(path)).toEqual(original);
});

it("refuses binary and hard-linked hooks without changing their contents", () => {
  const path = repo.put(".git/hooks/pre-commit", "binary\0hook");
  expect(() => installGitHook(repo.root)).toThrow(/binary/);
  expect(readFileSync(path, "utf8")).toBe("binary\0hook");
  writeFileSync(path, "echo shared");
  const link = join(repo.root, "other");
  linkSync(path, link);
  expect(() => installGitHook(repo.root)).toThrow(/linked/);
  expect(readFileSync(link, "utf8")).toBe("echo shared");
});

it("does not follow a redirected hooks directory", () => {
  const hooks = join(gitDir(), "hooks");
  const target = join(repo.root, "other");
  mkdirSync(target);
  symlinkSync(target, hooks, process.platform === "win32" ? "junction" : "dir");
  expect(() => installGitHook(repo.root)).toThrow(/linked/);
  expect(readdirSync(target)).toEqual([]);
});

it("rejects unsupported hook names, invalid thresholds and multiline or empty commands before writing", () => {
  const dir = gitDir();
  for (const options of [
    { hookType: "../config" }, { failOn: "none" }, { command: "  " }, { command: "audit\n" + HOOK_MARKER_END },
  ]) expect(() => installGitHook(repo.root, options as never)).toThrow();
  expect(readdirSync(dir)).toEqual([]);
});

it("matches staged paths for all 24 formats and their aliases without matching ordinary files", () => {
  const script = buildHookBlock({ stagedOnly: true, command: "exit 9" });
  expect(script).toContain("if git diff --cached --quiet --");
  expect(script).toContain('elif [ "$?" -eq 1 ]; then\n  (\n    exit 9\n  ) || exit $?');
  expect(script).not.toContain("exit 0");
  const paths = Array.from(script.matchAll(/'([^']+)'/g), m => m[1]!);
  const env = {
    ...process.env, HOME: repo.root, GIT_CONFIG_NOSYSTEM: "1", GIT_ATTR_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(repo.root, "no-global-config"),
    GIT_DIR: join(repo.root, ".git"), GIT_WORK_TREE: repo.root, GIT_INDEX_FILE: join(repo.root, ".git/index"),
  };
  function git(...args: string[]) {
    const result = spawnSync("git", args, { cwd: repo.root, env, stdio: "ignore" });
    expect(result.error).toBeUndefined();
    return result.status;
  }
  expect(git("init", "--template=", "--quiet")).toBe(0);
  const diff = () => git("diff", "--cached", "--quiet", "--", ...paths);
  repo.put("AGENTS.md", "unstaged");
  const unrelated = [
    "README.md", "docs/guide.md", "docs/rules.md", ".junie/notes.md", ".codebuddy/other.md",
    ".agents/rules/data.json", ".amazonq/rules-old/a.md", "docs/a.mdr.txt",
  ];
  for (const path of unrelated) repo.put(path, "ordinary");
  expect(git("add", "--", ...unrelated)).toBe(0);
  expect(diff()).toBe(0);
  if (process.platform !== "win32") {
    const shell = () => spawnSync("sh", ["-c", script + "\necho after"], { cwd: repo.root, env, encoding: "utf8" });
    expect(shell()).toMatchObject({ status: 0, stdout: "after\n" });
    expect(git("add", "AGENTS.md")).toBe(0);
    expect(shell().status).toBe(9);
  }
  const rules = [
    ...AGENT_FORMATS.map(format => format.defaultPath),
    "app/CLAUDE.md", ".agent-atlas/rules/ui.md", ".cursor/rules/use.mdc",
    "packages/.kiro/steering/nested/rule.md", ".agents/skills/build/SKILL.md",
    "app/codebuddy.md", ".codebuddy/rules/nested/ui.md", ".codebuddy/rules.md", ".hermes/SOUL.md",
    "app/AGENTS.local.md", "app/.dsh/AGENTS.md", "app/QWEN.md", ".qoder/rules/ui/a.md",
    ".lingma/rules/ui/a.md", ".comate/rules/ui/a.md", ".comate/rules/a.mdr", "app/custom.mdr",
    ".junie/AGENTS.md", ".junie/rules/ui/a.md", ".junie/guidelines/ui/a.md",
    ".augment/rules/ui/a.md", ".augment/rules/ui/a.mdc", ".augment-guidelines", ".augment-guidelines.md",
    ".kilocode/rules/ui/a.md", "app/.rules", "app/.goosehints", "app/CRUSH.md", ".amazonq/rules/ui/a.md",
    ".agents/rules/ui/a.md", ".agent/rules/ui/a.md", ".codebuddy/skills/build/SKILL.md",
  ];
  for (const path of rules) repo.put(path, "rule");
  expect(git("add", "--", ".")).toBe(0);
  expect(diff()).toBe(1);
  // Ask Git for the full match set so a single matching rule cannot mask a missing pathspec.
  expect(git("diff", "--cached", "--name-only", "-z", "--output=matched", "--", ...paths)).toBe(0);
  const matched = readFileSync(join(repo.root, "matched"), "utf8");
  expect(matched.split("\0").filter(Boolean).sort()).toEqual(rules.sort());
});
