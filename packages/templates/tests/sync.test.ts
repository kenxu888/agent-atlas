/// <reference types="vitest/importMeta" />
import {
  AGENT_FORMATS, convertRuleFiles, estimateTokens, normalizeRuleFile, normalizeRuleWorkspace,
  type RuleFileInput,
} from "@agent-atlas/core";
import { computeContentHash, extractSyncHeaderHash, parseSyncHeader, syncFromCanonical } from "../src/index.js";

const { it, expect } = import.meta.vitest!;
const targets = AGENT_FORMATS.map(info => info.id);
const canonical = { path: "AGENTS.md", content: "# Build checks\n\nRun `npm test`.\n覆盖失败路径。\n" };

it.each([
  ["", "4fd0bfc1"],
  ["hello", "249a654d"],
  ["foobar", "72ad2699"],
  ["21 lines", "0d58504c"],
  ["é中文🌏", "477cddbf"],
  ["\ud800", "f9350451"],
])("computes the folded UTF-8 FNV-1a vector for %j", (input, expected) => {
  expect(computeContentHash(input!)).toBe(expected);
});

it("hashes the original text including line endings and trailing whitespace", () => {
  const variants = ["one\ntwo", "one\r\ntwo", "one\ntwo ", "one\ntwo\n"];
  expect(new Set(variants.map(computeContentHash)).size).toBe(variants.length);
  expect(computeContentHash("hello")).toBe(computeContentHash("hel" + "lo"));
});

it("compiles AGENTS.md to all 24 clients deterministically with exact final token totals", () => {
  const plan = syncFromCanonical([canonical], { targets });
  expect(plan).toEqual(syncFromCanonical([canonical], { targets }));
  expect(plan.files).toHaveLength(24);
  expect(plan.files.map(file => file.format)).toEqual(targets);
  expect(new Set(plan.files.map(file => file.path)).size).toBe(targets.length);
  expect(plan.sourceFiles).toEqual(["AGENTS.md"]);
  expect(plan.sourceHash).toBe(computeContentHash(canonical.content));
  const parsed = normalizeRuleWorkspace(plan.files.map(({ path, content }) => ({ path, content })));
  expect(parsed.diagnostics).toEqual([]);
  expect(parsed.docs.map(doc => doc.format)).toEqual(targets);
  expect(plan.totalTokens).toBe(parsed.totalTokens);
  const header = "<!-- agent-atlas-sync source=AGENTS.md hash=" + plan.sourceHash + " -->";
  for (const [i, file] of plan.files.entries()) {
    const doc = parsed.docs[i]!;
    expect(doc.body).toBe(header + "\n" + canonical.content);
    expect(doc.title).toBe("Build checks");
    expect(file.sourceHash).toBe(plan.sourceHash);
    expect(parseSyncHeader(file.content)).toEqual({ sources: ["AGENTS.md"], hash: plan.sourceHash });
    expect(extractSyncHeaderHash(file.content)).toBe(file.sourceHash);
    expect(file.tokens).toBe(estimateTokens(file.content));
    expect(file.content).not.toContain("agent-atlas {");
  }
});

const scoped: RuleFileInput = {
  path: ".agent-atlas/rules/client.md",
  content: '---\ndescription: "UI checks"\nglobs: ["src/**/*.{ts,tsx}", "!src/vendor/**"]\n---\n# Frontend\nRun UI tests.',
};

it("keeps AGENTS.md stable on repeat sync and refreshes its banner only after an edit", () => {
  const first = syncFromCanonical([canonical], { targets });
  const saved = first.files.find(file => file.path === canonical.path)!;
  expect(syncFromCanonical([saved], { targets })).toEqual(first);
  const edit = { ...saved, content: saved.content + "Review changes.\n" };
  const refreshed = syncFromCanonical([edit], { targets });
  expect(refreshed.sourceHash).not.toBe(first.sourceHash);
  expect(refreshed.sourceHash).toBe(computeContentHash(canonical.content + "Review changes.\n"));
  for (const file of refreshed.files) {
    expect(file.content.match(/agent-atlas-sync/g)).toHaveLength(1);
    expect(extractSyncHeaderHash(file.content)).toBe(refreshed.sourceHash);
  }
});

