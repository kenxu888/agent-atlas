import { isUtf8 } from "node:buffer";
import { randomUUID } from "node:crypto";
import {
  chmodSync, closeSync, fchmodSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync,
  statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

export const HOOK_MARKER_START = "# >>> agent-atlas-hook >>>";
export const HOOK_MARKER_END = "# <<< agent-atlas-hook <<<";
export type HookType = "pre-commit" | "pre-push";

export interface HookOptions {
  hookType?: HookType;
}

export interface HookInstallOptions extends HookOptions {
  failOn?: "error" | "warning";
  /** A trusted, single-line shell command. */
  command?: string;
  stagedOnly?: boolean;
}

interface HookLocation {
  hookType: HookType;
  hookPath: string;
}

export interface HookStatusResult extends HookLocation {
  exists: boolean;
  installed: boolean;
  executable: boolean;
}

export interface HookInstallResult extends HookLocation {
  action: "created" | "appended" | "updated" | "unchanged";
  changed: boolean;
}

export interface HookUninstallResult extends HookLocation {
  removed: boolean;
  deleted: boolean;
}

function optionalText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

// Read only local settings. A quoted path can contain spaces and comment characters.
function localConfig(config: string) {
  let section = "";
  let worktreeConfig = false;
  let path: string | undefined;
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("[")) {
      section = /^\[\s*(\w+)\s*\]\s*(?:[#;].*)?$/.exec(line)?.[1]?.toLowerCase() ?? "";
    }
    if (section === "extensions" && /^worktreeConfig\b/i.test(line)) {
      worktreeConfig = /^worktreeConfig(?:\s*=\s*(?:true|yes|on|1))?\s*(?:[#;].*)?$/i.test(line);
    }
    if (section !== "core" || !/^hooksPath\s*=/i.test(line)) continue;
    const value = line.slice(line.indexOf("=") + 1).trim();
    const match = /^(?:"((?:[^"\\]|\\.)*)"|([^"#;]*?))\s*(?:[#;].*)?$/.exec(value);
    path = match?.[1]?.replace(/\\(["\\])/g, "$1") ?? match?.[2];
    if (!path || path.includes("\0") || path.startsWith("~") || path.includes("%(prefix)")) {
      throw new Error("Invalid or unsupported local core.hooksPath");
    }
  }
  return { path, worktreeConfig };
}

export function resolveGitHooksDir(repoDir: string): string {
  const root = resolve(repoDir);
  const dotGit = join(root, ".git");
  const entry = statSync(dotGit, { throwIfNoEntry: false });
  if (!entry) throw new Error("Not a Git repository (missing .git)");
  let gitDir = dotGit;
  if (entry.isFile()) {
    const pointer = /^gitdir:[ \t]*([^\r\n]+)$/i.exec(readFileSync(dotGit, "utf8").trim());
    if (!pointer?.[1]) throw new Error("Invalid .git worktree pointer");
    gitDir = resolve(root, pointer[1]);
  }
  const common = optionalText(join(gitDir, "commondir"))?.trim();
  if (common === "" || (common && /[\r\n]/.test(common))) throw new Error("Invalid Git commondir");
  const commonDir = common ? resolve(gitDir, common) : gitDir;
  if (!statSync(commonDir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error("Missing Git metadata directory");
  }
  const config = localConfig(optionalText(join(commonDir, "config")) ?? "");
  const local = config.worktreeConfig ? localConfig(optionalText(join(gitDir, "config.worktree")) ?? "") : undefined;
  const custom = local?.path ?? config.path;
  // Git runs both supported hooks from the worktree root.
  return custom ? resolve(root, custom) : join(commonDir, "hooks");
}

const rulePatterns = [
  "AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "CLAUDE.local.md", "GEMINI.md", "SKILL.md",
  ".cursorrules", ".windsurfrules", ".clinerules", "copilot-instructions.md", "*.instructions.md", "*.mdc",
  "CODEBUDDY.md", ".codebuddy/rules.md", "SOUL.md", ".hermes/SOUL.md", "AGENTS.local.md", ".dsh/AGENTS.md",
  "QWEN.md", "*.mdr", ".junie/guidelines.md", ".junie/AGENTS.md", ".augment/rules/**/*.mdc",
  ".augment-guidelines", ".augment-guidelines.md", ".rules", ".goosehints", "CRUSH.md",
  ...[
    ".agent-atlas/rules", ".cursor/rules", ".claude/rules", ".github/instructions", ".windsurf/rules",
    ".clinerules", ".roo/rules", ".agents/rules", ".agent/rules", ".trae/rules", ".kiro/steering",
    ".codebuddy/rules", ".qoder/rules", ".lingma/rules", ".comate/rules", ".junie/rules", ".junie/guidelines",
    ".augment/rules", ".kilocode/rules", ".amazonq/rules",
  ].map(dir => dir + "/**/*.md"),
];

export function buildHookBlock(options: HookInstallOptions = {}): string {
  const { failOn = "error", stagedOnly = false } = options;
  if (failOn !== "error" && failOn !== "warning") throw new Error("Invalid hook fail-on threshold");
  const command = options.command ?? "npx --no-install agent-atlas audit --fail-on " + failOn;
  if (!command.trim() || /[\r\n\0]/.test(command)) throw new Error("Expected a single-line hook command");
  // Keep the closing parenthesis on its own line even if the command ends in a shell comment.
  const indent = stagedOnly ? "  " : "";
  const audit = ["(", "  " + command, ") || exit $?"].map(line => indent + line);
  const lines = [HOOK_MARKER_START];
  if (stagedOnly) {
    // Git pathspecs also handle renames, deletions and filenames containing newlines.
    // A clean index skips only this block so later user commands still run.
    const paths = rulePatterns.map(pattern => "':(glob,icase)**/" + pattern + "'").join(" \\\n    ");
    lines.push("if git diff --cached --quiet -- \\", "    " + paths, "then", "  :",
      'elif [ "$?" -eq 1 ]; then', ...audit, "else", "  exit 1", "fi");
  } else {
    lines.push(...audit);
  }
  return [...lines, HOOK_MARKER_END].join("\n");
}

// Record ownership of a separator added to a previously unterminated last line.
const addedNewline = "# agent-atlas added the preceding newline";

function findBlock(content: string) {
  const markers = [...content.matchAll(/(?<=^|\n)# [^\n]*?(?=\r?\n|$)/g)].filter(
    ([line]) => line === HOOK_MARKER_START || line === HOOK_MARKER_END,
  );
  if (!markers.length) return undefined;
  const [start, end] = markers;
  if (markers.length !== 2 || start?.[0] !== HOOK_MARKER_START || end?.[0] !== HOOK_MARKER_END) {
    throw new Error("Malformed or duplicate Agent Atlas hook markers");
  }
  const from = start.index!;
  const to = end.index! + HOOK_MARKER_END.length;
  const firstLine = content.slice(from + HOOK_MARKER_START.length, to).split(/\r?\n/, 2)[1];
  return { from, to, joined: firstLine === addedNewline };
}

function readHook(repoDir: string, { hookType = "pre-commit" }: HookOptions) {
  if (hookType !== "pre-commit" && hookType !== "pre-push") throw new Error("Invalid hook type");
  const hookPath = join(resolveGitHooksDir(repoDir), hookType);
  const location = { hookType, hookPath };
  if (lstatSync(dirname(hookPath), { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error("Refusing a linked Git hooks directory");
  }
  const stat = lstatSync(hookPath, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error("Refusing a linked or non-file Git hook");
  const bytes = stat && readFileSync(hookPath);
  if (bytes && (!isUtf8(bytes) || bytes.includes(0))) throw new Error("Refusing a binary Git hook");
  const content = bytes?.toString("utf8") ?? "";
  return { location, stat, content, block: findBlock(content) };
}

type HookFile = ReturnType<typeof readHook>;

function assertUnchanged({ location, stat, content }: HookFile) {
  const current = lstatSync(location.hookPath);
  if (!stat || current.ino !== stat.ino || current.dev !== stat.dev || current.nlink !== 1 ||
      current.mode !== stat.mode || !readFileSync(location.hookPath).equals(Buffer.from(content))) {
    throw new Error("Git hook changed during update");
  }
}

// Stage changes next to the original so a write failure cannot truncate a user's hook.
function replaceHook(file: HookFile, content: string, mode: number) {
  const { hookPath } = file.location;
  const temp = hookPath + "." + randomUUID();
  const fd = openSync(temp, "wx", mode);
  try {
    try {
      writeFileSync(fd, content);
      fchmodSync(fd, mode);
    } finally {
      closeSync(fd);
    }
    assertUnchanged(file);
    renameSync(temp, hookPath);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}

export function checkGitHookStatus(repoDir: string, options: HookOptions = {}): HookStatusResult {
  const { location, stat, block } = readHook(repoDir, options);
  return {
    ...location, exists: !!stat, installed: !!block,
    executable: !!stat && (process.platform === "win32" || (stat.mode & 0o111) !== 0),
  };
}

export function installGitHook(repoDir: string, options: HookInstallOptions = {}): HookInstallResult {
  const file = readHook(repoDir, options);
  const { location, stat, content, block } = file;
  const { hookPath } = location;
  let snippet = buildHookBlock(options);
  if (!stat) {
    mkdirSync(dirname(hookPath), { recursive: true });
    writeFileSync(hookPath, "#!/bin/sh\n" + snippet + "\n", { flag: "wx", mode: 0o755 });
    chmodSync(hookPath, 0o755);
    return { ...location, action: "created", changed: true };
  }
  const joined = block?.joined ?? (content.length > 0 && !content.endsWith("\n"));
  if (joined) snippet = snippet.replace(HOOK_MARKER_START, HOOK_MARKER_START + "\n" + addedNewline);
  const next = block
    ? content.slice(0, block.from) + snippet + content.slice(block.to)
    : content + (joined ? "\n" : "") + snippet + "\n";
  const mode = stat.mode & 0o777;
  const executable = process.platform === "win32" ? mode : mode | 0o100;
  if (next === content && executable === mode) return { ...location, action: "unchanged", changed: false };
  replaceHook(file, next, executable);
  return { ...location, action: block ? "updated" : "appended", changed: true };
}

export function uninstallGitHook(repoDir: string, options: HookOptions = {}): HookUninstallResult {
  const file = readHook(repoDir, options);
  const { location, stat, content, block } = file;
  if (!stat || !block) return { ...location, removed: false, deleted: false };
  const before = content.slice(0, block.from);
  const after = content.slice(block.to).replace(/^\r?\n/, "");
  const remaining = (block.joined && !after ? before.replace(/\n$/, "") : before) + after;
  const deleted = !remaining || /^#!\/bin\/sh(?:\r?\n)?$/.test(remaining);
  if (deleted) {
    assertUnchanged(file);
    unlinkSync(location.hookPath);
  } else replaceHook(file, remaining, stat.mode & 0o777);
  return { ...location, removed: true, deleted };
}
