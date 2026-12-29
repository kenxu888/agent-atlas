import { normalizePath, parseFrontmatter, type AgentFormat, type Locale, type RuleFileInput } from "@agent-atlas/core";
import { extractSyncHeaderHash, parseSyncHeader, syncFromCanonical, type SyncOptions } from "@agent-atlas/templates";

export type DriftOptions = Omit<SyncOptions, "includeSyncHeader">;
export type DriftStatus = "in-sync" | "drifted" | "modified" | "unmanaged" | "missing";

export interface DriftEntry {
  path: string;
  format: AgentFormat;
  status: DriftStatus;
  expectedHash: string;
  actualHash?: string;
}

export interface DriftReport {
  sourceHash: string;
  sourceFiles: string[];
  hasDrift: boolean;
  summary: { inSync: number; drifted: number; modified: number; unmanaged: number; missing: number };
  entries: DriftEntry[];
}

// Both banners have already been validated by templates. Ignore their presentation
// and checkout line endings, but retain YAML, recovery comments and all body whitespace.
function withoutBanner(content: string): string {
  const text = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const yaml = parseFrontmatter(text)?.raw;
  const offset = Math.min(yaml ? yaml.length + 1 : 0, text.length);
  const bannerStart = text.indexOf("<!-- agent-atlas-sync ", offset);
  if (bannerStart < 0) return text;
  const end = text.indexOf("\n", bannerStart);
  return text.slice(0, offset) + (end < 0 ? "" : text.slice(end + 1));
}

// The CLI can read exactly the paths from one plan, without scanning unrelated files.
export function inspectDrift(
  canonicalFiles: readonly RuleFileInput[], options: DriftOptions, read: (path: string) => string | undefined,
): DriftReport {
  const { sourceHash, sourceFiles, files } = syncFromCanonical(canonicalFiles, { ...options, includeSyncHeader: true });
  const summary = { inSync: 0, drifted: 0, modified: 0, unmanaged: 0, missing: 0 };
  const entries = files.map((file): DriftEntry => {
    const path = normalizePath(file.path);
    const content = read(path);
    const expectedHash = extractSyncHeaderHash(file.content) ?? sourceHash;
    const actualHash = content === undefined ? undefined : parseSyncHeader(content)?.hash;
    let status: DriftStatus;
    if (content === undefined) status = "missing";
    else if (!actualHash) status = "unmanaged";
    else if (actualHash !== expectedHash) status = "drifted";
    else if (content === file.content || withoutBanner(content) === withoutBanner(file.content)) status = "in-sync";
    else status = "modified";
    summary[status === "in-sync" ? "inSync" : status]++;
    return { path, format: file.format, status, expectedHash, actualHash };
  });
  return { sourceHash, sourceFiles, hasDrift: summary.inSync !== entries.length, summary, entries };
}

export function detectRuleDrift(
  canonicalFiles: readonly RuleFileInput[], repoFiles: readonly RuleFileInput[], options: DriftOptions,
): DriftReport {
  const byPath = new Map(repoFiles.map(file => [normalizePath(file.path), file.content]));
  return inspectDrift(canonicalFiles, options, path => byPath.get(path));
}

const labels = {
  en: {
    title: "Agent Atlas sync drift", sources: "Sources", hash: "Source hash", file: "File", status: "Status",
    format: "Format", actual: "Header hash", "in-sync": "in-sync", drifted: "drifted", modified: "modified",
    unmanaged: "unmanaged", missing: "missing",
  },
  zh: {
    title: "Agent Atlas 同步漂移报告", sources: "源文件", hash: "源哈希", file: "文件", status: "状态",
    format: "格式", actual: "文件头哈希", "in-sync": "已同步", drifted: "已漂移", modified: "已修改",
    unmanaged: "未受管", missing: "缺失",
  },
};

function plain(text: string): string {
  return text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
}

function escapeMarkdown(text: string): string {
  return plain(text).replace(/[\\|<>&*_[\]~\x60]/g, char => "&#" + char.charCodeAt(0) + ";");
}

function overview(report: DriftReport, locale: Locale, escape: (text: string) => string) {
  const t = labels[locale];
  const s = report.summary;
  return [
    t.title,
    t.sources + " " + report.sourceFiles.map(escape).join(", ") + " · " + t.hash + " " + report.sourceHash,
    [t["in-sync"] + " " + s.inSync, t.drifted + " " + s.drifted, t.modified + " " + s.modified,
      t.unmanaged + " " + s.unmanaged, t.missing + " " + s.missing].join(" · "),
  ];
}

export function formatDriftText(report: DriftReport, locale: Locale = "en"): string {
  const t = labels[locale];
  return [
    ...overview(report, locale, plain),
    ...report.entries.map(entry => "[" + t[entry.status] + "] " + plain(entry.path) +
      " (" + entry.format + ")" + (entry.actualHash ? " " + entry.actualHash : "")),
  ].join("\n");
}

export function formatDriftMarkdown(report: DriftReport, locale: Locale = "en"): string {
  const t = labels[locale];
  const row = (...values: string[]) => "| " + values.join(" | ") + " |";
  return [
    "## " + overview(report, locale, escapeMarkdown).join("\n\n"), "",
    row(t.file, t.format, t.status, t.actual), row("---", "---", "---", "---"),
    ...report.entries.map(entry => row(escapeMarkdown(entry.path), entry.format, t[entry.status], entry.actualHash ?? "—")),
  ].join("\n");
}