it.each(["\n", " \t\n\n"])("ignores formatter spacing %j between YAML and a banner on repeat sync", gap => {
  const source = {
    path: ".windsurf/rules/ui.md",
    content: '---\ntrigger: always_on\nglobs: []\ndescription: ""\n---\n# UI\nCheck focus.\n',
  };
  const options = { targets: ["windsurf"] } as const;
  const first = syncFromCanonical([source], options);
  const saved = first.files[0]!;
  const content = saved.content.replace("---\n<!--", "---\n" + gap + "<!--");
  expect(content).not.toBe(saved.content);
  expect(parseSyncHeader(content)).toEqual({ sources: [source.path], hash: first.sourceHash });
  expect(extractSyncHeaderHash(content)).toBe(first.sourceHash);
  const again = syncFromCanonical([{ path: saved.path, content }], options);
  expect(again).toEqual(first);
  expect(again.files[0]!.content.match(/agent-atlas-sync/g)).toHaveLength(1);
});

it("omits only the leading banner, retaining original YAML bytes and sample comments in the body", () => {
  const yaml = "\uFEFF---\r\ntrigger: always_on\r\n---\r\n";
  const banner = "<!-- agent-atlas-sync source=AGENTS.md hash=249a654d -->\r\n";
  const body = "# Example\r\n```md\r\n" + banner + "```\r\n";
  const file = { path: ".windsurf/rules/demo.md", content: yaml + "\r\n \t\r\n" + banner + body };
  expect(parseSyncHeader(file.content)).toEqual({ sources: ["AGENTS.md"], hash: "249a654d" });
  const clean = syncFromCanonical([file], { targets: ["agents-md"], includeSyncHeader: false });
  expect(clean.sourceHash).toBe(computeContentHash(yaml + body));
  expect(clean.files[0]!.content).toBe(body.replace(/\r\n/g, "\n"));
  expect(extractSyncHeaderHash(clean.files[0]!.content)).toBeUndefined();
});

it.each(AGENT_FORMATS.filter(info => info.supportsGlobs))(
  "leaves $id frontmatter first and keeps the banner readable after a line-ending change", ({ id }) => {
    const result = syncFromCanonical([scoped], { targets: [id], preserveMetadata: true });
    const file = result.files[0]!;
    expect(file.content.startsWith("---\n")).toBe(true);
    const parsed = normalizeRuleFile({ path: file.path, content: file.content });
    expect(parsed).toMatchObject({
      format: id, trigger: "glob", globs: ["src/**/*.{ts,tsx}", "!src/vendor/**"], diagnostics: [],
    });
    expect(parsed.body.startsWith("<!-- agent-atlas-sync ")).toBe(true);
    expect(parsed.frontmatter!.raw).not.toContain("agent-atlas-sync");
    expect(extractSyncHeaderHash("\uFEFF" + file.content.replace(/\n/g, "\r\n"))).toBe(result.sourceHash);
  },
);

it.each(["cursor-mdc", "antigravity"] as const)(
  "keeps the globs of a canonical AGENTS.md when syncing to %s", target => {
    const source = { ...scoped, path: ".agent-atlas/rules/AGENTS.md" };
    const plan = syncFromCanonical([source], { targets: [target] });
    const { path, content } = plan.files[0]!;
    expect(normalizeRuleFile({ path, content })).toMatchObject({
      format: target, trigger: "glob", globs: ["src/**/*.{ts,tsx}", "!src/vendor/**"], diagnostics: [],
    });
    expect(parseSyncHeader(content)).toEqual({ sources: [source.path], hash: plan.sourceHash });
  },
);

it.each(["", "---\ndescription: Review changes\n---\n"])(
  "keeps the native skill trigger without scope fields in the canonical store (%#)", header => {
    const source = { path: ".agent-atlas/rules/review/SKILL.md", content: header + "# Review\nCheck changes." };
    const plan = syncFromCanonical([source], { targets: ["antigravity"] });
    expect(normalizeRuleFile(plan.files[0]!).trigger).toBe("model-decision");
  },
);

