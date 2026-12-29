import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
export const platforms = ["win-x64", "macos-arm64", "macos-x64", "linux-x64"];

export function archiveName(target) {
  const extension = target === "linux-x64" ? ".tar.gz" : ".zip";
  return "agent-atlas-v" + version + "-" + target + extension;
}

// Each CI job uploads its own manifest. Keep downloads separate until all five
// archives have been matched to their expected names and verified.
export function writeChecksums(outDir, downloads) {
  const files = [];
  for (const target of ["portable", ...platforms]) {
    const dir = downloads ? join(downloads, target) : outDir;
    const name = archiveName(target);
    const source = join(dir, name);
    if (!downloads && !existsSync(source)) continue;
    const digest = createHash("sha256").update(readFileSync(source)).digest("hex");
    const line = digest + "  " + name;
    if (downloads && readFileSync(join(dir, "SHA256SUMS.txt"), "utf8").trimEnd() !== line) {
      throw new Error("Checksum mismatch for " + name);
    }
    files.push({ name, source, line });
  }

  mkdirSync(outDir, { recursive: true });
  if (downloads) {
    for (const { name, source } of files) copyFileSync(source, join(outDir, name));
  }
  files.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  writeFileSync(join(outDir, "SHA256SUMS.txt"), files.map(file => file.line).join("\n") + "\n");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  writeChecksums(join(root, "dist/release"), join(root, "artifacts"));
}
