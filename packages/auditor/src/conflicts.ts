import type { ExtractedDirective, NormalizedRuleDoc } from "@agent-atlas/core";
import type { Emit } from "./internal.js";
import { overlaps, type Scope } from "./scope.js";
import type { RuleConflict } from "./types.js";

const rules = {
  "package-manager": "AA-CONF-001",
  "reply-language": "AA-CONF-002",
  "doc-language": "AA-CONF-002",
  "test-framework": "AA-CONF-003",
  indentation: "AA-CONF-004",
  quotes: "AA-CONF-004",
  semicolons: "AA-CONF-004",
  "module-system": "AA-CONF-004",
} as const;

const languages = new Map([
  ["en", ["English", "英文"]], ["zh", ["Chinese", "中文"]], ["ja", ["Japanese", "日文"]],
]);

// Suggest one consistent edit for both rules when a polarity clash also
// triggers a category-specific finding. Keep prohibitions in the example.
function resolution(a: ExtractedDirective, b: ExtractedDirective) {
  const selected = b.polarity === "forbid" || (a.polarity === "prefer" && b.polarity === "require") ? b : a;
  const { key, value } = selected;
  const forbid = selected.polarity === "forbid";
  const language = languages.get(value);
  if (language && (key === "reply-language" || key === "doc-language")) {
    const docs = key === "doc-language";
    const action = docs ? "write documentation" : "reply";
    return {
      fix: (forbid ? "Never " + action : docs ? "Write documentation" : "Reply") + " in " + language[0] + ".",
      fixZh: (forbid ? "禁止" : "") + "用" + language[1] + (docs ? "编写文档。" : "回复。"),
    };
  }
  if (key === "force-push") return { fix: "Never force push.", fixZh: "禁止强制推送。" };
  if (key === "push-to-main") return { fix: "Never push to main.", fixZh: "禁止推送到主分支。" };
  if (key === "commit-secrets") return { fix: "Never commit secrets.", fixZh: "禁止提交密钥。" };
  if (key === "destructive-commands") {
    return { fix: "Ask before running destructive commands.", fixZh: "执行破坏性命令前先征求同意。" };
  }
  return {
    fix: (forbid ? "Never use " : "Use ") + value + ".",
    fixZh: (forbid ? "禁止使用 " : "使用 ") + value + "。",
  };
}

function side({ file, line, value, polarity }: ExtractedDirective) {
  return { file, line, value, polarity };
}

function describe({ value, polarity }: RuleConflict["left"], zh: boolean) {
  const mode = zh ? { require: "要求", prefer: "推荐", forbid: "禁止" }[polarity] : polarity;
  return mode + " " + value;
}

interface Evidence {
  directive: ExtractedDirective;
  scope: Scope;
}

function compare(a: Evidence, b: Evidence, emit: Emit) {
  const { key } = a.directive;
  const sameValue = a.directive.value === b.directive.value;
  const forbiddenA = a.directive.polarity === "forbid";
  const forbiddenB = b.directive.polarity === "forbid";
  // Different prohibitions are compatible, as are "use A" and "avoid B".
  if (sameValue ? forbiddenA === forbiddenB : forbiddenA || forbiddenB) return;
  const specific = Object.hasOwn(rules, key) ? rules[key as keyof typeof rules] : undefined;
  if ((!specific && !sameValue) || !overlaps(a.scope, b.scope)) return;

  const left = side(a.directive);
  const right = side(b.directive);
  const location = { file: left.file, line: left.line };
  const related = [{ file: right.file, line: right.line }];
  const detail = key + " (" + describe(left, false) + " / " + describe(right, false) + ")";
  const detailZh = key + "（" + describe(left, true) + " / " + describe(right, true) + "）";
  const evidence = { detail, detailZh, related, ...resolution(a.directive, b.directive) };
  if (specific && (!sameValue || specific === "AA-CONF-001" || specific === "AA-CONF-004")) {
    emit(specific, location, {
      ...evidence,
      conflict: { ruleId: specific, key, left, right },
    });
  }
  if (sameValue) {
    emit("AA-CONF-005", location, {
      ...evidence,
      conflict: { ruleId: "AA-CONF-005", key, left, right },
    });
  }
}

export function auditConflicts(docs: readonly NormalizedRuleDoc[], scopes: readonly Scope[], emit: Emit) {
  // Index by semantic key and compare each distinct instruction once per file.
  const byKey = new Map<string, Evidence[]>();
  docs.forEach((doc, index) => {
    const scope = scopes[index]!;
    const seen = new Set<string>();
    for (const directive of doc.directives) {
      const signature = JSON.stringify([directive.key, directive.value, directive.polarity === "forbid"]);
      if (seen.has(signature)) continue;
      seen.add(signature);
      const evidence = { directive, scope };
      const previous = byKey.get(directive.key) ?? [];
      for (const other of previous) compare(other, evidence, emit);
      previous.push(evidence);
      byKey.set(directive.key, previous);
    }
  });
}
