import { parseArgs } from "node:util";
import { AGENT_FORMATS, type AgentFormat } from "@agent-atlas/core";

const value = (hint: string) => ({ type: "string", hint } as const);
const flag = { type: "boolean" } as const;
const integer = value("<n>");
const list = value("<csv>");
const options = {
  help: { ...flag, short: "h" }, version: { ...flag, short: "v" },
  format: value("<format>"), locale: value("en|zh"), "min-severity": value("error|warning|info"),
  "fail-on": value("error|warning|none"), ignore: list, "no-color": flag,
  "always-on-budget": integer, "max-file-tokens": integer, "total-budget": integer,
  to: value("<format>"), merge: flag, out: value("<dir>"), write: flag,
  "preserve-metadata": flag, targets: list, "dry-run": flag, "no-header": flag,
  dir: value("<dir>"), formats: list, "include-manual": flag, "include-model": flag, budget: integer,
  list: flag, templates: list, project: value("<name>"), pm: value("<manager>"), test: value("<command>"),
  port: integer, host: value("127.0.0.1|localhost|::1"), "no-open": flag,
};

export const DEFAULT_TARGETS = "claude-md,cursor-mdc,copilot,windsurf";
export const DEFAULT_TEMPLATES = "git-workflow,security-hygiene";

const report = ["format", "locale"] as const;
const limits = ["always-on-budget", "max-file-tokens", "total-budget"] as const;
const output = ["merge", "out", "write", "locale"] as const;
const commands = {
  audit: ["[target...]", 0, Infinity, [...report, ...limits, "min-severity", "fail-on", "ignore", "no-color"]],
  convert: ["<input...> --to <format>", 1, Infinity, ["to", ...output, "preserve-metadata"]],
  sync: ["[source...]", 0, Infinity, ["targets", ...output, "dry-run", "no-header", "preserve-metadata"]],
  simulate: ["<filePath>", 1, 1, [...report, "dir", "formats", "include-manual", "include-model", "budget"]],
  budget: ["[dir]", 0, 1, [...report, ...limits]],
  graph: ["[dir]", 0, 1, report],
  diff: ["<beforeDir> <afterDir>", 2, 2, report],
  init: ["", 0, 0, ["list", "format", "templates", "to", "project", "pm", "test", ...output]],
  rules: ["", 0, 0, report],
  ui: ["[dir]", 0, 1, ["port", "host", "no-open"]],
} as const satisfies Record<string, readonly [string, number, number, readonly (keyof typeof options)[]]>;

type Command = keyof typeof commands;
const formats = AGENT_FORMATS.map(info => info.id);

function reportFormats(command: Command) {
  if (command === "graph") return ["mermaid", "json"];
  if (command === "rules" || command === "budget" || command === "init") return ["text", "json"];
  return ["text", "json", "markdown"];
}

function usage(command: Command): string {
  const [args, , , keys] = commands[command];
  const lines = [("agent-atlas " + command + " " + args).trimEnd()];
  for (const key of keys) {
    if (command === "convert" && key === "to") continue;
    const option = options[key];
    const hint = key === "format" ? reportFormats(command).join("|") : option.type === "string" ? option.hint : "";
    const text = " --" + key + (hint ? " " + hint : "");
    if (lines.length === 1 || lines.at(-1)!.length + text.length > 90) lines.push("   ");
    lines[lines.length - 1] += text;
  }
  return lines.join("\n");
}

function clientFormatLines(): string[] {
  const label = "Client formats  ";
  const lines: string[] = [];
  let line = label;
  for (const [index, id] of formats.entries()) {
    const item = index === formats.length - 1 ? id : id + ",";
    if (line.length + item.length > 85) {
      lines.push(line.trimEnd());
      line = " ".repeat(label.length);
    }
    line += item + " ";
  }
  lines.push(line.trimEnd());
  return lines;
}

export function help(): string {
  return [
    "Agent Atlas  |  agent-atlas <command> [options]  |  --help (-h)  --version (-v)", "",
    ...Object.keys(commands).map(key => usage(key as Command)),
    "", ...clientFormatLines(),
    "Default sync targets  " + DEFAULT_TARGETS,
    "Default init templates  " + DEFAULT_TEMPLATES,
    "Convert, sync and init preview files until --write is supplied. --dry-run overrides --write.",
    "Exit 0 on success, 1 for audit findings at --fail-on (default error), 2 for other errors.",
  ].join("\n");
}

export function choice<T extends string>(name: string, value: string | undefined, allowed: readonly T[]): T {
  const result = allowed.find(item => item === value);
  if (!result) throw new Error("Expected --" + name + " " + allowed.join("|"));
  return result;
}

export function numberOption(name: string, value?: string): number | undefined {
  if (value === undefined) return;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error("Expected a non-negative integer for --" + name);
  }
  return Number(value);
}

export function csv(value: string): string[] {
  const items = value.split(",").map(item => item.trim());
  if (items.includes("")) throw new Error("Expected a comma-separated list of non-empty values");
  return [...new Set(items)];
}

export function agentFormat(value: string | undefined, name = "to"): AgentFormat {
  return choice(name, value, formats);
}

export function parseCli(argv: readonly string[]) {
  const { values, positionals } = parseArgs({ args: [...argv], options, allowPositionals: true });
  const name = positionals.shift();
  if (values.version) return { action: "version" } as const;
  if (values.help || !argv.length) return { action: "help" } as const;
  if (!name || !Object.hasOwn(commands, name)) throw new Error("Unknown command. See agent-atlas --help.");
  const command = name as Command;
  const [, min, max, flags] = commands[command];
  if (positionals.length < min || positionals.length > max) throw new Error("Usage: " + usage(command));
  for (const [key, value] of Object.entries(values)) {
    if (!(flags as readonly string[]).includes(key)) throw new Error("Unexpected --" + key + " for " + command);
    if (typeof value === "string" && !value.trim()) throw new Error("Missing value for --" + key);
  }
  const allowed = reportFormats(command);
  const format = choice("format", values.format ?? allowed[0], allowed);
  const locale = choice("locale", values.locale ?? "en", ["en", "zh"]);
  return { action: "run", command, values, positionals, format, locale } as const;
}
