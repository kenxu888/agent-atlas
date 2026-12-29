export function normalizeText(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." && parts.length && parts.at(-1) !== "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

export function directoryOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

// Fence markers are code lines too. Only a matching, sufficiently long
// marker with no info string may close a block.
export function fencedLines(lines: readonly string[]): boolean[] {
  let marker = "";
  return lines.map(line => {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (fence?.[1]?.startsWith(marker) && !fence[2]?.trim()) marker = "";
      return true;
    }
    if (!fence || (fence[1]![0] === "`" && fence[2]!.includes("`"))) return false;
    marker = fence[1]!;
    return true;
  });
}
