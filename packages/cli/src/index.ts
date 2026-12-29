import { isAbsolute, relative, resolve } from "node:path";
import {
  convertRuleFiles, normalizeRuleWorkspace, type ConversionNote, type ConvertedFile,
} from "@agent-atlas/core";
import {
  auditRuleFiles, auditRuleWorkspace, formatAuditJson, formatAuditMarkdown, formatAuditText, RULE_CATALOG,
} from "@agent-atlas/auditor";
import {
  buildScopeTopology, diffRuleFiles, formatDiffMarkdown, formatDiffText, formatSimulationMarkdown,
  formatSimulationText, formatTopologyMermaid, simulateFileScope,
} from "@agent-atlas/atlas";
import { composeTemplates, syncFromCanonical, TEMPLATE_CATALOG } from "@agent-atlas/templates";
import { agentFormat, choice, csv, DEFAULT_TARGETS, DEFAULT_TEMPLATES, help, numberOption, parseCli } from "./args.js";
import { formatBudget } from "./budget.js";
import { canonicalFiles, discoverRuleFiles, loadTargets, scanWorkspace } from "./files.js";
import { openBrowser, startUiServer, type UiServerHandle } from "./ui.js";
import { writeOutputs } from "./write.js";

export { collectExistingFiles, discoverRuleFiles } from "./files.js";
export { startUiServer, type UiServerHandle, type UiServerOptions } from "./ui.js";
export const CLI_VERSION = "0.1.0";

type Sink = ((text: string) => void) | { write(text: string): unknown };

export interface CliIo {
  stdout?: Sink;
  stderr?: Sink;
  cwd?: string | (() => string);
  env?: Readonly<Record<string, string | undefined>>;
  onUiServer?: (handle: UiServerHandle) => void | Promise<void>;
}

function line(sink: Sink, text: string) {
  const message = text.endsWith("\n") ? text : text + "\n";
  if (typeof sink === "function") sink(message);
  else sink.write(message);
}

function json(value: unknown) {
  return JSON.stringify(value, (_, item) => item instanceof Map ? Object.fromEntries(item) : item, 2);
}

