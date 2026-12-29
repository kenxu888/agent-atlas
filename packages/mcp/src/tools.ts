import {
  AGENT_FORMATS, convertRuleWorkspace, normalizeRuleWorkspace, type RuleFileInput,
} from "@agent-atlas/core";
import { auditRuleWorkspace, formatAuditText, type AuditOptions } from "@agent-atlas/auditor";
import { formatSimulationText, simulateFileScope, type SimulateOptions } from "@agent-atlas/atlas";
import {
  TEMPLATE_CATALOG, listTemplates, renderTemplate, syncFromCanonical,
  type RenderTemplateOptions, type SyncOptions,
} from "@agent-atlas/templates";
import { InvalidParams, object, validate } from "./schema.js";
import { readWorkspace, type McpServerOptions } from "./workspace.js";

const string = { type: "string" } as const;
const nonblank = { ...string, pattern: "\\S" };
const boolean = { type: "boolean" } as const;
const limit = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER } as const;
const locale = { ...string, enum: ["en", "zh"] };
const target = { ...string, enum: AGENT_FORMATS.map(format => format.id) };
const budgets = { alwaysOnBudget: limit, maxFileTokens: limit, totalBudget: limit };
const conversion = { merge: boolean, locale, preserveMetadata: boolean };

function withSource(properties: Parameters<typeof object>[0], required?: string[]) {
  const schema = object({
    files: {
      type: "array", items: object({ path: nonblank, content: string, format: target }, ["path", "content"]),
    },
    workspaceDir: { ...nonblank, description: "Directory within the server's allowed root to scan for rules." },
    ...properties,
  }, required);
  schema.oneOf = [{ required: ["files"] }, { required: ["workspaceDir"] }];
  return schema;
}

export const MCP_TOOLS = [
  {
    name: "audit_rules",
    description: "Audit rule files for conflicts, scope, clarity, hygiene and token budgets.",
    inputSchema: withSource({
      locale, ...budgets, ignoreRules: { type: "array", items: nonblank },
      minSeverity: { ...string, enum: ["info", "warning", "error"] },
    }),
  },
  {
    name: "simulate_file_scope",
    description: "Show which rules apply to a file, their token costs and active conflicts.",
    inputSchema: withSource({
      filePath: nonblank, formats: { type: "array", items: target },
      includeManual: boolean, includeModelDecision: boolean, tokenBudget: limit, locale,
    }, ["filePath"]),
  },
  {
    name: "convert_rules",
    description: "Convert rule files to a client format in memory, without writing files.",
    inputSchema: withSource({ target, ...conversion }, ["target"]),
  },
  {
    name: "token_budget",
    description: "Check always-on, per-file and total token budgets with a breakdown for each file.",
    inputSchema: withSource({ ...budgets, locale }),
  },
  {
    name: "sync_from_source",
    description: "Preview a read-only sync plan for multiple formats. Prefer canonical rules, then AGENTS.md.",
    inputSchema: withSource({
      targets: { type: "array", items: target, minItems: 1 }, ...conversion, includeSyncHeader: boolean,
    }, ["targets"]),
  },
  {
    name: "list_templates",
    description: "Search rule templates by category or text, or supply renderId to render one template.",
    inputSchema: object({
      category: { ...string, enum: [...new Set(TEMPLATE_CATALOG.map(t => t.category))] },
      query: string, renderId: { ...string, enum: TEMPLATE_CATALOG.map(t => t.id) },
      target, locale, projectName: string, packageManager: string, testCommand: string,
    }),
  },
] as const;

export type McpToolName = typeof MCP_TOOLS[number]["name"];
type ToolArguments = AuditOptions & SimulateOptions & RenderTemplateOptions & Partial<SyncOptions> & {
  files?: RuleFileInput[];
  workspaceDir?: string;
  filePath?: string;
  category?: string;
  query?: string;
  renderId?: string;
};

export interface McpToolResult {
  content: { type: "text"; text: string }[];
  structuredContent: object;
}

function result(data: object, summary: string): McpToolResult {
  // Both supported revisions have clients that only consume text blocks.
  return {
    content: [{ type: "text", text: summary }, { type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function callMcpTool(name: string, input: unknown = {}, options: McpServerOptions = {}): McpToolResult {
  const tool = MCP_TOOLS.find(item => item.name === name);
  if (!tool) throw new InvalidParams("Unknown tool");
  validate(tool.inputSchema, input);
  const args = input as ToolArguments;
  const zh = args.locale === "zh";
  if (tool.name === "list_templates") {
    if (args.renderId) {
      const rendered = renderTemplate(args.renderId, args);
      return result({ rendered }, rendered.path + " · " + rendered.tokens + " tokens");
    }
    const templates = listTemplates(args).map(({ bodyEn, bodyZh, ...meta }) => meta);
    const titles = templates.map(t => t.id + " — " + (zh ? t.nameZh : t.name));
    return result({ templates }, [templates.length + (zh ? " 个模板" : " templates"), ...titles].join("\n"));
  }

  const { files, existingFiles } = args.files
    ? { files: args.files, existingFiles: undefined }
    : readWorkspace(options.allowedRoot ?? process.cwd(), args.workspaceDir!, tool.name === "sync_from_source");
  if (tool.name === "sync_from_source") {
    const plan = syncFromCanonical(files, { ...args, targets: args.targets! });
    return result(plan, zh ? "预计生成 " + plan.files.length + " 个文件，未写入磁盘" :
      "Dry run for " + plan.files.length + " output files. No files written.");
  }

  const workspace = normalizeRuleWorkspace(files);
  switch (tool.name) {
    case "audit_rules": {
      const report = auditRuleWorkspace(workspace, { ...args, existingFiles });
      return result(report, formatAuditText(report, { locale: args.locale, maxFindings: 3 }));
    }
    case "simulate_file_scope": {
      const sim = simulateFileScope(workspace, args.filePath!, args);
      const summary = formatSimulationText(sim, args.locale);
      // Frontmatter uses a Map internally, which JSON.stringify would otherwise drop.
      const matchedDocs = sim.matchedDocs.map(match => {
        const { doc } = match;
        if (!doc.frontmatter) return match;
        const frontmatter = { ...doc.frontmatter, lineMap: Object.fromEntries(doc.frontmatter.lineMap) };
        return { ...match, doc: { ...doc, frontmatter } };
      });
      return result({ ...sim, matchedDocs }, summary);
    }
    case "convert_rules": {
      const converted = convertRuleWorkspace(workspace, { ...args, target: args.target! });
      const count = converted.files.length;
      return result(converted, (zh ? "已转换 " + count + " 个文件" : "Converted " + count + " files") +
        " · " + converted.target + " · " + converted.totalTokens + " tokens");
    }
    case "token_budget": {
      const { budget } = auditRuleWorkspace(workspace, args);
      const breakdown = workspace.docs.map(({ path, format, trigger, tokens }) =>
        ({ path, format, trigger, tokens: tokens.total, breakdown: tokens }));
      return result({ budget, files: breakdown }, [
        (zh ? "常驻 Token " : "Always-on tokens ") + budget.alwaysOnTokens + " / " + budget.alwaysOnBudget,
        (zh ? "总 Token " : "Total tokens ") + budget.totalTokens + " / " + budget.totalBudget,
        (zh ? "超限文件数 " : "Oversized files ") + budget.oversizedFiles.length,
      ].join("\n"));
    }
  }
}
