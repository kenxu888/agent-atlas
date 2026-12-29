import { fencedLines, normalizePath, normalizeText } from "./text.js";
import { estimateTokens } from "./tokens.js";
import type { FileReference, RuleSection } from "./types.js";

function references(line: string, number: number, output: FileReference[]) {
  const links = /\[[^\]\n]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)|`([^`\n]+)`/g;
  for (const match of line.matchAll(links)) {
    const raw = (match[1] ?? match[2] ?? match[3]!).trim();
    const path = raw.split(/[?#]/, 1)[0]!;
    if (!path || /^(?:[a-z][\w+.-]*:|[/\\~])/i.test(path)) continue;
    if (match[3] && (/\s|[*<>{}|]/.test(path) ||
        !/(?:[/\\]|\.[\w-]+$|^(?:Makefile|Dockerfile|README|LICENSE)$)/.test(path))) continue;
    const normalized = normalizePath(path);
    if (normalized) output.push({ raw, normalized, line: number });
  }
}

export function parseMarkdown(body: string, bodyStartLine = 1) {
  const lines = normalizeText(body).split("\n");
  if (!lines.at(-1)) lines.pop();
  const code = fencedLines(lines);
  const sections: RuleSection[] = [];
  const fileRefs: FileReference[] = [];
  let start = 0;
  let heading = "";
  let level = 0;
  let bulletCount = 0;

  function finish(end: number) {
    const content = lines.slice(start + (level ? 1 : 0), end).join("\n").trim();
    if (level || content) {
      sections.push({
        heading, level, body: content, bulletCount, tokenCount: estimateTokens(content),
        startLine: bodyStartLine + start, endLine: bodyStartLine + end - 1,
      });
    }
  }

  lines.forEach((line, i) => {
    if (code[i]) return;
    const title = /^ {0,3}(#{1,6})(?:\s+(.*)|$)/.exec(line);
    if (title) {
      finish(i);
      start = i;
      heading = (title[2] ?? "").replace(/(?:^|\s+)#+\s*$/, "").trim();
      level = title[1]!.length;
      bulletCount = 0;
    } else if (/^\s*(?:[-+*]|\d+[.)])\s+/.test(line)) bulletCount++;
    references(line, bodyStartLine + i, fileRefs);
  });
  finish(lines.length);
  return { sections, fileRefs };
}

export function splitSections(body: string, bodyStartLine = 1): RuleSection[] {
  return parseMarkdown(body, bodyStartLine).sections;
}

export function extractFileReferences(body: string, bodyStartLine = 1): FileReference[] {
  return parseMarkdown(body, bodyStartLine).fileRefs;
}
