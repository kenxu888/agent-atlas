import { describe, expect, it } from "vitest";
import { generateMcpClientConfig, MCP_CLIENTS, type McpClientConfigSnippet, type McpClientId } from "../src/index.js";
import { parseMcpArgs } from "../src/cli.js";

const ids = [
  "claude-desktop", "claude-code", "codex-cli", "cursor", "vscode", "windsurf", "cline",
  "antigravity", "gemini-cli", "opencode", "zed", "roo-code", "trae", "kiro", "cherry-studio",
  "workbuddy", "qoder", "comate", "augment", "kilo-code",
] as const;

const command = "node";
const args = ["folder with spaces/server.js", "--transport", "stdio"];
const url = "http://127.0.0.1:4800/mcp";

function jsonServer({ id, content }: McpClientConfigSnippet) {
  const section = id === "vscode" ? "servers" :
    id === "opencode" ? "mcp" : id === "zed" ? "context_servers" : "mcpServers";
  return JSON.parse(content)[section]["agent-atlas"];
}

// The generator emits one table of basic strings and arrays of basic strings.
// Check this TOML subset, then decode the common JSON string escapes for round trips.
function codexValues(text: string) {
  const [table, ...lines] = text.split("\n");
  expect(table).toBe("[mcp_servers.agent-atlas]");
  const values: Record<string, string | string[]> = {};
  for (const line of lines) {
    expect(line).not.toMatch(/[\x00-\x1f\x7f]/);
    const match = /^(command|args|url) = (.+)$/.exec(line);
    expect(match).not.toBeNull();
    const [, key, raw] = match!;
    expect(Object.hasOwn(values, key!)).toBe(false);
    const value = JSON.parse(raw!);
    if (key === "args") expect(Array.isArray(value) && value.every(item => typeof item === "string")).toBe(true);
    else expect(typeof value).toBe("string");
    values[key!] = value;
  }
  return values;
}

describe("client configurations", () => {
  it("ships exactly 20 distinct clients, including one TOML client", () => {
    expect(new Set(MCP_CLIENTS.map(client => client.id)).size).toBe(20);
    expect(MCP_CLIENTS.map(client => client.id)).toEqual(ids);
    expect(MCP_CLIENTS.filter(client => client.format === "toml").map(client => client.id)).toEqual(["codex-cli"]);
    for (const config of MCP_CLIENTS) {
      expect(config).toEqual(generateMcpClientConfig(config.id));
      expect(config.label && config.defaultPath && config.notesEn).toBeTruthy();
      expect(config.notesZh).toMatch(/[\u4e00-\u9fff]/);
      expect(config.content).toContain("@agent-atlas/mcp");
      if (config.format === "json") expect(JSON.parse(config.content)).toBeTypeOf("object");
      else expect(codexValues(config.content)).toEqual({ command: "npx", args: ["-y", "@agent-atlas/mcp"] });
    }
  });

  it.each([
    ["workbuddy", "WorkBuddy / CodeBuddy", ".codebuddy/mcp.json", "http"],
    ["qoder", "Qoder / Lingma", ".qoder/mcp.json", "http"],
    ["comate", "Baidu Comate", ".comate/mcp.json", "http"],
    ["augment", "Augment Code", ".augment/mcp.json", undefined],
    ["kilo-code", "Kilo Code", ".kilocode/mcp.json", "streamable-http"],
  ] as const)("prints the local HTTP settings for %s", (id, label, defaultPath, type) => {
    const config = generateMcpClientConfig(id, { transport: "http" });
    expect(config).toMatchObject({ label, defaultPath, format: "json" });
    const endpoint = "http://127.0.0.1:3333/mcp";
    expect(jsonServer(config)).toEqual(type ? { type, url: endpoint } : { url: endpoint });
    expect(parseMcpArgs(["--print-config", id, "--transport", "http"]))
      .toEqual({ kind: "print", text: config.content });
  });

  it.each(ids)("generates stdio and HTTP configs for %s", id => {
    const local = generateMcpClientConfig(id, { transport: "stdio", command, args });
    const remote = generateMcpClientConfig(id, { transport: "http", url });
    if (id === "codex-cli") {
      expect(codexValues(local.content)).toEqual({ command, args });
      expect(codexValues(remote.content)).toEqual({ url });
      return;
    }

    const stdio = jsonServer(local);
    const http = jsonServer(remote);
    if (id === "opencode") {
      expect(stdio).toEqual({ type: "local", command: [command, ...args], enabled: true });
      expect(http).toEqual({ type: "remote", url, enabled: true });
      return;
    }
    expect(stdio).toMatchObject({ command, args });
    expect(http).not.toHaveProperty("command");
    if (id === "windsurf" || id === "antigravity") expect(http.serverUrl).toBe(url);
    else if (id === "gemini-cli") expect(http.httpUrl).toBe(url);
    else expect(http.url).toBe(url);
    if (id === "vscode" || id === "claude-code") {
      expect(stdio.type).toBe("stdio");
      expect(http.type).toBe("http");
    }
    if (id === "roo-code") expect(http.type).toBe("streamable-http");
    if (id === "cline" || id === "cherry-studio") expect(http.type).toBe("streamableHttp");
  });

  it("escapes special characters without creating extra TOML entries", () => {
    const options = {
      command: '.\\folder\\a "quoted" name', args: ["a\nb", "\t", "\x7f", "目录", "\\file", "[other]"],
    };
    const snippet = generateMcpClientConfig("codex-cli", options);
    expect(snippet.content.split("\n")).toHaveLength(3);
    expect(codexValues(snippet.content)).toEqual(options);
    expect(() => generateMcpClientConfig("codex-cli", { command: "\ud800" })).toThrow(/Unicode/);
  });

  it("keeps an explicit executable independent of npx and rejects invalid client ids", () => {
    const snippet = generateMcpClientConfig("codex-cli", { command: "agent-atlas-mcp" });
    expect(codexValues(snippet.content)).toEqual({ command: "agent-atlas-mcp", args: [] });
    expect(() => generateMcpClientConfig("unknown" as McpClientId)).toThrow(/Unknown/);
  });
});

