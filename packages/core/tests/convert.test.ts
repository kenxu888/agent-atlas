/// <reference types="vitest/importMeta" />
import {
  AGENT_FORMATS, convertRuleFiles, convertRuleWorkspace, detectAgentFormat, estimateTokens,
  formatInfo, isKnownRulePath, normalizeRuleFile, normalizeRuleWorkspace, type AgentFormat, type RuleFileInput,
} from "../src/index.js";

const { describe, it, expect } = import.meta.vitest!;
const body = "# Project rules\n\n始终用中文回复。\n- Use pnpm\n- Read `package.json`\n";
const patterns = ["src/**/*.{ts,tsx}", "!src/vendor/**"];
function example(path: string, fields = ""): RuleFileInput {
  return { path, content: (fields ? "---\n" + fields + "\n---\n" : "") + body };
}

const fixtures: Record<AgentFormat, RuleFileInput> = {
  "agents-md": example("apps/web/AGENTS.md"),
  "claude-md": example(".claude/rules/frontend.md", "paths: " + JSON.stringify(patterns)),
  "cursor-mdc": example(".cursor/rules/ts.mdc", 'description: "UI # changes"\nglobs: ' + JSON.stringify(patterns) + "\nalwaysApply: false"),
  copilot: example(".github/instructions/app.instructions.md", 'applyTo: "src/**/*.{ts,tsx}, !src/vendor/**"'),
  windsurf: example(".windsurf/rules/web.md", "trigger: model_decision\ndescription: Layout"),
  cline: example(".roo/rules/base.md"),
  "gemini-md": example("GEMINI.md"),
  antigravity: example(".agents/rules/ui.md", "trigger: glob\ndescription: UI\nglobs: " + JSON.stringify(patterns)),
  trae: example(".trae/rules/web.md", "description: Test\nglobs: [app/**]\nalwaysApply: false"),
  kiro: example(".kiro/steering/safe.md", "inclusion: manual"),
  workbuddy: example("apps/web/CODEBUDDY.md"),
  hermes: example(".hermes/SOUL.md"),
  "deepseek-dsh": example(".dsh/AGENTS.md"),
  "qwen-code": example("packages/tools/QWEN.md"),
  qoder: example(".lingma/rules/db.md", "trigger: manual\ndescription: Database\nglobs: [db/**]"),
  comate: example(".comate/rules/test.mdr", "description: Tests\nglobs: [tests/**]\nalwaysApply: true"),
  junie: example(".junie/AGENTS.md"),
  augment: example(".augment/rules/checks.mdc", "type: agent_requested\ndescription: Check changes"),
  "kilo-code": example(".kilocode/rules/base.md"),
  zed: example(".rules"),
  goose: example(".goosehints"),
  crush: example("apps/mobile/CRUSH.md"),
  "amazon-q": example(".amazonq/rules/main.md"),
  "skill-md": example("tools/design/SKILL.md", "name: design\ndescription: Design tools\ntriggers: [ui/**]"),
};

const formats = AGENT_FORMATS.map(meta => meta.id);
const plainFormats = formats.filter(id => !formatInfo(id).supportsFrontmatter);
const pairs = formats.flatMap(source => formats.map(target => [source, target] as const));

it.each(["agents-md", "kiro"] as const)("can omit recovery metadata for %s without dropping warnings or native fields", target => {
  const inputs = [fixtures["cursor-mdc"]];
  const annotated = convertRuleFiles(inputs, { target });
  expect(annotated).toEqual(convertRuleFiles(inputs, { target, preserveMetadata: true }));
  expect(annotated.files[0]!.content).toContain("agent-atlas");
  const clean = convertRuleWorkspace(normalizeRuleWorkspace(inputs), { target, preserveMetadata: false });
  const file = clean.files[0]!;
  expect(file.content).not.toContain("agent-atlas");
  expect(normalizeRuleFile(file).body).toBe(body);
  expect(clean.notes).toEqual(annotated.notes);
  expect(clean.totalTokens).toBe(estimateTokens(file.content));
  if (target === "kiro") expect(normalizeRuleFile(file).globs).toEqual(patterns);
  else expect(clean.notes[0]?.severity).toBe("warning");
});

it("omits boundaries on clean merged exports and still reads existing annotations", () => {
  const inputs = [fixtures["cursor-mdc"], { path: "AGENTS.md", content: "# Common" }];
  const annotated = convertRuleFiles(inputs, { target: "cline", merge: true });
  const options = { target: "agents-md", merge: true, preserveMetadata: false } as const;
  const direct = convertRuleFiles(inputs, options);
  expect(direct.files[0]?.content).toBe(body + "\n\n# Common");
  const saved = annotated.files.map(file => ({ ...file, content: file.content + "\n" }));
  expect(convertRuleFiles(saved, options).files).toEqual(direct.files);
});

