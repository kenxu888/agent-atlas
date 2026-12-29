import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync
} from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { gunzipSync } from "node:zlib";
import { createTarGzBuffer, createZipBuffer, crc32, extractZipEntry, listZipEntries } from "./archive.mjs";
import { buildStandalone } from "./build-standalone.mjs";
import { packageSea } from "./package-release.mjs";
import { archiveName, root, version, writeChecksums } from "./release-files.mjs";

const dist = join(root, "dist");
mkdirSync(dist, { recursive: true });
const temp = mkdtempSync(join(dist, ".release-tests-"));
after(() => {
  try {
    const leftovers = readdirSync(join(root, "scripts"), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && /^\.(web|release-tests|sea)-/.test(entry.name));
    assert.deepEqual(leftovers, [], "Temporary release directories left in scripts/");
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
  assert.ok(!existsSync(temp));
});
const read = path => readFileSync(path, "utf8");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const script = name => join(root, "scripts", name);
const runNode = (...args) => run(process.execPath, args);
const bundle = join(dist, "release/agent-atlas.cjs");
const packageScript = script("package-release.mjs");
const portableName = "agent-atlas-v" + version + "-portable.zip";
const runners = {
  "windows-latest": "win-x64",
  "macos-latest": "macos-arm64",
  "macos-15-intel": "macos-x64",
  "ubuntu-latest": "linux-x64"
};

// A file descriptor also works on Windows hosts that restrict child-process pipes.
function run(executable, args, { cwd = temp, expected = 0 } = {}) {
  const output = join(temp, "output.txt");
  const fd = openSync(output, "w");
  try {
    const result = spawnSync(executable, args, { cwd, stdio: ["ignore", fd, fd], timeout: 120000 });
    if (result.error) throw result.error;
    const text = read(output);
    assert.equal(result.status, expected, text);
    return text;
  } finally {
    closeSync(fd);
  }
}

test("IEEE CRC-32 matches standard vectors", () => {
  assert.equal(crc32(Buffer.alloc(0)), 0);
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  assert.equal(crc32("The quick brown fox jumps over the lazy dog"), 0x414fa339);
});

test("ZIP encodes DOS time, CRC, UTF-8 names and Unix file modes in the raw headers", () => {
  const name = "发布/命令";
  const mtime = new Date("2024-02-29T19:36:51Z");
  const zip = createZipBuffer([{ name, data: "123456789", mode: 0o755, mtime }]);
  const central = zip.readUInt32LE(zip.length - 6);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.readUInt32LE(central), 0x02014b50);
  assert.equal(zip[central + 5], 3);
  assert.equal(zip.readUInt16LE(central + 40), 0o100755);
  for (const start of [0, central + 2]) {
    assert.equal(zip.readUInt16LE(start + 6), 0x800);
    assert.equal(zip.readUInt16LE(start + 10), (19 << 11) | (36 << 5) | 25);
    assert.equal(zip.readUInt16LE(start + 12), (44 << 9) | (2 << 5) | 29);
    assert.equal(zip.readUInt32LE(start + 14), 0xcbf43926);
    assert.equal(zip.readUInt16LE(start + 26), Buffer.byteLength(name));
  }
  assert.equal(extractZipEntry(zip, name).toString(), "123456789");
});

test("ZIP round-trips stored, compressed and empty data deterministically", () => {
  const entries = [
    { name: "raw", data: Buffer.from([0, 255, 128]) },
    { name: "重复.txt", data: "甲".repeat(512) },
    { name: "empty", data: "" }
  ];
  const zip = createZipBuffer(entries);
  assert.deepEqual(zip, createZipBuffer(entries));
  const listed = listZipEntries(zip);
  assert.deepEqual(listed.map(entry => entry.method), [0, 8, 0]);
  assert.deepEqual(listed.map(entry => entry.name), entries.map(entry => entry.name));
  for (const { name, data } of entries) assert.deepEqual(extractZipEntry(zip, name), Buffer.from(data));
  assert.deepEqual(listZipEntries(createZipBuffer([])), []);
});

