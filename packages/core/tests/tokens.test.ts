/// <reference types="vitest/importMeta" />
import { analyzeTokens, estimateTokens } from "../src/index.js";

const { it, expect } = import.meta.vitest!;

it("counts empty input", () => {
  expect(analyzeTokens("")).toEqual({
    total: 0, body: 0, frontmatter: 0, cjkChars: 0, charCount: 0, lineCount: 0,
    asciiWords: 0, codeBlocks: 0, byteCount: 0,
  });
});

it.each(["中文", "始终使用简体中文", "漢字テスト", "한글", "𠀀"])("weights CJK code points in %s", text => {
  expect(estimateTokens(text)).toBe(Math.ceil([...text].length * 1.5));
  expect(analyzeTokens(text).cjkChars).toBe([...text].length);
});

it("counts mixed scripts, newlines, ASCII words and UTF-8 bytes", () => {
  const metrics = analyzeTokens("Hi 中\r\n🙂");
  expect(metrics).toMatchObject({ cjkChars: 1, asciiWords: 1, lineCount: 2, byteCount: 12, charCount: 8 });
});

it("estimates prose and code with identifier boundaries", () => {
  expect(estimateTokens("The quick brown fox jumps over the lazy dog.")).toBe(10);
  expect(estimateTokens("getUserName")).toBe(3);
  expect(estimateTokens("useHTTPClient")).toBeGreaterThanOrEqual(3);
  expect(estimateTokens("const value = sum(1, 2);")).toBeGreaterThanOrEqual(9);
  expect(estimateTokens("123456789")).toBe(3);
  expect(estimateTokens("Use pnpm，始终中文回复")).toBe(12);
});

it("includes code in body without double counting", () => {
  const header = "---\nname: demo\n---";
  const body = "# Heading\n```js\nrun();\n```\n~~~\n中文\n~~~";
  const full = header + "\n" + body;
  const result = analyzeTokens(full, header, body);
  expect(result.frontmatter).toBe(estimateTokens(header));
  expect(result.codeBlocks).toBe(estimateTokens(body.slice(body.indexOf("```"))));
  expect(result.body).toBeGreaterThan(result.codeBlocks);
  expect(result.body + result.frontmatter).toBe(result.total);
  expect(result.total).toBe(estimateTokens(full));
  expect(analyzeTokens(full, header)).toEqual(result);
});

it("is stable for long mixed text and repeated runs", () => {
  const text = "# 说明\nUse pnpm to run tests.\n".repeat(500);
  expect(estimateTokens(text)).toBe(analyzeTokens(text).total);
  expect(estimateTokens(text)).toBe(estimateTokens(text));
});
