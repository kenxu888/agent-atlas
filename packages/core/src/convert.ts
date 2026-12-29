import { detectAgentFormat, formatInfo, isKnownRulePath } from "./formats.js";
import { isDirectoryScoped, parseGlobs } from "./glob.js";
import { normalizeRuleWorkspace } from "./normalize.js";
import { estimateTokens } from "./tokens.js";
import type {
  AgentFormat, ConversionNote, ConvertRuleOptions, ConvertRuleResult, NormalizedRuleDoc,
  NormalizedRuleWorkspace, RuleFileInput, RuleTriggerMode,
} from "./types.js";

interface Settings {
  trigger: RuleTriggerMode;
  globs: string[];
  description?: string;
  skillName?: string;
}

interface Rule extends Settings {
  file: string;
  body: string;
  title: string;
  // A nested CLAUDE.md and an explicit paths rule can match the same files.
  inheritedClaude?: boolean;
}

const windModes = { always: "always_on", glob: "glob", manual: "manual", "model-decision": "model_decision" };
const augmentModes = { always: "always_apply", glob: "agent_requested", manual: "manual", "model-decision": "agent_requested" };

function slugify(value: string): string {
  const slug = value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  // Reserved Markdown basenames would override folder-based format detection.
  if (isKnownRulePath(slug + ".md")) return slug + "-rules";
  return slug || "rules";
}

function stem(doc: NormalizedRuleDoc): string {
  const filename = doc.path.split("/").at(-1)!;
  return doc.skillName ?? (doc.title !== filename ? doc.title : filename.replace(/(?:\.instructions)?\.md[cr]?$/i, ""));
}

function sameScope(a: Settings, b: Settings): boolean {
  return a.trigger === b.trigger && a.globs.length === b.globs.length &&
    a.globs.every((pattern, index) => pattern === b.globs[index]);
}

// Preserve the source settings when native fields are dropped or generated.
// For a merge these comments also mark the original Markdown boundaries.
function encodeSettings(rule: Rule): string {
  const { trigger, globs, description, skillName, title, inheritedClaude } = rule;
  return JSON.stringify({ trigger, globs, description, skillName, title, inheritedClaude })
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/--/g, "\\u002d\\u002d");
}

function decodeSettings(text: string, body: string, file: string): Rule | undefined {
  try {
    const data = JSON.parse(text);
    if (typeof data.title !== "string" || typeof data.trigger !== "string" || !Object.hasOwn(windModes, data.trigger) ||
        !Array.isArray(data.globs) || !data.globs.every((item: unknown) => typeof item === "string") ||
        (data.description !== undefined && typeof data.description !== "string") ||
        (data.skillName !== undefined && typeof data.skillName !== "string")) return undefined;
    return {
      file, body, title: data.title, trigger: data.trigger, globs: data.globs,
      description: data.description, skillName: data.skillName,
      inheritedClaude: data.inheritedClaude === true || undefined,
    };
  } catch {
    return undefined;
  }
}