test("ZIP helpers reject damaged headers, corrupt payloads and missing entries", () => {
  const zip = createZipBuffer([{ name: "data", data: "abc" }]);
  assert.throws(() => extractZipEntry(zip, "missing"), /Missing ZIP entry/);
  assert.throws(() => listZipEntries(zip.subarray(0, -1)), /ZIP/);
  zip[listZipEntries(zip)[0].dataOffset] ^= 1;
  assert.throws(() => extractZipEntry(zip, "data"), /CRC/);
  zip[0] ^= 1;
  assert.throws(() => listZipEntries(zip), /local header/);
});

test("Both writers reject unsafe or duplicate file paths", () => {
  for (const writer of [createZipBuffer, createTarGzBuffer]) {
    for (const name of ["../file", "a/../b", "/file", "a\\b", "C:/file", "a\0b"]) {
      assert.throws(() => writer([{ name, data: "" }]), /Invalid archive path/);
    }
    const file = { name: "same", data: "" };
    assert.throws(() => writer([file, file]), /Duplicate/);
  }
});

// Independent USTAR reader for validating all blocks, including alignment and EOF.
function readTarGz(buffer) {
  const tar = gunzipSync(buffer);
  const files = [];
  let offset = 0;
  while (tar.length - offset > 1024) {
    const header = tar.subarray(offset, offset + 512);
    const field = (start, width) => header.toString("utf8", start, start + width).split("\0")[0];
    const octal = (start, width) => Number.parseInt(field(start, width), 8);
    assert.equal(header.toString("ascii", 257, 265), "ustar\0" + "00");
    assert.equal(field(156, 1), "0");
    assert.equal(header[154], 0);
    assert.equal(header[155], 32);
    const sum = header.reduce((total, byte, i) => total + (i >= 148 && i < 156 ? 32 : byte), 0);
    assert.equal(octal(148, 6), sum);
    const name = [field(345, 155), field(0, 100)].filter(Boolean).join("/");
    const size = octal(124, 12);
    const start = offset + 512;
    const end = start + size;
    offset = start + Math.ceil(size / 512) * 512;
    assert.ok(offset <= tar.length - 1024);
    assert.ok(tar.subarray(end, offset).every(byte => byte === 0));
    files.push({ name, mode: octal(100, 8), data: tar.subarray(start, end) });
  }
  assert.deepEqual(tar.subarray(offset), Buffer.alloc(1024));
  return files;
}

test("Gzip and POSIX USTAR preserve data, checksums, long UTF-8 paths and modes", () => {
  const entries = [
    { name: "agent-atlas/agent-atlas", mode: 0o755, data: Buffer.alloc(512, 253) },
    { name: "例".repeat(43) + "/说明.txt", mode: 0o644, data: Buffer.from("内容") },
    { name: "empty", mode: 0o644, data: Buffer.alloc(0) }
  ];
  const archive = createTarGzBuffer(entries);
  assert.deepEqual(archive, createTarGzBuffer(entries));
  assert.deepEqual(readTarGz(archive), entries);
  assert.throws(() => createTarGzBuffer([{ name: "x".repeat(101), data: "" }]), /USTAR/);
});

test("Standalone script builds an executable CJS with all three embedded web assets", () => {
  runNode(script("build-standalone.mjs"));
  const source = read(bundle);
  assert.ok(source.startsWith("#!/usr/bin/env node\n"));
  const match = source.match(/^globalThis\.__AGENT_ATLAS_WEB_ASSETS__ = (.+);$/m);
  assert.ok(match);
  const assets = JSON.parse(match[1]);
  assert.deepEqual(Object.keys(assets).sort(), ["/app.js", "/index.html", "/styles.css"]);
  for (const [name, value] of Object.entries(assets)) {
    assert.ok(value.length > 0);
    const path = join(root, "apps/web/dist", name);
    if (existsSync(path)) assert.equal(value, read(path));
  }
  assert.match(assets["/index.html"], /<html\b/i);
  assert.ok(assets["/app.js"].includes("web/index.js"));
  const entry = existsSync(join(root, "packages/cli/src/bin.ts")) ? "cli/bin.js" : "cli/index.js";
  assert.ok(source.endsWith('__load("' + entry + '");\n'));
  runNode(bundle, "--help");
});

