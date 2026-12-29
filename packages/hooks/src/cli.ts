import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { AGENT_FORMATS, normalizePath, type AgentFormat, type Locale } from "@agent-atlas/core";
import { checkGitHookStatus, installGitHook, uninstallGitHook } from "./git-hook.js";
import { formatDriftMarkdown, formatDriftText, inspectDrift } from "./drift.js";
import { generateCiWorkflow } from "./ci.js";

export const HOOKS_VERSION = "0.1.0";

type Output = ((text: string) => void) | { write(text: string): unknown };
export interface HooksCliIo {
  cwd?: string | (() => string);
  stdout?: Output;
  stderr?: Output;
}

const defaultTargets = "claude-md,cursor-mdc,copilot,windsurf";
const help = [
  "Usage: agent-atlas-hooks <command> [options]",
  "  install [dir] [--hook pre-commit|pre-push] [--fail-on error|warning] [--command <sh>] [--staged-only]",
  "  uninstall [dir] [--hook pre-commit|pre-push]",
  "  status [dir] [--hook pre-commit|pre-push]",
  "  drift [source...] [--targets " + defaultTargets + "] [--merge] [--preserve-metadata]",
  "        [--format text|markdown|json] [--locale en|zh]",
  "  ci-workflow [--path <dir>] [--ignore-rules <csv>] [--branches <csv>]",
  "              [--fail-on error|warning|none] [--locale en|zh] [--comment-pr | --no-comment-pr]",
  "              [--always-on-budget <n>] [--max-file-tokens <n>] [--total-budget <n>]",
  "  --help, --version",
  "Use --repo <dir> to select the repository. ci-workflow prints YAML to stdout.",
  "Exit codes: 0 success, 1 drift or inactive hook, 2 invalid arguments or operation failed.",
].join("\n");

function write(out: Output, value: string) {
  const text = value.endsWith("\n") ? value : value + "\n";
  if (typeof out === "function") out(text);
  else out.write(text);
}

const string = { type: "string" } as const;
const flag = { type: "boolean" } as const;

function csv(value: string): string[] {
  return value.split(",").map(part => part.trim());
}

function localeOf(value = "en"): Locale {
  if (value !== "en" && value !== "zh") throw new Error("Expected --locale en or zh");
  return value;
}

function runHook(command: string, args: string[], cwd: string, out: Output): number {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      repo: string, hook: string, "hook-type": string,
      "fail-on": string, command: string, "staged-only": flag,
    },
  });
  if (command !== "install" && [values.command, values["fail-on"], values["staged-only"]].some(v => v !== undefined)) {
    throw new Error("Audit options require install");
  }
  if (positionals.length > (values.repo === undefined ? 1 : 0)) throw new Error("Expected one repository directory");
  const root = resolve(cwd, values.repo ?? positionals[0] ?? ".");
  const hookType = values.hook ?? values["hook-type"] ?? "pre-commit";
  if (hookType !== "pre-commit" && hookType !== "pre-push") throw new Error("Invalid hook type");
  if (command === "install") {
    const failOn = values["fail-on"] ?? "error";
    if (failOn !== "error" && failOn !== "warning") throw new Error("Invalid hook fail-on threshold");
    const result = installGitHook(root, {
      hookType, failOn, command: values.command, stagedOnly: values["staged-only"],
    });
    write(out, "Hook installed (" + result.action + ") " + result.hookPath);
  } else if (command === "uninstall") {
    const result = uninstallGitHook(root, { hookType });
    write(out, (result.removed ? "Hook uninstalled " : "Hook not installed ") + result.hookPath);
  } else {
    const result = checkGitHookStatus(root, { hookType });
    const status = !result.installed ? "not installed" : result.executable ? "installed" : "not executable";
    write(out, "Hook " + status + " " + result.hookPath);
    if (!result.installed || !result.executable) return 1;
  }
  return 0;
}

function inside(root: string, file: string): string {
  const rel = relative(root, file);
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    throw new Error("Rule path is outside the repository");
  }
  return file;
}

