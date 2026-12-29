/// <reference types="vitest/importMeta" />
import crypto from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { EOL } from "node:os";
import { auditRuleFiles } from "@agent-atlas/auditor";
import { appendStepSummary, formatWorkflowAnnotation, writeGitHubOutputs } from "../src/index.js";
import { cleanup, fixture, readOutputs } from "./fixtures.js";

const { it, expect, afterEach, vi } = import.meta.vitest!;
afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  cleanup();
});

const finding = auditRuleFiles([{ path: "AGENTS.md", content: "Review each change." }]).findings[0]!;

it("escapes data and properties in the correct order and emits just one command", () => {
  const command = formatWorkflowAnnotation({
    ...finding, severity: "error",
    location: { file: "app:a,b%\r\nAGENTS.md", line: 7 },
    title: "Rules: 70%,\r\ncheck",
    message: "100%: review, then\r\n::warning::%0A",
  }, "en");
  expect(command).toBe(
    "::error file=app%3Aa%2Cb%25%0D%0AAGENTS.md,line=7,title=AA-CLR-004 Rules%3A 70%25%2C%0D%0Acheck" +
    "::100%25: review, then%0D%0A::warning::%250A",
  );
});

it("translates warning titles and messages and maps info to a notice", () => {
  const warning = formatWorkflowAnnotation(finding, "zh");
  expect(warning).toBe(`::warning file=AGENTS.md,line=1,title=AA-CLR-004 ${finding.titleZh}::${finding.messageZh}`);
  expect(formatWorkflowAnnotation({ ...finding, severity: "info" })).toMatch(/^::notice /);
});

it("appends independent multiline records, retries a colliding delimiter and preserves trailing newlines", () => {
  const { env } = fixture();
  const uuid = crypto.randomUUID();
  const value = ["表格", "EOF_" + uuid, "other<<EOF", "injected=1", "EOF", ""].join("\n");
  const random = vi.spyOn(crypto, "randomUUID").mockReturnValueOnce(uuid);
  syncBuiltinESMExports();
  writeGitHubOutputs(env.GITHUB_OUTPUT, { "report-json": value, empty: "" });
  writeGitHubOutputs(env.GITHUB_OUTPUT, { count: 2, enabled: false });
  expect(random).toHaveBeenCalledTimes(5);
  const contents = fs.readFileSync(env.GITHUB_OUTPUT, "utf8");
  const ends = [...contents.matchAll(/^[\w-]+<<(EOF_[\w-]+)\r?$/gm)].map(match => match[1]);
  expect(new Set(ends).size).toBe(4);
  expect(ends).not.toContain("EOF_" + uuid);
  expect(readOutputs(env.GITHUB_OUTPUT)).toEqual({ "report-json": value, empty: "", count: "2", enabled: "false" });
});

it("validates all names before appending any records", () => {
  const { env } = fixture();
  expect(() => writeGitHubOutputs(env.GITHUB_OUTPUT, { valid: 1, "bad\nnew": 2 })).toThrow(/name/);
  expect(fs.existsSync(env.GITHUB_OUTPUT)).toBe(false);
});

function failAppend(code: string) {
  vi.spyOn(fs, "appendFileSync").mockImplementationOnce(() => {
    throw Object.assign(new Error("Simulated append failure"), { code });
  });
  syncBuiltinESMExports();
}

it("recovers from EPERM by appending UTF-8 bytes via an explicitly opened descriptor", () => {
  const { env } = fixture();
  writeGitHubOutputs(env.GITHUB_OUTPUT, { first: 1 });
  const open = vi.spyOn(fs, "openSync");
  const write = vi.spyOn(fs, "writeSync");
  const close = vi.spyOn(fs, "closeSync");
  failAppend("EPERM");
  writeGitHubOutputs(env.GITHUB_OUTPUT, { second: "测试\nline" });
  expect(open).toHaveBeenCalledWith(env.GITHUB_OUTPUT, "a");
  expect(write).toHaveBeenCalled();
  expect(close).toHaveBeenCalledWith(open.mock.results[0]!.value);
  expect(readOutputs(env.GITHUB_OUTPUT)).toEqual({ first: "1", second: "测试\nline" });
});

it("closes the fallback descriptor even when the write fails", () => {
  const { env } = fixture();
  const open = vi.spyOn(fs, "openSync");
  const close = vi.spyOn(fs, "closeSync");
  vi.spyOn(fs, "writeSync").mockImplementationOnce(() => { throw new Error("Write failed"); });
  failAppend("EPERM");
  expect(() => writeGitHubOutputs(env.GITHUB_OUTPUT, { score: 40 })).toThrow("Write failed");
  expect(close).toHaveBeenCalledWith(open.mock.results[0]!.value);
});

it("propagates unrelated filesystem failures without retrying", () => {
  const { env } = fixture();
  const open = vi.spyOn(fs, "openSync");
  failAppend("ENOSPC");
  expect(() => writeGitHubOutputs(env.GITHUB_OUTPUT, { score: 40 })).toThrow("Simulated append failure");
  expect(open).not.toHaveBeenCalled();
});

it("appends summary sections without overwriting earlier steps or doubling line endings", () => {
  const { env } = fixture();
  appendStepSummary(env.GITHUB_STEP_SUMMARY, "# Existing" + EOL);
  appendStepSummary(env.GITHUB_STEP_SUMMARY, "## 新报告");
  expect(fs.readFileSync(env.GITHUB_STEP_SUMMARY, "utf8")).toBe("# Existing" + EOL + "## 新报告" + EOL);
});
