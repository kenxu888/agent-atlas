import { InvalidParams, isObject } from "./schema.js";
import { callMcpTool, MCP_TOOLS } from "./tools.js";
import type { McpServerOptions } from "./workspace.js";

export const MCP_VERSION = "0.1.0";
export const MCP_SERVER_INFO = { name: "agent-atlas", version: MCP_VERSION } as const;
export const MCP_PROTOCOL_VERSIONS = ["2025-03-26", "2024-11-05"] as const;

type RequestId = string | number;
export type JsonRpcResponse = { jsonrpc: "2.0"; id: RequestId; result: object } |
  { jsonrpc: "2.0"; id: RequestId | null; error: { code: number; message: string } };
export type McpResponse = JsonRpcResponse | JsonRpcResponse[] | undefined;

function failure(code: number, message: string, id: RequestId | null = null): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export function parseError() {
  return failure(-32700, "Parse error");
}

function initialize(params: Record<string, unknown>) {
  const { protocolVersion, capabilities, clientInfo } = params;
  if ((protocolVersion !== undefined && typeof protocolVersion !== "string") ||
      (capabilities !== undefined && !isObject(capabilities)) ||
      (clientInfo !== undefined && !isObject(clientInfo))) throw new InvalidParams("Invalid initialize params");
  return {
    protocolVersion: MCP_PROTOCOL_VERSIONS.find(version => version === protocolVersion) ?? MCP_PROTOCOL_VERSIONS[0],
    capabilities: { tools: { listChanged: false } },
    serverInfo: MCP_SERVER_INFO,
  };
}

export function createMcpServer({ allowedRoot = process.cwd() }: McpServerOptions = {}) {
  function dispatch(request: unknown, batch = false): JsonRpcResponse | undefined {
    if (!isObject(request) || request.jsonrpc !== "2.0") return failure(-32600, "Invalid Request");
    const { method, id, params = {} } = request;
    const hasId = Object.hasOwn(request, "id");
    const validId = typeof id === "string" || (typeof id === "number" && Number.isSafeInteger(id));
    if (hasId && !validId) return failure(-32600, "Invalid Request");
    if (typeof method !== "string") {
      // A peer's response never requires a reply.
      if (!Object.hasOwn(request, "method") && hasId && (("result" in request) !== ("error" in request))) return;
      return failure(-32600, "Invalid Request");
    }
    // Includes notifications/initialized. No notification, even an unknown one, gets a response.
    if (!hasId || !validId) return;
    if (!isObject(params)) return failure(-32602, "Invalid params", id);
    try {
      let result: object;
      switch (method) {
        case "initialize":
          if (batch) return failure(-32600, "Initialize must be sent separately", id);
          result = initialize(params);
          break;
        case "ping":
          result = {};
          break;
        case "tools/list":
          if (params.cursor !== undefined && typeof params.cursor !== "string") {
            throw new InvalidParams("Invalid cursor");
          }
          result = { tools: MCP_TOOLS };
          break;
        case "tools/call":
          if (typeof params.name !== "string") throw new InvalidParams("A tool name is required");
          result = callMcpTool(params.name, params.arguments, { allowedRoot });
          break;
        default:
          return failure(-32601, "Method not found", id);
      }
      return { jsonrpc: "2.0", id, result };
    } catch (error) {
      if (error instanceof InvalidParams) return failure(-32602, error.message, id);
      return failure(-32603, "Internal error", id);
    }
  }

  function handleRequest(request: unknown): McpResponse {
    if (!Array.isArray(request)) return dispatch(request);
    if (!request.length) return failure(-32600, "Invalid Request");
    const replies = request.map(item => dispatch(item, true)).filter(item => item !== undefined);
    return replies.length ? replies : undefined;
  }

  function handleMessage(message: string): McpResponse {
    let request: unknown;
    try {
      request = JSON.parse(message);
    } catch {
      return parseError();
    }
    return handleRequest(request);
  }

  return { handleRequest, handleMessage };
}

export type McpServer = ReturnType<typeof createMcpServer>;
export type { McpServerOptions };
