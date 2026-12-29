import { extractDirectives } from "./directives.js";
import { detectAgentFormat, formatInfo } from "./formats.js";
import { parseFrontmatter } from "./frontmatter.js";
import { parseGlobs, validateGlob } from "./glob.js";
import { parseMarkdown } from "./markdown.js";
import { directoryOf, normalizePath, normalizeText } from "./text.js";
import { analyzeTokens } from "./tokens.js";
import type {
  AgentFormat, NormalizedRuleDoc, NormalizedRuleWorkspace, RuleFileInput, RuleTriggerMode,
} from "./types.js";

const globFields: Partial<Record<AgentFormat, string[]>> = {
  "claude-md": ["paths", "globs"],
  copilot: ["applyTo"],
  kiro: ["fileMatchPattern"],
  "skill-md": ["triggers", "globs"],
};

function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function triggerMode(format: AgentFormat, data: Record<string, unknown>, scoped: boolean): RuleTriggerMode {
  if (format === "windsurf" || format === "antigravity" || format === "qoder") {
    switch (data.trigger) {
      case "always_on": return "always";
      case "model_decision": return "model-decision";
      case "glob": case "manual": return data.trigger;
    }
  }
  if (format === "augment") {
    switch (data.type) {
      case "always_apply": return "always";
      case "agent_requested": return scoped ? "glob" : "model-decision";
      case "manual": return "manual";
    }
  }
  if (format === "kiro") {
    switch (data.inclusion) {
      case "always": case "manual": return data.inclusion;
      case "fileMatch": return "glob";
    }
  }
  if (format === "cursor-mdc" || format === "trae" || format === "comate") {
    if (data.alwaysApply === true) return "always";
    if (!scoped && data.alwaysApply === false) return readString(data.description) ? "model-decision" : "manual";
  }
  return scoped ? "glob" : formatInfo(format).defaultTrigger;
}

export function normalizeRuleFile(input: RuleFileInput): NormalizedRuleDoc {
  const path = normalizePath(input.path);
  const directory = directoryOf(path);
  const text = normalizeText(input.content);
  const format = input.format ?? detectAgentFormat(path, text);
  const frontmatter = parseFrontmatter(text, path);
  const data = frontmatter?.data ?? {};
  const diagnostics = [...(frontmatter?.diagnostics ?? [])];
  const bodyStartLine = frontmatter?.bodyStartLine ?? 1;
  const body = frontmatter?.raw ? text.slice(frontmatter.raw.length + 1) : text;
  const { sections, fileRefs } = parseMarkdown(body, bodyStartLine);
  const description = readString(data.description);
  const skillName = format === "skill-md" ? readString(data.name) ?? (directory.split("/").at(-1) || undefined) : undefined;
  const title = sections.find(section => section.heading)?.heading ?? skillName ??
    readString(data.title) ?? description ?? path.split("/").at(-1)!;

  const globs: string[] = [];
  const fields = globFields[format] ?? (formatInfo(format).supportsGlobs ? ["globs"] : []);
  for (const field of fields) {
    for (const glob of parseGlobs(data[field])) {
      if (globs.includes(glob)) continue;
      globs.push(glob);
      const validation = validateGlob(glob);
      if (!validation.valid) {
        diagnostics.push({
          file: path, line: frontmatter?.lineMap.get(field) ?? 1, severity: "warning",
          message: "Invalid glob in " + field + ". " + validation.reason,
        });
      }
    }
  }
  const trigger = triggerMode(format, data, globs.length > 0);
  if (trigger === "glob" && !globs.length) {
    diagnostics.push({
      file: path, line: frontmatter?.lineMap.get(format === "kiro" ? "inclusion" : "trigger") ?? 1,
      severity: "warning", message: "Glob trigger has no file patterns",
    });
  }

  return {
    id: format + ":" + path, path, directory, format, title, description, skillName,
    trigger, globs, frontmatter, body, bodyStartLine, sections, fileRefs,
    directives: extractDirectives(body, path, format, bodyStartLine),
    tokens: analyzeTokens(text, frontmatter?.raw, body), diagnostics,
  };
}

export function normalizeRuleWorkspace(files: readonly RuleFileInput[]): NormalizedRuleWorkspace {
  const docs = files.map(normalizeRuleFile);
  const workspace: NormalizedRuleWorkspace = {
    docs, totalTokens: 0, alwaysOnTokens: 0, formatCounts: {}, diagnostics: [],
  };
  for (const doc of docs) {
    workspace.totalTokens += doc.tokens.total;
    if (doc.trigger === "always") workspace.alwaysOnTokens += doc.tokens.total;
    workspace.formatCounts[doc.format] = (workspace.formatCounts[doc.format] ?? 0) + 1;
    workspace.diagnostics.push(...doc.diagnostics);
  }
  return workspace;
}
