/// <reference types="vitest/importMeta" />
import {
  evaluateRuleScope, isDirectoryScoped, matchGlob, matchGlobs, matchRuleScope, normalizeRuleFile, parseGlobs, validateGlob,
} from "../src/index.js";

const { it, expect } = import.meta.vitest!;

const cases: [string, string, boolean][] = [
  ["*.ts", "index.ts", true],
  ["*.ts", "lib/index.ts", false],
  ["**/*.md", "README.md", true],
  ["src/**/main.?", "src/main.c", true],
  ["src/**/main.?", "src/m/main.c", true],
  ["src/**/main.?", "src/domain.c", false],
  ["**/lib/**/a?.ts", "packages/lib/a1.ts", true],
  ["**/lib/**/a?.ts", "lib/a/b.ts", false],
  ["**/lib/**/a?.ts", "lib/a文.ts", true],
  ["{src,tests}/**/*.{ts,tsx}", "tests/ui/test.tsx", true],
  ["{src,tests}/**/*.{ts,tsx}", "test/ui/test.tsx", false],
  ["{src,{ui,web}}/**", "ui/assets/a.png", true],
  ["test[abc][0-9].ts", "testc8.ts", true],
  ["test[!ab].ts", "testc.ts", true],
  ["test[!ab].ts", "testa.ts", false],
  ["!**/*.test.ts", "app/main.test.ts", false],
  ["!**/*.test.ts", "app/main.ts", true],
  ["docs/", "docs/guide/setup.md", true],
  ["./docs/**/*.md", "docs\\notes.md", true],
  [".config/*.json", ".config/settings.json", true],
  ["a+b.(txt)", "aaab.txt", false],
  ["a+b.(txt)", "a+b.(txt)", true],
  ["src/**", "src2/index.ts", false],
  ["**", "a/b/c", true],
];

it.each(cases)("matches %s against %s as %s", (pattern, path, expected) => {
  expect(validateGlob(pattern)).toEqual({ valid: true });
  expect(matchGlob(pattern, path)).toBe(expected);
});

it.each(["", " ", "!", "/root/*", "../bad", "a/***", "a[", "[]", "a]", "{a}", "{a,b", "a}", "[z-a]", "{,b}", "[!]"])(
  "rejects malformed pattern %s", pattern => {
    expect(validateGlob(pattern)).toMatchObject({ valid: false, reason: expect.any(String) });
    expect(matchGlob(pattern, "index.ts")).toBe(false);
  },
);

it("keeps negations as exclusions, including lists of only negatives", () => {
  const globs = parseGlobs(["./**/*.{ts,js}, !src/generated/**", "**/*.{ts,js}", "lib\\*.md"]);
  expect(globs).toEqual(["**/*.{ts,js}", "!src/generated/**", "lib/*.md"]);
  expect(matchGlobs(globs, "src/generated/main.js")).toBe(false);
  expect(matchGlobs(globs, "src/index.ts")).toBe(true);
  expect(matchGlobs(globs, "src/other.css")).toBe(false);
  expect(matchGlobs(["!dist/**", "!cache/**"], "lib/file")).toBe(true);
  expect(matchGlobs(["!dist/**", "!cache/**"], "dist/file")).toBe(false);
});

it("avoids expanding the Cartesian product of alternatives", () => {
  const pattern = "{a,b}".repeat(40) + "*.md";
  expect(matchGlob(pattern, "a".repeat(40) + ".md")).toBe(true);
  expect(matchGlob(pattern, "a".repeat(39) + ".md")).toBe(false);
});

