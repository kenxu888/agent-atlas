import type { Locale, NormalizedRuleWorkspace } from "@agent-atlas/core";
import type { TokenBudgetStatus } from "@agent-atlas/auditor";

export function formatBudget(
  workspace: NormalizedRuleWorkspace, budget: TokenBudgetStatus, format: string, locale: Locale,
): string {
  const files = workspace.docs.map(({ path, format, trigger, tokens }) => ({
    path, format, trigger, tokens: tokens.total, codeBlockTokens: tokens.codeBlocks,
    codeBlockPercent: tokens.total ? Math.round(tokens.codeBlocks / tokens.total * 1000) / 10 : 0,
    overBudget: tokens.total > budget.maxFileTokens,
  }));
  if (format === "json") return JSON.stringify({ budget, files }, null, 2);

  const zh = locale === "zh";
  const status = (over: boolean) => over ? (zh ? "超出预算" : "OVER") : (zh ? "正常" : "OK");
  const { alwaysOnTokens, alwaysOnBudget, overAlwaysOn, totalTokens, totalBudget, overTotal, maxFileTokens } = budget;
  return [
    [zh ? "常驻 Token" : "Always-on tokens", alwaysOnTokens, "/", alwaysOnBudget, status(overAlwaysOn)].join(" "),
    [zh ? "总 Token" : "Total tokens", totalTokens, "/", totalBudget, status(overTotal)].join(" "),
    (zh ? "单文件上限 " : "Per-file limit ") + maxFileTokens,
    "",
    zh ? "文件\t触发方式\tToken\t代码块占比\t状态" : "File\tTrigger\tTokens\tCode block share\tStatus",
    ...files.map(file => [file.path, file.trigger, file.tokens, file.codeBlockPercent + "%", status(file.overBudget)].join("\t")),
  ].join("\n");
}