describe("command line", () => {
  it("defaults to stdio and accepts local HTTP options including port zero", () => {
    expect(parseMcpArgs([]).kind).toBe("stdio");
    expect(parseMcpArgs(["--transport", "stdio"]).kind).toBe("stdio");
    expect(parseMcpArgs(["--transport=http", "--port", "0", "--host", "::1"]))
      .toEqual({ kind: "http", host: "::1", port: 0 });
  });

  it("prints help, version and a single config", () => {
    expect(parseMcpArgs(["--help"])).toMatchObject({ kind: "print", text: expect.stringContaining("--print-config") });
    expect(parseMcpArgs(["--version"])).toEqual({ kind: "print", text: "0.1.0" });
    expect(parseMcpArgs(["--print-config", "codex-cli", "--transport", "http", "--url", url]))
      .toEqual({ kind: "print", text: generateMcpClientConfig("codex-cli", { transport: "http", url }).content });
  });

  it("prints all 20 clients with the English Qoder / Lingma label", () => {
    const output = parseMcpArgs(["--print-config", "all"]);
    if (output.kind !== "print") throw new Error("Expected printable output");
    const configs: McpClientConfigSnippet[] = JSON.parse(output.text);
    expect(configs).toHaveLength(20);
    expect(configs).toEqual(MCP_CLIENTS);
    expect(configs.find(client => client.id === "qoder")?.label).toBe("Qoder / Lingma");
  });

  it("prints a valid bracketed IPv6 endpoint for all 20 HTTP clients", () => {
    const output = parseMcpArgs(["--print-config", "all", "--transport", "http", "--host", "::1", "--port", "4040"]);
    if (output.kind !== "print") throw new Error("Expected printable output");
    const configs: McpClientConfigSnippet[] = JSON.parse(output.text);
    expect(configs.map(item => item.id)).toEqual(ids);
    for (const config of configs) {
      const entry = config.format === "toml" ? codexValues(config.content) : jsonServer(config);
      const endpoint = entry.url ?? entry.serverUrl ?? entry.httpUrl;
      expect(endpoint).toBe("http://[::1]:4040/mcp");
      expect(new URL(endpoint).hostname).toBe("[::1]");
    }
  });

  it("rejects unrecognized arguments, unsafe hosts and invalid ports", () => {
    for (const argv of [
      ["--unknown"], ["--print-config", "unknown"], ["--transport", "file"],
      ["--host", "0.0.0.0"], ["--port", "1.5"], ["--port", "65536"], ["--port", "123abc"],
    ]) expect(() => parseMcpArgs(argv)).toThrow();
  });
});
