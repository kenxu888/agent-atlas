/// <reference types="vitest/importMeta" />
import { readFileSync } from "node:fs";
import { ACTION_VERSION, parseActionInputs } from "../src/index.js";

const { it, expect } = import.meta.vitest!;
const metadata = readFileSync(new URL("../../../action.yml", import.meta.url), "utf8");

it("keeps the Marketplace description within 125 characters and selects the Node 20 bundle", () => {
  const description = /^description: "([^"\r\n]+)"\r?$/m.exec(metadata)?.[1];
  expect(description).toBeTruthy();
  expect(description!.length).toBeLessThanOrEqual(125);
  expect(metadata).toContain('name: "Agent Atlas"');
  expect(metadata).toContain('icon: "compass"');
  expect(metadata).toContain('color: "blue"');
  expect(metadata).toContain('using: "node20"');
  expect(metadata).toContain('main: "packages/action/dist/action.cjs"');
  expect(ACTION_VERSION).toBe("0.1.0");
});

it("declares the nine inputs and matches the default audit configuration", () => {
  const pairs = metadata.matchAll(/^  ([\w-]+):\r?\n    description: .*\r?\n    default: "(.*)"\r?$/gm);
  const defaults = Object.fromEntries(Array.from(pairs, ([, key, value]) => [key, value]));
  expect(defaults).toEqual({
    path: ".", locale: "en", "fail-on": "error", "always-on-budget": "4000", "max-file-tokens": "1500",
    "total-budget": "10000", "ignore-rules": "", "comment-pr": "true", "github-token": "",
  });
  expect(parseActionInputs({})).toEqual({
    path: ".", locale: "en", failOn: "error", alwaysOnBudget: 4000, maxFileTokens: 1500,
    totalBudget: 10000, ignoreRules: [], commentPr: true, githubToken: "",
  });
});

it("prioritizes the runner's hyphenated keys, trims values and normalizes rule IDs", () => {
  const first = String.fromCharCode(97);
  const second = String.fromCharCode(98);
  const inputs = parseActionInputs({
    INPUT_PATH: "  app  ", INPUT_LOCALE: " ZH ",
    "INPUT_FAIL-ON": " warning ", INPUT_FAIL_ON: "none",
    "INPUT_ALWAYS-ON-BUDGET": " 42 ", INPUT_ALWAYS_ON_BUDGET: "9",
    "INPUT_MAX-FILE-TOKENS": "10", INPUT_MAX_FILE_TOKENS: "8",
    "INPUT_TOTAL-BUDGET": "120", INPUT_TOTAL_BUDGET: "900",
    "INPUT_IGNORE-RULES": " AA-BUD-001, ,aa-clr-005,AA-BUD-001 ", INPUT_IGNORE_RULES: "AA-HYG-001",
    "INPUT_COMMENT-PR": " FALSE ", INPUT_COMMENT_PR: "true",
    "INPUT_GITHUB-TOKEN": first, INPUT_GITHUB_TOKEN: second, GITHUB_TOKEN: second,
  });
  expect(inputs).toEqual({
    path: "app", locale: "zh", failOn: "warning", alwaysOnBudget: 42, maxFileTokens: 10,
    totalBudget: 120, ignoreRules: ["AA-BUD-001", "AA-CLR-005"], commentPr: false, githubToken: first,
  });
});

it("accepts underscore aliases, explicit zero budgets and the environment fallback", () => {
  const value = String.fromCharCode(99);
  expect(parseActionInputs({
    INPUT_FAIL_ON: "none", INPUT_ALWAYS_ON_BUDGET: "0", INPUT_MAX_FILE_TOKENS: "20", INPUT_TOTAL_BUDGET: "30",
    INPUT_IGNORE_RULES: "AA-CLR-004", INPUT_COMMENT_PR: "0", INPUT_GITHUB_TOKEN: " ", GITHUB_TOKEN: value,
  })).toMatchObject({
    failOn: "none", alwaysOnBudget: 0, maxFileTokens: 20, totalBudget: 30,
    ignoreRules: ["AA-CLR-004"], commentPr: false, githubToken: value,
  });
});

it.each(["", " ", "-1", "1.5", "40tokens", "Infinity", "1e3", "0x10", "9007199254740992"])(
  "falls back for invalid budget %j and unknown locale or threshold", input => {
    expect(parseActionInputs({
      INPUT_ALWAYS_ON_BUDGET: input, INPUT_MAX_FILE_TOKENS: input, INPUT_TOTAL_BUDGET: input,
      INPUT_FAIL_ON: "unknown", INPUT_LOCALE: "unknown",
    })).toMatchObject({ alwaysOnBudget: 4000, maxFileTokens: 1500, totalBudget: 10000, failOn: "error", locale: "en" });
  },
);
