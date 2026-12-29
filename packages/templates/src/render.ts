import {
  normalizeRuleWorkspace, parseGlobs,
  type AgentFormat, type ConvertedFile, type ConvertRuleResult, type Locale,
} from "@agent-atlas/core";
import { getTemplate, type RuleTemplate, type TemplateId } from "./catalog.js";
import { compileRules } from "./compile.js";

export interface RenderTemplateOptions {
  target?: AgentFormat;
  locale?: Locale;
  projectName?: string;
  packageManager?: string;
  testCommand?: string;
  customGlobs?: string[];
  preserveMetadata?: boolean;
}

export interface ComposeTemplatesOptions extends RenderTemplateOptions {
  merge?: boolean;
}

// When no fixed command is needed, derive the test script from the selected manager.
const defaults: Record<TemplateId, { manager?: string; test?: string }> = {
  typescript: { manager: "npm" },
  nodejs: { manager: "npm" },
  python: { manager: "python -m pip", test: "python -m pytest -q" },
  go: { manager: "go", test: "go test ./..." },
  rust: { manager: "cargo", test: "cargo test --workspace" },
  "react-next": { manager: "npm" },
  docker: { test: "docker build --check ." },
  openwrt: { manager: "./scripts/feeds", test: "make -j1 V=s" },
  "git-workflow": { test: "git diff --check" },
  "security-hygiene": { test: "git ls-files -ci --exclude-standard" },
};

function markdown(template: RuleTemplate, options: RenderTemplateOptions): string {
  const zh = options.locale === "zh";
  const fallback = defaults[template.id];
  const packageManager = options.packageManager?.trim() || fallback.manager ||
    (zh ? "仓库指定的包管理器" : "the repository package manager");
  const params = {
    projectName: options.projectName?.trim() || (zh ? "本项目" : "this project"),
    packageManager,
    testCommand: options.testCommand?.trim() || fallback.test || packageManager + " test",
  };
  const heading = zh ? template.nameZh : template.name;
  const body = zh ? template.bodyZh : template.bodyEn;
  // A single pass keeps dollar signs and placeholder-like text in user input literal.
  return "# " + heading + "\n\n" + body.replace(/\{\{(projectName|packageManager|testCommand)\}\}/g,
    (_, key: keyof typeof params) => params[key]);
}

export function composeTemplates(
  ids: readonly string[], options: ComposeTemplatesOptions = {},
): ConvertRuleResult {
  const templates = Array.from(new Set(ids), id => {
    const template = getTemplate(id);
    if (!template) throw new RangeError("Unknown template: " + id);
    return template;
  });
  const workspace = normalizeRuleWorkspace(templates.map(template => ({
    path: template.id + ".md",
    content: markdown(template, options),
  })));

  // Attach scope and skill identity before converting so localized headings never change paths.
  for (const [index, doc] of workspace.docs.entries()) {
    const template = templates[index]!;
    doc.description = options.locale === "zh" ? template.descriptionZh : template.description;
    doc.skillName = template.skillName;
    doc.globs = parseGlobs(options.customGlobs ?? template.defaultGlobs);
    doc.trigger = options.customGlobs === undefined ? template.recommendedTrigger :
      doc.globs.length ? "glob" : "always";
  }
  return compileRules(workspace, {
    target: options.target ?? "agents-md",
    merge: options.merge,
    locale: options.locale,
    preserveMetadata: options.preserveMetadata,
  });
}

export function renderTemplate(id: string, options: RenderTemplateOptions = {}): ConvertedFile {
  return composeTemplates([id], options).files[0]!;
}
