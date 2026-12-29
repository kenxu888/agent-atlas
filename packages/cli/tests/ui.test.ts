import { request, type IncomingHttpHeaders } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AGENT_FORMATS } from "@agent-atlas/core";
import { startUiServer, type UiServerHandle, type UiServerOptions } from "../src/index.js";
import { fixture } from "./fixtures.js";

const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const assets = {
  "/index.html": '<script src="/initial.js"></script><script src="/app.js"></script>',
  "/app.js": "console.log('ready')",
  "/styles.css": "body { color: blue }",
};
const disk = {
  "apps/web/dist/index.html": "local page",
  "apps/web/dist/app.js": "local application",
  "apps/web/dist/styles.css": "local styles",
  "apps/web/dist/initial.js": "stale initial data",
};
const servers: UiServerHandle[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  for (const server of servers.splice(0)) await server.close();
});

async function start(options: UiServerOptions) {
  const server = await startUiServer(options);
  servers.push(server);
  return server;
}

interface Response {
  status: number | undefined;
  headers: IncomingHttpHeaders;
  body: string;
}

function fetchLocal(server: Pick<UiServerHandle, "url">, path: string, method = "GET", host?: string) {
  return new Promise<Response>((accept, reject) => {
    const req = request(server.url, {
      path, method, agent: false, headers: host ? { Host: host } : {},
    }, res => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { body += chunk; });
      res.once("error", reject);
      res.on("end", () => accept({ status: res.statusCode, headers: res.headers, body }));
    });
    req.once("error", reject);
    req.end();
  });
}

function initialData(script: string) {
  const prefix = "globalThis.__AGENT_ATLAS_INITIAL__ = ";
  expect(script.startsWith(prefix)).toBe(true);
  expect(script.trimEnd().endsWith(";")).toBe(true);
  return JSON.parse(script.trimEnd().slice(prefix.length, -1));
}

describe("local web assets", () => {
  it("prefers embedded content and sends the exact policy on each response", async () => {
    const repo = fixture(disk);
    vi.stubGlobal("__AGENT_ATLAS_WEB_ASSETS__", assets);
    const server = await start({ cwd: repo.cwd, port: 0 });
    expect(server.port).toBeGreaterThan(0);
    expect(server.url).toBe("http://127.0.0.1:" + server.port + "/");
    for (const path of ["/", "/index.html", "/styles.css", "/app.js", "/initial.js"]) {
      const result = await fetchLocal(server, path);
      expect(result.status).toBe(200);
      expect(result.headers["content-security-policy"]).toBe(policy);
      expect(result.headers["x-content-type-options"]).toBe("nosniff");
      expect(result.headers["cross-origin-resource-policy"]).toBe("same-origin");
      expect(result.headers["cache-control"]).toBe("no-store");
      const mime = path.endsWith("js") ? "javascript" : path.endsWith("css") ? "css" : "html";
      expect(result.headers["content-type"]).toContain(mime);
      if (path === "/initial.js") expect(initialData(result.body)).toEqual({ files: [] });
      else expect(result.body).toBe(assets[(path === "/" ? "/index.html" : path) as keyof typeof assets]);
    }
  });

  it("falls back to apps/web/dist, ignoring disk initial data, and escapes the full preloaded payload", async () => {
    const content = "# A & B\n</script><script>1</script>\u2028\u2029\"quoted\"\\\n中文";
    const repo = fixture({ ...disk, "lib/AGENTS.md": content, "lib/README.md": "ordinary" });
    const server = await start({ cwd: repo.cwd, rootDir: "lib" });
    expect((await fetchLocal(server, "/")).body).toBe("local page");
    expect((await fetchLocal(server, "/styles.css?theme=light")).body).toBe("local styles");
    expect((await fetchLocal(server, "/app.js")).body).toBe("local application");
    const result = await fetchLocal(server, "/initial.js");
    expect(result.body).not.toMatch(/[<>&\u2028\u2029]/);
    expect(initialData(result.body)).toEqual({ files: [{ path: "AGENTS.md", content }] });
  });

  it.each(["/", "/initial.js"])("returns the GET byte length and no body for HEAD %s", async path => {
    vi.stubGlobal("__AGENT_ATLAS_WEB_ASSETS__", { ...assets, "/index.html": "<title>规则</title>" });
    const server = await start({ files: [{ path: "AGENTS.md", content: "中文 & <test>" }] });
    const get = await fetchLocal(server, path);
    const head = await fetchLocal(server, path, "HEAD");
    expect(head.status).toBe(200);
    expect(head.body).toBe("");
    expect(head.headers["content-length"]).toBe(String(Buffer.byteLength(get.body)));
    expect(head.headers["content-length"]).toBe(get.headers["content-length"]);
    expect(head.headers["content-type"]).toBe(get.headers["content-type"]);
    expect(head.headers["content-security-policy"]).toBe(policy);
  });

  it("matches Host without case sensitivity and still checks the exact name and port", async () => {
    vi.stubGlobal("__AGENT_ATLAS_WEB_ASSETS__", assets);
    const server = await start({ files: [] });
    const get = (host: string) => fetchLocal(server, "/", "GET", host);
    expect((await get("LOCALHOST:" + server.port)).body).toBe(assets["/index.html"]);
    expect((await get("LoCaLhOsT:" + server.port)).status).toBe(200);
    expect((await get("LOCALHOST:" + (server.port - 1))).status).toBe(403);
    expect((await get("LOCALHOST.invalid:" + server.port)).status).toBe(403);
  });

  it("uses only the asset allowlist, enforces GET/HEAD, and rejects a nonlocal Host", async () => {
    vi.stubGlobal("__AGENT_ATLAS_WEB_ASSETS__", assets);
    const server = await start({ files: [] });
    for (const path of ["/AGENTS.md", "/../index.html", "/%2e%2e/notes", "/toString", "/not-found"]) {
      const result = await fetchLocal(server, path);
      expect(result.status).toBe(404);
      expect(result.headers["content-security-policy"]).toBe(policy);
    }
    expect((await fetchLocal(server, "/", "POST")).status).toBe(405);
    const denied = await fetchLocal(server, "/initial.js", "GET", "example.invalid:" + server.port);
    expect(denied.status).toBe(403);
    expect(denied.body).toBe("");
  });
});