it("keeps the requested attribution independent of metadata preservation", () => {
  const result = convertRuleFiles([fixtures["cursor-mdc"]], {
    target: "agents-md", preserveMetadata: false, includeHeaderComment: true,
  });
  expect(result.files[0]?.content).toBe("<!-- Converted by Agent Atlas -->\n" + body);
});

const convertBack = (file: RuleFileInput, target: AgentFormat) =>
  convertRuleFiles([{ path: file.path, content: file.content }], { target }).files[0]!;

describe("24 × 24 client round trips", () => {
  it("covers 576 distinct ordered pairs including self-conversions", () => {
    expect(new Set(pairs.map(([source, target]) => source + "/" + target)).size).toBe(576);
    expect(Object.keys(fixtures).sort()).toEqual([...formats].sort());
  });

  it.each(pairs)("%s → %s → source", (source, target) => {
    const input = fixtures[source];
    const original = normalizeRuleFile(input);
    const result = convertRuleFiles([input], { target });
    expect(original.format).toBe(source);
    expect(result.target).toBe(target);
    expect(result.files).toHaveLength(1);
    const file = result.files[0]!;
    expect(file.format).toBe(target);
    expect(isKnownRulePath(file.path)).toBe(true);
    expect(detectAgentFormat(file.path)).toBe(target);
    expect(file.content).toContain(body);
    expect(file.tokens).toBe(estimateTokens(file.content));
    expect(result.totalTokens).toBe(file.tokens);
    const native = normalizeRuleFile({ path: file.path, content: file.content });
    expect(native.diagnostics).toEqual([]);
    expect(native.directives.map(d => d.value)).toEqual(["zh", "pnpm"]);
    if (original.trigger === "glob" && formatInfo(target).supportsGlobs) {
      expect(native.trigger).toBe("glob");
      expect(native.globs).toEqual(original.globs);
    }
    if (!formatInfo(target).supportsFrontmatter) expect(native.frontmatter).toBeUndefined();
    const back = convertBack(file, source);
    expect(detectAgentFormat(back.path)).toBe(source);
    const restored = normalizeRuleFile({ path: back.path, content: back.content });
    expect(restored.diagnostics).toEqual([]);
    expect(restored.body).toBe(original.body);
    expect(restored.trigger).toBe(original.trigger);
    expect(restored.globs).toEqual(original.globs);
    expect(restored.description).toBe(original.description);
    expect(restored.skillName).toBe(original.skillName);
    if (["agents-md", "gemini-md", "workbuddy", "qwen-code", "crush"].includes(source)) {
      expect(back.path).toBe(input.path);
    }
  });
});

it.each(plainFormats)("reports scope loss for %s in both languages and optionally retains metadata", target => {
  for (const input of [fixtures["cursor-mdc"], fixtures.qoder, fixtures.augment]) {
    const original = normalizeRuleFile(input);
    const result = convertRuleFiles([input], { target, preserveMetadata: true });
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0]).toMatchObject({
      file: input.path, severity: "warning",
      message: expect.stringContaining(original.trigger), messageZh: expect.stringMatching(/范围/),
    });
    expect(result.files[0]?.content).toContain(body + "\n<!-- agent-atlas ");
    const clean = convertRuleFiles([input], { target, preserveMetadata: false });
    expect(clean.files[0]?.content).toBe(body);
    expect(clean.notes).toEqual(result.notes);
  }
});

it("emits the native fields and directories without losing quoted text", () => {
  const source = example("test.mdc", 'description: "A # heading: \\"demo\\""\nglobs: ' + JSON.stringify(patterns) + "\nalwaysApply: false");
  const to = (target: AgentFormat) => normalizeRuleFile(convertBack(source, target));
  const description = 'A # heading: "demo"';
  expect(to("cursor-mdc").frontmatter?.data).toEqual({ description, globs: patterns, alwaysApply: false });
  expect(to("trae").frontmatter?.data).toEqual({ description, globs: patterns, alwaysApply: false });
  expect(to("comate").frontmatter?.data).toEqual({ description, globs: patterns, alwaysApply: false });
  expect(to("claude-md").frontmatter?.data).toEqual({ paths: patterns });
  expect(to("copilot").frontmatter?.data).toEqual({ applyTo: patterns.join(", ") });
  expect(to("windsurf").frontmatter?.data).toEqual({ trigger: "glob", description, globs: patterns });
  expect(to("antigravity").frontmatter?.data).toEqual({ trigger: "glob", description, globs: patterns });
  expect(to("qoder").frontmatter?.data).toEqual({ trigger: "glob", description, globs: patterns });
  expect(to("augment").frontmatter?.data).toEqual({ type: "agent_requested", description, globs: patterns });
  expect(to("kiro").frontmatter?.data).toEqual({ inclusion: "fileMatch", fileMatchPattern: patterns.join(", ") });
  expect(to("skill-md").frontmatter?.data).toEqual({ name: "project-rules", description, globs: patterns });
  expect(to("skill-md").path).toBe(".agents/skills/project-rules/SKILL.md");
});

