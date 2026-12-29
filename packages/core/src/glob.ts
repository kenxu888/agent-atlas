import { normalizePath } from "./text.js";
import type { NormalizedRuleDoc, RuleTriggerMode } from "./types.js";

export function normalizeGlob(pattern: string): string {
  return pattern.trim().replace(/\\/g, "/").replace(/^(!?)(?:\.\/)+/, "$1");
}

export function parseGlobs(value: unknown): string[] {
  const result = new Set<string>();
  for (const item of Array.isArray(value) ? value : [value]) {
    if (typeof item !== "string") continue;
    let depth = 0;
    let start = 0;
    for (let i = 0; i <= item.length; i++) {
      const char = item[i];
      if (char === "{" || char === "[") depth++;
      if (char === "}" || char === "]") depth--;
      if (i === item.length || (char === "," && depth === 0)) {
        const glob = normalizeGlob(item.slice(start, i));
        if (glob) result.add(glob);
        start = i + 1;
      }
    }
  }
  return [...result];
}

type Step =
  | { kind: "char"; value: string | RegExp }
  | { kind: "star" | "tree" | "directories" }
  | { kind: "choice"; options: Step[][] };

function compile(pattern: string) {
  const normalized = normalizeGlob(pattern);
  const negative = normalized.startsWith("!");
  let source = normalized.slice(negative ? 1 : 0);
  if (!source || !source.trim()) throw new Error("Empty glob");
  if (/[\0\r\n]/.test(source)) throw new Error("Invalid control character");
  if (/^(?:\/|[a-z]:\/)|(?:^|\/)\.\.(?:\/|$)/i.test(source)) {
    throw new Error("Expected a project-relative pattern");
  }
  if (source.endsWith("/")) source += "**";
  const chars = [...source];
  let i = 0;
  function sequence(depth: number): Step[] {
    if (depth > 32) throw new Error("Too many nested alternatives");
    const steps: Step[] = [];
    while (i < chars.length) {
      const ch = chars[i]!;
      if (depth && (ch === "," || ch === "}")) break;
      i++;
      if (ch === "{") {
        const options = [sequence(depth + 1)];
        while (chars[i] === ",") {
          i++;
          options.push(sequence(depth + 1));
        }
        if (chars[i++] !== "}" || options.length < 2 || options.some(opt => !opt.length)) {
          throw new Error("Invalid brace alternatives");
        }
        steps.push({ kind: "choice", options });
      } else if (ch === "[") {
        const end = chars.indexOf("]", i);
        const spec = chars.slice(i, end).join("").replace(/^!/, "^");
        if (end < 0 || !spec || spec === "^" || /[[/]/.test(spec)) throw new Error("Invalid character class");
        try {
          steps.push({ kind: "char", value: new RegExp("[" + spec + "]", "u") });
        } catch {
          throw new Error("Invalid character range");
        }
        i = end + 1;
      } else if (ch === "}" || ch === "]") throw new Error("Unmatched closing delimiter");
      else if (ch === "*" && chars[i] === "*") {
        i++;
        if (chars[i] === "*") throw new Error("Invalid globstar");
        if (chars[i] === "/") {
          i++;
          steps.push({ kind: "directories" });
        } else steps.push({ kind: "tree" });
      } else if (ch === "*") steps.push({ kind: "star" });
      else steps.push({ kind: "char", value: ch === "?" ? /./u : ch });
    }
    return steps;
  }
  return { negative, steps: sequence(0) };
}

export function validateGlob(pattern: string): { valid: boolean; reason?: string } {
  try {
    compile(pattern);
    return { valid: true };
  } catch (error) {
    return { valid: false, reason: error instanceof Error ? error.message : "Invalid glob" };
  }
}

// Track all reachable offsets after each step. Alternatives share their
// prefix and suffix, avoiding exponential expansion or regex backtracking.
function advance(steps: Step[], path: string[], offsets: Set<number>): Set<number> {
  for (const step of steps) {
    if (!offsets.size) break;
    const next = new Set<number>();
    if (step.kind === "choice") {
      for (const option of step.options) {
        for (const end of advance(option, path, offsets)) next.add(end);
      }
    } else if (step.kind === "char") {
      for (const i of offsets) {
        const char = path[i];
        if (typeof step.value === "string" ? step.value === char :
          char && char !== "/" && step.value.test(char)) next.add(i + 1);
      }
    } else {
      let reachable = false;
      for (let i = 0; i <= path.length; i++) {
        if (offsets.has(i)) reachable = true;
        if (reachable && (step.kind !== "directories" || offsets.has(i) || path[i - 1] === "/")) next.add(i);
        if (step.kind === "star" && path[i] === "/") reachable = false;
      }
    }
    offsets = next;
  }
  return offsets;
}

export function matchGlob(pattern: string, filePath: string): boolean {
  try {
    const { negative, steps } = compile(pattern);
    const path = [...normalizePath(filePath)];
    return advance(steps, path, new Set([0])).has(path.length) !== negative;
  } catch {
    return false;
  }
}

function testPatterns(patterns: readonly string[], filePath: string, hits?: string[]): boolean {
  let hasPositive = false;
  let included = false;
  for (const pattern of patterns) {
    if (pattern.trim().startsWith("!")) {
      if (!matchGlob(pattern, filePath)) return false;
    } else {
      hasPositive = true;
      if (matchGlob(pattern, filePath)) {
        included = true;
        hits?.push(pattern);
      }
    }
  }
  return included || !hasPositive;
}

export function matchGlobs(patterns: readonly string[], filePath: string): boolean {
  return testPatterns(patterns, filePath);
}

type Scope = Pick<NormalizedRuleDoc, "format" | "directory" | "globs" | "trigger">;

export interface RuleScopeOptions {
  includeManual?: boolean;
  includeModelDecision?: boolean;
}

export interface RuleScopeEvaluation {
  matched: boolean;
  reason: RuleTriggerMode | "directory" | "none";
  /** Positive patterns that contributed to a successful match, in source order. */
  matchedGlobs: string[];
}

export function isDirectoryScoped(doc: Pick<Scope, "format" | "directory">): boolean {
  return (doc.format === "agents-md" && !/(^|\/)\.agent-atlas\/rules(?:\/|$)/i.test(doc.directory)) ||
    doc.format === "gemini-md" ||
    doc.format === "qwen-code" || doc.format === "crush" ||
    (doc.format === "workbuddy" && !/(^|\/)\.codebuddy(?:$|\/rules(?:\/|$))/i.test(doc.directory)) ||
    (doc.format === "claude-md" && !/(^|\/)\.claude\/rules(?:\/|$)/i.test(doc.directory));
}

/** A disabled trigger explains a skipped rule. A path outside the scope returns "none". */
export function evaluateRuleScope(doc: Scope, filePath: string, options?: RuleScopeOptions): RuleScopeEvaluation {
  const path = normalizePath(filePath);
  const inherited = isDirectoryScoped(doc) && doc.directory !== "";
  if (inherited && !path.startsWith(doc.directory + "/")) {
    return { matched: false, reason: "none", matchedGlobs: [] };
  }
  if (doc.trigger === "always") {
    return { matched: true, reason: inherited ? "directory" : "always", matchedGlobs: [] };
  }
  if (doc.trigger === "manual" && options?.includeManual !== true) {
    return { matched: false, reason: "manual", matchedGlobs: [] };
  }
  if (!doc.globs.length) {
    if (doc.trigger === "glob") return { matched: false, reason: "none", matchedGlobs: [] };
    const matched = doc.trigger === "manual" || options?.includeModelDecision === true;
    return { matched, reason: doc.trigger, matchedGlobs: [] };
  }
  const matchedGlobs: string[] = [];
  if (!testPatterns(doc.globs, path, matchedGlobs)) {
    return { matched: false, reason: "none", matchedGlobs: [] };
  }
  return { matched: true, reason: doc.trigger, matchedGlobs };
}

export function matchRuleScope(doc: Scope, filePath: string, options?: RuleScopeOptions): boolean {
  return evaluateRuleScope(doc, filePath, options).matched;
}
