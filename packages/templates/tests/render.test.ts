/// <reference types="vitest/importMeta" />
import {
  AGENT_FORMATS, convertRuleFiles, estimateTokens, isKnownRulePath, normalizeRuleFile, normalizeRuleWorkspace,
} from "@agent-atlas/core";
import { TEMPLATE_CATALOG, composeTemplates, getTemplate, renderTemplate } from "../src/index.js";
import { updateSkillHeader } from "../src/compile.js";

const { describe, it, expect } = import.meta.vitest!;

it("uses English Markdown by default and derives the test script from the selected manager", () => {
  const file = renderTemplate("typescript", { packageManager: "pnpm" });
  expect(file).toMatchObject({ format: "agents-md", path: "AGENTS.md" });
  expect(file.content).toContain(getTemplate("typescript")!.name);
  expect(file.content).toContain("`pnpm test`");
  expect(file.content).not.toMatch(/\bnpm\b/);
  expect(renderTemplate("python").content).toContain("`python -m pytest -q`");
  expect(renderTemplate("go").content).toContain("`go test ./...`");
  expect(renderTemplate("rust").content).toContain("`cargo test --workspace`");
});

it.each(["en", "zh"] as const)("substitutes all three options in every %s template in one pass", locale => {
  const options = {
    locale, projectName: "实验 $& {{testCommand}}", packageManager: "tool-$1", testCommand: "check --group $&",
  };
  for (const template of TEMPLATE_CATALOG) {
    const { content } = renderTemplate(template.id, options);
    expect(content).toContain(options.projectName);
    expect(content).toContain(options.packageManager);
    expect(content).toContain("`" + options.testCommand + "`");
    expect(content).not.toMatch(/\{\{(?:projectName|packageManager)\}\}/);
  }
});

describe.each(AGENT_FORMATS)("$id", info => {
  it.each(TEMPLATE_CATALOG)("renders $id in both languages with native metadata", template => {
    const en = renderTemplate(template.id, { target: info.id });
    const zh = renderTemplate(template.id, { target: info.id, locale: "zh" });
    expect(en.path).toBe(zh.path);
    expect(isKnownRulePath(en.path)).toBe(true);
    for (const file of [en, zh]) {
      const { path, content } = file;
      const doc = normalizeRuleFile({ path, content });
      expect(file.format).toBe(info.id);
      expect(doc.format).toBe(info.id);
      expect(doc.diagnostics).toEqual([]);
      expect(doc.title).toBe(file === en ? template.name : template.nameZh);
      expect(doc.globs).toEqual(info.supportsGlobs ? template.defaultGlobs : []);
      expect(doc.trigger).toBe(info.supportsGlobs && template.defaultGlobs.length ? "glob" : info.defaultTrigger);
      expect(file.tokens).toBe(estimateTokens(content));
      expect(content).not.toContain("agent-atlas");
      if (info.id === "skill-md") {
        expect(path).toBe(".agents/skills/" + template.skillName + "/SKILL.md");
        expect(doc.skillName).toBe(template.skillName);
        expect(doc.description).toBe(file === en ? template.description : template.descriptionZh);
      }
    }
  });
});

it("allows scope overrides in either direction without changing catalog defaults", () => {
  const customGlobs = ["./app/**/*.{ts,tsx}", "!app/vendor/**", "!app/vendor/**"];
  const scoped = renderTemplate("git-workflow", { target: "cursor-mdc", customGlobs });
  expect(normalizeRuleFile(scoped)).toMatchObject({
    trigger: "glob", globs: ["app/**/*.{ts,tsx}", "!app/vendor/**"],
  });
  const global = renderTemplate("typescript", { target: "kiro", customGlobs: [] });
  expect(normalizeRuleFile(global)).toMatchObject({ trigger: "always", globs: [], diagnostics: [] });
  expect(getTemplate("git-workflow")!.defaultGlobs).toEqual([]);
  expect(getTemplate("typescript")!.defaultGlobs).toEqual(["**/*.ts", "**/*.tsx"]);
  expect(customGlobs).toHaveLength(3);
});

it("treats whitespace-only glob overrides as an explicit always-on rule", () => {
  const file = renderTemplate("typescript", { target: "cursor-mdc", customGlobs: ["  "] });
  const doc = normalizeRuleFile(file);
  expect(doc).toMatchObject({ trigger: "always", globs: [], diagnostics: [] });
  expect(doc.frontmatter?.data.alwaysApply).toBe(true);
});