it.each([
  ["always", "always_on", "always_apply"],
  ["glob", "glob", "agent_requested"],
  ["model-decision", "model_decision", "agent_requested"],
  ["manual", "manual", "manual"],
] as const)("writes %s natively for the four new frontmatter formats without recovery comments", (trigger, mode, type) => {
  const globs = trigger === "glob" ? patterns : [];
  const description = trigger === "manual" ? "" : "Frontend";
  const input = example(".windsurf/rules/web.md",
    "trigger: " + mode + "\nglobs: " + JSON.stringify(globs) + "\ndescription: " + JSON.stringify(description));
  const fields = {
    antigravity: { trigger: mode, globs, description },
    qoder: { trigger: mode, globs, description },
    comate: { alwaysApply: trigger === "always", globs, description },
    augment: { type, globs, description },
  };
  for (const target of ["antigravity", "qoder", "comate", "augment"] as const) {
    const result = convertRuleFiles([input], { target, preserveMetadata: false });
    expect(result.notes).toEqual([]);
    const { path, content } = result.files[0]!;
    expect(content).not.toContain("agent-atlas");
    const doc = normalizeRuleFile({ path, content });
    expect(doc.frontmatter?.data).toEqual(fields[target]);
    expect(doc).toMatchObject({ format: target, trigger, globs, body, diagnostics: [] });
  }
});

it("recovers an explicit model decision with globs after exporting a scoped Augment rule", () => {
  const input = example(".qoder/rules/ui.md", "trigger: model_decision\nglobs: [ui/**]\ndescription: Review");
  const result = convertRuleFiles([input], { target: "augment" });
  const file = result.files[0]!;
  expect(normalizeRuleFile(file)).toMatchObject({ trigger: "glob", globs: ["ui/**"] });
  expect(result.notes[0]?.severity).toBe("warning");
  expect(normalizeRuleFile(convertBack(file, "qoder"))).toMatchObject({
    trigger: "model-decision", globs: ["ui/**"], description: "Review", body,
  });
  const edited = { ...file, content: file.content.replace("type: agent_requested", "type: manual") };
  expect(normalizeRuleFile(convertBack(edited, "qoder")).trigger).toBe("manual");
});

it("uses directory scopes without broadening them", () => {
  const src = fixtures["agents-md"];
  expect(convertBack(src, "agents-md").path).toBe(src.path);
  expect(convertBack(src, "gemini-md").path).toBe("apps/web/GEMINI.md");
  expect(convertBack(src, "workbuddy").path).toBe("apps/web/CODEBUDDY.md");
  expect(convertBack(src, "qwen-code").path).toBe("apps/web/QWEN.md");
  expect(convertBack(src, "crush").path).toBe("apps/web/CRUSH.md");
  expect(normalizeRuleFile(convertBack(src, "claude-md")).frontmatter?.data.paths).toEqual(["apps/web/**"]);
  expect(convertBack(src, "copilot").path).toMatch(/^\.github\/instructions\/.+\.instructions\.md$/);
  expect(normalizeRuleFile(convertBack(src, "cursor-mdc")).globs).toEqual(["apps/web/**"]);
});

it.each([".dsh", ".junie"])("keeps Codex output recognizable for a glob under %s", directory => {
  const pattern = directory + "/**";
  const input = example("test.mdr", "globs: [" + pattern + "]");
  const result = convertRuleFiles([input], { target: "agents-md" });
  expect(result.files[0]?.path).toBe("AGENTS.md");
  expect(result.notes[0]?.severity).toBe("warning");
  expect(normalizeRuleFile(convertBack(result.files[0]!, "comate")).globs).toEqual([pattern]);
});

it("keeps Agent Atlas source rules global when converting to Cursor", () => {
  const input = { path: ".agent-atlas/rules/base.md", content: "# Shared\nUse pnpm." };
  const output = convertBack(input, "cursor-mdc");
  expect(output.path).toBe(".cursor/rules/shared.mdc");
  expect(output.content).not.toContain(".agent-atlas/rules/**");
  expect(normalizeRuleFile(output)).toMatchObject({ trigger: "always", globs: [] });
});

it.each(["CODEBUDDY", "QWEN", "CRUSH", "SOUL"])("avoids reserved filenames for the heading %s", title => {
  const file = convertBack({ path: "AGENTS.md", content: "# " + title }, "antigravity");
  expect(detectAgentFormat(file.path)).toBe("antigravity");
});

