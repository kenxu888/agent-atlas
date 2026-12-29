import { realpathSync } from "node:fs";
import { relative, sep } from "node:path";
import { auditRuleWorkspace, formatAuditJson } from "@agent-atlas/auditor";
import { normalizeRuleWorkspace } from "@agent-atlas/core";
import { pullRequestNumber, upsertPrComment } from "./comments.js";
import { parseActionInputs } from "./inputs.js";
import { appendStepSummary, formatStepSummary, formatWorkflowAnnotation, writeGitHubOutputs } from "./workflow.js";
import { resolveScanDirectory, scanWorkspace } from "./workspace.js";

export const ACTION_VERSION = "0.1.0";
export { upsertPrComment, type PrCommentOptions } from "./comments.js";
export { parseActionInputs, type ActionInputs } from "./inputs.js";
export { appendStepSummary, formatWorkflowAnnotation, writeGitHubOutputs } from "./workflow.js";
export { resolveScanDirectory } from "./workspace.js";

export interface ActionDependencies {
  env?: NodeJS.ProcessEnv;
  log?: (line: string) => void;
  fetchImpl?: typeof fetch;
}

export async function runAction({
  env = process.env, log = console.log, fetchImpl,
}: ActionDependencies = {}): Promise<number> {
  const inputs = parseActionInputs(env);
  const { path, locale, failOn, alwaysOnBudget, maxFileTokens, totalBudget, ignoreRules } = inputs;
  const root = realpathSync(env.GITHUB_WORKSPACE || process.cwd());
  const directory = resolveScanDirectory(root, path);
  const prefix = directory === root ? "" : relative(root, directory).split(sep).join("/") + "/";
  const { rules, existingFiles } = scanWorkspace(directory, prefix);
  const workspace = normalizeRuleWorkspace(rules);
  const report = auditRuleWorkspace(workspace, { alwaysOnBudget, maxFileTokens, totalBudget, ignoreRules, existingFiles });
  const { summary, budget } = report;

  for (const finding of report.findings) {
    // Audit links are scan-relative, while annotations point into the whole checkout.
    const location = { ...finding.location, file: prefix + finding.location.file };
    log(formatWorkflowAnnotation({ ...finding, location }, locale));
  }
  if (env.GITHUB_OUTPUT) {
    writeGitHubOutputs(env.GITHUB_OUTPUT, {
      score: report.score,
      grade: report.grade,
      errors: summary.errors,
      warnings: summary.warnings,
      infos: summary.infos,
      conflicts: report.conflicts.length,
      "always-on-tokens": budget.alwaysOnTokens,
      "total-tokens": budget.totalTokens,
      "report-json": formatAuditJson(report),
    });
  }

  const largest = workspace.docs.reduce((max, doc) => Math.max(max, doc.tokens.total), 0);
  const markdown = formatStepSummary(report, locale, largest);
  if (env.GITHUB_STEP_SUMMARY) appendStepSummary(env.GITHUB_STEP_SUMMARY, markdown);
  if (inputs.commentPr && inputs.githubToken && env.GITHUB_REPOSITORY) {
    try {
      const prNumber = pullRequestNumber(env);
      if (prNumber) {
        await upsertPrComment({
          apiUrl: env.GITHUB_API_URL, repository: env.GITHUB_REPOSITORY, prNumber,
          token: inputs.githubToken, body: markdown, fetchImpl,
        });
      }
    } catch {
      // A read-only pull request must still receive the audit result. Never log request data.
      log(locale === "zh" ? "::warning::无法发布拉取请求审计评论。" : "::warning::Could not publish the PR audit comment.");
    }
  }
  if (failOn === "none") return 0;
  return summary.errors || (failOn === "warning" && summary.warnings) ? 1 : 0;
}
