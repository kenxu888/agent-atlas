import {
  detectAgentFormat, estimateTokens, normalizePath, normalizeRuleWorkspace, parseFrontmatter,
  type AgentFormat, type ConversionNote, type ConvertedFile, type Locale, type RuleFileInput,
} from "@agent-atlas/core";
import { compileRules } from "./compile.js";

export interface SyncOptions {
  targets: readonly AgentFormat[];
  merge?: boolean;
  locale?: Locale;
  includeSyncHeader?: boolean;
  preserveMetadata?: boolean;
}

export interface SyncedOutputFile extends ConvertedFile {
  sourceHash: string;
}

export interface SyncPlanResult {
  sourceHash: string;
  sourceFiles: string[];
  files: SyncedOutputFile[];
  notes: ConversionNote[];
  totalTokens: number;
}

/** FNV-1a over UTF-8, XOR-folded from 64 to 32 bits for the eight-digit sync field. */
export function computeContentHash(text: string): string {
  let hash = 0xcbf29ce484222325n;
  function addByte(byte: number) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  for (const char of text) {
    let cp = char.codePointAt(0)!;
    // Match the UTF-8 replacement behavior for an isolated UTF-16 surrogate.
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) {
      addByte(cp);
      continue;
    }
    if (cp < 0x800) {
      addByte(0xc0 | (cp >> 6));
    } else {
      if (cp < 0x10000) {
        addByte(0xe0 | (cp >> 12));
      } else {
        addByte(0xf0 | (cp >> 18));
        addByte(0x80 | ((cp >> 12) & 63));
      }
      addByte(0x80 | ((cp >> 6) & 63));
    }
    addByte(0x80 | (cp & 63));
  }
  return BigInt.asUintN(32, hash ^ (hash >> 32n)).toString(16).padStart(8, "0");
}

function sourceLabel(path: string): string {
  // Keep paths readable without letting a filename close the comment or add fields.
  return path.replace(/--|[\s\x00-\x1f<>,%=]/gu, part => part === "--" ? "%2D%2D" : encodeURIComponent(part));
}

// Only complete blank lines can precede a banner. Never search inside Markdown.
const syncHeader = /^(?:[ \t]*[\r\n])*<!-- agent-atlas-sync source=([^\s<>=]+) hash=([0-9a-f]{8}) -->[ \t]*(?:\r\n?|\n|$)/;

// Core normalizes line endings when parsing YAML. Locate the same boundary
// in the original text so removing a banner preserves every other byte.
function bodyOffset(content: string): number {
  const header = parseFrontmatter(content);
  if (!header?.raw) return content.startsWith("\uFEFF") ? 1 : 0;
  const newline = /\r\n?|\n/g;
  for (let line = 0; line < header.endLine; line++) {
    if (!newline.exec(content)) return content.length;
  }
  return newline.lastIndex;
}

function readSyncHeader(content: string) {
  const start = bodyOffset(content);
  const match = syncHeader.exec(content.slice(start));
  if (!match) return undefined;
  const [, labels, hash] = match;
  if (!labels || !hash) return undefined;
  // Split before decoding so an escaped comma stays inside its filename.
  const parts = labels.split(",");
  if (parts.includes("")) return undefined;
  try {
    const sources = parts.map(decodeURIComponent);
    return { header: { sources, hash }, start, end: start + match[0].length };
  } catch {
    // An invalid percent escape must not cause sync to discard user text.
    return undefined;
  }
}

export function parseSyncHeader(content: string): { sources: string[]; hash: string } | undefined {
  return readSyncHeader(content)?.header;
}

export function extractSyncHeaderHash(content: string): string | undefined {
  return parseSyncHeader(content)?.hash;
}

// AGENTS.md may itself be one of the targets. A previous banner is generated
// metadata and must not become part of the next hash or the next rule body.
function canonicalInput({ path, content, format }: RuleFileInput): RuleFileInput {
  if (content.includes("<!-- agent-atlas-sync ")) {
    const match = readSyncHeader(content);
    if (match) content = content.slice(0, match.start) + content.slice(match.end);
  }
  const store = ".agent-atlas/rules/";
  path = normalizePath(path);
  if (!format && path.toLowerCase().startsWith(store)) {
    // A neutral filename lets core check frontmatter before reserved names like AGENTS.md.
    // With no recognized fields, use the native path relative to the canonical store.
    const inferred = detectAgentFormat("rule.md", content);
    format = inferred === "agents-md" ? detectAgentFormat(path.slice(store.length), content) : inferred;
  }
  return { path, content, format };
}

export function syncFromCanonical(
  sourceFiles: readonly RuleFileInput[], options: SyncOptions,
): SyncPlanResult {
  const inputs = sourceFiles.map(canonicalInput);
  const workspace = normalizeRuleWorkspace(inputs);
  const paths = workspace.docs.map(doc => doc.path);
  // A lone file can be checked directly. For a bundle, include file boundaries,
  // paths and formats in source order, since order also determines merged output.
  const sourceHash = computeContentHash(inputs.length === 1 ? inputs[0]!.content :
    JSON.stringify(inputs.map(({ content }, i) => [paths[i], workspace.docs[i]!.format, content])));
  const header = "<!-- agent-atlas-sync source=" + paths.map(sourceLabel).join(",") +
    " hash=" + sourceHash + " -->\n";
  const plan: SyncPlanResult = { sourceHash, sourceFiles: paths, files: [], notes: [], totalTokens: 0 };

  for (const target of new Set(options.targets)) {
    const result = compileRules(workspace, {
      target, merge: options.merge, locale: options.locale,
      preserveMetadata: options.preserveMetadata,
    });
    plan.notes.push(...result.notes);
    for (const file of result.files) {
      let { content, tokens } = file;
      if (options.includeSyncHeader !== false) {
        const offset = bodyOffset(content);
        content = content.slice(0, offset) + header + content.slice(offset);
        tokens = estimateTokens(content);
      }
      plan.files.push({ ...file, content, tokens, sourceHash });
      plan.totalTokens += tokens;
    }
  }
  return plan;
}
