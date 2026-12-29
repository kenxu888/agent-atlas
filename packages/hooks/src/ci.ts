import type { Locale } from "@agent-atlas/core";
import type { AuditOptions } from "@agent-atlas/auditor";

export interface CiWorkflowOptions extends Pick<AuditOptions, "alwaysOnBudget" | "maxFileTokens" | "totalBudget" | "ignoreRules"> {
  path?: string;
  failOn?: "error" | "warning" | "none";
  locale?: Locale;
  commentPr?: boolean;
  branches?: readonly string[];
}

function yamlString(value: string, field: string): string {
  // Expressions are interpolated by Actions even inside YAML quotes.
  if (typeof value !== "string" || !value.trim() || /[\x00-\x1f\x7f-\x9f\u2028\u2029]|\$\{\{/.test(value)) {
    throw new Error("Invalid " + field);
  }
  return "'" + value.replace(/'/g, "''") + "'";
}

function ruleId(value: string): string {
  // Accept spaces around CSV fields but never let trimming hide line breaks.
  if (typeof value !== "string" || !/^ *[A-Za-z0-9][A-Za-z0-9._-]* *$/.test(value)) {
    throw new Error("Invalid ignore-rules ID");
  }
  return value.trim();
}

export function generateCiWorkflow(options: CiWorkflowOptions = {}): string {
  const {
    path = ".", ignoreRules = [], failOn = "error", locale = "en", alwaysOnBudget = 4000, maxFileTokens = 1500,
    totalBudget = 10000, commentPr = true, branches = ["main"],
  } = options;
  if (!["error", "warning", "none"].includes(failOn)) throw new Error("Invalid CI fail-on threshold");
  if (locale !== "en" && locale !== "zh") throw new Error("Invalid CI locale");
  if (typeof commentPr !== "boolean") throw new Error("Invalid comment-pr option");
  if (!Array.isArray(ignoreRules)) throw new Error("Expected an ignore-rules list");
  for (const budget of [alwaysOnBudget, maxFileTokens, totalBudget]) {
    if (!Number.isSafeInteger(budget) || budget < 0) throw new Error("Expected a non-negative integer budget");
  }
  return [
    "name: Agent Atlas",
    "",
    "on:",
    "  pull_request:",
    "  push:",
    ...(branches.length ? ["    branches: [" + branches.map(b => yamlString(b, "branch pattern")).join(", ") + "]"] : []),
    "",
    "permissions:",
    "  contents: read",
    ...(commentPr ? ["  pull-requests: write"] : []),
    "",
    "jobs:",
    "  audit:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - uses: actions/checkout@v4",
    "      - uses: kenxu888/agent-atlas@v0.1.0",
    "        with:",
    ...(path === "." ? [] : ["          path: " + yamlString(path, "path")]),
    "          fail-on: " + failOn,
    "          locale: " + locale,
    "          always-on-budget: " + alwaysOnBudget,
    "          max-file-tokens: " + maxFileTokens,
    "          total-budget: " + totalBudget,
    ...(ignoreRules.length ? ["          ignore-rules: " + yamlString(ignoreRules.map(ruleId).join(","), "ignore-rules")] : []),
    "          comment-pr: " + commentPr,
    ...(commentPr ? ["          github-token: ${{ github.token }}"] : []),
    "",
  ].join("\n");
}
