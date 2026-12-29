const clients = [
  { id: "claude-desktop", label: "Claude Desktop", defaultPath: "claude_desktop_config.json" },
  { id: "claude-code", label: "Claude Code", defaultPath: ".mcp.json" },
  { id: "codex-cli", label: "Codex CLI", defaultPath: "~/.codex/config.toml" },
  { id: "cursor", label: "Cursor", defaultPath: ".cursor/mcp.json" },
  { id: "vscode", label: "VS Code", defaultPath: ".vscode/mcp.json" },
  { id: "windsurf", label: "Windsurf", defaultPath: "~/.codeium/windsurf/mcp_config.json" },
  { id: "cline", label: "Cline", defaultPath: "cline_mcp_settings.json" },
  { id: "antigravity", label: "Antigravity", defaultPath: "~/.gemini/antigravity/mcp_config.json" },
  { id: "gemini-cli", label: "Gemini CLI", defaultPath: ".gemini/settings.json" },
  { id: "opencode", label: "OpenCode", defaultPath: "opencode.json" },
  { id: "zed", label: "Zed", defaultPath: ".zed/settings.json" },
  { id: "roo-code", label: "Roo Code", defaultPath: ".roo/mcp.json" },
  { id: "trae", label: "Trae", defaultPath: ".trae/mcp.json" },
  { id: "kiro", label: "Kiro", defaultPath: ".kiro/settings/mcp.json" },
  { id: "cherry-studio", label: "Cherry Studio", defaultPath: "Settings > MCP Servers > Import from JSON" },
  { id: "workbuddy", label: "WorkBuddy / CodeBuddy", defaultPath: ".codebuddy/mcp.json" },
  { id: "qoder", label: "Qoder / Lingma", defaultPath: ".qoder/mcp.json" },
  { id: "comate", label: "Baidu Comate", defaultPath: ".comate/mcp.json" },
  { id: "augment", label: "Augment Code", defaultPath: ".augment/mcp.json" },
  { id: "kilo-code", label: "Kilo Code", defaultPath: ".kilocode/mcp.json" },
] as const;

export type McpClientId = typeof clients[number]["id"];

export interface McpClientConfigOptions {
  transport?: "stdio" | "http";
  url?: string;
  command?: string;
  args?: string[];
}

export interface McpClientConfigSnippet {
  id: McpClientId;
  label: string;
  format: "json" | "toml";
  defaultPath: string;
  content: string;
  notesEn: string;
  notesZh: string;
}

// JSON's basic string escapes also work in TOML. DEL must be escaped in TOML.
function tomlString(value: string) {
  if (/[\ud800-\udfff]/u.test(value)) throw new Error("Invalid Unicode in TOML string");
  return JSON.stringify(value).replace(/\x7f/g, "\\u007F");
}

function jsonConfig(id: McpClientId, command: string, args: string[], url?: string) {
  const name = "agent-atlas";
  const local = { command, args };
  const standard = url ? { type: "http", url } : { type: "stdio", ...local };
  switch (id) {
    case "vscode":
      return { servers: { [name]: standard } };
    case "opencode":
      return { mcp: { [name]: url
        ? { type: "remote", url, enabled: true }
        : { type: "local", command: [command, ...args], enabled: true } } };
    case "zed":
      return { context_servers: { [name]: url ? { url } : local } };
    case "claude-code":
      return { mcpServers: { [name]: standard } };
    case "gemini-cli":
      return { mcpServers: { [name]: url ? { httpUrl: url } : local } };
    case "antigravity":
    case "windsurf":
      return { mcpServers: { [name]: url ? { serverUrl: url } : local } };
    case "cline":
    case "cherry-studio":
      return { mcpServers: { [name]: url ? { type: "streamableHttp", url } : local } };
    case "roo-code":
    case "kilo-code":
      return { mcpServers: { [name]: url ? { type: "streamable-http", url } : local } };
    case "claude-desktop":
    case "trae":
    case "workbuddy":
    case "qoder":
    case "comate":
      return { mcpServers: { [name]: url ? { type: "http", url } : local } };
    default:
      return { mcpServers: { [name]: url ? { url } : local } };
  }
}

export function generateMcpClientConfig(
  clientId: McpClientId, options: McpClientConfigOptions = {},
): McpClientConfigSnippet {
  const client = clients.find(item => item.id === clientId);
  if (!client) throw new Error("Unknown MCP client");
  const command = options.command ?? "npx";
  const args = options.args ?? (options.command ? [] : ["-y", "@agent-atlas/mcp"]);
  const url = options.transport === "http" ? options.url ?? "http://127.0.0.1:3333/mcp" : undefined;
  if (url !== undefined && !/^https?:\/\/\S+$/i.test(url)) throw new Error("Expected an HTTP URL");

  const toml = clientId === "codex-cli";
  const content = toml
    ? "[mcp_servers.agent-atlas]\n" + (url ? "url = " + tomlString(url) :
      "command = " + tomlString(command) + "\nargs = [" + args.map(tomlString).join(", ") + "]")
    : JSON.stringify(jsonConfig(clientId, command, args, url), null, 2);
  let notesEn = url
    ? "Start the HTTP server first, then merge this entry into the client settings."
    : "Merge this entry into the client settings. The client starts the stdio server.";
  let notesZh = url
    ? "先启动 HTTP 服务，再将此条目合并到客户端设置。"
    : "将此条目合并到客户端设置，客户端将启动 stdio 服务。";
  if (clientId === "claude-desktop" && url) {
    notesEn = "Desktop versions with stdio-only local settings require the stdio snippet for loopback servers.";
    notesZh = "若桌面版的本地设置仅支持 stdio，请使用 stdio 配置连接本机服务。";
  }
  return { ...client, format: toml ? "toml" : "json", content, notesEn, notesZh };
}

export const MCP_CLIENTS: readonly McpClientConfigSnippet[] = clients.map(client =>
  generateMcpClientConfig(client.id));
