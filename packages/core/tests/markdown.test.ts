/// <reference types="vitest/importMeta" />
import { extractFileReferences, parseMarkdown, splitSections, estimateTokens } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

it("tracks boundaries across mixed, nested and longer fences", () => {
  const text = [
    "# Top ###", "- one", "  + two", "````md", "# not a heading", "```", "## still code",
    "````", "~~~", "- code", "# skip", "~~~~", "2. three", "###### End", "last",
  ].join("\r\n");
  const sections = splitSections(text, 5);
  expect(sections).toHaveLength(2);
  expect(sections[0]).toMatchObject({ heading: "Top", level: 1, startLine: 5, endLine: 17, bulletCount: 3 });
  expect(sections[0]!.tokenCount).toBe(estimateTokens(sections[0]!.body));
  expect(sections[1]).toMatchObject({ heading: "End", level: 6, startLine: 18, endLine: 19, body: "last" });
});

it("includes nonempty preamble, empty sections and no phantom last line", () => {
  const sections = splitSections("Intro\n# A\n## B\n#no\n####### no\n");
  expect(sections.map(s => [s.level, s.startLine, s.endLine])).toEqual([[0, 1, 1], [1, 2, 2], [2, 3, 5]]);
  expect(sections[1]?.body).toBe("");
  expect(splitSections("")).toEqual([]);
});

it("extracts only project paths in source order with the file line offset", () => {
  const text = [
    "See [doc](./docs/intro.md#here), `src\\foo.ts` and `package.json`.",
    'Read [x](../a.ts "title") and [note](<notes/a b.md>)',
    "[a](https://example.org/x) [b](mailto:help) [c](#top) [d](/root) [e](//example.org)",
    "`npm test` `plain` `https://example.org` `*.md`",
    "~~~md", "[not real](code.md)", "~~~",
  ].join("\n");
  expect(extractFileReferences(text, 8)).toEqual([
    { raw: "./docs/intro.md#here", normalized: "docs/intro.md", line: 8 },
    { raw: "src\\foo.ts", normalized: "src/foo.ts", line: 8 },
    { raw: "package.json", normalized: "package.json", line: 8 },
    { raw: "../a.ts", normalized: "../a.ts", line: 9 },
    { raw: "notes/a b.md", normalized: "notes/a b.md", line: 9 },
  ]);
});

it("keeps unclosed code as body and ignores headings and references inside it", () => {
  const doc = parseMarkdown("# A\n```ts\n# B\n`test.ts`");
  expect(doc.sections).toHaveLength(1);
  expect(doc.fileRefs).toEqual([]);
  expect(doc.sections[0]?.endLine).toBe(4);
});
