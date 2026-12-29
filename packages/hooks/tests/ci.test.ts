/// <reference types="vitest/importMeta" />
import { generateCiWorkflow } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

it("generates a deterministic workflow with the pinned actions, both triggers and default budgets", () => {
  const yaml = generateCiWorkflow();
  expect(yaml).toBe(generateCiWorkflow({}));
  expect(yaml).toContain("on:\n  pull_request:\n  push:\n    branches: ['main']");
  expect(yaml).toContain("permissions:\n  contents: read\n  pull-requests: write");
  expect(yaml).toContain("    runs-on: ubuntu-latest\n    steps:");
  expect(yaml).toContain("      - uses: actions/checkout@v4\n      - uses: kenxu888/agent-atlas@v0.1.0\n        with:");
  for (const input of [
    "fail-on: error", "locale: en", "always-on-budget: 4000", "max-file-tokens: 1500",
    "total-budget: 10000", "comment-pr: true", "github-token: ${{ github.token }}",
  ]) expect(yaml).toContain("\n          " + input + "\n");
  expect(yaml.endsWith("\n")).toBe(true);
});

it("omits default path and empty rule overrides", () => {
  const yaml = generateCiWorkflow({ path: ".", ignoreRules: [] });
  expect(yaml).toBe(generateCiWorkflow());
  expect(yaml).not.toMatch(/^\s*(path|ignore-rules):/m);
});

it("quotes a custom scan path and emits the rule IDs as a single CSV input", () => {
  const yaml = generateCiWorkflow({ path: "apps/it's #1: ui", ignoreRules: ["AA-CLR-005", " AA-BUD-001 "] });
  expect(yaml).toContain("        with:\n          path: 'apps/it''s #1: ui'\n");
  expect(yaml).toContain("\n          ignore-rules: 'AA-CLR-005,AA-BUD-001'\n");
});

it.each(["", "  ", "app\nother: true", "app\r", "app\u0085", "app\u2028", "app\u2029", "app/${{ github.ref }}"])(
  "rejects blank paths and control or expression syntax in both inputs (%#)", value => {
    expect(() => generateCiWorkflow({ path: value })).toThrow(/path/);
    expect(() => generateCiWorkflow({ ignoreRules: ["AA-CONF-001", value] })).toThrow(/ignore-rules/);
  },
);

it("rejects multiple IDs in one list element and a non-array ignore list", () => {
  expect(() => generateCiWorkflow({ ignoreRules: ["AA-BUD-001,AA-BUD-002"] })).toThrow(/ignore-rules/);
  expect(() => generateCiWorkflow({ ignoreRules: "AA-BUD-001" as never })).toThrow(/ignore-rules/);
});

it("applies audit options and omits comment permissions when disabled", () => {
  const yaml = generateCiWorkflow({
    failOn: "warning", locale: "zh", branches: ["trunk", "release/**", "!release/old"],
    alwaysOnBudget: 0, maxFileTokens: 800, totalBudget: 2000, commentPr: false,
  });
  expect(yaml).toContain("branches: ['trunk', 'release/**', '!release/old']");
  expect(yaml).not.toContain("write");
  expect(yaml).not.toContain("github-token");
  expect(yaml).toContain("fail-on: warning\n          locale: zh");
  expect(yaml).toContain("always-on-budget: 0\n          max-file-tokens: 800\n          total-budget: 2000");
  expect(yaml).toContain("comment-pr: false");
});

it("escapes branch scalars, supports report-only mode and allows unfiltered pushes", () => {
  expect(generateCiWorkflow({ branches: ["feature/it's", "on", "a,b", "#test"] }))
    .toContain("branches: ['feature/it''s', 'on', 'a,b', '#test']");
  const all = generateCiWorkflow({ branches: [], failOn: "none" });
  expect(all).not.toContain("branches:");
  expect(all).toContain("fail-on: none");
});

it.each(["", "  ", "main\nother:", "main\rpush:", "line\u2028end", "${{ github.ref }}"])(
  "rejects invalid branch patterns (%#)", branch => {
    expect(() => generateCiWorkflow({ branches: [branch] })).toThrow(/branch/);
  },
);

it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("rejects invalid budget %s", value => {
  expect(() => generateCiWorkflow({ totalBudget: value })).toThrow(/budget/);
  expect(() => generateCiWorkflow({ alwaysOnBudget: value })).toThrow(/budget/);
  expect(() => generateCiWorkflow({ maxFileTokens: value })).toThrow(/budget/);
});

it("validates options supplied by JavaScript callers", () => {
  expect(() => generateCiWorkflow({ failOn: "info" as never })).toThrow(/fail-on/);
  expect(() => generateCiWorkflow({ locale: "other" as never })).toThrow(/locale/);
  expect(() => generateCiWorkflow({ commentPr: "false" as never })).toThrow(/comment-pr/);
});