function fixture() {
  const project = mkdtempSync(join(temp, "fixture-"));
  for (const name of ["core", "auditor", "atlas", "templates", "cli"]) {
    mkdirSync(join(project, "packages", name, "src"), { recursive: true });
  }
  const dist = join(project, "apps/web/dist");
  mkdirSync(dist, { recursive: true });
  for (const file of ["index.html", "styles.css", "app.js"]) writeFileSync(join(dist, file), "embedded " + file);
  return project;
}

test("Release tests and web staging use dist and a failed web build leaves no staging directory", () => {
  assert.equal(dirname(temp), dist);
  const project = fixture();
  const web = join(project, "apps/web");
  const marker = join(project, "web-cwd.txt");
  writeFileSync(join(project, "packages/cli/src/index.ts"), "export {};");
  rmSync(join(web, "dist/app.js"));
  mkdirSync(join(web, "src"));
  mkdirSync(join(web, "scripts"));
  // Record the staging directory but omit the requested assets to exercise cleanup on failure.
  writeFileSync(join(web, "scripts/build.mjs"), `
    import { writeFileSync } from "node:fs";
    writeFileSync(${JSON.stringify(marker)}, process.cwd());
  `);
  assert.throws(() => buildStandalone({ project }), { code: "ENOENT" });
  const work = read(marker);
  assert.equal(realpathSync(dirname(work)), realpathSync(dist));
  assert.ok(!existsSync(work));
});

test("Bundler runs index fallback, then prefers bin with a shebang and links local and built-in imports", () => {
  const project = fixture();
  const src = join(project, "packages/cli/src");
  writeFileSync(join(src, "index.ts"), 'console.log("fallback");');
  assert.equal(runNode(buildStandalone({ project })).trim(), "fallback");
  writeFileSync(join(project, "packages/core/src/index.ts"), 'export const label = { require: "found" };');
  writeFileSync(join(src, "local.ts"), 'export const path = "/app.js";');
  writeFileSync(join(src, "bin.ts"), `#!/usr/bin/env node
import { label } from "@agent-atlas/core";
import { path } from "./local.js";
import { basename } from "node:path";
console.log(label.require, basename(path), globalThis.__AGENT_ATLAS_WEB_ASSETS__[path]);`);
  assert.equal(runNode(buildStandalone({ project })).trim(), "found app.js embedded app.js");
});

test("Bundler refuses external, unresolved, dynamic and indirect dependencies at build time", () => {
  const project = fixture();
  for (const [source, error] of [
    ['import "outside-workspace";', /Unresolved import/],
    ['require("./missing.js");', /Unresolved import/],
    ["require(process.argv[2]);", /Dynamic require/],
    ["const load = require; load(process.argv[2]);", /Indirect require/]
  ]) {
    writeFileSync(join(project, "packages/cli/src/index.ts"), source);
    assert.throws(() => buildStandalone({ project }), error);
  }
});

function unzip(zip) {
  return listZipEntries(zip).map(({ name, mode }) => ({ name, mode, data: extractZipEntry(zip, name) }));
}

function verifyDocs(files) {
  assert.deepEqual(files.find(item => item.name === "agent-atlas/LICENSE").data, readFileSync(join(root, "LICENSE")));
  const readme = files.find(item => item.name === "agent-atlas/README.txt").data.toString();
  for (const part of ["Quick start", "快速开始", "--help", " ui"]) assert.ok(readme.includes(part));
}

function verifyMacLauncher(command) {
  assert.deepEqual(command.trimEnd().split("\n"), [
    "#!/bin/sh",
    'cd "$(dirname "$0")" || exit 1',
    'exec "./agent-atlas" ui "$@"'
  ]);
}

