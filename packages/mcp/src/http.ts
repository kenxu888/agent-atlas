import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createMcpServer, MCP_SERVER_INFO, type McpServerOptions } from "./server.js";

export const MAX_HTTP_BODY_BYTES = 2 * 1024 * 1024;
const sessionHeader = "Mcp-Session-Id";

export interface McpHttpServerOptions extends McpServerOptions {
  host?: string;
  port?: number;
}

export interface McpHttpServerHandle {
  host: string;
  port: number;
  url: string;
  close(): Promise<void>;
}

export function loopbackHost(host: string): string {
  if (host === "localhost") return "127.0.0.1";
  if (host !== "127.0.0.1" && host !== "::1") throw new Error("Only loopback hosts are allowed");
  return host;
}

export function mcpEndpoint(host: string, port: number) {
  return "http://" + (host === "::1" ? "[::1]" : host) + ":" + port + "/mcp";
}

function localAuthority(value: string) {
  const match = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/i.exec(value);
  return !!match && (!match[1] || Number(match[1]) <= 65535);
}

function localOrigin(origin: string | undefined) {
  if (origin === undefined) return true;
  const match = /^https?:\/\/(.+)$/i.exec(origin);
  return !!match && localAuthority(match[1]!);
}

function reply(res: ServerResponse, status: number, body?: unknown) {
  res.statusCode = status;
  res.setHeader("Cache-Control", "no-store");
  if (body === undefined) return res.end();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage) {
  if (Number(req.headers["content-length"]) > MAX_HTTP_BODY_BYTES) return;
  const chunks: Buffer[] = [];
  let bytes = 0;
  // An early return must leave the socket open long enough to send the 413.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > MAX_HTTP_BODY_BYTES) return;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes).toString("utf8");
}

export async function startMcpHttpServer({
  host = "127.0.0.1", port = 3333, allowedRoot,
}: McpHttpServerOptions = {}): Promise<McpHttpServerHandle> {
  const bind = loopbackHost(host);
  const rpc = createMcpServer({ allowedRoot });
  const sessions = new Set<string>();

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (!localAuthority(req.headers.host ?? "") || !localOrigin(req.headers.origin)) {
      return reply(res, 403, { error: "Loopback hosts and origins only" });
    }
    let pathname: string;
    try {
      pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    } catch {
      return reply(res, 400, { error: "Invalid request URL" });
    }
    if (pathname === "/health" && req.method === "GET") {
      return reply(res, 200, { ok: true, ...MCP_SERVER_INFO, transport: "streamable-http" });
    }
    if (pathname !== "/mcp") return reply(res, 404);
    if (req.method !== "POST" && req.method !== "DELETE") {
      res.setHeader("Allow", "POST, DELETE");
      return reply(res, 405);
    }
    const session = req.headers["mcp-session-id"];
    if (session !== undefined && (typeof session !== "string" || !sessions.has(session))) {
      return reply(res, 404, { error: "Unknown session" });
    }
    if (req.method === "DELETE") {
      return reply(res, session && sessions.delete(session) ? 204 : 404);
    }

    const type = req.headers["content-type"];
    if (type && type.split(";")[0]!.trim().toLowerCase() !== "application/json") return reply(res, 415);
    const body = await readBody(req);
    if (body === undefined) {
      res.setHeader("Connection", "close");
      req.resume();
      return reply(res, 413, { error: "Request body too large" });
    }
    const response = rpc.handleMessage(body);
    if (response === undefined) return reply(res, 202);
    if (!Array.isArray(response)) {
      if ("error" in response && [-32700, -32600].includes(response.error.code)) return reply(res, 400, response);
      if ("result" in response && "serverInfo" in response.result) {
        const id = session ?? randomUUID();
        if (!session && sessions.size >= 1024) sessions.delete(sessions.values().next().value!);
        sessions.add(id);
        res.setHeader(sessionHeader, id);
      }
    }
    return reply(res, 200, response);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) reply(res, 500, { error: "Internal error" });
      else res.destroy();
    });
  });
  server.listen(port, bind);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing HTTP address");
  return {
    host: bind, port: address.port, url: mcpEndpoint(bind, address.port),
    close() {
      return new Promise<void>((resolve, reject) => {
        // Let active requests finish, but bound shutdown if a sender stalls mid-body.
        const timeout = setTimeout(() => server.closeAllConnections(), 5000).unref();
        server.close(error => {
          clearTimeout(timeout);
          sessions.clear();
          if (error) reject(error);
          else resolve();
        });
      });
    },
  };
}
