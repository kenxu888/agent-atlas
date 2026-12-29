import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const testDir = dirname(fileURLToPath(import.meta.url));

export function fixture() {
  const root = mkdtempSync(join(testDir, ".repo-"));
  function put(path: string, content: string) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return file;
  }
  return { root, put, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