test("Portable CLI produces exactly six files, working launchers and a matching SHA-256 manifest", () => {
  const out = join(temp, "portable output");
  runNode(packageScript, "--target", "portable", "--out", out);
  const zip = readFileSync(join(out, portableName));
  assert.equal(read(join(out, "SHA256SUMS.txt")), digest(zip) + "  " + portableName + "\n");
  const files = unzip(zip);
  assert.deepEqual(Object.fromEntries(files.map(file => [file.name, file.mode])), {
    "agent-atlas/agent-atlas.cjs": 0o755,
    "agent-atlas/agent-atlas.cmd": 0o644,
    "agent-atlas/agent-atlas": 0o755,
    "agent-atlas/agent-atlas-ui.command": 0o755,
    "agent-atlas/README.txt": 0o644,
    "agent-atlas/LICENSE": 0o644
  });
  assert.equal(files.length, 6);
  verifyDocs(files);
  const dir = join(out, "agent-atlas");
  mkdirSync(dir);
  for (const file of files) writeFileSync(join(out, file.name), file.data, { mode: file.mode });
  const cjs = join(dir, "agent-atlas.cjs");
  assert.equal(digest(readFileSync(cjs)), digest(readFileSync(join(out, "agent-atlas.cjs"))));
  const cmd = read(join(dir, "agent-atlas.cmd"));
  assert.ok(cmd.startsWith("@echo off\r\n"));
  assert.ok(cmd.includes('node "%~dp0agent-atlas.cjs" %*'));
  assert.match(cmd, /process\.versions\.node.*< 20/);
  const sh = read(join(dir, "agent-atlas"));
  assert.ok(sh.startsWith("#!/bin/sh\n"));
  assert.match(sh, /process\.versions\.node.*< 20/);
  assert.ok(sh.includes('agent-atlas.cjs" "$@"'));
  const launcher = join(dir, "agent-atlas-ui.command");
  verifyMacLauncher(read(launcher));
  runNode(cjs, "--help");
  if (process.platform === "win32") {
    run("cmd.exe", ["/d", "/c", "agent-atlas.cmd", "--help"], { cwd: dir });
  } else {
    run(join(dir, "agent-atlas"), ["--help"]);
    writeFileSync(cjs, "console.log(JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }));");
    const result = JSON.parse(run(launcher, ["two words"], { cwd: temp }));
    assert.equal(realpathSync(result.cwd), realpathSync(dir));
    assert.deepEqual(result.args, ["ui", "two words"]);
  }
});

for (const target of Object.values(runners)) {
  test("SEA configuration, command order and archive with simulated native tools for " + target, () => {
    const extension = target === "linux-x64" ? ".tar.gz" : ".zip";
    assert.equal(archiveName(target), "agent-atlas-v" + version + "-" + target + extension);
    const path = join(temp, archiveName(target));
    const macOS = target.startsWith("macos-");
    const output = target === "win-x64" ? "agent-atlas.exe" : "agent-atlas";
    const binary = Buffer.from([0, 1, 2, 3, 255, 0]);
    const input = join(temp, target + ".cjs");
    writeFileSync(input, "console.log('ready');");
    const calls = [];
    let work;
    function simulate(program, args, options) {
      calls.push([program, ...args]);
      if (program === process.execPath) {
        work = options.cwd;
        const config = JSON.parse(read(join(work, "sea-config.json")));
        assert.deepEqual(config, { main: "agent-atlas.cjs", output, disableExperimentalSEAWarning: true, useCodeCache: false });
        assert.equal(read(join(work, config.main)), read(input));
        writeFileSync(join(work, output), macOS ? "unsigned" : binary);
      } else if (program === "codesign" && args[0] === "--force") {
        writeFileSync(join(work, output), binary);
      }
    }
    packageSea(path, target, input, { macOS, run: simulate });
    const exe = join(work, output);
    const commands = [[process.execPath, "--build-sea", "sea-config.json"]];
    if (macOS) commands.push(["codesign", "--force", "--sign", "-", exe], ["codesign", "--verify", "--strict", exe]);
    commands.push([exe, "--help"]);
    assert.deepEqual(calls, commands);
    assert.ok(!existsSync(work));
    const bytes = readFileSync(path);
    const files = target === "linux-x64" ? readTarGz(bytes) : unzip(bytes);
    const executable = "agent-atlas/" + output;
    const expected = [executable, "agent-atlas/README.txt", "agent-atlas/LICENSE"];
    if (macOS) {
      expected.push("agent-atlas/agent-atlas-ui.command");
      const command = files.find(item => item.name.endsWith(".command"));
      assert.equal(command.mode, 0o755);
      verifyMacLauncher(command.data.toString());
    }
    assert.deepEqual(files.map(item => item.name).sort(), expected.sort());
    const main = files.find(item => item.name === executable);
    assert.equal(main.mode, 0o755);
    assert.deepEqual(main.data, binary);
    verifyDocs(files);
  });
}

