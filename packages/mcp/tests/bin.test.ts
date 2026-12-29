import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import * as http from "../src/http.js";

afterEach(() => {
  vi.doUnmock("node:process");
  vi.doUnmock("../src/http.js");
  vi.resetModules();
});

it.each(["SIGINT", "SIGTERM"])("closes the HTTP server once on %s and removes both listeners", async signal => {
  const signals = new EventEmitter();
  const close = vi.fn(async () => {});
  const url = "http://127.0.0.1:3333/mcp";
  const stderr = { write: vi.fn(() => {
    // Deliver both signals in quick succession without signaling the test runner.
    const handled = signals.emit(signal);
    const repeated = signals.emit(signal === "SIGINT" ? "SIGTERM" : "SIGINT");
    return { handled, repeated };
  }) };
  const cli = Object.assign(signals, { argv: ["node", "bin.js", "--transport", "http"], stderr });
  vi.doMock("node:process", () => ({ default: cli }));
  vi.doMock("../src/http.js", () => ({
    ...http, startMcpHttpServer: async () => ({ url, close }),
  }));

  await import("../src/bin.js");
  expect(stderr.write).toHaveBeenCalledWith(expect.stringContaining(url));
  expect(stderr.write).toHaveReturnedWith({ handled: true, repeated: false });
  expect(close).toHaveBeenCalledTimes(1);
  expect(signals.listenerCount("SIGINT")).toBe(0);
  expect(signals.listenerCount("SIGTERM")).toBe(0);
});
