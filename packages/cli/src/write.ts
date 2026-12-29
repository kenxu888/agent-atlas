import {
  lstatSync, mkdirSync, realpathSync, renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ConvertedFile } from "@agent-atlas/core";

function inside(root: string, path: string): string {
  const rel = relative(root, path);
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    throw new Error("Refusing to write outside the workspace or output directory: " + path);
  }
  return rel;
}

// Check each existing ancestor before mkdir. Checking just the final path
// would allow a junction followed by a missing directory to escape the root.
function checkParents(root: string, directory: string, create: boolean) {
  let current = root;
  for (const part of inside(root, directory).split(sep)) {
    if (!part) continue;
    current = join(current, part);
    let stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) {
      if (!create) return;
      mkdirSync(current);
      stat = lstatSync(current);
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error("Unsafe output directory: " + current);
    }
    inside(root, realpathSync(current));
  }
}

export function writeOutputs(cwd: string, out: string, files: readonly ConvertedFile[]): void {
  const root = realpathSync(cwd);
  const output = resolve(root, inside(cwd, resolve(cwd, out.replaceAll("\\", "/"))));
  const plan = files.map(file => {
    const path = resolve(output, file.path.replaceAll("\\", "/"));
    inside(output, path);
    checkParents(root, dirname(path), false);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error("Unsafe output file: " + path);
    return { path, content: file.content, mode: stat?.mode };
  });

  for (const { path, content, mode } of plan) {
    const directory = dirname(path);
    checkParents(root, directory, true);
    // Replace a directory entry rather than truncating a possible hard link.
    const temp = join(directory, ".agent-atlas-" + randomUUID());
    writeFileSync(temp, content, { flag: "wx", mode });
    try {
      renameSync(temp, path);
    } catch (error) {
      unlinkSync(temp);
      throw error;
    }
  }
}
