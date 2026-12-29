import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import type { RuleFileInput } from "@agent-atlas/core";
import { discoverRuleFiles } from "./files.js";

const mime = {
  "/index.html": "text/html",
  "/styles.css": "text/css",
  "/app.js": "text/javascript",
};
type WebAssets = Record<keyof typeof mime, string>;

const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export interface UiServerOptions {
  host?: string;
  port?: number;
  cwd?: string;
  rootDir?: string;
  files?: readonly RuleFileInput[];
}

export interface UiServerHandle {
  url: string;
  port: number;
  close(): Promise<void>;
}

async function loadAssets(cwd: string): Promise<WebAssets> {
  const embedded = (globalThis as typeof globalThis & { __AGENT_ATLAS_WEB_ASSETS__?: WebAssets })
    .__AGENT_ATLAS_WEB_ASSETS__;
  if (embedded) return embedded;

  const roots: string[] = [];
  if (process.argv[1]) {
    const entry = dirname(resolve(process.argv[1]));
    if (/[\\/]packages[\\/]cli[\\/](dist|src)$/.test(entry)) roots.push(resolve(entry, "../../.."));
    if (/[\\/]dist[\\/]release$/.test(entry)) roots.push(resolve(entry, "../.."));
  }
  roots.push(cwd);
  if (/[\\/]packages[\\/]cli$/.test(cwd)) roots.push(resolve(cwd, "../.."));
  const dist = roots.map(root => resolve(root, "apps/web/dist"))
    .find(dir => existsSync(resolve(dir, "index.html")));
  if (!dist) throw new Error("Missing apps/web/dist. Run npm run -w @agent-atlas/web build.");
  return {
    "/index.html": await readFile(resolve(dist, "index.html"), "utf8"),
    "/styles.css": await readFile(resolve(dist, "styles.css"), "utf8"),
    "/app.js": await readFile(resolve(dist, "app.js"), "utf8"),
  };
}

function initialScript(files: readonly RuleFileInput[]): string {
  const json = JSON.stringify({ files }).replace(/[<>&\u2028\u2029]/g,
    char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
  return "globalThis.__AGENT_ATLAS_INITIAL__ = " + json + ";\n";
}

export async function startUiServer(options: UiServerOptions = {}): Promise<UiServerHandle> {
  const { host = "127.0.0.1", port = 0 } = options;
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") {
    throw new Error("UI requires a loopback host (127.0.0.1, localhost or ::1).");
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid UI port (0-65535).");
  const cwd = resolve(options.cwd ?? process.cwd());
  const assets = await loadAssets(cwd);
  const initial = initialScript(options.files ?? await discoverRuleFiles(resolve(cwd, options.rootDir ?? ".")));
  const hostname = host === "::1" ? "[::1]" : host;
  const server = createServer((req, res) => {
    res.setHeader("Content-Security-Policy", csp);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cache-Control", "no-store");

    // A remote origin resolving to a loopback IP must not read local rules.
    const authority = req.headers.host?.toLowerCase();
    const localPort = req.socket.localPort;
    if (!["127.0.0.1", "localhost", "[::1]"].some(name =>
      authority === name + ":" + localPort || (localPort === 80 && authority === name))) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    const path = req.url?.split("?")[0];
    const route = path === "/" ? "/index.html" : path;
    let body: string;
    if (route === "/initial.js") {
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      body = initial;
    } else if (route && Object.hasOwn(mime, route)) {
      const key = route as keyof WebAssets;
      res.setHeader("Content-Type", mime[key] + "; charset=utf-8");
      body = assets[key];
    } else {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("Content-Length", Buffer.byteLength(body));
    if (req.method === "HEAD") res.end();
    else res.end(body);
  });

  // Bind literals only, even when the caller asks for localhost.
  await new Promise<void>((accept, reject) => {
    server.once("error", reject);
    server.listen(port, host === "localhost" ? "127.0.0.1" : host, () => {
      server.off("error", reject);
      accept();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing UI server address");
  let closing: Promise<void> | undefined;
  return {
    url: "http://" + hostname + ":" + address.port + "/",
    port: address.port,
    close() {
      return closing ??= new Promise<void>((accept, reject) => {
        server.close(error => error ? reject(error) : accept());
        server.closeAllConnections();
      });
    },
  };
}

export function openBrowser(url: string, onError: () => void) {
  const command = process.platform === "win32" ? "rundll32.exe" :
    process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
  child.once("error", onError);
  child.unref();
}
