import { fencedLines, normalizeText } from "./text.js";
import type { TokenBreakdown } from "./types.js";

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

// Approximate subwords, not bytes. Common short words usually fit a single
// token, while case transitions and long identifiers often start a new one.
function measure(text: string) {
  let cost = 0;
  let cjkChars = 0;
  let asciiWords = 0;
  const units = /[A-Za-z]+|\d+|[ \t]+|\r\n|[\r\n]+|[^\p{L}\p{N}\s_]{1,3}|_+|./gu;
  for (const [unit] of text.matchAll(units)) {
    if (cjk.test(unit)) {
      cjkChars++;
      cost += 1.5;
    } else if (/^[a-z]/i.test(unit)) {
      asciiWords++;
      const parts = unit.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/);
      for (const part of parts) cost += 1 + Math.max(0, part.length - 6) / 4;
    } else if (/^\d/.test(unit)) cost += Math.ceil(unit.length / 3);
    else if (/^[ \t]/.test(unit)) cost += unit.length > 1 ? Math.ceil(unit.length / 16) : 0;
    else if (/^[\n\r]/.test(unit)) cost += Math.ceil(unit.length / 2);
    else if (unit.codePointAt(0)! > 0xffff) cost += 2;
    else cost += 1 + (unit.length - 1) * 0.3;
  }
  return { total: Math.ceil(cost), cjkChars, asciiWords };
}

export function estimateTokens(text: string): number {
  return measure(text).total;
}

export function analyzeTokens(fullText: string, frontmatterRaw = "", body?: string): TokenBreakdown {
  const metrics = measure(fullText);
  const frontmatter = estimateTokens(frontmatterRaw);
  const content = normalizeText(body ?? fullText.slice(frontmatterRaw.length));
  const lines = content.split("\n");
  const code = fencedLines(lines);
  let byteCount = 0;
  for (const char of fullText) {
    const cp = char.codePointAt(0)!;
    byteCount += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return {
    ...metrics, frontmatter, body: Math.max(0, metrics.total - frontmatter),
    codeBlocks: estimateTokens(lines.filter((_, index) => code[index]).join("\n")),
    lineCount: fullText ? normalizeText(fullText).split("\n").length : 0,
    charCount: fullText.length, byteCount,
  };
}
