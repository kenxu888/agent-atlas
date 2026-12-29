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
  metadata("agents-md", "AGENTS.md", "通用代理规则", "AGENTS.md", false),
  metadata("claude-md", "Claude Code", "Claude Code 规则", "CLAUDE.md", true),
  metadata("cursor-mdc", "Cursor", "Cursor 规则", ".cursor/rules/rules.mdc", true),
  metadata("copilot", "GitHub Copilot", "GitHub Copilot 指令", ".github/copilot-instructions.md", true),
  metadata("windsurf", "Windsurf", "Windsurf 规则", ".windsurf/rules/rules.md", true),
  metadata("cline", "Cline / Roo Code", "Cline / Roo Code 规则", ".clinerules/rules.md", false),
  metadata("gemini-md", "Gemini CLI", "Gemini CLI 规则", "GEMINI.md", false),
  metadata("trae", "Trae", "Trae 规则", ".trae/rules/rules.md", true),
  metadata("kiro", "Kiro", "Kiro 引导规则", ".kiro/steering/rules.md", true),
  metadata("skill-md", "Agent Skills", "代理技能", ".agents/skills/rules/SKILL.md", true, "model-decision"),
];

export function formatInfo(format: AgentFormat): AgentFormatMetadata {
  const info = AGENT_FORMATS.find(entry => entry.id === format);
  if (!info) throw new Error("Unknown agent format");
  return info;
}

const names = new Map<string, AgentFormat>([
  ["agents.md", "agents-md"], ["agents.override.md", "agents-md"],
  ["claude.md", "claude-md"], ["claude.local.md", "claude-md"],
  [".cursorrules", "cursor-mdc"], ["copilot-instructions.md", "copilot"],
  [".windsurfrules", "windsurf"], [".clinerules", "cline"],
  ["gemini.md", "gemini-md"], ["skill.md", "skill-md"],
]);

const folders = new Map<string, AgentFormat>([
  [".cursor/rules", "cursor-mdc"], [".github/instructions", "copilot"],
  [".claude/rules", "claude-md"], [".windsurf/rules", "windsurf"],
  [".clinerules", "cline"], [".roo/rules", "cline"],
  [".trae/rules", "trae"], [".kiro/steering", "kiro"],
]);

export function detectAgentFormat(path: string, content = ""): AgentFormat {
  const parts = normalizePath(path).toLowerCase().split("/");
  const name = parts.pop()!;
  const exact = names.get(name);
  if (exact) return exact;
  if (name.endsWith(".mdc")) return "cursor-mdc";
  if (name.endsWith(".instructions.md")) return "copilot";
  if (name.endsWith(".md")) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const pair = i + 1 < parts.length ? folders.get(parts[i] + "/" + parts[i + 1]) : undefined;
      const format = pair ?? folders.get(parts[i]!);
      if (format) return format;
    }
  }
  const data = parseFrontmatter(content)?.data;
  if (data) {
    if ("applyTo" in data) return "copilot";
    if ("fileMatchPattern" in data || "inclusion" in data) return "kiro";
    if ("trigger" in data) return "windsurf";
    if ("paths" in data) return "claude-md";
    if ("name" in data && ("description" in data || "triggers" in data)) return "skill-md";
    if ("alwaysApply" in data || "globs" in data) return "cursor-mdc";
  }
  return "agents-md";
}