it.each(["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "CLAUDE.local.md", "GEMINI.md", "CODEBUDDY.md", "QWEN.md", "CRUSH.md"])(
  "inherits by complete directory segments for %s", name => {
    const doc = normalizeRuleFile({ path: "apps/web/" + name, content: "" });
    expect(matchRuleScope(doc, "apps/web/src/main.ts")).toBe(true);
    expect(matchRuleScope(doc, "apps/web2/main.ts")).toBe(false);
    expect(matchRuleScope({ ...doc, directory: "" }, "docs/intro.md")).toBe(true);
  },
);

it.each([
  ".codebuddy/rules.md", ".codebuddy/rules/guide.md", ".hermes/SOUL.md", ".dsh/AGENTS.md",
  ".junie/AGENTS.md", ".junie/guidelines/guide.md", ".kilocode/rules/test.md", ".amazonq/rules/test.md",
])("does not restrict %s to its configuration directory", path => {
  const doc = normalizeRuleFile({ path, content: "" });
  expect(evaluateRuleScope(doc, "src/main.ts")).toEqual({ matched: true, reason: "always", matchedGlobs: [] });
});

it("uses frontmatter globs relative to the project for Claude rules", () => {
  const doc = normalizeRuleFile({ path: ".claude/rules/test.md", content: "---\npaths: [src/**, !src/gen/**]\n---" });
  expect(matchRuleScope(doc, "src/file.ts")).toBe(true);
  expect(matchRuleScope(doc, "src/gen/file.ts")).toBe(false);
  expect(matchRuleScope(doc, "test/file.ts")).toBe(false);
});

const manual = normalizeRuleFile({ path: ".kiro/steering/manual.md", content: "---\ninclusion: manual\n---" });
const model = normalizeRuleFile({ path: ".windsurf/rules/context.md", content: "---\ntrigger: model_decision\n---" });
const patterns = ["src/**", "**/*.ts", "!src/generated/**"];
const miss = { matched: false, reason: "none", matchedGlobs: [] };

it("does not auto-apply manual rules, even with matching globs", () => {
  expect(matchRuleScope(manual, "src/a.ts")).toBe(false);
  expect(matchRuleScope(manual, "src/a.ts", { includeModelDecision: true })).toBe(false);
  expect(matchRuleScope(manual, "src/a.ts", { includeManual: true })).toBe(true);
  expect(matchRuleScope({ ...manual, globs: patterns }, "src/a.ts")).toBe(false);
  expect(evaluateRuleScope(manual, "src/a.ts")).toEqual({ matched: false, reason: "manual", matchedGlobs: [] });
});

it("enforces both directory and glob restrictions on opted-in manual rules", () => {
  const doc = { ...manual, format: "agents-md" as const, directory: "src", globs: ["**/*.ts", "!src/gen/**"] };
  const options = { includeManual: true };
  expect(matchRuleScope(doc, "src/main.ts", options)).toBe(true);
  expect(matchRuleScope(doc, "src/main.js", options)).toBe(false);
  expect(matchRuleScope(doc, "src/gen/main.ts", options)).toBe(false);
  expect(matchRuleScope(doc, "src2/main.ts", options)).toBe(false);
});

it("requires explicit opt-in for a model decision without a file pattern", () => {
  expect(matchRuleScope(model, "README.md")).toBe(false);
  expect(matchRuleScope(model, "README.md", { includeManual: true })).toBe(false);
  expect(matchRuleScope(model, "README.md", { includeModelDecision: true })).toBe(true);
  expect(evaluateRuleScope(model, "README.md")).toEqual({
    matched: false, reason: "model-decision", matchedGlobs: [],
  });
});

it.each(["model-decision", "glob"] as const)("explains %s matches without listing exclusions as hits", trigger => {
  const doc = { ...model, trigger, globs: patterns };
  expect(matchRuleScope(doc, "src\\main.ts")).toBe(true);
  expect(evaluateRuleScope(doc, "src\\main.ts")).toEqual({
    matched: true, reason: trigger, matchedGlobs: ["src/**", "**/*.ts"],
  });
  expect(evaluateRuleScope(doc, "docs/index.ts")).toEqual({
    matched: true, reason: trigger, matchedGlobs: ["**/*.ts"],
  });
  for (const path of ["src/generated/main.ts", "docs/main.js"]) {
    expect(matchRuleScope(doc, path, { includeModelDecision: true, includeManual: true })).toBe(false);
    expect(evaluateRuleScope(doc, path)).toEqual(miss);
  }
});

it("rejects empty glob triggers and applies exclusion-only lists without inventing positive matches", () => {
  const doc = { ...model, trigger: "glob" as const };
  expect(matchRuleScope(doc, "main.ts")).toBe(false);
  expect(evaluateRuleScope(doc, "main.ts")).toEqual(miss);
  const exclude = { ...doc, globs: ["!dist/**"] };
  expect(evaluateRuleScope(exclude, "src/a.ts")).toEqual({ matched: true, reason: "glob", matchedGlobs: [] });
  expect(evaluateRuleScope(exclude, "dist/a.ts")).toEqual(miss);
});

it("distinguishes directory inheritance from global always-on rules", () => {
  const doc = normalizeRuleFile({ path: "apps/web/CLAUDE.md", content: "" });
  expect(evaluateRuleScope(doc, "apps/web/src/main.ts")).toEqual({
    matched: true, reason: "directory", matchedGlobs: [],
  });
  expect(evaluateRuleScope(doc, "apps/web2/main.ts")).toEqual(miss);
  const global = { matched: true, reason: "always", matchedGlobs: [] };
  expect(evaluateRuleScope({ ...doc, directory: "" }, "main.ts")).toEqual(global);
  const always = { ...manual, trigger: "always" as const, globs: ["docs/**"] };
  expect(matchRuleScope(always, "main.ts")).toBe(true);
  expect(evaluateRuleScope(always, "main.ts")).toEqual(global);
});

it("treats the Agent Atlas source rules directory as global", () => {
  const doc = normalizeRuleFile({ path: ".agent-atlas/rules/base.md", content: "# Shared\nUse pnpm." });
  expect(doc.format).toBe("agents-md");
  expect(isDirectoryScoped(doc)).toBe(false);
  expect(evaluateRuleScope(doc, "src/index.ts")).toEqual({
    matched: true, reason: "always", matchedGlobs: [],
  });
});