it.each([
  ["agents-md", "AGENTS.md"], ["claude-md", "CLAUDE.md"], ["copilot", ".github/copilot-instructions.md"],
  ["cline", ".clinerules"], ["gemini-md", "GEMINI.md"],
] as const)("merges into %s and recovers separate files", (target, path) => {
  const inputs = [fixtures["cursor-mdc"], { path: "AGENTS.md", content: "# Common\nUse Vitest." }];
  const merged = convertRuleFiles(inputs, { target, merge: true });
  expect(merged.files).toHaveLength(1);
  expect(merged.files[0]!.path).toBe(path);
  expect(merged.files[0]!.content).toContain(body);
  expect(merged.files[0]!.content).toContain(inputs[1]!.content);
  expect(merged.notes.some(note => note.severity === "warning")).toBe(true);
  const split = convertRuleFiles(merged.files, { target: "cursor-mdc", merge: false });
  expect(split.files).toHaveLength(2);
  expect(split.files.map(f => normalizeRuleFile(f).body)).toEqual([body, inputs[1]!.content]);
  expect(normalizeRuleFile(split.files[0]!).globs).toEqual(patterns);
});

it("keeps fixed paths unique and does not overwrite colliding slugs", () => {
  const inputs = [example("AGENTS.md"), example("CLAUDE.md"), example("GEMINI.md")];
  const split = convertRuleFiles(inputs, { target: "cursor-mdc" });
  expect(split.files.map(f => f.path)).toEqual(["project-rules", "project-rules-2", "project-rules-3"].map(s => ".cursor/rules/" + s + ".mdc"));
  expect(split.totalTokens).toBe(split.files.reduce((sum, file) => sum + file.tokens, 0));
  const fixed = convertRuleFiles(inputs, { target: "agents-md", merge: false });
  expect(fixed.files).toHaveLength(1);
  expect(fixed.files[0]!.content.split(body)).toHaveLength(4);
});

it("applies defaults, explicit header language and both entry points consistently", () => {
  const files = [example("AGENTS.md")];
  const options = { target: "windsurf", defaultGlobs: ["src/**"], defaultTrigger: "glob", includeHeaderComment: true, locale: "zh" } as const;
  const result = convertRuleFiles(files, { ...options, defaultGlobs: [...options.defaultGlobs] });
  expect(convertRuleWorkspace(normalizeRuleWorkspace(files), { ...options, defaultGlobs: [...options.defaultGlobs] })).toEqual(result);
  expect(result.files[0]?.content).toContain("由 Agent Atlas 转换");
  expect(normalizeRuleFile(result.files[0]!)).toMatchObject({ trigger: "glob", globs: ["src/**"] });
  expect(convertRuleFiles(files, { target: "agents-md", includeHeaderComment: false }).files[0]?.content).toBe(body);
  expect(convertRuleFiles([], { target: "trae" })).toEqual({ target: "trae", files: [], notes: [], totalTokens: 0 });
});

it.each(formats)("restores a nested Claude rule through %s", target => {
  const input = example("apps/site/CLAUDE.md");
  const back = convertBack(convertBack(input, target), "claude-md");
  expect(back.path).toBe(input.path);
  expect(back.content).toBe(body);
});

it("preserves later edits to native settings when recovering an annotated document", () => {
  const output = convertBack(example("AGENTS.md"), "skill-md");
  const edited = output.content
    .replace("name: project-rules", "name: updated")
    .replace('description: "Project rules"', 'description: "Updated scope"\nglobs: ["lib/**"]');
  const back = normalizeRuleFile(convertBack({ ...output, content: edited }, "skill-md"));
  expect(back).toMatchObject({ skillName: "updated", description: "Updated scope", trigger: "glob", globs: ["lib/**"], body });
});

it("handles invalid metadata as ordinary Markdown and removes only generated headers", () => {
  const input = { path: "AGENTS.md", content: "Keep this.\n<!-- agent-atlas {broken} -->" };
  const out = convertRuleFiles([input], { target: "windsurf", includeHeaderComment: true }).files[0]!;
  expect(convertBack(out, "agents-md").content).toBe(input.content);
});

it("cannot emit traversal paths or ambiguous reserved names from untrusted titles and globs", () => {
  const input = { path: "test.mdc", content: '---\nglobs: ["../other/**"]\n---\n# SKILL' };
  expect(convertBack(input, "agents-md").path).toBe("AGENTS.md");
  const out = convertBack(input, "windsurf");
  expect(detectAgentFormat(out.path)).toBe("windsurf");
  expect(out.path).toBe(".windsurf/rules/skill-rules.md");
});
