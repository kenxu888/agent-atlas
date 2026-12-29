/// <reference types="vitest/importMeta" />
import { AGENT_FORMATS, type RuleFileInput } from "@agent-atlas/core";
import { syncFromCanonical } from "@agent-atlas/templates";
import { detectRuleDrift, formatDriftMarkdown, formatDriftText } from "../src/index.js";

const { it, expect } = import.meta.vitest!;
const canonical = [{ path: "AGENTS.md", content: "# Base\nReview changes.\n" }];
const options = { targets: ["cursor-mdc", "claude-md", "copilot", "windsurf", "gemini-md"] } as const;
const plan = syncFromCanonical(canonical, options);
const old = syncFromCanonical([{ path: "AGENTS.md", content: "# Base\nPrevious rule.\n" }], options);

function mixedReport() {
  const [cursor, , copilot, windsurf] = plan.files;
  const repo = [
    { path: "./tmp/../" + cursor!.path.replace(/\//g, "\\"), content: cursor!.content },
    { ...old.files[1]!, content: old.files[1]!.content + "Local edit.\n" },
    { ...copilot!, content: copilot!.content.replace("changes", "edits") },
    { path: windsurf!.path, content: "User rule" },
    { path: "unrelated.md", content: "Ignore" },
  ];
  return detectRuleDrift(canonical, repo, options);
}

it("accounts for all five statuses in compiler order with stale hashes taking priority over local edits", () => {
  const report = mixedReport();
  expect(report.sourceHash).toBe(plan.sourceHash);
  expect(report.sourceFiles).toEqual(["AGENTS.md"]);
  expect(report.hasDrift).toBe(true);
  expect(report.summary).toEqual({ inSync: 1, drifted: 1, modified: 1, unmanaged: 1, missing: 1 });
  expect(report.entries.map(entry => entry.status)).toEqual(["in-sync", "drifted", "modified", "unmanaged", "missing"]);
  expect(report.entries.map(entry => entry.path)).toEqual(plan.files.map(file => file.path));
  expect(report.entries.map(entry => entry.format)).toEqual(options.targets);
  expect(report.entries.map(entry => entry.actualHash)).toEqual([
    plan.sourceHash, old.sourceHash, plan.sourceHash, undefined, undefined,
  ]);
  expect(report.entries.every(entry => entry.expectedHash === plan.sourceHash)).toBe(true);
});

it("recognizes all 24 clients across line endings and path separators, ignoring duplicate targets", () => {
  const targets = AGENT_FORMATS.map(format => format.id);
  const files = syncFromCanonical(canonical, { targets }).files;
  const repo = files.map(file => ({
    path: ".\\" + file.path.replace(/\//g, "\\"),
    content: "\uFEFF" + file.content.replace(/\n/g, "\r\n"),
  })).reverse();
  const report = detectRuleDrift(canonical, repo, { targets: [...targets, "copilot"] });
  expect(report.hasDrift).toBe(false);
  expect(report.entries).toHaveLength(24);
  expect(report.entries.map(entry => entry.format)).toEqual(targets);
  expect(report.summary.inSync).toBe(24);
});

it("distinguishes local edits from a changed canonical source across all 24 formats", () => {
  const targets = AGENT_FORMATS.map(format => format.id);
  const { files, sourceHash } = syncFromCanonical(canonical, { targets });
  const edited = files.map(file => ({ ...file, content: file.content + "Local edit.\n" }));
  const local = detectRuleDrift(canonical, edited, { targets });
  expect(local.hasDrift).toBe(true);
  expect(local.summary.modified).toBe(24);

  const next = [{ path: "AGENTS.md", content: "# Base\nReview tests.\n" }];
  const stale = detectRuleDrift(next, files, { targets });
  expect(stale.hasDrift).toBe(true);
  expect(stale.summary.drifted).toBe(24);
  expect(stale.entries).toEqual(files.map(({ path, format }) => ({
    path, format, status: "drifted", expectedHash: stale.sourceHash, actualHash: sourceHash,
  })));
});

it.each([false, true])("compares split and merged sources with metadata and localized output (merge=%s)", merge => {
  const sources: RuleFileInput[] = [
    { path: ".agent-atlas\\rules\\ui.md", content: '---\nglobs: ["ui/**"]\n---\n# UI\nTest focus.' },
    { path: ".agent-atlas/rules/api.md", content: "# API\nTest inputs." },
  ];
  const params = { targets: ["skill-md", "windsurf", "cursor-mdc"], merge, locale: "zh", preserveMetadata: true } as const;
  const compiled = syncFromCanonical(sources, params);
  const report = detectRuleDrift(sources, compiled.files, params);
  expect(report.sourceFiles).toEqual([".agent-atlas/rules/ui.md", ".agent-atlas/rules/api.md"]);
  expect(report.entries).toHaveLength(compiled.files.length);
  expect(report.hasDrift).toBe(false);
  const changed = detectRuleDrift([...sources].reverse(), compiled.files, params);
  expect(changed.sourceHash).not.toBe(report.sourceHash);
  expect(changed.hasDrift).toBe(true);
});

it("treats a stale header as drift even when the compiled body is identical", () => {
  const file = plan.files[0]!;
  const content = file.content.replace(plan.sourceHash, old.sourceHash);
  const report = detectRuleDrift(canonical, [{ ...file, content }], { targets: [file.format] });
  expect(report.summary.drifted).toBe(1);
  expect(report.hasDrift).toBe(true);
});

it.each([
  ["changed YAML", (s: string) => s.replace("alwaysApply: true", "alwaysApply: false")],
  ["extra trailing space", (s: string) => s + " "],
  ["removed final newline", (s: string) => s.trimEnd()],
  ["extra comment in the body", (s: string) => s + "<!-- added -->\n"],
  ["removed rule", (s: string) => s.replace("Review changes.", "")],
] as const)("catches %s even with the expected header", (_, edit) => {
  const file = plan.files[0]!;
  const report = detectRuleDrift(canonical, [{ ...file, content: edit(file.content) }], { targets: [file.format] });
  expect(report.entries[0]?.status).toBe("modified");
  expect(report.hasDrift).toBe(true);
});

it("accepts harmless spacing around a valid generated banner", () => {
  const file = plan.files[0]!;
  const content = file.content.replace("<!--", "\n \t\n<!--").replace("-->\n", "-->  \n");
  expect(detectRuleDrift(canonical, [{ ...file, content }], { targets: [file.format] }).hasDrift).toBe(false);
});

it("ignores a formatter blank line after frontmatter but still checks the YAML and body", () => {
  const file = plan.files[0]!;
  const spaced = file.content.replace("---\n<!--", "---\n\n<!--");
  expect(spaced).toContain("---\n\n<!-- agent-atlas-sync ");
  const status = (content: string) =>
    detectRuleDrift(canonical, [{ ...file, content }], { targets: [file.format] }).entries[0]?.status;
  expect(status(spaced)).toBe("in-sync");
  expect(status(spaced.replace("alwaysApply: true", "alwaysApply: false"))).toBe("modified");
  expect(status(spaced.replace("-->\n", "-->\n\n"))).toBe("modified");
});

it.each(["claude-md", "cursor-mdc"] as const)("accepts a banner at EOF for an empty %s body", target => {
  const sources = [{ path: "AGENTS.md", content: "" }];
  const params = { targets: [target] };
  const file = syncFromCanonical(sources, params).files[0]!;
  const content = file.content.replace(/\n$/, "");
  expect(content.endsWith("-->")).toBe(true);
  expect(detectRuleDrift(sources, [{ ...file, content }], params).entries[0]?.status).toBe("in-sync");
});

it("reports a banner without the expected body as modified even at EOF", () => {
  const file = plan.files[1]!;
  const content = file.content.split("\n")[0]!;
  expect(content.endsWith("-->")).toBe(true);
  expect(detectRuleDrift(canonical, [{ ...file, content }], { targets: [file.format] }).summary.modified).toBe(1);
});

it.each(["", "\nPlain body"])("keeps YAML without a banner unmanaged (suffix %j)", suffix => {
  const file = plan.files[0]!;
  const content = file.content.split("\n<!--")[0]! + suffix;
  expect(detectRuleDrift(canonical, [{ ...file, content }], { targets: [file.format] }).summary.unmanaged).toBe(1);
});

it.each([
  "", "Review changes.", "Examples\n" + plan.files[1]!.content,
  plan.files[1]!.content.replace(plan.sourceHash, "invalid"),
  plan.files[1]!.content.replace("source=AGENTS.md", "source=%ZZ"),
])("distinguishes unmanaged files (including malformed and embedded banners) from missing files (%#)", content => {
  const report = detectRuleDrift(canonical, [{ path: "CLAUDE.md", content }], { targets: ["claude-md"] });
  expect(report.entries[0]?.status).toBe("unmanaged");
  expect(report.hasDrift).toBe(true);
  expect(report.summary.missing).toBe(0);
});

it("reports every absent target and does not match by basename alone", () => {
  const report = detectRuleDrift(canonical, [{ ...plan.files[1]!, path: "app/CLAUDE.md" }], options);
  expect(report.summary.missing).toBe(options.targets.length);
  expect(report.hasDrift).toBe(true);
});

it("has no drift for an empty plan", () => {
  for (const report of [detectRuleDrift([], [], options), detectRuleDrift(canonical, [], { targets: [] })]) {
    expect(report.entries).toEqual([]);
    expect(report.hasDrift).toBe(false);
    expect(report.summary).toEqual({ inSync: 0, drifted: 0, modified: 0, unmanaged: 0, missing: 0 });
  }
});

it.each(["en", "zh"] as const)("renders every state, file and hash in text and Markdown (%s)", locale => {
  const report = mixedReport();
  const text = formatDriftText(report, locale);
  const markdown = formatDriftMarkdown(report, locale);
  const labels = locale === "en" ? ["in-sync", "drifted", "modified", "unmanaged", "missing"]
    : ["已同步", "已漂移", "已修改", "未受管", "缺失"];
  expect(markdown).toContain(locale === "en" ? "| File | Format | Status |" : "| 文件 | 格式 | 状态 |");
  expect(markdown.split("\n").filter(line => line.startsWith("|"))).toHaveLength(7);
  for (const output of [text, markdown]) {
    for (const label of labels) expect(output).toContain(label + " 1");
    for (const file of plan.files) expect(output).toContain(file.path);
    for (const hash of [plan.sourceHash, old.sourceHash]) expect(output).toContain(hash);
    expect(output).not.toContain("Review changes.");
  }
});

it("keeps control characters and Markdown syntax in file names out of report structure", () => {
  const report = mixedReport();
  report.sourceFiles = ["src\n<demo>"];
  report.entries[0]!.path = "name|\x1b[0m\n<file>";
  const markdown = formatDriftMarkdown(report);
  expect(markdown).not.toMatch(/<demo>|<file>|name\||\x1b/);
  expect(markdown).toContain("name&#124;");
  expect(formatDriftText(report)).not.toMatch(/src\n|<file>\n<|\x1b/);
});
