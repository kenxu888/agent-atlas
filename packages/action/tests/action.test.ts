/// <reference types="vitest/importMeta" />
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import type { AuditReport } from "@agent-atlas/auditor";
import { runAction } from "../src/index.js";
import { cleanup, fixture, readOutputs } from "./fixtures.js";

const { it, expect, afterEach } = import.meta.vitest!;
afterEach(cleanup);

async function runBundle(env: NodeJS.ProcessEnv) {
  const worker = new Worker(new URL("../dist/action.cjs", import.meta.url), {
    env, stdout: true, stderr: true, execArgv: [],
  });
  let stdout = "";
  let stderr = "";
  worker.stdout.setEncoding("utf8").on("data", text => { stdout += text; });
  worker.stderr.setEncoding("utf8").on("data", text => { stderr += text; });
  const [status] = await once(worker, "exit");
  return { status, stdout, stderr };
}

it.each([
  ["error", "error", 1], ["warning", "error", 1], ["none", "error", 0],
  ["error", "warning", 0], ["warning", "warning", 1], ["none", "warning", 0],
  ["warning", "info", 0],
] as const)("applies fail-on %s to a single %s while still producing the report", async (threshold, severity, code) => {
  const content = {
    warning: "Review the changed files carefully.",
    error: "Run npm test.",
    info: "Run npm test.\n[Missing](absent.md)",
  }[severity];
  const { env } = fixture({ "AGENTS.md": content });
  const logs: string[] = [];
  const result = await runAction({
    env: { ...env, "INPUT_FAIL-ON": threshold, "INPUT_ALWAYS-ON-BUDGET": severity === "error" ? "1" : "4000" },
    log: line => logs.push(line),
  });
  expect(result).toBe(code);
  const outputs = readOutputs(env.GITHUB_OUTPUT);
  expect(outputs[severity + "s"]).toBe("1");
  expect(JSON.parse(outputs["report-json"]!).summary.totalFindings).toBe(1);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatch(new RegExp("^::" + (severity === "info" ? "notice" : severity) + " file=AGENTS.md,"));
  expect(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8")).toContain("Agent Atlas audit");
});

it("keeps all declared outputs consistent with the JSON report, including conflicts and budgets", async () => {
  const { env } = fixture({
    "AGENTS.md": "Use npm.\nRun npm test.",
    "CLAUDE.md": "Use pnpm for installation.",
  });
  const logs: string[] = [];
  const code = await runAction({
    env: { ...env, "INPUT_MAX-FILE-TOKENS": "1", "INPUT_TOTAL-BUDGET": "2" },
    log: line => logs.push(line),
  });
  expect(code).toBe(1);
  const outputs = readOutputs(env.GITHUB_OUTPUT);
  const report: AuditReport = JSON.parse(outputs["report-json"]!);
  expect(report.conflicts).toMatchObject([{ ruleId: "AA-CONF-001" }]);
  expect(report.summary).toMatchObject({ errors: 1, warnings: 3, infos: 0 });
  expect(report.budget).toMatchObject({ overTotal: true, totalBudget: 2, maxFileTokens: 1 });
  expect(logs).toHaveLength(report.findings.length);
  expect(outputs).toEqual({
    score: String(report.score), grade: report.grade, errors: "1", warnings: "3", infos: "0", conflicts: "1",
    "always-on-tokens": String(report.budget.alwaysOnTokens), "total-tokens": String(report.budget.totalTokens),
    "report-json": JSON.stringify(report, null, 2),
  });
  const metadata = readFileSync(new URL("../../../action.yml", import.meta.url), "utf8");
  const section = metadata.split("outputs:")[1]!.split("runs:")[0]!;
  expect([...section.matchAll(/^  ([\w-]+):\r?$/gm)].map(match => match[1])).toEqual(Object.keys(outputs));
  const markdown = readFileSync(env.GITHUB_STEP_SUMMARY, "utf8");
  expect(markdown).toContain("## Token budget");
  expect(markdown).not.toContain("No AI agent rule files found");
  expect(markdown).toContain("| Scope | Used | Limit |");
  expect(markdown).toContain(`| Always-on | ${report.budget.alwaysOnTokens} | 4000 |`);
  expect(markdown).toContain(`| Largest file | ${Math.max(...report.budget.oversizedFiles.map(item => item.tokens))} | 1 |`);
  expect(markdown).toContain(`| Total | ${report.budget.totalTokens} | 2 |`);
});

it("applies ignored IDs to scoring, findings, annotations and the gate", async () => {
  const { env } = fixture({ "AGENTS.md": "No runnable checks." });
  const logs: string[] = [];
  const code = await runAction({
    env: {
      ...env, INPUT_FAIL_ON: "warning", INPUT_ALWAYS_ON_BUDGET: "1", INPUT_IGNORE_RULES: "AA-CLR-004, AA-BUD-001",
    },
    log: line => logs.push(line),
  });
  expect(code).toBe(0);
  expect(logs).toEqual([]);
  expect(readOutputs(env.GITHUB_OUTPUT)).toMatchObject({ score: "100", grade: "A", warnings: "0", errors: "0" });
});

it("limits the displayed findings without losing JSON entries or annotations", async () => {
  const { env } = fixture({ "AGENTS.md": "Run npm test.\n" + "Write clean code.\n".repeat(24) });
  const logs: string[] = [];
  await runAction({ env: { ...env, INPUT_LOCALE: "zh" }, log: line => logs.push(line) });
  expect(logs).toHaveLength(24);
  const report = JSON.parse(readOutputs(env.GITHUB_OUTPUT)["report-json"]!);
  expect(report.findings).toHaveLength(24);
  const markdown = readFileSync(env.GITHUB_STEP_SUMMARY, "utf8");
  expect(markdown).toContain("未展示的发现项 4");
  expect(markdown).toContain("| 范围 | 已使用 | 上限 |");
  expect(markdown).toContain("| 最大单文件 |");
  expect(markdown).toContain("| 总计 |");
});

it("allows an empty workspace and missing optional runner files", async () => {
  const { root } = fixture();
  expect(await runAction({ env: { GITHUB_WORKSPACE: root, INPUT_FAIL_ON: "warning" } })).toBe(0);
});

it.each([
  ["en", "No AI agent rule files found in the scanned directory.", "## Token budget"],
  ["zh", "扫描目录下未发现任何 AI Agent 规则文件。", "## Token 预算"],
])("explains empty scans in %s and writes all outputs without failing the gate", async (locale, message, table) => {
  const { env } = fixture();
  const logs: string[] = [];
  const code = await runAction({
    env: { ...env, INPUT_LOCALE: locale, "INPUT_FAIL-ON": "warning" },
    log: line => logs.push(line),
  });
  expect(code).toBe(0);
  expect(logs).toEqual([]);
  const outputs = readOutputs(env.GITHUB_OUTPUT);
  expect(outputs).toEqual({
    score: "100", grade: "A", errors: "0", warnings: "0", infos: "0", conflicts: "0",
    "always-on-tokens": "0", "total-tokens": "0", "report-json": expect.any(String),
  });
  expect(JSON.parse(outputs["report-json"]!)).toMatchObject({
    summary: { fileCount: 0, totalFindings: 0 }, findings: [], conflicts: [],
  });
  const markdown = readFileSync(env.GITHUB_STEP_SUMMARY, "utf8");
  expect(markdown).toContain(message);
  expect(markdown).toContain(table);
});

it("runs the standalone CommonJS entry point and flushes all outputs before exiting", async () => {
  const { env } = fixture({ "AGENTS.md": "Review all changes." });
  const result = await runBundle({ ...env, "INPUT_FAIL-ON": "warning", INPUT_LOCALE: "zh" });
  expect(result.stderr).toBe("");
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("::warning file=AGENTS.md,line=1,title=AA-CLR-004");
  expect(readOutputs(env.GITHUB_OUTPUT).warnings).toBe("1");
  expect(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8")).toContain("Agent Atlas 审计报告");
});

it("audits new rule paths and excludes ordinary Markdown in the standalone bundle", async () => {
  const paths = [".rules", ".goosehints", "SOUL.md", "CODEBUDDY.md", ".dsh/AGENTS.md", ".comate/rules/a.mdr"];
  const { env } = fixture(Object.fromEntries([...paths, "README.md", "docs/guide.md"].map(path => [path, "Run npm test."])));
  const result = await runBundle({ ...env, INPUT_FAIL_ON: "none" });
  expect(result.status).toBe(0);
  const report: AuditReport = JSON.parse(readOutputs(env.GITHUB_OUTPUT)["report-json"]!);
  expect(report.summary.fileCount).toBe(paths.length);
});

it("returns a single workflow error without a stack trace on invalid scan paths", async () => {
  const { env } = fixture();
  const result = await runBundle({ ...env, INPUT_PATH: "..", INPUT_FAIL_ON: "none" });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe("::error::Scan path is outside the workspace.");
});
