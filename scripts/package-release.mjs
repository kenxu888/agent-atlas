import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { writeTarGzFile, writeZipFile } from "./archive.mjs";
import { buildStandalone } from "./build-standalone.mjs";
import { archiveName, platforms, root, version, writeChecksums } from "./release-files.mjs";

const windows = `@echo off
setlocal
node -e "if (Number(process.versions.node.split('.')[0]) < 20) process.exit(1)" >nul 2>&1
if errorlevel 1 (
  echo Agent Atlas requires Node.js 20 or later. 1>&2
  exit /b 1
)
node "%~dp0agent-atlas.cjs" %*
exit /b %errorlevel%
`.replace(/\r?\n/g, "\r\n");

const posix = `#!/bin/sh
if ! node -e 'if (Number(process.versions.node.split(".")[0]) < 20) process.exit(1)' 2>/dev/null; then
  echo "Agent Atlas requires Node.js 20 or later." >&2
  exit 1
fi
exec node "$(dirname "$0")/agent-atlas.cjs" "$@"
`;

const macUI = `#!/bin/sh
cd "$(dirname "$0")" || exit 1
exec "./agent-atlas" ui "$@"
`;

function quickstart(target) {
  const portable = target === "portable";
  const commands = [];
  if (portable || target === "win-x64") {
    const exe = portable ? ".\\agent-atlas.cmd" : ".\\agent-atlas.exe";
    commands.push("Windows (PowerShell)", "  " + exe + " --help", "  " + exe + " ui");
  }
  if (target !== "win-x64") {
    const platform = portable ? "macOS / Linux" : target.startsWith("macos-") ? "macOS" : "Linux";
    commands.push(platform, "  ./agent-atlas --help", "  ./agent-atlas ui");
  }
  if (portable || target.startsWith("macos-")) {
    commands.push("macOS: Double-click agent-atlas-ui.command to start the UI.",
      "也可以在 macOS 上双击 agent-atlas-ui.command 启动界面。");
  }
  return [
    "Agent Atlas v" + version + " — Quick start / 快速开始", "",
    portable ? "Requires Node.js 20 or later. 需要 Node.js 20 或更高版本。" :
      "Node.js is included. 已内置 Node.js，无需另行安装。",
    "Extract the entire archive and open a terminal in the agent-atlas folder.",
    "完整解压后，在 agent-atlas 文件夹中打开终端。", "",
    ...commands, "",
    "Press Ctrl+C to stop the local UI. 按 Ctrl+C 停止本地界面。", ""
  ].join("\n");
}

function docs(target) {
  return [
    { name: "agent-atlas/README.txt", data: quickstart(target) },
    { name: "agent-atlas/LICENSE", data: readFileSync(join(root, "LICENSE")) }
  ];
}

function packagePortable(path, bundle) {
  writeZipFile(path, [
    { name: "agent-atlas/agent-atlas.cjs", data: readFileSync(bundle), mode: 0o755 },
    { name: "agent-atlas/agent-atlas.cmd", data: windows },
    { name: "agent-atlas/agent-atlas", data: posix, mode: 0o755 },
    { name: "agent-atlas/agent-atlas-ui.command", data: macUI, mode: 0o755 },
    ...docs("portable")
  ]);
}

function binaryName(target) {
  return target === "win-x64" ? "agent-atlas.exe" : "agent-atlas";
}

function writeSeaArchive(path, target, binary) {
  const entries = [
    { name: "agent-atlas/" + binaryName(target), data: binary, mode: 0o755 },
    ...docs(target)
  ];
  if (target.startsWith("macos-")) {
    entries.push({ name: "agent-atlas/agent-atlas-ui.command", data: macUI, mode: 0o755 });
  }
  if (target === "linux-x64") writeTarGzFile(path, entries);
  else writeZipFile(path, entries);
}

const os = { win32: "win", darwin: "macos", linux: "linux" }[process.platform];
const host = os + "-" + process.arch;

export function packageSea(path, target, bundle, { run = execFileSync, macOS = process.platform === "darwin" } = {}) {
  const temp = mkdtempSync(join(dirname(path), ".sea-"));
  try {
    const output = binaryName(target);
    const binary = join(temp, output);
    const config = { main: "agent-atlas.cjs", output, disableExperimentalSEAWarning: true, useCodeCache: false };
    copyFileSync(bundle, join(temp, config.main));
    writeFileSync(join(temp, "sea-config.json"), JSON.stringify(config, null, 2));
    run(process.execPath, ["--build-sea", "sea-config.json"], { cwd: temp, stdio: "inherit" });
    if (macOS) {
      run("codesign", ["--force", "--sign", "-", binary], { stdio: "inherit" });
      run("codesign", ["--verify", "--strict", binary], { stdio: "inherit" });
    }
    run(binary, ["--help"], { cwd: temp, stdio: "inherit", timeout: 30000 });
    writeSeaArchive(path, target, readFileSync(binary));
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      target: { type: "string" },
      out: { type: "string", default: join(root, "dist/release") },
      platform: { type: "string", default: host }
    }
  });
  if (values.target !== "portable" && values.target !== "sea") {
    throw new Error("Expected --target portable or --target sea");
  }
  if (values.target === "sea") {
    if (!platforms.includes(values.platform)) throw new Error("Unsupported SEA platform: " + values.platform);
    if (Number(process.versions.node.split(".")[0]) < 26) {
      throw new Error("Node.js 26 or later is required for --build-sea (running " + process.version + ")");
    }
  }
  const outDir = resolve(values.out);
  const target = values.target === "portable" ? "portable" : values.platform;
  const path = join(outDir, archiveName(target));
  const bundle = buildStandalone({ outDir });
  if (target === "portable") packagePortable(path, bundle);
  else packageSea(path, target, bundle);
  writeChecksums(outDir);
  console.log("Packaged", path);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
