import {
  convertRuleWorkspace, estimateTokens, parseFrontmatter,
  type ConvertRuleOptions, type ConvertRuleResult, type NormalizedRuleWorkspace,
} from "@agent-atlas/core";

/** Update only the two native skill fields, preserving original line endings and body. */
export function updateSkillHeader(content: string, name: string, description?: string): string {
  const header = parseFrontmatter(content);
  if (!header?.raw) return content;
  const nameLine = header.lineMap.get("name");
  const descriptionLine = header.lineMap.get("description");
  if (!nameLine || !descriptionLine) return content;

  // Capturing the separators keeps CRLF intact despite core's normalized line map.
  const parts = content.split(/(\r\n?|\n)/);
  parts[2 * (nameLine - 1)] = "name: " + name;
  if (description !== undefined) {
    parts[2 * (descriptionLine - 1)] = "description: " + JSON.stringify(description);
  }
  return parts.join("");
}

/** Shared clean export policy for template composition and canonical sync. */
export function compileRules(workspace: NormalizedRuleWorkspace, options: ConvertRuleOptions): ConvertRuleResult {
  const result = convertRuleWorkspace(workspace, {
    ...options, preserveMetadata: options.preserveMetadata ?? false,
  });
  const [file] = result.files;
  if (!file || !options.merge || options.target !== "skill-md") return result;

  // A merged skill has one directory. Core can inherit just the first rule's
  // identity, so align the name with that directory and describe every section.
  const name = file.path.split("/").at(-2);
  if (!name) return result;
  const titles = new Set(workspace.docs.map(doc => doc.title));
  const description = workspace.docs.length > 1 ? [...titles].join(options.locale === "zh" ? "、" : ", ") : undefined;
  file.content = updateSkillHeader(file.content, name, description);
  file.tokens = estimateTokens(file.content);
  result.totalTokens = file.tokens;
  return result;
}
