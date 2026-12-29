/// <reference types="vitest/importMeta" />
import { parseFrontmatter } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

it("parses scalars, comments, inline sequences, block sequences and physical lines", () => {
  const lines = [
    "---", "# note", "description: 'It''s a # test'", 'title: "Line\\nTwo"',
    "enabled: true", "number: -1.25", 'list: ["src/**", true, false, 2, "x,y", *.{ts,js}]',
    "paths:", '  - "first" # comment', "  - second", "empty: []", "---", "# Body",
  ];
  const parsed = parseFrontmatter("\uFEFF" + lines.join("\r\n"), "rules.md")!;
  expect(parsed.raw).toBe(lines.slice(0, -1).join("\n"));
  expect(parsed.data).toEqual({
    description: "It's a # test", title: "Line\nTwo", number: -1.25, enabled: true,
    list: ["src/**", true, false, 2, "x,y", "*.{ts,js}"], paths: ["first", "second"], empty: [],
  });
  expect(parsed.lineMap.get("paths")).toBe(8);
  expect(parsed).toMatchObject({ startLine: 1, endLine: 12, bodyStartLine: 13, diagnostics: [] });
});

it("protects quoted numbers, hashes and nested glob commas", () => {
  const text = '---\nname: "true"\nitems: ["x # y", \'3\', "**/*.{c,h}", foo[ab]] # comment\n---';
  expect(parseFrontmatter(text)?.data).toEqual({ name: "true", items: ["x # y", "3", "**/*.{c,h}", "foo[ab]"] });
});

it.each(["", "# Doc\n---\na: true\n---", "\n---\na: true\n---", "---separator"])(
  "requires a delimiter on line one (%s)", text => {
    expect(parseFrontmatter(text)).toBeUndefined();
  },
);

it("preserves Markdown after a missing delimiter", () => {
  const fm = parseFrontmatter("---\nname: test\n# Not lost", "doc.md")!;
  expect(fm.diagnostics[0]).toMatchObject({ file: "doc.md", line: 1, severity: "error" });
  expect(fm.bodyStartLine).toBe(1);
  expect(fm.raw).toBe("");
});

it("recovers after malformed fields and reports duplicates", () => {
  const fm = parseFrontmatter('---\ninvalid\npaths: [broken\n- orphan\nx: "open\nx: 1\nx: 2\n---', "doc.md")!;
  expect(fm.diagnostics.map(item => item.line)).toEqual([2, 3, 4, 5, 7]);
  expect(fm.data.x).toBe(2);
  expect(fm.lineMap.get("x")).toBe(7);
});

it("treats inherited property names as ordinary data", () => {
  const fm = parseFrontmatter("---\n__proto__: harmless\nconstructor: abc\n---")!;
  expect(Object.getPrototypeOf(fm.data)).toBeNull();
  expect(fm.data["__proto__"]).toBe("harmless");
});
