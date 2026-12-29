import { fencedLines, normalizeText } from "./text.js";
import type { AgentFormat, DirectiveCategory, ExtractedDirective } from "./types.js";

type Polarity = ExtractedDirective["polarity"];

interface Signal {
  category: DirectiveCategory;
  key: string;
  pattern: RegExp;
  value: string | ((match: RegExpMatchArray) => string);
}

const signals: Signal[] = [
  {
    category: "package-manager", key: "package-manager",
    pattern: /\b(npm|pnpm|yarn|bun|uv|pip|poetry)\b/gi, value: m => m[0].toLowerCase(),
  },
  {
    category: "test-framework", key: "test-framework",
    pattern: /\b(vitest|jest|mocha|pytest|unittest|go\s+test|cargo\s+test)\b/gi,
    value: m => m[0].toLowerCase().replace(/\s+/, " "),
  },
  {
    category: "language", key: "reply-language",
    pattern: /\b(?:(?:simplified|traditional)\s+)?(?:chinese|english|japanese)\b|(?:简体|繁体)?中文|汉语|英文|英语|日文|日语|日本語/gi,
    value: m => /english|英文|英语/i.test(m[0]) ? "en" : /japanese|日/i.test(m[0]) ? "ja" : "zh",
  },
  {
    category: "style", key: "indentation", pattern: /\b([24])[- ]*spaces?\b|([24两二四])\s*个?空格/gi,
    value: m => /[2两二]/.test(m[0]) ? "2 spaces" : "4 spaces",
  },
  { category: "style", key: "indentation", pattern: /\btabs?\b|制表符/gi, value: "tabs" },
  { category: "style", key: "semicolons", pattern: /\bsemi-?colons?\b|分号/gi, value: "semicolons" },
  { category: "style", key: "quotes", pattern: /\bsingle[- ]quotes?\b|单引号/gi, value: "single quotes" },
  { category: "style", key: "quotes", pattern: /\bdouble[- ]quotes?\b|双引号/gi, value: "double quotes" },
  { category: "style", key: "module-system", pattern: /\bes(?:m| modules?)\b/gi, value: "esm" },
  { category: "style", key: "module-system", pattern: /\b(?:commonjs|cjs)\b/gi, value: "commonjs" },
  {
    category: "git", key: "commit-style", pattern: /\bconventional commits?\b|约定式提交/gi,
    value: "conventional commits",
  },
  {
    category: "git", key: "force-push", pattern: /\b(?:force[- ]push|push\s+(?:--force(?:-with-lease)?|-f))\b|强(?:制)?推(?:送)?/gi,
    value: "force push",
  },
  {
    category: "git", key: "push-to-main",
    pattern: /\bpush(?:ing)?\s+(?:(?:directly\s+)?to\s+|origin\s+)?(?:the\s+)?(?:main|master)\b|(?:推送|提交)(?:代码)?(?:到|至)?\s*(?:main|master|主分支|主干)|(?:向|往)\s*(?:main|master|主分支|主干)\s*(?:直接)?推送/gi,
    value: "push to main",
  },
  {
    category: "security", key: "commit-secrets",
    pattern: /\b(?:commit|check in|push|store|hardcode)(?:ting|ing)?\s+(?:(?:any|sensitive|real)\s+)?(?:secrets?|credentials?|passwords?|api keys?|tokens?)\b|(?:提交|上传|硬编码)(?:任何)?(?:密钥|秘钥|机密|敏感信息|凭据|密码)/gi,
    value: "commit secrets",
  },
  {
    category: "security", key: "destructive-commands",
    pattern: /\b(?:destructive|dangerous|risky)\s+(?:shell\s+)?(?:commands?|actions?|operations?)\b|(?:破坏性|危险|高风险)(?:命令|操作)/gi,
    value: "destructive commands",
  },
];