it("infers triggers inside the canonical store while respecting explicit source formats", () => {
  const source = { path: ".agent-atlas\\rules\\ui.md", content: "---\ntrigger: manual\n---\n# UI\nCheck focus." };
  const options = { targets: ["qoder"] } as const;
  const inferred = syncFromCanonical([source], options);
  expect(normalizeRuleFile(inferred.files[0]!)).toMatchObject({ trigger: "manual", diagnostics: [] });
  const explicit = syncFromCanonical([{ ...source, format: "agents-md" }], options);
  expect(normalizeRuleFile(explicit.files[0]!)).toMatchObject({ trigger: "always", globs: [] });
});

it("handles multiple canonical files as global rules in the rule store and deduplicates target clients", () => {
  const inputs = [
    { path: ".agent-atlas/rules/base.md", content: "# Base\nReview all edits." },
    { path: ".agent-atlas/rules/tests.md", content: "# Tests\nRun tests." },
  ];
  const split = syncFromCanonical(inputs, { targets: ["windsurf", "windsurf", "cursor-mdc"] });
  expect(split.sourceFiles).toEqual(inputs.map(file => file.path));
  expect(split.files.map(file => file.format)).toEqual(["windsurf", "windsurf", "cursor-mdc", "cursor-mdc"]);
  for (const file of split.files) {
    expect(normalizeRuleFile(file)).toMatchObject({ trigger: "always", globs: [] });
    expect(file.content).toContain("source=.agent-atlas/rules/base.md,.agent-atlas/rules/tests.md ");
    expect(extractSyncHeaderHash(file.content)).toBe(split.sourceHash);
  }
  const merged = syncFromCanonical(inputs, { targets: ["windsurf"], merge: true, locale: "zh" });
  expect(merged.sourceHash).toBe(split.sourceHash);
  expect(merged.files).toHaveLength(1);
  expect(merged.files[0]!.content).toContain(inputs.map(input => input.content).join("\n\n"));
  expect(merged.files[0]!.content.match(/agent-atlas-sync/g)).toHaveLength(1);
  expect(merged.totalTokens).toBe(estimateTokens(merged.files[0]!.content));
});

it("includes file boundaries, path, source order and edits in a multi-source hash", () => {
  function digest(a: string, b: string, name = "b.md") {
    return syncFromCanonical([{ path: "a.md", content: a }, { path: name, content: b }], { targets: [] }).sourceHash;
  }
  const cases = [digest("ab", "c"), digest("a", "bc"), digest("c", "ab"), digest("ab", "d"), digest("ab", "c", "x.md")];
  expect(new Set(cases).size).toBe(cases.length);
  const inputs = [canonical, scoped];
  expect(syncFromCanonical(inputs, { targets: [] }).sourceHash)
    .not.toBe(syncFromCanonical([...inputs].reverse(), { targets: [] }).sourceHash);
});

it("synchronizes a merged skill with both headings and one banner while preserving native settings", () => {
  const inputs = [scoped, { ...scoped, path: "tests.mdc", content: scoped.content.replace("# Frontend", '# Check "focus"') }];
  const result = syncFromCanonical(inputs, { targets: ["skill-md"], merge: true });
  const file = result.files[0]!;
  const doc = normalizeRuleFile(file);
  expect(doc.description).toBe('Frontend, Check "focus"');
  expect(doc.globs).toEqual(["src/**/*.{ts,tsx}", "!src/vendor/**"]);
  expect(doc.diagnostics).toEqual([]);
  expect(extractSyncHeaderHash(file.content)).toBe(result.sourceHash);
  expect(result.totalTokens).toBe(estimateTokens(file.content));
});

