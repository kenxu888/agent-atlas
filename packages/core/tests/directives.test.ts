/// <reference types="vitest/importMeta" />
import { extractDirectives } from "../src/index.js";

const { it, expect } = import.meta.vitest!;
const read = (text: string) => extractDirectives(text, "AGENTS.md", "agents-md", 12);

it("does not join fragments of snake_case identifiers into directives", () => {
  expect(read("Use `my_npm_helper`, pn_pm, vi_test, common_js and es_m.")).toEqual([]);
  expect(read("Use `_npm`, `npm_` and `__jest__`.")).toEqual([]);
});

it("strips paired emphasis while keeping identifiers intact on the same line", () => {
  const raw = "Prefer _pnpm_ with my_npm_helper and __Vitest__ over vi_test.";
  const found = read(raw);
  expect(found.map(d => d.value)).toEqual(["pnpm", "vitest"]);
  expect(found.every(d => d.raw === raw && d.polarity === "prefer")).toBe(true);
});

it.each(["npm", "pnpm", "yarn", "bun", "uv", "pip", "poetry"])("recognizes %s with competing polarities", manager => {
  const directives = read(["Always use ", "Prefer ", "Never use ", "不要使用 ", "推荐使用 "].map(x => x + manager).join("\n"));
  expect(directives.map(d => d.polarity)).toEqual(["require", "prefer", "forbid", "forbid", "prefer"]);
  expect(directives.every(d => d.category === "package-manager" && d.value === manager)).toBe(true);
  expect(directives[0]).toMatchObject({ format: "agents-md", file: "AGENTS.md", line: 12 });
});

it.each(["vitest", "jest", "mocha", "pytest", "unittest", "go test", "cargo test"])("recognizes framework %s", name => {
  const result = read("测试必须使用 " + name.toUpperCase());
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({ category: "test-framework", value: name, polarity: "require" });
});

it("distinguishes multiple choices on one line and preserves the raw directive", () => {
  const text = "- Use `pnpm` instead of npm, avoid yarn and prefer bun.";
  const found = read(text);
  expect(found.map(d => [d.value, d.polarity])).toEqual([
    ["pnpm", "require"], ["npm", "forbid"], ["yarn", "forbid"], ["bun", "prefer"],
  ]);
  expect(found[0]?.raw).toBe(text);
  expect(new Set(found.map(d => d.id)).size).toBe(4);
  expect(read(text)).toEqual(found);
});

it("keeps the polarity of a list until a new instruction starts", () => {
  const found = read("禁用 npm、yarn 和 bun，而是使用 pnpm。Use Vitest, not Jest.");
  expect(found.map(d => [d.value, d.polarity])).toEqual([
    ["npm", "forbid"], ["yarn", "forbid"], ["bun", "forbid"], ["pnpm", "require"],
    ["vitest", "require"], ["jest", "forbid"],
  ]);
});

it("distinguishes reply and documentation language", () => {
  const found = read("始终使用简体中文回复，文档用英文。\nRespond in English.\nPrefer Japanese\n不要用日语回答");
  expect(found.map(d => [d.key, d.value, d.polarity])).toEqual([
    ["reply-language", "zh", "require"], ["doc-language", "en", "require"],
    ["reply-language", "en", "require"], ["reply-language", "ja", "prefer"],
    ["reply-language", "ja", "forbid"],
  ]);
});

it("captures indentation, quotes, modules and semicolon rules", () => {
  const found = read([
    "Use tabs, no semicolons.", "使用 2 个空格，禁止双引号。", "Prefer 4 spaces and single quotes.",
    "Use ESM, do not use CommonJS.", "必须使用分号。",
  ].join("\n"));
  expect(found.every(d => d.category === "style")).toBe(true);
  expect(found.map(d => [d.value, d.polarity])).toEqual([
    ["tabs", "require"], ["semicolons", "forbid"], ["2 spaces", "require"],
    ["double quotes", "forbid"], ["4 spaces", "prefer"], ["single quotes", "prefer"],
    ["esm", "require"], ["commonjs", "forbid"], ["semicolons", "require"],
  ]);
});

it.each([
  ["Use conventional commits", "遵循约定式提交", "git", "commit-style", "require"],
  ["Never force push", "严禁强制推送", "git", "force-push", "forbid"],
  ["No push to main", "禁止向主分支推送", "git", "push-to-main", "forbid"],
  ["Never commit secrets", "不要提交敏感信息", "security", "commit-secrets", "forbid"],
  ["Confirm before destructive commands", "执行危险命令前请先确认", "security", "destructive-commands", "require"],
])("recognizes %s in both languages", (english, chinese, category, key, polarity) => {
  const found = read(english + "\n" + chinese);
  expect(found).toHaveLength(2);
  for (const item of found) expect(item).toMatchObject({ category, key, polarity });
  expect(found[0]?.value).toBe(found[1]?.value);
});

it("ignores examples in fences, comments and unrelated names", () => {
  const found = read("```\nUse npm\n```\n~~~\nNever use bun\n~~~\n<!-- Use npm -->\nSome pnpm history\n请用中文回复");
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ value: "zh", line: 20 });
});