it.each(["en", "zh"] as const)("extracts the selected package manager in %s after normalization", locale => {
  const file = renderTemplate("typescript", {
    locale, target: "windsurf", packageManager: "pnpm", testCommand: "vitest run",
  });
  const doc = normalizeRuleFile({ path: file.path, content: file.content });
  const managers = doc.directives.filter(item => item.category === "package-manager");
  expect(managers).toMatchObject([{ key: "package-manager", value: "pnpm", polarity: "require" }]);
});

it("skips skill header edits when the frontmatter is absent, incomplete or missing a required field", () => {
  for (const content of [
    "# Plain Markdown", "---\nname: old\ndescription: demo\n", "---\nname: old\n---\n# Body",
    "---\r\ndescription: demo\r\n---\r\n# Body",
  ]) expect(updateSkillHeader(content, "rules", "Updated")).toBe(content);
});

it("updates only mapped skill fields and preserves BOM, CRLF and mixed body line endings", () => {
  const prefix = "\uFEFF---\r\n# Keep this comment\r\n";
  const suffix = "\r\nglobs: [src/**]\r\n---\r\n# Example\nname: unchanged\r\n";
  const original = prefix + "description: old\r\nname: old" + suffix;
  expect(updateSkillHeader(original, "rules", "Combined")).toBe(
    prefix + 'description: "Combined"\r\nname: rules' + suffix,
  );
});

const ids = ["python", "typescript", "python"] as const;
it("combines repeated sections once in first-use order on fixed Markdown paths", () => {
  const combined = composeTemplates(ids, { locale: "zh", projectName: "示例" });
  const expected = ["python", "typescript"].map(id => renderTemplate(id, { locale: "zh", projectName: "示例" }));
  expect(combined.target).toBe("agents-md");
  expect(combined.files).toHaveLength(1);
  expect(combined.files[0]!.content).toBe(expected.map(file => file.content).join("\n\n"));
  expect(combined.totalTokens).toBe(estimateTokens(combined.files[0]!.content));
});

it.each(AGENT_FORMATS.filter(info => info.supportsGlobs))(
  "supports scoped split output and explicit merging for $id", ({ id: target }) => {
    const split = composeTemplates(ids, { target, merge: false });
    expect(split.files).toEqual(["python", "typescript"].map(id => renderTemplate(id, { target })));
    expect(new Set(split.files.map(file => file.path)).size).toBe(2);
    expect(split.totalTokens).toBe(normalizeRuleWorkspace(split.files).totalTokens);
    const merged = composeTemplates(ids, { target, merge: true });
    expect(merged.files).toHaveLength(1);
    const doc = normalizeRuleFile(merged.files[0]!);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.sections.map(section => section.heading)).toEqual(split.files.map(file => normalizeRuleFile(file).title));
    expect(merged.totalTokens).toBe(doc.tokens.total);
    expect(merged.notes.some(note => note.severity === "warning")).toBe(true);
  },
);

it("can retain metadata to restore each merged template's scope and skill name", () => {
  const merged = composeTemplates(ids, { preserveMetadata: true });
  const restored = convertRuleFiles(merged.files, { target: "skill-md", preserveMetadata: false });
  expect(restored.files).toEqual(composeTemplates(ids, { target: "skill-md" }).files);
});

it("gives a merged global skill its directory name and a description of both workflows", () => {
  const merged = composeTemplates(["git-workflow", "security-hygiene"], {
    target: "skill-md", locale: "zh", merge: true, preserveMetadata: true,
  });
  const file = merged.files[0]!;
  const doc = normalizeRuleFile(file);
  expect(doc.skillName).toBe(file.path.split("/").at(-2));
  expect(doc.description).toBe(doc.sections.map(section => section.heading).join("、"));
  expect(doc.diagnostics).toEqual([]);
  expect(merged.totalTokens).toBe(estimateTokens(file.content));
  const restored = convertRuleFiles([file], { target: "skill-md" });
  expect(restored.files.map(item => normalizeRuleFile(item).skillName)).toEqual(["git-workflow", "security-hygiene"]);
});

it("handles an empty selection and rejects unknown IDs without dropping a requested section", () => {
  expect(composeTemplates([])).toEqual({ target: "agents-md", files: [], notes: [], totalTokens: 0 });
  expect(() => renderTemplate("missing")).toThrow(/missing/);
  expect(() => composeTemplates(["python", "missing"])).toThrow(RangeError);
});
