import { parseArgs } from "node:util";
import { generateMcpClientConfig, MCP_CLIENTS } from "./client-configs.js";
import { loopbackHost, mcpEndpoint } from "./http.js";
import { MCP_VERSION } from "./server.js";

const usage = [
  "agent-atlas-mcp [--transport stdio]",
  "agent-atlas-mcp --transport http [--host 127.0.0.1] [--port 3333]",
  "agent-atlas-mcp --print-config <client|all> [--transport stdio|http] [--url <endpoint>]",
  "agent-atlas-mcp --help | --version",
  "",
  "Workspace reads are confined to the launch directory.",
  "Supported clients",
  MCP_CLIENTS.map(client => client.id).join(", "),
].join("\n");

export function parseMcpArgs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      transport: { type: "string", default: "stdio" },
      host: { type: "string", default: "127.0.0.1" },
      port: { type: "string", default: "3333" },
      "print-config": { type: "string" },
      url: { type: "string" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (values.help) return { kind: "print", text: usage } as const;
  if (values.version) return { kind: "print", text: MCP_VERSION } as const;

  const { transport, host, "print-config": id } = values;
  const port = Number(values.port);
  if (transport !== "http" && transport !== "stdio") throw new Error("Expected --transport stdio or http");
  if (!/^\d+$/.test(values.port) || port > 65535) throw new Error("Expected --port between 0 and 65535");
  loopbackHost(host);
  if (id !== undefined) {
    const options = { transport, url: values.url ?? mcpEndpoint(host, port) } as const;
    if (id === "all") {
      const snippets = MCP_CLIENTS.map(client => generateMcpClientConfig(client.id, options));
      return { kind: "print", text: JSON.stringify(snippets, null, 2) } as const;
    }
    const client = MCP_CLIENTS.find(item => item.id === id);
    if (!client) throw new Error("Unknown client. Use --help to list supported clients.");
    return { kind: "print", text: generateMcpClientConfig(client.id, options).content } as const;
  }
  return { kind: transport, host, port } as const;
}
