import { request, type IncomingHttpHeaders } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_HTTP_BODY_BYTES, startMcpHttpServer, type McpHttpServerHandle } from "../src/index.js";

interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
}

let server: McpHttpServerHandle;
const ping = JSON.stringify({ jsonrpc: "2.0", method: "ping", id: 0 });
const init = JSON.stringify({ jsonrpc: "2.0", method: "initialize", id: 1,
  params: { protocolVersion: "2024-11-05" } });

async function send(
  method: string, path: string, body = "", headers: Record<string, string> = {}, chunked = false,
): Promise<Reply> {
  const response = await new Promise<Reply>((resolve, reject) => {
    const req = request({
      host: server.host, port: server.port, method, path, agent: false,
      headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
    }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({
        status: res.statusCode!, headers: res.headers, text: Buffer.concat(chunks).toString("utf8"),
      }));
    });
    req.on("error", reject);
    req.setTimeout(4000, () => req.destroy(new Error("Request timed out")));
    if (chunked) {
      req.write(body.slice(0, 10));
      req.write(body.slice(10));
      req.end();
    } else req.end(body);
  });
  // Check every status, including bodyless replies and security rejections.
  expect(response.headers["cache-control"]).toBe("no-store");
  return response;
}

beforeAll(async () => { server = await startMcpHttpServer({ port: 0 }); });
afterAll(async () => { await server.close(); });

