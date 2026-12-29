import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const workspaces: string[] = [];

export function fixture(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(here, ".workspace-"));
  workspaces.push(root);
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  const env = {
    GITHUB_WORKSPACE: root,
    GITHUB_STEP_SUMMARY: join(root, "summary"),
    GITHUB_OUTPUT: join(root, "output"),
  };
  return { root, env };
}

export function cleanup() {
  for (const root of workspaces.splice(0)) {
    if (dirname(root) !== here) throw new Error("Unexpected fixture directory.");
    rmSync(root, { recursive: true, force: true });
  }
}

// Read complete records like the runner, preserving empty and multiline values.
export function readOutputs(path: string): Record<string, string> {
  const lines = readFileSync(path, "utf8").replaceAll("\r\n", "\n").split("\n");
  const result: Record<string, string> = {};
  for (let i = 0; i < lines.length - 1; i++) {
    const [name, end] = lines[i]!.split("<<");
    if (!name || !end?.startsWith("EOF_")) throw new Error("Invalid output header.");
    const close = lines.indexOf(end, i + 1);
    if (close < 0) throw new Error("Unterminated output.");
    result[name] = lines.slice(i + 1, close).join("\n");
    i = close;
  }
  return result;
}
