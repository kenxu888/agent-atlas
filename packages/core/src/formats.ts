import { normalizePath } from "./text.js";
import { parseFrontmatter } from "./frontmatter.js";
import type { AgentFormat, AgentFormatMetadata, RuleTriggerMode } from "./types.js";

function metadata(
  id: AgentFormat, label: string, labelZh: string, defaultPath: string,
  supportsGlobs: boolean, defaultTrigger: RuleTriggerMode = "always",
): AgentFormatMetadata {
  return { id, label, labelZh, defaultPath, supportsFrontmatter: supportsGlobs, supportsGlobs, defaultTrigger };
}

export const AGENT_FORMATS: readonly AgentFormatMetadata[] = [
  metadata("agents-md", "Codex / AGENTS.md", "Codex / 通用代理规则", "AGENTS.md", false),
  metadata("claude-md", "Claude Code", "Claude Code 规则", "CLAUDE.md", true),
  metadata("cursor-mdc", "Cursor", "Cursor 规则", ".cursor/rules/rules.mdc", true),
  metadata("copilot", "GitHub Copilot", "GitHub Copilot 指令", ".github/copilot-instructions.md", true),
  metadata("windsurf", "Windsurf", "Windsurf 规则", ".windsurf/rules/rules.md", true),
  metadata("cline", "Cline / Roo Code", "Cline / Roo Code 规则", ".clinerules/rules.md", false),
  metadata("gemini-md", "Gemini CLI", "Gemini CLI 规则", "GEMINI.md", false),
  metadata("antigravity", "Antigravity", "Antigravity 规则", ".agents/rules/rules.md", true),
  metadata("trae", "Trae", "Trae 规则", ".trae/rules/rules.md", true),
  metadata("kiro", "Kiro", "Kiro 引导规则", ".kiro/steering/rules.md", true),
  metadata("workbuddy", "WorkBuddy / CodeBuddy", "WorkBuddy / CodeBuddy 规则", "CODEBUDDY.md", false),
  metadata("hermes", "Hermes / OpenClaw", "Hermes / OpenClaw 契约", "SOUL.md", false),
  metadata("deepseek-dsh", "DeepSeek (dsh)", "DeepSeek Agent 规则", ".dsh/AGENTS.md", false),
  metadata("qwen-code", "Qwen Code", "Qwen Code 规则", "QWEN.md", false),
  metadata("qoder", "Qoder / Lingma", "Qoder / 通义灵码规则", ".qoder/rules/rules.md", true),
  metadata("comate", "Baidu Comate", "文心快码 Comate 规则", ".comate/rules/rules.md", true),
  metadata("junie", "JetBrains Junie", "JetBrains Junie 规则", ".junie/guidelines.md", false),
  metadata("augment", "Augment Code", "Augment Code 规则", ".augment/rules/rules.md", true),
  metadata("kilo-code", "Kilo Code", "Kilo Code 规则", ".kilocode/rules/rules.md", false),
  metadata("zed", "Zed", "Zed 规则", ".rules", false),
  metadata("goose", "Goose", "Goose 规则", ".goosehints", false),
  metadata("crush", "Crush", "Crush 规则", "CRUSH.md", false),
  metadata("amazon-q", "Amazon Q", "Amazon Q 规则", ".amazonq/rules/rules.md", false),
  metadata("skill-md", "Agent Skills", "代理技能 (SKILL.md)", ".agents/skills/rules/SKILL.md", true, "model-decision"),
];

export function formatInfo(format: AgentFormat): AgentFormatMetadata {
  const info = AGENT_FORMATS.find(entry => entry.id === format);
  if (!info) throw new Error("Unknown agent format");
  return info;
}

const names = new Map<string, AgentFormat>([
  ...AGENT_FORMATS.filter(meta => !meta.defaultPath.includes("/"))
    .map(meta => [meta.defaultPath.toLowerCase(), meta.id] as const),
  ["agents.override.md", "agents-md"], ["claude.local.md", "claude-md"],
  [".cursorrules", "cursor-mdc"], ["copilot-instructions.md", "copilot"],
  [".windsurfrules", "windsurf"], [".clinerules", "cline"],
  ["agents.local.md", "deepseek-dsh"], ["skill.md", "skill-md"],
  [".augment-guidelines", "augment"], [".augment-guidelines.md", "augment"],
]);

const folders = new Map<string, AgentFormat>([
  [".cursor/rules", "cursor-mdc"], [".github/instructions", "copilot"],
  [".claude/rules", "claude-md"], [".windsurf/rules", "windsurf"],
  [".clinerules", "cline"], [".roo/rules", "cline"],
  [".agents/rules", "antigravity"], [".agent/rules", "antigravity"],
  [".trae/rules", "trae"], [".kiro/steering", "kiro"],
  [".codebuddy/rules", "workbuddy"], [".qoder/rules", "qoder"],
  [".lingma/rules", "qoder"], [".comate/rules", "comate"],
  [".junie/rules", "junie"], [".junie/guidelines", "junie"],
  [".augment/rules", "augment"], [".kilocode/rules", "kilo-code"],
  [".amazonq/rules", "amazon-q"], [".agent-atlas/rules", "agents-md"],
]);

function formatFromPath(path: string): AgentFormat | undefined {
  if (/[\\/]$/.test(path)) return undefined;
  const parts = normalizePath(path).toLowerCase().split("/");
  const name = parts.pop()!;
  const parent = parts.at(-1);
  if (name === "agents.md" || name === "agents.override.md") {
    if (parent === ".dsh") return "deepseek-dsh";
    if (parent === ".junie") return "junie";
  }
  if (parent === ".junie" && name === "guidelines.md") return "junie";
  if (parent === ".codebuddy" && name === "rules.md") return "workbuddy";
  const exact = names.get(name);
  if (exact) return exact;
  if (name.endsWith(".mdr") && name.length > 4) return "comate";
  if (name.endsWith(".instructions.md") && name.length > ".instructions.md".length) return "copilot";
  const mdc = name.endsWith(".mdc") && name.length > 4;
  if (!mdc && !(name.endsWith(".md") && name.length > 3)) return undefined;
  for (let i = parts.length - 1; i >= 0; i--) {
    const pair = i + 1 < parts.length ? folders.get(parts[i] + "/" + parts[i + 1]) : undefined;
    const format = pair ?? folders.get(parts[i]!);
    if (format) return mdc && format !== "augment" ? "cursor-mdc" : format;
  }
  return mdc ? "cursor-mdc" : undefined;
}

/** Match rule files without guessing a format from content or falling back to AGENTS.md. */
export function isKnownRulePath(path: string): boolean {
  return formatFromPath(path) !== undefined;
}

export function detectAgentFormat(path: string, content = ""): AgentFormat {
  const format = formatFromPath(path);
  if (format) return format;
  const data = parseFrontmatter(content)?.data;
  if (data) {
    if ("applyTo" in data) return "copilot";
    if ("fileMatchPattern" in data || "inclusion" in data) return "kiro";
    if ("trigger" in data) return "windsurf";
    if ("paths" in data) return "claude-md";
    if ("name" in data && ("description" in data || "triggers" in data)) return "skill-md";
    if (data.type === "always_apply" || data.type === "agent_requested" || data.type === "manual") return "augment";
    if ("alwaysApply" in data || "globs" in data) return "cursor-mdc";
  }
  return "agents-md";
}
