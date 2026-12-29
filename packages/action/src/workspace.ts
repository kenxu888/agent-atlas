import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep, win32 } from "node:path";
import { detectAgentFormat, type RuleFileInput } from "@agent-atlas/core";

const skipped = new Set([".git", "node_modules", "dist", "build", ".next", "coverage"]);

function assertInside(root: string, path: string): void {
  const rel = relative(root, path);
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    throw new Error("Scan path is outside the workspace.");
  }
}

export function resolveScanDirectory(workspaceRoot: string, inputPath: string): string {
  if (win32.isAbsolute(inputPath) || /^[a-z]:/i.test(inputPath)) {
    throw new Error("Scan path must be relative to the workspace.");
  }
  const root = realpathSync(workspaceRoot);
  const path = resolve(root, inputPath);
  assertInside(root, path);
  const directory = realpathSync(path);
  assertInside(root, directory);
  if (!statSync(directory).isDirectory()) throw new Error("Scan path must be a directory.");
  return directory;
}

export function scanWorkspace(directory: string, prefix: string) {
  const rules: RuleFileInput[] = [];
  const existingFiles: string[] = [];

  function visit(folder: string, parent: string) {
    const entries = readdirSync(folder, { withFileTypes: true });
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const path = parent + entry.name;
      const full = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!skipped.has(entry.name)) visit(full, path + "/");
      } else if (entry.isFile()) {
        existingFiles.push(path);
        const format = detectAgentFormat(prefix + path);
        // Core also uses agents-md as its fallback for unrecognized file names.
        if (format === "agents-md" && !/^agents(?:\.override)?\.md$/i.test(entry.name)) continue;
        rules.push({ path, format, content: readFileSync(full, "utf8") });
      }
    }
  }

  visit(directory, "");
  return { rules, existingFiles };
}