function waitForShutdown(): Promise<void> {
  return new Promise(resolve => {
    function stop() {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      resolve();
    }
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

/** 0 = success, 1 = audit threshold reached, 2 = invalid usage or operational error. */
export async function runCli(argv: readonly string[], io: CliIo = {}): Promise<number> {
  const print = (text: string) => line(io.stdout ?? process.stdout, text);
  const warn = (text: string) => line(io.stderr ?? process.stderr, text);
  try {
    const parsed = parseCli(argv);
    if (parsed.action !== "run") {
      print(parsed.action === "version" ? CLI_VERSION : help());
      return 0;
    }
    const { command, positionals: args, values, format, locale } = parsed;
    const cwd = resolve(typeof io.cwd === "function" ? io.cwd() : io.cwd ?? process.cwd());
    const env = io.env ?? process.env;
    const zh = locale === "zh";
    const limits = {
      alwaysOnBudget: numberOption("always-on-budget", values["always-on-budget"]),
      maxFileTokens: numberOption("max-file-tokens", values["max-file-tokens"]),
      totalBudget: numberOption("total-budget", values["total-budget"]),
    };
    const compile = { merge: values.merge, locale, preserveMetadata: !!values["preserve-metadata"] };

    function emit(result: { files: ConvertedFile[]; notes: ConversionNote[] }) {
      if (!result.files.length) throw new Error("No rule files found.");
      const write = values.write && !values["dry-run"];
      const out = values.out ?? ".";
      if (write) writeOutputs(cwd, out, result.files);
      for (const note of result.notes) warn(zh ? note.messageZh : note.message);
      for (const file of result.files) {
        const path = out === "." ? file.path : relative(cwd, resolve(cwd, out, file.path)).replaceAll("\\", "/");
        if (write) print((zh ? "已写入 " : "Wrote ") + path);
        else print("--- " + path + " ---\n" + file.content);
      }
    }

    switch (command) {
      case "audit": {
        const minSeverity = choice("min-severity", values["min-severity"] ?? "info", ["error", "warning", "info"]);
        const fail = choice("fail-on", values["fail-on"] ?? "error", ["error", "warning", "none"]);
        const ignoreRules = values.ignore ? csv(values.ignore) : undefined;
        const { files, existingFiles } = await loadTargets(cwd, args, true);
        const report = auditRuleFiles(files, { ...limits, minSeverity, existingFiles, ignoreRules });
        const color = !values["no-color"] && env.NO_COLOR === undefined &&
          (env.FORCE_COLOR !== undefined ? env.FORCE_COLOR !== "0" : !io.stdout && !!process.stdout.isTTY);
        print(format === "json" ? formatAuditJson(report) : format === "markdown" ?
          formatAuditMarkdown(report, { locale }) : formatAuditText(report, { locale, color }));
        const { errors, warnings } = report.summary;
        return fail !== "none" && (errors > 0 || (fail === "warning" && warnings > 0)) ? 1 : 0;
      }
      case "convert": {
        const target = agentFormat(values.to);
        const { files } = await loadTargets(cwd, args);
        emit(convertRuleFiles(files, { ...compile, target }));
        break;
      }
      case "sync": {
        const targets = csv(values.targets ?? DEFAULT_TARGETS)
          .map(value => agentFormat(value, "targets"));
        const sources = args.length ? (await loadTargets(cwd, args)).files : await canonicalFiles(cwd);
        emit(syncFromCanonical(sources, { ...compile, targets, includeSyncHeader: !values["no-header"] }));
        break;
      }
      case "simulate": {
        const root = resolve(cwd, values.dir ?? ".");
        const path = args[0]!;
        const formats = values.formats ? csv(values.formats).map(value => agentFormat(value, "formats")) : undefined;
        const workspace = normalizeRuleWorkspace(await discoverRuleFiles(root));
        const result = simulateFileScope(workspace, isAbsolute(path) ? relative(root, path) : path, {
          formats, includeManual: values["include-manual"], includeModelDecision: values["include-model"],
          tokenBudget: numberOption("budget", values.budget),
        });
        print(format === "json" ? json(result) : format === "markdown" ?
          formatSimulationMarkdown(result, locale) : formatSimulationText(result, locale));
        break;
      }
      case "budget": {
        const workspace = normalizeRuleWorkspace(await discoverRuleFiles(resolve(cwd, args[0] ?? ".")));
        print(formatBudget(workspace, auditRuleWorkspace(workspace, limits).budget, format, locale));
        break;
      }
      case "graph": {
        const { files, existingFiles } = await scanWorkspace(resolve(cwd, args[0] ?? "."));
        const workspace = normalizeRuleWorkspace(files);
        const graph = buildScopeTopology(workspace, auditRuleWorkspace(workspace, { existingFiles }).findings);
        print(format === "json" ? json(graph) : formatTopologyMermaid(graph, locale));
        break;
      }
      case "diff": {
        const result = diffRuleFiles(
          await discoverRuleFiles(resolve(cwd, args[0]!)), await discoverRuleFiles(resolve(cwd, args[1]!)),
        );
        print(format === "json" ? json(result) : format === "markdown" ?
          formatDiffMarkdown(result, locale) : formatDiffText(result, locale));
        break;
      }
      case "init": {
        if (values.list) {
          print(format === "json" ? json(TEMPLATE_CATALOG) : TEMPLATE_CATALOG.map(template => [
            template.id, zh ? template.nameZh : template.name, zh ? template.descriptionZh : template.description,
          ].join("\t")).join("\n"));
          break;
        }
        emit(composeTemplates(csv(values.templates ?? DEFAULT_TEMPLATES), {
          target: agentFormat(values.to ?? "agents-md"), merge: values.merge, locale,
          projectName: values.project, packageManager: values.pm, testCommand: values.test,
        }));
        break;
      }
      case "rules":
        print(format === "json" ? json(RULE_CATALOG) : RULE_CATALOG.map(rule =>
          [rule.id, rule.severity, rule.category, zh ? rule.titleZh : rule.title].join("\t")).join("\n"));
        break;
      case "ui": {
        const handle = await startUiServer({
          cwd, rootDir: args[0], host: values.host, port: numberOption("port", values.port),
        });
        try {
          print("Agent Atlas UI " + handle.url);
          if (io.onUiServer) await io.onUiServer(handle);
          if (!values["no-open"]) openBrowser(handle.url, () => warn("Open " + handle.url + " in your browser."));
          if (io.onUiServer) return 0;
          await waitForShutdown();
        } catch (error) {
          await handle.close();
          throw error;
        }
        await handle.close();
        break;
      }
    }
    return 0;
  } catch (error) {
    warn("agent-atlas: " + (error instanceof Error ? error.message : String(error)));
    return 2;
  }
}