function existing(root: string, path: string): string | undefined {
  try {
    return inside(root, realpathSync(inside(root, resolve(root, path))));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function defaultSources(root: string): string[] {
  const store = ".agent-atlas/rules";
  // Check each ancestor before resolving paths so a linked store is never traversed.
  for (const dir of [".agent-atlas", store]) {
    if (!lstatSync(resolve(root, dir), { throwIfNoEntry: false })?.isDirectory()) return ["AGENTS.md"];
  }
  const sources: string[] = [];
  function visit(prefix: string) {
    const dir = inside(root, realpathSync(resolve(root, prefix)));
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const path = prefix + "/" + entry.name;
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile() && /\.md$/i.test(entry.name)) sources.push(path);
    }
  }
  visit(store);
  return sources.length ? sources.sort() : ["AGENTS.md"];
}

function runDrift(args: string[], cwd: string, out: Output): number {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      repo: string, source: { ...string, multiple: true }, canonical: { ...string, multiple: true },
      targets: string, merge: flag, "preserve-metadata": flag, format: string, locale: string,
    },
  });
  const locale = localeOf(values.locale);
  const format = values.format ?? "text";
  if (!["text", "markdown", "json"].includes(format)) throw new Error("Invalid drift report format");
  const targets = csv(values.targets ?? defaultTargets).map((name): AgentFormat => {
    const target = AGENT_FORMATS.find(item => item.id === name);
    if (!target) throw new Error("Unknown agent format in --targets");
    return target.id;
  });
  const root = realpathSync(resolve(cwd, values.repo ?? "."));
  const sources = [...values.canonical ?? [], ...values.source ?? [], ...positionals];
  const files = (sources.length ? sources : defaultSources(root)).map(source => {
    const file = existing(root, source);
    if (!file) throw new Error("Missing canonical rule file " + source);
    return { path: normalizePath(relative(root, resolve(root, source))), content: readFileSync(file, "utf8") };
  });
  const report = inspectDrift(files, {
    targets, locale, merge: values.merge, preserveMetadata: values["preserve-metadata"],
  }, path => {
    const file = existing(root, path);
    return file ? readFileSync(file, "utf8") : undefined;
  });
  write(out, format === "json" ? JSON.stringify(report, null, 2)
    : format === "markdown" ? formatDriftMarkdown(report, locale) : formatDriftText(report, locale));
  return report.hasDrift ? 1 : 0;
}

function budget(value?: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new Error("Expected a non-negative integer budget");
  return Number(value);
}

function workflow(args: string[]): string {
  const { values } = parseArgs({
    args,
    options: {
      path: string, "ignore-rules": string, branches: string, "fail-on": string, locale: string, "always-on-budget": string,
      "max-file-tokens": string, "total-budget": string, "comment-pr": flag, "no-comment-pr": flag,
    },
  });
  if (values["comment-pr"] && values["no-comment-pr"]) {
    throw new Error("--comment-pr and --no-comment-pr are mutually exclusive");
  }
  const failOn = values["fail-on"];
  if (failOn !== undefined && failOn !== "error" && failOn !== "warning" && failOn !== "none") {
    throw new Error("Invalid CI fail-on threshold");
  }
  return generateCiWorkflow({
    path: values.path, ignoreRules: values["ignore-rules"]?.split(","),
    failOn, locale: localeOf(values.locale), branches: values.branches === undefined ? undefined : csv(values.branches),
    alwaysOnBudget: budget(values["always-on-budget"]), maxFileTokens: budget(values["max-file-tokens"]),
    totalBudget: budget(values["total-budget"]), commentPr: !values["no-comment-pr"],
  });
}

export async function runHooksCli(argv: readonly string[], io: HooksCliIo = {}): Promise<number> {
  const [command, ...args] = argv;
  const out = io.stdout ?? process.stdout;
  try {
    if (!command || argv.includes("--help") || argv.includes("-h")) write(out, help);
    else if (command === "--version" || command === "-v") write(out, HOOKS_VERSION);
    else if (command === "ci-workflow") write(out, workflow(args));
    else {
      const cwd = typeof io.cwd === "function" ? io.cwd() : io.cwd ?? process.cwd();
      if (command === "drift") return runDrift(args, cwd, out);
      if (command === "install" || command === "uninstall" || command === "status") {
        return runHook(command, args, cwd, out);
      }
      throw new Error("Unknown command. See --help for usage.");
    }
    return 0;
  } catch (error) {
    write(io.stderr ?? process.stderr, error instanceof Error ? error.message : "Hook command failed");
    return 2;
  }
}