test("A failed SEA build removes the temporary config and produces no archive", () => {
  const path = join(temp, "failed.zip");
  let work;
  function fail(program, args, options) {
    work = options.cwd;
    assert.ok(existsSync(join(work, "sea-config.json")));
    throw new Error("Build failed");
  }
  assert.throws(() => packageSea(path, "win-x64", packageScript, { run: fail }), /Build failed/);
  assert.ok(!existsSync(work));
  assert.ok(!existsSync(path));
});

test("Release CLI reports invalid targets and unsupported platforms clearly", () => {
  const failed = args => run(process.execPath, [packageScript, ...args], { expected: 1 });
  assert.match(failed(["--target", "unknown"]), /--target portable or --target sea/);
  assert.match(failed(["--target", "sea", "--platform", "unknown"]), /Unsupported SEA platform/);
});

if (Number(process.versions.node.split(".")[0]) < 26) {
  test("Pre-26 Node reports the SEA requirement before writing any output", () => {
    const out = join(temp, "old-node");
    const message = run(process.execPath, [packageScript, "--target", "sea", "--platform", "win-x64", "--out", out],
      { expected: 1 });
    assert.match(message, /Node\.js 26.*--build-sea/);
    assert.ok(!existsSync(out));
  });
} else {
  test("Node 26+ builds, launches and packages a native SEA", () => {
    const out = join(temp, "native");
    runNode(packageScript, "--target", "sea", "--out", out);
    const target = { win32: "win", darwin: "macos", linux: "linux" }[process.platform] + "-" + process.arch;
    const name = archiveName(target);
    assert.equal(read(join(out, "SHA256SUMS.txt")), digest(readFileSync(join(out, name))) + "  " + name + "\n");
  });
}

test("Five independent manifests merge in filename order and a changed artifact blocks publication", () => {
  const downloads = join(temp, "artifacts");
  const out = join(temp, "merged");
  const names = [];
  for (const target of ["portable", ...Object.values(runners)]) {
    const dir = join(downloads, target);
    mkdirSync(dir, { recursive: true });
    const name = archiveName(target);
    names.push(name);
    writeFileSync(join(dir, name), target);
    writeChecksums(dir);
  }
  writeChecksums(out, downloads);
  const expected = names.sort().map(name => digest(readFileSync(join(out, name))) + "  " + name + "\n").join("");
  assert.equal(read(join(out, "SHA256SUMS.txt")), expected);
  writeChecksums(out);
  assert.equal(read(join(out, "SHA256SUMS.txt")), expected);
  writeFileSync(join(downloads, "portable", portableName), "changed");
  const rejected = join(temp, "rejected");
  assert.throws(() => writeChecksums(rejected, downloads), /Checksum mismatch/);
  assert.ok(!existsSync(rejected));
});

const workflow = read(join(root, ".github/workflows/release.yml")).replaceAll("\r\n", "\n");
function job(name) {
  const body = workflow.split("\n  " + name + ":\n")[1];
  assert.ok(body, "Missing job " + name);
  return body.split(/\n  [\w-]+:\n/)[0];
}

function inOrder(text, ...steps) {
  let cursor = 0;
  for (const step of steps) {
    const offset = text.indexOf(step, cursor);
    assert.ok(offset >= 0, "Missing or out of order: " + step);
    cursor = offset + step.length;
  }
}

