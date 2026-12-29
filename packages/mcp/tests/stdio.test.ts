import { PassThrough, Readable, Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { MAX_HTTP_BODY_BYTES, MAX_STDIO_BODY_BYTES, startMcpStdioServer } from "../src/index.js";

const ping = JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" });
const notice = JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" });
const pong = JSON.stringify({ jsonrpc: "2.0", id: 0, result: {} });

function frame(body: string) {
  return "Content-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body;
}

async function readReplies(input: Readable, maxBodyBytes?: number) {
  const received: Buffer[] = [];
  const output = new Writable({
    highWaterMark: 1,
    write(data, _encoding, done) {
      received.push(data);
      setImmediate(done);
    },
  });
  await startMcpStdioServer({ input, output, maxBodyBytes });
  expect(output.writableEnded).toBe(false);
  return Buffer.concat(received).toString("utf8");
}

function exchange(...chunks: (string | Buffer)[]) {
  return readReplies(Readable.from(chunks));
}

function expectLimitError(output: string, limit: number) {
  const [, body] = output.split("\r\n\r\n");
  expect(output).toBe(frame(body!));
  expect(JSON.parse(body!)).toMatchObject({
    jsonrpc: "2.0", id: null, error: { code: -32600, message: expect.stringContaining(String(limit)) },
  });
}

describe("stdio", () => {
  it("reads split and adjacent NDJSON lines with LF, CRLF and a final unterminated line", async () => {
    const output = await exchange("\n" + notice + "\r\n", ping.slice(0, 3), ping.slice(3) + "\n\n" + ping);
    expect(output).toBe(pong + "\n" + pong + "\n");
  });

  it("handles byte-at-a-time headers and UTF-8 bodies using byte lengths in both directions", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", method: "ping", id: "汉字🌱" });
    const data = Buffer.from("Content-Type: application/json\r\n" + frame(body).replace("Length", "length"));
    const output = await exchange(...Array.from(data, byte => Buffer.from([byte])));
    expect(output).toBe(frame(JSON.stringify({ jsonrpc: "2.0", id: "汉字🌱", result: {} })));
  });

  it("rejects an oversized declaration without waiting for a body or EOF", async () => {
    expect(MAX_STDIO_BODY_BYTES).toBe(2 * 1024 * 1024);
    expect(MAX_STDIO_BODY_BYTES).toBe(MAX_HTTP_BODY_BYTES);
    const input = new PassThrough();
    const output = readReplies(input);
    input.write("Content-Len");
    input.write("gth: " + (MAX_STDIO_BODY_BYTES + 1) + "\r\n\r\n");
    expectLimitError(await output, MAX_STDIO_BODY_BYTES);
    expect(input.destroyed).toBe(true);
  });

  it("honors an inclusive custom byte limit and stops before processing any trailing requests", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: "中文", method: "ping" });
    const bytes = Buffer.byteLength(body);
    expect(await readReplies(Readable.from([frame(body)]), bytes))
      .toBe(frame(JSON.stringify({ jsonrpc: "2.0", id: "中文", result: {} })));
    const output = await readReplies(Readable.from([frame(body) + frame(ping), ping + "\n"]), bytes - 1);
    expectLimitError(output, bytes - 1);
  });

  it("rejects numeric overflow and invalid limit options", async () => {
    expectLimitError(await exchange("Content-Length: " + "9".repeat(400) + "\r\n\r\n"), MAX_STDIO_BODY_BYTES);
    for (const limit of [0, -1, 0.5, NaN, Infinity]) {
      await expect(readReplies(Readable.from([]), limit)).rejects.toThrow(/maxBodyBytes/);
    }
  });

  it("replies in the framing of each individual request and emits no notification output", async () => {
    const output = await exchange(frame(notice) + frame(ping) + frame(ping) + ping + "\n" + frame(notice));
    expect(output).toBe(frame(pong) + frame(pong) + pong + "\n");
    expect(await exchange(notice + "\n" + frame(notice))).toBe("");
  });

  it("runs the complete lifecycle and tool call on a stream with no debug lines", async () => {
    const input = [
      JSON.stringify({ jsonrpc: "2.0", method: "initialize", id: 1 }),
      notice,
      JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 2 }),
      JSON.stringify({ jsonrpc: "2.0", method: "tools/call", id: 3, params: {
        name: "token_budget", arguments: { files: [{ path: "AGENTS.md", content: "Run tests.\n" }] },
      } }),
    ].join("\n") + "\n";
    const output = await exchange(input);
    const replies = output.trimEnd().split("\n").map(line => JSON.parse(line));
    expect(replies).toHaveLength(3);
    expect(replies[0].result.protocolVersion).toBe("2025-03-26");
    expect(replies[1].result.tools).toHaveLength(6);
    expect(replies[2].result.structuredContent.budget.totalTokens).toBeGreaterThan(0);
  });

  it("returns parse errors in the original framing and continues with the next message", async () => {
    const error = JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    expect(await exchange("{\n" + frame("[") + ping + "\n")).toBe(error + "\n" + frame(error) + pong + "\n");
    expect(await exchange("Content-Length: wrong\r\n\r\n")).toBe(frame(error));
    expect(await exchange("Content-Length: 100\r\n\r\n{")).toBe(frame(error));
  });
});
