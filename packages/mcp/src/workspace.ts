import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { detectAgentFormat, type RuleFileInput } from "@agent-atlas/core";
import { InvalidParams } from "./schema.js";

export interface McpServerOptions {
  /** Relative workspace paths resolve against this directory. Defaults to the launch directory. */
  allowedRoot?: string;
}

const ignored = new Set([".git", "node_modules", "dist", "build", ".next", "coverage"]);
const canonical = /^\.agent-atlas\/rules\/.+\.md$/i;

function confined(root: string, path: string): string {
  const child = relative(root, path);
  if (isAbsolute(child) || child === ".." || child.startsWith(".." + sep)) {
    throw new InvalidParams("workspaceDir must stay inside the allowed root");
  }
  return path;
}

function isRule(path: string) {
  return /(^|\/)agents(?:\.override)?\.md$/i.test(path) ||
    canonical.test(path) || detectAgentFormat(path) !== "agents-md";
}

export function readWorkspace(allowedRoot: string, workspaceDir: string, sync: boolean) {
  try {
    const base = resolve(allowedRoot);
    const requested = confined(base, resolve(base, workspaceDir));
    const root = confined(realpathSync(base), realpathSync(requested));
    if (!statSync(root).isDirectory()) throw new InvalidParams("workspaceDir must be a directory");

    const existingFiles: string[] = [];
    function visit(dir: string, prefix: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) continue;
        const path = prefix + entry.name;
        if (entry.isFile()) existingFiles.push(path);
        if (entry.isDirectory() && !ignored.has(entry.name.toLowerCase())) {
          visit(confined(root, realpathSync(join(dir, entry.name))), path + "/");
        }
      }
    }
    visit(root, "");
    let paths = existingFiles.filter(isRule).sort();
    if (sync) {
      // Avoid feeding already generated client rules back into a canonical sync.
      const sources = paths.filter(path => canonical.test(path));
      const agents = paths.filter(path => /^agents\.md$/i.test(path));
      if (sources.length) paths = sources;
      else if (agents.length) paths = agents;
    }
    const files: RuleFileInput[] = paths.map(path => ({
      path, content: readFileSync(confined(root, realpathSync(join(root, path))), "utf8"),
    }));
    return { files, existingFiles };
  } catch (error) {
    if (error instanceof InvalidParams) throw error;
    // Filesystem errors can disclose absolute paths to the caller.
    throw new InvalidParams("Cannot read workspaceDir or its rule files");
  }
}
