import { normalizeText } from "./text.js";
import type { ParsedFrontmatter } from "./types.js";

// Scan the small YAML subset used by rule files. Quotes protect commas and
// comments. Braces and brackets protect commas in unquoted glob patterns.
function scan(value: string, split: boolean): string[] {
  const items: string[] = [];
  let start = 0;
  let quote = "";
  let depth = 0;
  let atValueStart = true;
  for (let i = 0; i < value.length; i++) {
    const char = value[i]!;
    if (quote) {
      if (char === "\\" && quote === '"') i++;
      else if (char === "'" && quote === "'" && value[i + 1] === "'") i++;
      else if (char === quote) quote = "";
      continue;
    } else if ((char === "'" || char === '"') && atValueStart) {
      quote = char;
    } else if (char === "#" && (i === 0 || /\s/.test(value[i - 1]!))) {
      value = value.slice(0, i);
      break;
    } else if (char === "[" || char === "{") depth++;
    else if (char === "]" || char === "}") depth--;
    else if (char === "," && split && depth === 0) {
      items.push(value.slice(start, i).trim());
      start = i + 1;
    }
    if (!/\s/.test(char)) atValueStart = char === "[" || char === ",";
  }
  if (quote) throw new Error("Unclosed quoted value");
  items.push(value.slice(start).trim());
  return items;
}

function scalar(value: string): unknown {
  if (value.startsWith('"')) {
    if (!value.endsWith('"')) throw new Error("Unclosed quoted value");
    try {
      return JSON.parse(value);
    } catch {
      throw new Error("Malformed double-quoted value");
    }
  }
  if (value.startsWith("'")) {
    if (!value.endsWith("'")) throw new Error("Unclosed quoted value");
    return value.slice(1, -1).replace(/''/g, "'");
  }
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === "true";
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return Number(value);
  return value;
}

function parseValue(input: string): unknown {
  const value = scan(input.trim(), false)[0]!;
  if (!value.startsWith("[")) return scalar(value);
  if (!value.endsWith("]")) throw new Error("Unclosed inline array");
  return scan(value.slice(1, -1), true).filter(Boolean).map(scalar);
}

export function parseFrontmatter(content: string, file = ""): ParsedFrontmatter | undefined {
  const text = normalizeText(content);
  if (!/^---[ \t]*(?:\n|$)/.test(text)) return undefined;
  const lines = text.split("\n");
  const end = lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line));
  const result: ParsedFrontmatter = {
    raw: end < 0 ? "" : lines.slice(0, end + 1).join("\n"),
    data: Object.create(null),
    lineMap: new Map(),
    startLine: 1,
    endLine: end < 0 ? 0 : end + 1,
    bodyStartLine: end < 0 ? 1 : end + 2,
    diagnostics: [],
  };
  if (end < 0) {
    // Recover the entire document as Markdown so conversion cannot drop it.
    result.diagnostics.push({ file, line: 1, severity: "error", message: "Unclosed YAML frontmatter" });
    return result;
  }

  let listKey: string | undefined;
  for (let i = 1; i < end; i++) {
    const line = lines[i]!.trim();
    if (!line || line.startsWith("#")) continue;
    try {
      if (listKey && /^-(?:\s|$)/.test(line)) {
        const items = (result.data[listKey] ||= []) as unknown[];
        items.push(parseValue(line.slice(1)));
        continue;
      }
      listKey = undefined;
      const field = /^([\w.-]+)\s*:(.*)$/.exec(line);
      if (!field) throw new Error("Malformed frontmatter line");
      const key = field[1]!;
      const value = parseValue(field[2]!);
      if (result.lineMap.has(key)) {
        result.diagnostics.push({ file, line: i + 1, severity: "warning", message: "Duplicate frontmatter key" });
      }
      result.lineMap.set(key, i + 1);
      result.data[key] = value;
      if (value === "" && !/^['"]/.test(field[2]!.trim())) listKey = key;
    } catch (error) {
      result.diagnostics.push({
        file, line: i + 1, severity: "warning",
        message: error instanceof Error ? error.message : "Malformed frontmatter value",
      });
    }
  }
  return result;
}
