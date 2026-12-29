import {
  formatInfo, isDirectoryScoped, matchGlob, normalizeGlob, validateGlob, type NormalizedRuleDoc,
} from "@agent-atlas/core";
import { at, fieldLine, type Emit } from "./internal.js";

const globKeys = ["globs", "paths", "applyTo", "fileMatchPattern", "triggers"];
const scopeKeys = [...globKeys, "alwaysApply", "trigger", "inclusion"];
const universal = (pattern: string) => pattern === "**" || pattern === "**/*";
const literal = (pattern: string) => !/[*?[{]/.test(pattern);

// Expand common brace sets once per rule. Keep large or nested expressions
// intact to avoid exponential expansion in a browser.
function alternatives(pattern: string): string[] {
  if (!pattern.includes("{") || pattern.includes("[")) return [pattern];
  let paths = [""];
  let offset = 0;
  for (const group of pattern.matchAll(/\{([^{}]+)\}/g)) {
    const prefix = pattern.slice(offset, group.index);
    const values = group[1]!.split(",");
    if (prefix.includes("{") || paths.length * values.length > 32) return [pattern];
    paths = paths.flatMap(path => values.map(value => path + prefix + value));
    offset = group.index! + group[0].length;
  }
  return paths.map(path => path + pattern.slice(offset));
}

function compatible(a: string, b: string): boolean {
  if (a === b) return true;
  if (literal(a)) return matchGlob(b, a);
  if (literal(b)) return matchGlob(a, b);
  const startA = a.split(/[*?[{]/, 1)[0]!;
  const startB = b.split(/[*?[{]/, 1)[0]!;
  if (!startA.startsWith(startB) && !startB.startsWith(startA)) return false;
  const endA = a.split(/[*?\]}]/).at(-1)!;
  const endB = b.split(/[*?\]}]/).at(-1)!;
  return endA.endsWith(endB) || endB.endsWith(endA);
}

// Compare the fixed-depth segments on both sides of a recursive wildcard.
// Keep uncertain overlaps rather than treating unproven disjointness as safe.
function intersects(a: string, b: string): boolean {
  if (!compatible(a, b)) return false;
  if (universal(a) || universal(b) || literal(a) || literal(b) || /[{}]/.test(a + b)) return true;
  const left = a.split("/");
  const right = b.split("/");
  const minDepth = (parts: string[]) => parts.filter(part => !part.includes("**")).length;
  if ((!a.includes("**") && left.length < minDepth(right)) ||
      (!b.includes("**") && right.length < minDepth(left))) return false;
  for (const direction of [1, -1]) {
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const index = direction === 1 ? i : -i - 1;
      const x = left.at(index)!;
      const y = right.at(index)!;
      if (x.includes("**") || y.includes("**")) break;
      if (!compatible(x, y)) return false;
    }
  }
  return true;
}

function covers(outer: string, inner: string): boolean {
  if (outer === inner || universal(outer)) return true;
  if (literal(inner)) return matchGlob(outer, inner);
  if (outer === "*") return !inner.includes("/") && !inner.includes("**");
  if (outer.endsWith("/**") || outer.endsWith("/**/*")) {
    return inner.startsWith(outer.slice(0, outer.lastIndexOf("/**") + 1));
  }
  const base = outer.slice(0, outer.lastIndexOf("/") + 1);
  const leaf = outer.slice(base.length);
  if (!leaf.startsWith("*") || !literal(leaf.slice(1)) || !inner.endsWith(leaf.slice(1))) return false;
  if (base.endsWith("**/")) return inner.startsWith(base.slice(0, -3));
  return inner.startsWith(base) && !inner.slice(base.length).includes("/") && !inner.slice(base.length).includes("**");
}

export interface Scope {
  docId: string;
  manual: boolean;
  directory: string;
  includes: string[];
  excludes: string[];
}

export function overlaps(a: Scope, b: Scope): boolean {
  // An explicit invocation loads the document as a unit, independently of other files.
  if (a.docId === b.docId) return true;
  if (a.manual || b.manual) return false;
  const directories = [a.directory, b.directory].filter(Boolean);
  if (directories.length === 2 && !intersects(a.directory, b.directory)) return false;
  return a.includes.some(x => b.includes.some(y =>
    intersects(x, y) &&
    directories.every(dir => intersects(dir, x) && intersects(dir, y)) &&
    ![...a.excludes, ...b.excludes].some(excluded =>
      covers(excluded, x) || covers(excluded, y) || directories.some(dir => covers(excluded, dir))),
  ));
}

export function auditScope(doc: NormalizedRuleDoc, emit: Emit): Scope {
  const directory = isDirectoryScoped(doc) && doc.directory ? doc.directory + "/**" : "";
  const scope = { docId: doc.id, manual: doc.trigger === "manual", directory };
  const info = formatInfo(doc.format);
  const data = doc.frontmatter?.data;
  if (!info.supportsFrontmatter && data && scopeKeys.some(key => Object.hasOwn(data, key))) {
    emit("AA-SCP-005", at(doc, fieldLine(doc, ...scopeKeys)), { detail: info.label, detailZh: info.labelZh });
  }

  const key = doc.format === "kiro" ? "fileMatchPattern" : doc.format === "copilot" ? "applyTo" :
    doc.format === "claude-md" ? "paths" : "globs";
  const location = at(doc, fieldLine(doc, key, ...globKeys));
  const fix = key + ': "src/**/*.ts"';
  if (doc.trigger === "glob" && !doc.globs.length) {
    emit("AA-SCP-002", at(doc, fieldLine(doc, "trigger", "inclusion")), { fix });
  }

  const groups: string[][] = [];
  const negatives = new Map<string, string[]>();
  for (const glob of doc.globs) {
    if (!validateGlob(glob).valid) {
      emit("AA-SCP-001", location, { detail: glob, fix });
      continue;
    }
    const pattern = normalizeGlob(glob).replace(/\/$/, "/**");
    if (pattern.startsWith("!")) {
      negatives.set(pattern, alternatives(pattern.slice(1)));
    } else {
      groups.push(alternatives(pattern));
      if (doc.trigger === "glob" && (universal(pattern) || pattern === "*")) {
        emit("AA-SCP-003", location, { detail: glob, fix });
      }
    }
  }

  // Core treats a list of exclusions as an implicit inclusion of all files.
  if (negatives.size && negatives.size === doc.globs.length) groups.push(["**"]);
  const includes = groups.flat();
  for (const [pattern, excluded] of negatives) {
    const cancelled = groups.some(group => group.every(p => excluded.some(n => covers(n, p))));
    const reachable = includes.some(p => excluded.some(n => intersects(n, p)));
    if (cancelled || !reachable) {
      emit("AA-SCP-004", location, {
        detail: pattern, fix: key + ': ["src/**/*.ts", "!src/generated/**"]',
      });
    }
  }
  if (doc.trigger === "always" || (doc.trigger === "model-decision" && !doc.globs.length)) {
    return { ...scope, includes: ["**"], excludes: [] };
  }
  return { ...scope, includes, excludes: [...negatives.values()].flat() };
}
