import { once } from "node:events";
import type { Readable, Writable } from "node:stream";
import { createMcpServer, type McpServerOptions } from "./server.js";

export const MAX_STDIO_BODY_BYTES = 2 * 1024 * 1024;

export interface McpStdioOptions extends McpServerOptions {
  input?: Readable;
  output?: Writable;
  /** Maximum declared Content-Length in bytes, inclusive. Defaults to 2 MiB. */
  maxBodyBytes?: number;
}

type Frame = { framed: boolean; body: string } |
  { framed: true; error: { code: number; message: string } };

// Keep partial lines and bodies as bytes. Chunks can split any header or UTF-8 sequence.
async function* frames(input: Readable, maxBodyBytes: number): AsyncIterable<Frame> {
  let parts: Buffer[] = [];
  let inHeaders = false;
  let length: number | undefined;
  let remaining = 0;

  function take() {
    const text = Buffer.concat(parts).toString("utf8");
    parts = [];
    return text;
  }

  for await (const chunk of input) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    let offset = 0;
    while (offset < bytes.length) {
      if (remaining > 0) {
        const count = Math.min(remaining, bytes.length - offset);
        parts.push(bytes.subarray(offset, offset + count));
        offset += count;
        remaining -= count;
        if (!remaining) yield { framed: true, body: take() };
        continue;
      }

      const newline = bytes.indexOf(10, offset);
      if (newline < 0) {
        parts.push(bytes.subarray(offset));
        break;
      }
      parts.push(bytes.subarray(offset, newline));
      const line = take().trim();
      offset = newline + 1;
      if (!inHeaders && !/^content-(length|type)\s*:/i.test(line)) {
        if (line) yield { framed: false, body: line };
        continue;
      }

      inHeaders = true;
      if (/^content-length\s*:/i.test(line)) {
        const value = line.slice(line.indexOf(":") + 1).trim();
        const declared = /^\d+$/.test(value) ? Number(value) : NaN;
        if (declared > maxBodyBytes) {
          // Never wait for the oversized body or reinterpret its bytes as another request.
          yield { framed: true, error: {
            code: -32600, message: "Content-Length exceeds the limit of " + maxBodyBytes + " bytes",
          } };
          return;
        }
        length = length === undefined ? declared : NaN;
      }
      if (!line) {
        inHeaders = false;
        if (length && Number.isSafeInteger(length)) remaining = length;
        else yield { framed: true, body: "" };
        length = undefined;
      }
    }
  }
  if (inHeaders || remaining) yield { framed: true, body: "" };
  else if (parts.length) {
    const body = take().trim();
    if (body) yield { framed: false, body };
  }
}

export async function startMcpStdioServer({
  input = process.stdin, output = process.stdout, allowedRoot, maxBodyBytes = MAX_STDIO_BODY_BYTES,
}: McpStdioOptions = {}): Promise<void> {
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes <= 0) {
    throw new RangeError("maxBodyBytes must be a positive safe integer");
  }
  const server = createMcpServer({ allowedRoot });
  for await (const frame of frames(input, maxBodyBytes)) {
    const response = "error" in frame
      ? { jsonrpc: "2.0", id: null, error: frame.error }
      : server.handleMessage(frame.body);
    if (response === undefined) continue;
    const body = JSON.stringify(response);
    const data = frame.framed ? "Content-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body : body + "\n";
    if (!output.write(data)) await once(output, "drain");
  }
}