const forbid = /\b(?:never|no|not|don['’]t|cannot|can['’]t|mustn['’]t|avoid|forbid(?:den)?|ban(?:ned)?|without|instead of|rather than|disallow(?:ed)?)\b|禁止|禁用|严禁|勿|不要|不能|不得|不允许|不使用|不用|无需|避免|拒绝|不可|而非|而不是/i;
const prefer = /\b(?:prefers?|preferred|preferably|recommend(?:ed)?|should|ideally)\b|优先|首选|推荐|建议|尽量|倾向/i;
const requireCue = /\b(?:use|using|must|always|only|run|test|install|reply|respond|answer|write|require[d]?|speak|with|via|language|manager|framework)\b|用|始终|必须|执行|运行|安装|回复|回答|测试|语言|文档|工具|统一/i;
const docs = /\b(?:docs?|documentation|comments?|readme)\b|文档|注释/i;

// A comma can start a new instruction or just continue a list of alternatives.
function splitClauses(text: string): string[] {
  const clauses: string[] = [];
  for (const sentence of text.split(/[;；。!！]|\.(?=\s|$)/)) {
    const parts = sentence.split(/\s*(?:[,，]|\b(?:but|and)\b|但(?:是)?|并且?)\s*/i);
    let current = parts.shift()!;
    for (const next of parts) {
      if (forbid.test(next) || prefer.test(next) || requireCue.test(next) || docs.test(next)) {
        if (current) clauses.push(current);
        current = next;
      } else current += " " + next;
    }
    if (current) clauses.push(current);
  }
  return clauses;
}

function polarity(prefix: string, suffix: string): Polarity {
  if (forbid.test(prefix) || (prefer.test(prefix) && /\bover\s*$/i.test(prefix)) ||
      /^\s*(?:is\s+|are\s+)?(?:forbidden|banned|disallowed|not allowed|禁止使用|禁用)/i.test(suffix)) return "forbid";
  if (prefer.test(prefix) || /^\s*(?:(?:is|are)\s+)?preferred\b/i.test(suffix)) return "prefer";
  return "require";
}

export function extractDirectives(
  body: string, file: string, format: AgentFormat, bodyStartLine = 1,
): ExtractedDirective[] {
  const lines = normalizeText(body).split("\n");
  const code = fencedLines(lines);
  const output: ExtractedDirective[] = [];
  lines.forEach((raw, i) => {
    if (code[i] || !raw.trim() || /^\s*<!--/.test(raw)) return;
    const line = bodyStartLine + i;
    // Remove paired emphasis before backticks so code identifiers keep their underscores.
    const text = raw
      .replace(/(?<![\w`])(_{1,2})(?![_\s])(.+?)(?<![_\s])\1(?![\w`])/g, "$2")
      .replace(/[`*]/g, "")
      .replace(/^\s*(?:[-+#]+|\d+[.)])\s*/, "");
    const seen = new Set<string>();
    for (const clause of splitClauses(text)) {
      for (const signal of signals) {
        for (const match of clause.matchAll(signal.pattern)) {
          const index = match.index!;
          const prefix = clause.slice(0, index);
          const suffix = clause.slice(index + match[0].length);
          const mode = polarity(prefix, suffix);
          if (["package-manager", "language", "test-framework"].includes(signal.category) &&
              mode === "require" && !requireCue.test(clause) &&
              !/^\s*$/.test(prefix) && !/\brequired\b/i.test(suffix)) continue;

          let key = signal.key;
          if (signal.category === "language" && docs.test(clause)) key = "doc-language";
          let value = typeof signal.value === "string" ? signal.value : signal.value(match);
          if (key === "destructive-commands" && /\b(?:confirm(?:ation)?|approval|ask|permission)\b|确认|同意|批准|询问/i.test(clause)) {
            value = "confirm before destructive commands";
          }
          const id = [file, line, key, value, mode].join(":");
          if (seen.has(id)) continue;
          seen.add(id);
          output.push({ id, file, format, line, raw: raw.trim(), category: signal.category, key, value, polarity: mode });
        }
      }
    }
  });
  return output;
}