describe("UI lifecycle", () => {
  const shutdownSignals = ["SIGINT", "SIGTERM"] as const;
  const listeners = () => shutdownSignals.flatMap(signal => process.rawListeners(signal));

  it.each(shutdownSignals)("closes the CLI server on %s and removes both listeners", async signal => {
    vi.stubGlobal("__AGENT_ATLAS_WEB_ASSETS__", assets);
    const repo = fixture();
    const before = listeners();
    let ready!: (text: string) => void;
    const started = new Promise<string>(resolve => { ready = resolve; });
    const running = repo.run(["ui", "--port=0", "--no-open"], { stdout: ready });
    const server = { url: (await started).trim().split(" ").at(-1)! };

    // Invoke only the CLI's new once wrapper, leaving the test runner's handlers untouched.
    const stop = process.rawListeners(signal).find(handler => !before.includes(handler));
    try {
      expect(stop).toBeDefined();
      expect(listeners()).toHaveLength(before.length + 2);
      expect((await fetchLocal(server, "/")).status).toBe(200);
    } finally {
      stop?.call(process, signal);
    }
    expect((await running).code).toBe(0);
    expect(listeners()).toEqual(before);
    await expect(fetchLocal(server, "/")).rejects.toMatchObject({ code: "ECONNREFUSED" });
  });

  it.each(["0.0.0.0", "::", "127.0.0.2", "localhost.", "example.invalid", ""])(
    "rejects a non-allowlisted host %s before accessing files", async host => {
      await expect(startUiServer({ host })).rejects.toThrow(/loopback/);
    },
  );

  it.each(["127.0.0.1", "localhost", "::1"])("listens on %s and closes cleanly", async host => {
    vi.stubGlobal("__AGENT_ATLAS_WEB_ASSETS__", assets);
    const files = [{ path: "AGENTS.md", content: "Run npm test." }];
    const server = await start({ host, files, port: 0 });
    expect(initialData((await fetchLocal(server, "/initial.js")).body)).toEqual({ files });
    await server.close();
    await server.close();
    await expect(fetchLocal(server, "/")).rejects.toMatchObject({ code: "ECONNREFUSED" });
  });

  it("reports a port in use without interrupting the previous server", async () => {
    vi.stubGlobal("__AGENT_ATLAS_WEB_ASSETS__", assets);
    const server = await start({ files: [] });
    await expect(start({ files: [], port: server.port })).rejects.toMatchObject({ code: "EADDRINUSE" });
    expect((await fetchLocal(server, "/")).status).toBe(200);
  });

  it("preloads all 24 formats from the selected ui directory with --no-open", async () => {
    vi.stubGlobal("__AGENT_ATLAS_WEB_ASSETS__", assets);
    const repo = fixture({ "AGENTS.md": "ignored", "client/README.md": "ignored" });
    const files = AGENT_FORMATS.map(({ defaultPath, id }) => ({ path: defaultPath, content: id }));
    for (const file of files) repo.put("client/" + file.path, file.content);
    const before = listeners();
    const result = await repo.run(["ui", "client", "--host=127.0.0.1", "--port=0", "--no-open"], {
      onUiServer(handle) { servers.push(handle); },
    });
    expect(result.code).toBe(0);
    expect(listeners()).toEqual(before);
    const server = servers[0]!;
    expect(result.stdout).toContain(server.url);
    const initial = initialData((await fetchLocal(server, "/initial.js")).body);
    expect(initial.files).toHaveLength(24);
    expect(initial.files).toEqual(expect.arrayContaining(files));
  });

  it("rejects a public binding through the command line", async () => {
    const result = await fixture().run(["ui", "--host=0.0.0.0", "--no-open"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/loopback/);
  });
});
