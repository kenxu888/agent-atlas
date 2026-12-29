#!/usr/bin/env node
import process from "node:process";
import { parseMcpArgs } from "./cli.js";
import { startMcpHttpServer } from "./http.js";
import { startMcpStdioServer } from "./stdio.js";

try {
  const command = parseMcpArgs(process.argv.slice(2));
  if (command.kind === "print") {
    process.stdout.write(command.text + "\n");
  } else if (command.kind === "http") {
    const server = await startMcpHttpServer(command);
    const shutdown = new Promise<void>(resolve => {
      function stop() {
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
        resolve();
      }
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
    process.stderr.write("Agent Atlas MCP listening on " + server.url + "\n");
    await shutdown;
    await server.close();
  } else {
    await startMcpStdioServer();
  }
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : "MCP server failed") + "\n");
  process.exitCode = 1;
}
