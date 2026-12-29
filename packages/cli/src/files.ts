import { lstat, readdir, readFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { isKnownRulePath, type RuleFileInput } from "@agent-atlas/core";

const ignored = new Set([".git", "node_modules", "dist", "build", ".next", "coverage"]);

export async function collectExistingFiles(rootDir: string): Promise<string[]> {
  const files: string[] = [];
  async function walk(prefix: string) {
    for (const entry of await readdir(resolve(rootDir, prefix), { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const path = prefix + entry.name;
      if (entry.isDirectory() && !ignored.has(entry.name.toLowerCase())) await walk(path + "/");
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
  const files = await readRules(rootDir, existingFiles.filter(isKnownRulePath));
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
        if (isKnownRulePath(path)) paths.add(path);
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
  const sources: string[] = [];
  // Check both directory entries before descending so neither can be a link.
  for (const atlas of entries) {
    if (!atlas.isDirectory() || atlas.name.toLowerCase() !== ".agent-atlas") continue;
    const children = await readdir(resolve(cwd, atlas.name), { withFileTypes: true });
    for (const rules of children) {
      if (!rules.isDirectory() || rules.name.toLowerCase() !== "rules") continue;
      const prefix = atlas.name + "/" + rules.name + "/";
      for (const file of await collectExistingFiles(resolve(cwd, prefix))) {
        const path = prefix + file;
        if (/\.md$/i.test(file) && isKnownRulePath(path)) sources.push(path);
      }
    }
  }
  if (sources.length) return readRules(cwd, sources.sort());

  // AGENTS.md may itself be a generated sync target.
  const agents = entries.filter(entry => entry.isFile() && /^agents\.md$/i.test(entry.name))
    .map(entry => entry.name).sort();
  if (agents.length) return readRules(cwd, agents);
  throw new Error("No canonical rules found. Provide .agent-atlas/rules/**/*.md or AGENTS.md.");
}
