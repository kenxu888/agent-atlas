import { describe, expect, it } from "vitest";
import { AGENT_FORMATS } from "@agent-atlas/core";
import { createMcpServer, MCP_TOOLS } from "../src/index.js";

const { handleRequest, handleMessage } = createMcpServer();
const ping = { jsonrpc: "2.0", method: "ping", id: 0 };
const ready = { jsonrpc: "2.0", method: "notifications/initialized" };

describe("JSON-RPC and MCP lifecycle", () => {
  it.each([
    ["2025-03-26", "2025-03-26"], ["2024-11-05", "2024-11-05"],
    ["unknown", "2025-03-26"], [undefined, "2025-03-26"],
  ])("negotiates %s", (protocolVersion, expected) => {
    const params = { protocolVersion, capabilities: {}, clientInfo: { name: "test", version: "1" } };
    expect(handleRequest({ ...ping, method: "initialize", id: "start", params })).toEqual({
      jsonrpc: "2.0", id: "start", result: {
        protocolVersion: expected, capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "agent-atlas", version: "0.1.0" },
      },
    });
    expect(handleRequest(ready)).toBeUndefined();
    expect(handleRequest(ping)).toEqual({ jsonrpc: "2.0", id: 0, result: {} });
  });

  it("advertises the complete set of tools with closed argument schemas", () => {
    expect(handleRequest({ ...ping, method: "tools/list" })).toMatchObject({ result: { tools: MCP_TOOLS } });
    expect(MCP_TOOLS.map(tool => tool.name)).toEqual([
      "audit_rules", "simulate_file_scope", "convert_rules", "token_budget", "sync_from_source", "list_templates",
    ]);
    for (const tool of MCP_TOOLS) {
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      if (tool.name !== "list_templates") {
        expect(tool.inputSchema.oneOf).toEqual([{ required: ["files"] }, { required: ["workspaceDir"] }]);
      }
    }
  });

  it("advertises all 24 formats in every source, filter and target enum", () => {
    const ids = AGENT_FORMATS.map(({ id }) => id);
    expect(ids).toHaveLength(24);
    const format = { type: "string", enum: ids };
    for (const { name, inputSchema: { properties } } of MCP_TOOLS) {
      if (name !== "list_templates") {
        expect(properties.files).toMatchObject({ items: { properties: { format } } });
      }
      if (name === "simulate_file_scope") expect(properties.formats).toMatchObject({ items: format });
      if (name === "sync_from_source") expect(properties.targets).toMatchObject({ items: format });
      if (name === "convert_rules" || name === "list_templates") expect(properties.target).toEqual(format);
    }
  });

  it("distinguishes invalid JSON and invalid request envelopes", () => {
    expect(handleMessage("{")).toEqual({
      jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" },
    });
    for (const input of [[], null, true, {}, { ...ping, jsonrpc: "1.0" }, { ...ping, id: {} }, { ...ping, method: 3 }]) {
      expect(handleRequest(input)).toMatchObject({ id: null, error: { code: -32600 } });
    }
  });

  it("preserves ids on method and parameter errors", () => {
    expect(handleRequest({ ...ping, method: "unknown" })).toMatchObject({ id: 0, error: { code: -32601 } });
    for (const request of [
      { ...ping, params: [] }, { ...ping, method: "initialize", params: { protocolVersion: 1 } },
      { ...ping, method: "tools/list", params: { cursor: false } }, { ...ping, method: "tools/call" },
    ]) expect(handleRequest(request)).toMatchObject({ id: 0, error: { code: -32602 } });
  });

  it("does not expose unexpected internal errors", () => {
    const params = { get name() { throw new Error("test failure details"); } };
    expect(handleRequest({ ...ping, method: "tools/call", params })).toEqual({
      jsonrpc: "2.0", id: 0, error: { code: -32603, message: "Internal error" },
    });
  });

  it("omits replies to notifications and responses even in a mixed batch", () => {
    const unknown = { ...ready, method: "notifications/other" };
    expect(handleRequest([ready, unknown, { jsonrpc: "2.0", id: 4, result: {} }])).toBeUndefined();
    expect(handleRequest([ready, ping, unknown, 2, { ...ping, method: "initialize" }])).toMatchObject([
      { id: 0, result: {} }, { id: null, error: { code: -32600 } }, { id: 0, error: { code: -32600 } },
    ]);
  });
});
