import type { Locale } from "@agent-atlas/core";

export interface ActionInputs {
  path: string;
  locale: Locale;
  failOn: "error" | "warning" | "none";
  alwaysOnBudget: number;
  maxFileTokens: number;
  totalBudget: number;
  ignoreRules: string[];
  commentPr: boolean;
  githubToken: string;
}

export function parseActionInputs(env: NodeJS.ProcessEnv): ActionInputs {
  function input(name: string): string {
    const key = "INPUT_" + name.toUpperCase();
    return (env[key] ?? env[key.replaceAll("-", "_")] ?? "").trim();
  }

  function budget(name: string, fallback: number): number {
    const value = input(name);
    const limit = Number(value);
    return /^\d+$/.test(value) && Number.isSafeInteger(limit) ? limit : fallback;
  }

  const failOn = input("fail-on").toLowerCase();
  const ignored = input("ignore-rules").split(",").map(id => id.trim().toUpperCase()).filter(Boolean);
  return {
    path: input("path") || ".",
    locale: input("locale").toLowerCase() === "zh" ? "zh" : "en",
    failOn: failOn === "warning" || failOn === "none" ? failOn : "error",
    alwaysOnBudget: budget("always-on-budget", 4000),
    maxFileTokens: budget("max-file-tokens", 1500),
    totalBudget: budget("total-budget", 10000),
    ignoreRules: [...new Set(ignored)],
    commentPr: !/^(false|0|off|no)$/i.test(input("comment-pr")),
    githubToken: input("github-token") || env.GITHUB_TOKEN?.trim() || "",
  };
}