it("keeps nested client scopes, conversion warnings and recovery metadata independent of the banner", () => {
  const input = { path: "apps\\web\\AGENTS.md", content: "# UI\nCheck focus." };
  const plan = syncFromCanonical([input], { targets: ["claude-md", "cline"], includeSyncHeader: false });
  expect(plan.sourceFiles).toEqual(["apps/web/AGENTS.md"]);
  expect(normalizeRuleFile(plan.files[0]!).globs).toEqual(["apps/web/**"]);
  expect(plan.notes).toEqual(convertRuleFiles([input], { target: "cline" }).notes);
  expect(plan.notes[0]).toMatchObject({ severity: "warning", file: "apps/web/AGENTS.md" });
  for (const file of plan.files) {
    expect(file.content).not.toContain("agent-atlas");
    expect(extractSyncHeaderHash(file.content)).toBeUndefined();
    expect(file.sourceHash).toBe(plan.sourceHash);
  }
  expect(plan.totalTokens).toBe(normalizeRuleWorkspace(plan.files).totalTokens);
  const annotated = syncFromCanonical([input], { targets: ["cline"], preserveMetadata: true });
  expect(annotated.files[0]!.content).toContain("<!-- agent-atlas {");
  expect(extractSyncHeaderHash(annotated.files[0]!.content)).toBe(plan.sourceHash);
  const restored = convertRuleFiles(annotated.files, { target: "cursor-mdc" });
  expect(normalizeRuleFile(restored.files[0]!).globs).toEqual(["apps/web/**"]);
});

it("escapes comment delimiters, field separators and newlines from source paths", () => {
  const input = { path: "文 档/one,two-->\nhash=bad.md", content: "# Rules" };
  const result = syncFromCanonical([input], { targets: ["cline"] });
  const file = result.files[0]!;
  expect(file.content.split("\n")).toHaveLength(2);
  expect(file.content.match(/-->/g)).toHaveLength(1);
  expect(file.content).toContain("source=文%20档/one%2Ctwo%2D%2D%3E%0Ahash%3Dbad.md ");
  expect(parseSyncHeader(file.content)?.sources).toEqual([input.path]);
  expect(extractSyncHeaderHash(file.content)).toBe(result.sourceHash);
});

it("decodes multiple source labels once in order, including literal commas and percent escapes", () => {
  const sources = [".agent-atlas/rules/中文 规则.md", "a,b--c.md", "空 格/%2C=值.md"];
  const inputs = sources.map(path => ({ path, content: "# Rules" }));
  const result = syncFromCanonical(inputs, { targets: ["agents-md"], merge: true });
  const content = "\uFEFF\r\n\t \r\n" + result.files[0]!.content;
  expect(parseSyncHeader(content)).toEqual({ sources, hash: result.sourceHash });
  expect(extractSyncHeaderHash(content)).toBe(result.sourceHash);
});

it("leaves malformed source labels untouched during sync", () => {
  for (const label of ["bad%ZZ.md", "bad%E4.md", "a.md,,b.md", ",b.md", "a.md,"]) {
    const content = "<!-- agent-atlas-sync source=" + label + " hash=249a654d -->\n# Notes";
    expect(parseSyncHeader(content)).toBeUndefined();
    expect(extractSyncHeaderHash(content)).toBeUndefined();
    const result = syncFromCanonical([{ path: "AGENTS.md", content }], {
      targets: ["agents-md"], includeSyncHeader: false,
    });
    expect(result.files[0]!.content).toBe(content);
  }
});

it("reads only a well-formed header at the start of the Markdown body", () => {
  const header = "<!-- agent-atlas-sync source=AGENTS.md hash=249a654d -->";
  expect(extractSyncHeaderHash(header)).toBe("249a654d");
  for (const text of [
    "", "plain Markdown", "# Example\n" + header, "```md\n" + header + "\n```",
    "---\ntitle: Example\n---\n\nParagraph\n\n" + header, "\n\n~~~md\n" + header + "\n~~~",
    "\n  # Heading\n\n" + header, "    " + header,
    header.slice(0, -1), header.replace("249a654d", "1234"), header.replace("249a654d", "123456789"),
    header.replace("249a654d", "zzzzzzzz"), header.replace("AGENTS.md", ""), header.replace("-sync", ""),
  ]) {
    expect(parseSyncHeader(text)).toBeUndefined();
    expect(extractSyncHeaderHash(text)).toBeUndefined();
  }
});

it("produces empty plans for an empty source list or target set", () => {
  expect(syncFromCanonical([], { targets })).toMatchObject({ sourceFiles: [], files: [], notes: [], totalTokens: 0 });
  expect(syncFromCanonical([canonical], { targets: [] })).toEqual({
    sourceHash: computeContentHash(canonical.content), sourceFiles: ["AGENTS.md"], files: [], notes: [], totalTokens: 0,
  });
});