function restore(body: string, doc: NormalizedRuleDoc): Rule[] | undefined {
  const annotation = doc.frontmatter?.raw.match(/^# agent-atlas (\{.*\})$/m)?.[1];
  if (annotation) {
    const rule = decodeSettings(annotation, body, doc.path);
    if (rule) {
      // Only restore a field while its native representation still matches
      // what we emitted. Later edits to the generated file take precedence.
      const expected = nativeSettings(doc.format, doc.path, rule, rule.title, doc.directory.split("/").at(-1)!);
      if (!sameScope(doc, expected)) {
        rule.trigger = doc.trigger;
        rule.globs = doc.globs;
        rule.inheritedClaude = undefined;
      }
      if (doc.description !== expected.description) rule.description = doc.description;
      if (doc.skillName !== expected.skillName) rule.skillName = doc.skillName;
      return [rule];
    }
  }
  // Editors may add a final newline after the generated closing comment.
  body = body.trimEnd();
  const rules: Rule[] = [];
  let start = 0;
  for (const match of body.matchAll(/\n<!-- agent-atlas (\{[^\n]*\}) -->(?=\n\n|$)/g)) {
    const rule = decodeSettings(match[1]!, body.slice(start, match.index), doc.path);
    if (!rule) return undefined;
    rules.push(rule);
    start = match.index! + match[0].length + 2;
  }
  return rules.length && start === body.length + 2 ? rules : undefined;
}

function inputRules(doc: NormalizedRuleDoc, options: ConvertRuleOptions): Rule[] {
  const body = doc.body.replace(/^<!-- (?:由 Agent Atlas 转换|Converted by Agent Atlas) -->\n/, "");
  const recovered = restore(body, doc);
  if (recovered) return recovered;
  const globs = [...doc.globs];
  if (!globs.length && isDirectoryScoped(doc) && doc.directory) globs.push(doc.directory + "/**");
  if (!globs.length && options.defaultGlobs) globs.push(...parseGlobs(options.defaultGlobs));
  const trigger = doc.trigger === "always" && !doc.globs.length
    ? options.defaultTrigger ?? (globs.length ? "glob" : "always")
    : doc.trigger;
  return [{
    file: doc.path, body, title: stem(doc), trigger, globs,
    description: doc.description, skillName: doc.skillName,
    inheritedClaude: (doc.format === "claude-md" && !!doc.directory && isDirectoryScoped(doc) && !doc.globs.length) || undefined,
  }];
}

function directoryScope(settings: Settings): string | undefined {
  if (settings.trigger !== "glob" || settings.globs.length !== 1) return undefined;
  const directory = /^([^*?{}[\]!\\:]+)\/\*\*(?:\/\*)?$/.exec(settings.globs[0]!)?.[1];
  if (!directory || directory.split("/").some(p => !p || p === "." || /[. ]$/.test(p))) return undefined;
  return directory;
}

function destination(target: AgentFormat, rule: Rule, slug: string, merge: boolean): string {
  const { defaultPath } = formatInfo(target);
  const directory = directoryScope(rule);
  if (!merge && directory && (target !== "claude-md" || rule.inheritedClaude) &&
      isDirectoryScoped({ format: target, directory })) {
    const scopedPath = directory + "/" + defaultPath;
    // AGENTS.md in .dsh or .junie would switch clients on re-import.
    if (detectAgentFormat(scopedPath) === target) return scopedPath;
  }
  switch (target) {
    case "claude-md": return rule.globs.length && !merge ? ".claude/rules/" + slug + ".md" : defaultPath;
    case "copilot": return rule.globs.length && !merge ? ".github/instructions/" + slug + ".instructions.md" : defaultPath;
    case "cline": if (merge) return ".clinerules"; break;
    case "skill-md": return ".agents/skills/" + slug + "/SKILL.md";
  }
  // Only folder-based formats with a rules.md or rules.mdc template get a per-rule filename.
  return defaultPath.replace(/\/rules(?=\.mdc?$)/, "/" + slug);
}

function groupRules(rules: Rule[], { target, merge = false }: ConvertRuleOptions) {
  const groups = new Map<string, { rules: Rule[]; slug: string }>();
  const used = new Set<string>();
  for (const rule of rules) {
    const base = merge ? "rules" : slugify(rule.title);
    let slug = base;
    for (let i = 2; !merge && used.has(slug); i++) slug = base + "-" + i;
    used.add(slug);
    const path = destination(target, rule, slug, merge);
    const existing = groups.get(path);
    if (existing) existing.rules.push(rule);
    else groups.set(path, { rules: [rule], slug });
  }
  return groups;
}

function nativeSettings(target: AgentFormat, path: string, source: Settings, title: string, slug: string): Settings {
  const { trigger, globs } = source;
  const description = source.description;
  if (path.endsWith("/" + formatInfo(target).defaultPath)) {
    return { trigger: "glob", globs: [path.slice(0, path.lastIndexOf("/")) + "/**"] };
  }
  switch (target) {
    case "copilot": case "claude-md":
      return path === formatInfo(target).defaultPath ? { trigger: "always", globs: [] } :
        { trigger: "glob", globs };
    case "cursor-mdc": case "trae": case "comate":
      if (trigger === "manual") return { trigger, globs: [] };
      if (trigger === "model-decision") return { trigger, globs: [], description: description ?? title };
      return { trigger, globs, description };
    case "kiro": return { trigger: trigger === "model-decision" ? "manual" : trigger, globs };
    case "windsurf": case "antigravity": case "qoder": return { trigger, globs, description };
    case "augment":
      // The same type represents a scoped rule with globs and a model decision without them.
      return {
        trigger: augmentModes[trigger] === "agent_requested" ? (globs.length ? "glob" : "model-decision") : trigger,
        globs, description,
      };
    case "skill-md": return {
      trigger: globs.length ? "glob" : "model-decision", globs, description: description ?? title,
      skillName: source.skillName ?? slug,
    };
    default: return { trigger: "always", globs: [] };
  }
}

function renderHeader(target: AgentFormat, settings: Settings, annotation?: string): string {
  const { trigger, globs, description, skillName } = settings;
  const fields: Record<string, unknown> = {};
  switch (target) {
    case "cursor-mdc": case "trae": case "comate":
      fields.description = description ?? "";
      fields.globs = globs;
      fields.alwaysApply = trigger === "always";
      break;
    case "claude-md": if (globs.length) fields.paths = globs; break;
    case "copilot": if (globs.length) fields.applyTo = globs.join(", "); break;
    case "windsurf": case "antigravity": case "qoder": case "augment":
      if (target === "augment") fields.type = augmentModes[trigger];
      else fields.trigger = windModes[trigger];
      fields.globs = globs;
      fields.description = description ?? "";
      break;
    case "kiro":
      fields.inclusion = trigger === "glob" ? "fileMatch" : trigger;
      if (globs.length) fields.fileMatchPattern = globs.join(", ");
      break;
    case "skill-md":
      fields.name = skillName;
      fields.description = description;
      if (globs.length) fields.globs = globs;
      break;
  }
  const lines = Object.entries(fields).map(([key, value]) => {
    const encoded = typeof value === "string" && /^[a-zA-Z][\w-]*$/.test(value) &&
      !/^(?:true|false|null|yes|no|on|off)$/i.test(value) ? value : JSON.stringify(value);
    return key + ": " + encoded;
  });
  if (!lines.length) return "";
  if (annotation) lines.push("# agent-atlas " + annotation);
  return ["---", ...lines, "---", ""].join("\n");
}

export function convertRuleWorkspace(
  workspace: NormalizedRuleWorkspace, options: ConvertRuleOptions,
): ConvertRuleResult {
  const { target, locale, includeHeaderComment, preserveMetadata = true } = options;
  const result: ConvertRuleResult = { target, files: [], notes: [], totalTokens: 0 };
  const groups = groupRules(workspace.docs.flatMap(doc => inputRules(doc, options)), options);
  for (const [path, { rules, slug }] of groups) {
    const first = rules[0]!;
    const merged: Settings = rules.every(rule => sameScope(rule, first)) ? first : { trigger: "always", globs: [] };
    const native = nativeSettings(target, path, merged, first.title, slug);
    const inherited = target === "claude-md" && path.endsWith("/CLAUDE.md");
    const needsSettings = (first.inheritedClaude && !inherited) ||
      !sameScope(first, native) || first.description !== native.description ||
      first.skillName !== native.skillName;
    const annotation = preserveMetadata && rules.length === 1 && needsSettings ? encodeSettings(first) : undefined;
    const header = inherited ? "" : renderHeader(target, native, annotation);
    const comment = includeHeaderComment
      ? (locale === "zh" ? "<!-- 由 Agent Atlas 转换 -->\n" : "<!-- Converted by Agent Atlas -->\n") : "";
    const parts = rules.map(rule => {
      if (!sameScope(rule, native)) {
        const note: ConversionNote = {
          severity: "warning", file: rule.file,
          message: path + " cannot preserve the original " + rule.trigger + " trigger or glob scope. " +
            "Review the resulting " + native.trigger + " rule.",
          messageZh: path + " 无法保留原触发方式或匹配范围，请检查转换后的 " + native.trigger + " 规则。",
        };
        result.notes.push(note);
      }
      if (!preserveMetadata || (rules.length === 1 && (header || !needsSettings))) return rule.body;
      return rule.body + "\n<!-- agent-atlas " + encodeSettings(rule) + " -->";
    });
    const content = header + comment + parts.join("\n\n");
    const tokens = estimateTokens(content);
    result.files.push({ path, content, format: target, tokens });
    result.totalTokens += tokens;
  }
  return result;
}

export function convertRuleFiles(files: readonly RuleFileInput[], options: ConvertRuleOptions): ConvertRuleResult {
  return convertRuleWorkspace(normalizeRuleWorkspace(files), options);
}