describe("Streamable HTTP", () => {
  it("binds to a local ephemeral port and reports health", async () => {
    expect(server.host).toBe("127.0.0.1");
    expect(server.port).toBeGreaterThan(0);
    expect(server.url).toBe("http://127.0.0.1:" + server.port + "/mcp");
    const response = await send("GET", "/health");
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(response.text)).toEqual({
      ok: true, name: "agent-atlas", version: "0.1.0", transport: "streamable-http",
    });
  });

  it("routes health and MCP queries with the standard Streamable HTTP Accept header", async () => {
    const health = await send("GET", "/health?probe=1");
    expect(health.status).toBe(200);
    expect(JSON.parse(health.text)).toMatchObject({ ok: true, transport: "streamable-http" });

    const headers = { Accept: "application/json, text/event-stream" };
    const response = await send("POST", "/mcp?v=1", init, headers);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(response.text)).toMatchObject({ id: 1, result: { protocolVersion: "2024-11-05" } });
    const session = { ...headers, "Mcp-Session-Id": String(response.headers["mcp-session-id"]) };
    const removed = await send("DELETE", "/mcp?v=1", "", session);
    expect(removed.status).toBe(204);
    expect((await send("GET", "/other?path=/health")).status).toBe(404);
  });

  it("creates, uses and deletes isolated sessions", async () => {
    const first = await send("POST", "/mcp", init);
    const second = await send("POST", "/mcp", init);
    expect(first.status).toBe(200);
    expect(first.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(first.text)).toMatchObject({ id: 1, result: { protocolVersion: "2024-11-05" } });
    const id = first.headers["mcp-session-id"];
    const otherId = second.headers["mcp-session-id"];
    expect(typeof id === "string" && id.length > 0 && id !== otherId).toBe(true);
    const headers = { "Mcp-Session-Id": String(id) };
    const ready = JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(await send("POST", "/mcp", ready, headers)).toMatchObject({ status: 202, text: "" });
    const list = JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 2 });
    const tools = await send("POST", "/mcp", list, headers);
    expect(JSON.parse(tools.text).result.tools).toHaveLength(6);
    const call = JSON.stringify({ jsonrpc: "2.0", method: "tools/call", id: 3, params: {
      name: "audit_rules", arguments: { files: [{ path: "AGENTS.md", content: "运行测试。" }] },
    } });
    const report = await send("POST", "/mcp", call, headers, true);
    expect(JSON.parse(report.text).result.structuredContent.summary.fileCount).toBe(1);
    expect((await send("DELETE", "/mcp", "", headers)).status).toBe(204);
    expect((await send("DELETE", "/mcp", "", headers)).status).toBe(404);
    expect((await send("POST", "/mcp", ping, headers)).status).toBe(404);
    expect((await send("POST", "/mcp", ping, { "Mcp-Session-Id": String(otherId) })).status).toBe(200);
    expect((await send("DELETE", "/mcp", "", { "Mcp-Session-Id": String(otherId) })).status).toBe(204);
  });

  it("returns JSON-RPC parse and request errors with HTTP 400", async () => {
    for (const [body, code] of [["{", -32700], ["null", -32600]] as const) {
      const result = await send("POST", "/mcp", body);
      expect(result.status).toBe(400);
      expect(JSON.parse(result.text)).toMatchObject({ id: null, error: { code } });
    }
  });

  it("rejects unsupported media, paths and methods", async () => {
    expect((await send("POST", "/mcp", ping, { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await send("GET", "//[")).status).toBe(400);
    expect((await send("GET", "/other")).status).toBe(404);
    expect((await send("DELETE", "/mcp")).status).toBe(404);
    expect((await send("GET", "/mcp")).status).toBe(405);
  });

  it("accepts local origins and rejects untrusted Host headers", async () => {
    for (const origin of ["http://localhost", "https://127.0.0.1:8443", "http://[::1]:3333"]) {
      const response = await send("POST", "/mcp", ping, { Origin: origin });
      expect(response.status).toBe(200);
      expect(JSON.parse(response.text)).toEqual({ jsonrpc: "2.0", id: 0, result: {} });
    }
    expect((await send("GET", "/health", "", { Host: "other.invalid" })).status).toBe(403);
  });

  it.each(["null", "https://other.invalid", "http://localhost.invalid", "http://127.0.0.1:99999",
    "http://localhost/path", "file://localhost", "http://localhost, http://other.invalid"])(
    "rejects invalid Origin %s before processing messages", async origin => {
      expect((await send("POST", "/mcp", init, { Origin: origin })).status).toBe(403);
    },
  );

  it("checks the declared byte length before waiting for a large upload", async () => {
    const headers = { "Content-Length": String(MAX_HTTP_BODY_BYTES + 1) };
    expect((await send("POST", "/mcp", "", headers)).status).toBe(413);
  });

  it("enforces the same limit on chunked multibyte bodies and accepts exactly 2 MiB", async () => {
    const over = "汉".repeat(Math.ceil(MAX_HTTP_BODY_BYTES / 3));
    expect((await send("POST", "/mcp", over, {}, true)).status).toBe(413);
    expect((await send("POST", "/mcp", ping.padEnd(2 * 1024 * 1024))).status).toBe(200);
  });

  it.each(["0.0.0.0", "::", "other.invalid", "127.0.0.2", "localhost.invalid"])(
    "refuses binding to %s", async host => {
      await expect(startMcpHttpServer({ host, port: 0 })).rejects.toThrow(/loopback/);
    },
  );

  it("pins localhost to a loopback address and closes cleanly", async () => {
    const instance = await startMcpHttpServer({ host: "localhost", port: 0 });
    try {
      expect(instance.host).toBe("127.0.0.1");
    } finally {
      await instance.close();
    }
  });

  it("lets a request already accepted by the server finish during shutdown", async () => {
    const instance = await startMcpHttpServer({ port: 0 });
    let closing: Promise<void> | undefined;
    try {
      const text = await new Promise<string>((resolve, reject) => {
        const req = request(instance.url, {
          method: "POST", agent: false,
          headers: { Expect: "100-continue", "Content-Type": "application/json", "Content-Length": Buffer.byteLength(ping) },
        }, res => {
          let body = "";
          res.on("data", chunk => { body += chunk; });
          res.on("error", reject);
          res.on("end", () => resolve(body));
        });
        req.on("error", reject);
        req.once("continue", () => {
          closing = instance.close();
          req.end(ping);
        });
        req.flushHeaders();
      });
      expect(JSON.parse(text)).toEqual({ jsonrpc: "2.0", id: 0, result: {} });
    } finally {
      await (closing ?? instance.close());
    }
  });
});
