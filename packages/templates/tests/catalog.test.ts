/// <reference types="vitest/importMeta" />
import { estimateTokens, normalizeRuleWorkspace, validateGlob } from "@agent-atlas/core";
import { TEMPLATE_CATALOG, getTemplate, listTemplates, renderTemplate } from "../src/index.js";

const { it, expect } = import.meta.vitest!;
const ids = [
  "typescript", "nodejs", "python", "go", "rust", "react-next", "docker", "openwrt",
  "git-workflow", "security-hygiene",
];

it("exposes the ten templates once in catalog order", () => {
  expect(TEMPLATE_CATALOG.map(item => item.id)).toEqual(ids);
  expect(listTemplates()).toEqual(TEMPLATE_CATALOG);
  expect(getTemplate("missing")).toBeUndefined();
  expect(getTemplate("constructor")).toBeUndefined();
  const listed = listTemplates({ query: "  " });
  listed.pop();
  expect(listTemplates()).toHaveLength(10);
});

it("combines category and case-insensitive bilingual text or tag filters", () => {
  const find = (query: string, category?: string) => listTemplates({ query, category }).map(item => item.id);
  expect(find("  GoLaNg  ", "language")).toEqual(["go"]);
  expect(find("固件")).toEqual(["openwrt"]);
  expect(find("lifetime")).toEqual(["go"]);
  expect(find("react-next")).toEqual(["react-next"]);
  expect(find("PyTest", "infra")).toEqual([]);
  expect(find("", "security")).toEqual(["security-hygiene"]);
  expect(find("", "unknown")).toEqual([]);
});

it.each(ids)("%s has a usable skill identity, a valid scope and concise bilingual instructions", id => {
  const template = getTemplate(id)!;
  expect(template.skillName).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  expect(template.name).toMatch(/[a-z]/i);
  expect(template.description).toMatch(/[a-z]/i);
  expect(template.nameZh).toMatch(/\p{Script=Han}/u);
  expect(template.descriptionZh).toMatch(/\p{Script=Han}/u);
  expect(template.tags.length).toBeGreaterThan(0);
  const global = id === "git-workflow" || id === "security-hygiene";
  expect(template.recommendedTrigger).toBe(global ? "always" : "glob");
  expect(template.defaultGlobs.length === 0).toBe(global);
  for (const pattern of template.defaultGlobs) expect(validateGlob(pattern)).toEqual({ valid: true });
  expect(template.bodyZh).toMatch(/\p{Script=Han}/u);
  expect(template.bodyEn).not.toMatch(/\p{Script=Han}/u);
  for (const body of [template.bodyEn, template.bodyZh]) {
    expect(body).toContain("{{testCommand}}");
    expect(estimateTokens(body)).toBeLessThan(240);
  }
});

it.each(["en", "zh"] as const)("normalizes all default %s documents without diagnostics or unresolved parameters", locale => {
  const files = ids.map(id => renderTemplate(id, { locale }));
  const workspace = normalizeRuleWorkspace(files);
  expect(workspace.diagnostics).toEqual([]);
  expect(workspace.formatCounts).toEqual({ "agents-md": 10 });
  for (const [index, doc] of workspace.docs.entries()) {
    const template = TEMPLATE_CATALOG[index]!;
    expect(doc.path).toBe("AGENTS.md");
    expect(doc.title).toBe(locale === "zh" ? template.nameZh : template.name);
    expect(doc.body).not.toMatch(/\{\{|\}\}|agent-atlas/);
    expect(doc.body).toMatch(/`[a-z.][^`\n]* [^`\n]+`/);
    expect(doc.sections).toHaveLength(1);
    expect(doc.sections[0]!.bulletCount).toBeGreaterThanOrEqual(2);
    expect(doc.tokens.total).toBe(files[index]!.tokens);
    expect(doc.tokens.total).toBeLessThan(240);
  }
});
