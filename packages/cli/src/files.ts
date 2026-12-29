import { lstat, readdir, readFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { detectAgentFormat, type RuleFileInput } from "@agent-atlas/core";

const ignored = new Set([".git", "node_modules", "dist", "build", ".next", "coverage"]);

function isRule(path: string): boolean {
  if (!/\.(?:mdc?|cursorrules|windsurfrules|clinerules)$/i.test(path)) return false;
  // Core falls back to agents-md for arbitrary Markdown and non-rule files.
  return /(?:^|\/)agents(?:\.override)?\.md$/i.test(path) ||
    /(?:^|\/)\.agent-atlas\/rules\/[^/]+\.md$/i.test(path) ||
    detectAgentFormat(path) !== "agents-md";
}

export async function collectExistingFiles(rootDir: string): Promise<string[]> {
  const files: string[] = [];
  async function walk(prefix: string) {
    for (const entry of await readdir(resolve(rootDir, prefix), { withFileTypes: true })) {
      if (ignored.has(entry.name) || entry.isSymbolicLink()) continue;
      const path = prefix + entry.name;
      if (entry.isDirectory()) await walk(path + "/");
      else if (entry.isFile()) files.push(path);
    }
  }
  await walk("");
  return files.sort();
}

async function readRules(rootDir: string, paths: Iterable<string>): Promise<RuleFileInput[]> {
  const files: RuleFileInput[] = [];
  for (const path of paths) {
    files.push({ path, content: await readFile(resolve(rootDir, path), "utf8") });
  }
  return files;
}

export async function scanWorkspace(rootDir: string) {
  const existingFiles = await collectExistingFiles(rootDir);
  const files = await readRules(rootDir, existingFiles.filter(isRule));
  return { files, existingFiles };
}

export async function discoverRuleFiles(rootDir: string): Promise<RuleFileInput[]> {
  return (await scanWorkspace(rootDir)).files;
}

function relativePath(root: string, file: string): string {
  return relative(root, file).split(sep).join("/");
}

// A single directory defines the workspace. Multiple targets retain their paths
// relative to cwd, including the directory scopes of explicitly named rules.
export async function loadTargets(cwd: string, targets: readonly string[], audit = false) {
  const paths = new Set<string>();
  const existingFiles = new Set<string>();
  const inputs = targets.length ? targets : ["."];
  for (const input of inputs) {
    const full = resolve(cwd, input);
    const stat = await lstat(full);
    if (stat.isDirectory()) {
      if (inputs.length === 1) return scanWorkspace(full);
      for (const file of await collectExistingFiles(full)) {
        const path = relativePath(cwd, resolve(full, file));
        if (isRule(path)) paths.add(path);
        if (audit) existingFiles.add(path);
      }
    } else if (stat.isFile()) {
      paths.add(relativePath(cwd, full));
    } else {
      throw new Error("Expected a regular file or directory: " + input);
    }
  }

  if (audit) {
    // Named files can reference siblings or other project files not in the input list.
    const roots = new Set<string>();
    for (const path of paths) {
      if (!existingFiles.has(path)) roots.add(path.startsWith("../") ? dirname(resolve(cwd, path)) : cwd);
    }
    for (const root of roots) {
      for (const file of await collectExistingFiles(root)) {
        existingFiles.add(relativePath(cwd, resolve(root, file)));
      }
    }
  }
  return { files: await readRules(cwd, paths), existingFiles: [...existingFiles] };
}

export async function canonicalFiles(cwd: string): Promise<RuleFileInput[]> {
  const entries = await readdir(cwd, { withFileTypes: true });
  // AGENTS.md may itself be a generated sync target.
  const prefix = ".agent-atlas/rules/";
  if (entries.some(entry => entry.name === ".agent-atlas" && entry.isDirectory())) {
    const parent = await readdir(resolve(cwd, ".agent-atlas"), { withFileTypes: true });
    if (parent.some(entry => entry.name === "rules" && entry.isDirectory())) {
      const rules = await readdir(resolve(cwd, prefix), { withFileTypes: true });
      const paths = rules.filter(entry => entry.isFile() && /\.md$/i.test(entry.name))
        .map(entry => prefix + entry.name).sort();
      if (paths.length) return readRules(cwd, paths);
    }
  }
  const single = "AGENTS.md";
  if (entries.some(entry => entry.name === single && entry.isFile())) return readRules(cwd, [single]);
  throw new Error("No canonical rules found. Provide .agent-atlas/rules/*.md or AGENTS.md.");
}