test("Workflow triggers on version tags and manual dispatch and uses only the four official v4 actions", () => {
  assert.match(workflow, /^  push:\n    tags: \["v\*"\]$/m);
  assert.match(workflow, /^  workflow_dispatch:/m);
  const actions = [...workflow.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)].map(match => match[1]);
  assert.deepEqual(new Set(actions), new Set([
    "actions/checkout@v4", "actions/setup-node@v4", "actions/upload-artifact@v4", "actions/download-artifact@v4"
  ]));
});

test("Both packaging jobs install and build first, then upload archives with separate manifests", () => {
  assert.ok(job("portable").includes("runs-on: ubuntu-latest"));
  for (const [name, node, command] of [
    ["portable", 22, "npm run package:portable"],
    ["sea", 26, "npm run package:sea -- --platform ${{ matrix.target }}"]
  ]) {
    const body = job(name);
    inOrder(body, "actions/checkout@v4", "actions/setup-node@v4", "node-version: " + node,
      "run: npm ci\n", "run: npm run build\n", "run: " + command + "\n", "actions/upload-artifact@v4",
      "name: " + (name === "sea" ? "${{ matrix.target }}" : "portable"), "dist/release/SHA256SUMS.txt");
    assert.ok(!body.includes("contents: write"));
  }
});

test("SEA matrix matches each runner to its architecture and signs macOS binaries before packaging", () => {
  const sea = job("sea");
  assert.ok(sea.includes("runs-on: ${{ matrix.os }}"));
  assert.ok(sea.includes("architecture: ${{ matrix.arch }}"));
  const matrix = [...sea.matchAll(/- os: (\S+)\n\s+target: (\S+)\n\s+arch: (\S+)/g)];
  assert.equal(matrix.length, 4);
  assert.deepEqual(Object.fromEntries(matrix.map(([, os, target]) => [os, target])), runners);
  for (const [, , target, arch] of matrix) assert.ok(target.endsWith("-" + arch));
  assert.ok(sea.includes("codesign --force --sign -"));
  assert.ok(read(packageScript).includes('process.platform === "darwin"'));
});

test("Publication waits for all builds, verifies downloads and creates or updates the GitHub Release", () => {
  const publish = job("publish");
  inOrder(publish, "needs: [portable, sea]", "contents: write", "actions/download-artifact@v4",
    "path: artifacts", "node scripts/release-files.mjs", "dist/release/*.zip", "dist/release/*.tar.gz",
    "dist/release/SHA256SUMS.txt", "gh release view", "gh release upload", "--clobber", "gh release create");
  assert.doesNotMatch(publish, /merge-multiple:\s*true/);
});

test("Publication requires exactly six existing assets before any GitHub Release command", () => {
  const publish = job("publish");
  inOrder(publish, "shopt -s nullglob",
    "files=(dist/release/*.zip dist/release/*.tar.gz dist/release/SHA256SUMS.txt)",
    'if [[ ${#files[@]} -ne 6 ]]; then', "exit 1", 'for file in "${files[@]}"',
    'if [[ ! -f "$file" ]]; then', "exit 1", "gh release view");

  // Exercise only the local checks on POSIX, without executing the publishing commands.
  if (process.platform === "win32") return;
  const guard = publish.slice(publish.indexOf("shopt -s nullglob"), publish.indexOf("if gh release view"));
  const cwd = join(temp, "upload");
  const dir = join(cwd, "dist/release");
  mkdirSync(dir, { recursive: true });
  const check = expected => run("bash", ["-euo", "pipefail", "-c", guard], { cwd, expected });
  const manifest = join(dir, "SHA256SUMS.txt");
  writeFileSync(manifest, "checksums");
  for (const target of ["portable", "macos-arm64", "macos-x64", "win-x64"]) {
    writeFileSync(join(dir, archiveName(target)), target);
  }
  check(1); // No Linux archive, so the tar.gz glob has no matches.
  writeFileSync(join(dir, archiveName("linux-x64")), "linux-x64");
  check(0);
  rmSync(manifest);
  check(1); // A literal path still occupies a slot in the array.
  writeFileSync(manifest, "checksums");
  writeFileSync(join(dir, "extra.zip"), "extra");
  check(1);
});
