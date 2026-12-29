import { normalizePath, type NormalizedRuleDoc } from "@agent-atlas/core";
import { at, fieldLine, type Emit } from "./internal.js";

// Accept runnable commands (including workspace flags), not a mention of "tests".
const commands = [
  /\b(?:npm|pnpm|yarn|bun|deno)[ \t]+(?:(?:run|exec|(?:workspace|--filter|--workspace|-w|-C|--prefix|--cwd)[ \t]+\S+|--?[\w-]+(?:=\S+)?)[ \t]+){0,6}(?:test|lint|build|check|typecheck|verify)\b/i,
  /\b(?:make|cargo|go|dotnet|gradlew?|mvnw?|mix|just|task)\s+(?:test|lint|build|check|verify|clippy|package)\b/i,
  /\b(?:node\s+--test|python3?\s+-m\s+unittest|ruff\s+check|prettier\s+--check|tsc\s+--noEmit)\b/i,
  /\b(?:pytest|vitest|jest|mocha|eslint|phpunit|rspec|tox)\b(?=[ \t]+(?:run\b|--?[\w-]+|[./]))/i,
  /(?:^[ \t]*(?:[-+*>$][ \t]+)?|\x60|(?:\b(?:run|exec|npx|bunx)|运行|执行)[ \t]+)(?:pytest|vitest|jest|mocha|eslint|phpunit|rspec|tox|tsc)\b/im,
];

const vague = /^(?:(?:always|please|try to)\s+)?(?:write clean code|follow best practices|be helpful|keep (?:it|code) simple|write good code|ensure code quality|(?:请|尽量)?(?:写出?|编写)(?:优雅|干净|整洁|高质量)的?代码|遵循最佳实践|保持代码整洁|乐于助人)[.!。！]*$/i;

function checkProse(doc: NormalizedRuleDoc, emit: Emit) {
  let fence = "";
  doc.body.split("\n").forEach((line, index) => {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker?.[1]?.startsWith(fence) && !marker[2]?.trim()) fence = "";
      return;
    }
    if (marker) {
      fence = marker[1]!;
      return;
    }
    const text = line.trim().replace(/^(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
      .replace(/[*_]/g, "").trim();
    if (vague.test(text)) emit("AA-CLR-003", at(doc, doc.bodyStartLine + index));
  });
}

function checkHygiene(doc: NormalizedRuleDoc, emit: Emit) {
  for (const diagnostic of doc.diagnostics) {
    if (diagnostic.severity === "error") {
      emit("AA-HYG-001", at(doc, diagnostic.line), { detail: diagnostic.message });
    }
  }
  const visibleBody = doc.body.replace(/<!--[\s\S]*?-->/g, "");
  if (!/^(?:\s*\S){10}/u.test(visibleBody)) {
    emit("AA-HYG-002", at(doc, doc.bodyStartLine));
  }
  const legacy = /(?:^|\/)\.(cursor|windsurf)rules$/i.exec(doc.path);
  if (legacy) {
    const windsurf = legacy[1]!.toLowerCase() === "windsurf";
    emit("AA-HYG-003", at(doc), { fix: windsurf ? ".windsurf/rules/project.md" : ".cursor/rules/project.mdc" });
  }
  if (doc.tokens.body > 500 && !doc.sections.some(section => section.level || section.bulletCount)) {
    emit("AA-HYG-004", at(doc, doc.bodyStartLine));
  }
}

function resolveReference(directory: string, path: string, explicit: boolean, files: Set<string>): string | undefined {
  // Keep literal percent signs valid and also resolve URL-encoded Markdown links.
  const paths = [path];
  if (path.includes("%")) {
    try {
      paths.push(decodeURIComponent(path));
    } catch {
      // A literal filename can contain an incomplete percent escape.
    }
  }
  for (const candidate of paths) {
    const local = normalizePath(directory + "/" + candidate);
    if (files.has(local) || (!explicit && files.has(normalizePath(candidate)))) return;
  }
  return normalizePath(directory + "/" + path);
}

export function auditContent(docs: readonly NormalizedRuleDoc[], existingFiles: readonly string[] | undefined, emit: Emit) {
  const files = existingFiles && new Set(existingFiles.map(normalizePath));
  const codeRule = docs.find(doc => doc.format !== "skill-md");
  if (codeRule && !docs.some(doc => commands.some(command => command.test(doc.body)))) {
    emit("AA-CLR-004", at(codeRule, codeRule.bodyStartLine));
  }

  for (const doc of docs) {
    const skill = doc.format === "skill-md";
    if ((skill || doc.trigger === "model-decision") && !doc.description?.trim()) {
      emit("AA-CLR-001", at(doc, fieldLine(doc, "description", "trigger")));
    }
    // Core may infer skillName from the parent folder. The field itself is required.
    const name = doc.frontmatter?.data.name;
    if (skill && !(typeof name === "string" && name.trim())) {
      emit("AA-CLR-002", at(doc, fieldLine(doc, "name")));
    }
    checkProse(doc, emit);
    checkHygiene(doc, emit);
    if (!files) continue;
    for (const ref of doc.fileRefs) {
      const explicit = /^\.\.?[/\\]/.test(ref.raw);
      // Bare paths in instructions may be workspace-relative. Resolve ./ and ../ locally.
      const missing = resolveReference(doc.directory, ref.normalized, explicit, files);
      if (missing !== undefined) emit("AA-CLR-005", at(doc, ref.line), { detail: missing });
    }
  }
}
