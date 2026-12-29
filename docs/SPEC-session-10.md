# Session 10 Spec — Release Packaging & Cross-OS SEA Automation (`scripts/**` + `.github/workflows/release.yml`)

## Goal
Build the zero-dependency standalone CJS bundler, pure-Node ZIP / `.tar.gz` archiver, portable + Node 26 SEA release packager, release test suite (`scripts/**`), and cross-OS GitHub Release workflow (`.github/workflows/release.yml`).

## Hard Constraints
- **Scope**: ONLY create/edit files inside `scripts/**` and `.github/workflows/release.yml`. Do NOT modify `packages/*`, `apps/*`, or root `package.json`.
- **Zero Dependencies**: ONLY Node built-ins (`node:*`) and devDependency `typescript` (already installed in root `package.json`). Do NOT shell out to external `zip` or `tar` binaries — write archives cleanly in pure Node!
- **Official Actions Hygiene**: `.github/workflows/release.yml` MUST use `@v4` official actions (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`, `actions/download-artifact@v4`), run `npm run build` BEFORE packaging, and include macOS ad-hoc `codesign --force --sign -` for SEA binaries!
- **Security & Hygiene**: Never write realistic credential strings, token prefixes, or strong-copyleft abbreviations.

## Frozen Contracts Across Worktrees
- `packages/cli/src/bin.ts` (or fallback `packages/cli/src/index.ts` when stubbed) is the CLI entrypoint.
- `apps/web/dist/` contains `index.html`, `styles.css`, `app.js` (emitted by `npm run -w @agent-atlas/web build`).
- Standalone bundle sets `globalThis.__AGENT_ATLAS_WEB_ASSETS__ = { "/index.html": ..., "/styles.css": ..., "/app.js": ... };` BEFORE invoking the CLI entrypoint so `agent-atlas ui` runs 100% offline from a single file or SEA binary!

## Required Files
1. **`scripts/archive.mjs`**:
   - Pure Node `createZipBuffer(entries)` / `writeZipFile(outputPath, entries)` with exact IEEE CRC-32, DOS timestamps, UTF-8 flag (bit 11), and Unix external attributes (`0o755` for executables, `0o644` for regular files) so macOS/Linux unzip preserves executable bits!
   - Pure Node `createTarGzBuffer(entries)` / `writeTarGzFile(outputPath, entries)` (POSIX USTAR + `node:zlib.gzipSync`) preserving Unix file modes and clean checksums!
   - Pure Node `listZipEntries(buffer)` / `extractZipEntry(buffer, name)` helper for self-verification in tests!
2. **`scripts/build-standalone.mjs`**:
   - Uses `typescript` compiler API (just like `packages/action/scripts/bundle.mjs`) to bundle `packages/{core,auditor,atlas,templates,cli}/src/**/*.ts` into a single CommonJS executable file `dist/release/agent-atlas.cjs` (with `#!/usr/bin/env node` shebang).
   - Reads `apps/web/dist/{index.html,styles.css,app.js}` (building `@agent-atlas/web` first if `dist/app.js` is missing, or cleanly reading existing `apps/web/dist/`) and embeds them into `globalThis.__AGENT_ATLAS_WEB_ASSETS__`.
   - Rejects any non-builtin external `require()` or dynamic `require()` cleanly.
   - Entrypoint resolution: prefers `cli/bin.js` if present, falls back to `cli/index.js`.
3. **`scripts/package-release.mjs`**:
   - CLI flags: `--target portable | sea`, `--out <dir>` (default `dist/release`), `--platform <win-x64|macos-arm64|macos-x64|linux-x64>` (optional override for naming/testing).
   - `--target portable`:
     - Runs standalone bundler to produce `dist/release/agent-atlas.cjs`.
     - Packages `agent-atlas-v<version>-portable.zip` containing:
       - `agent-atlas/agent-atlas.cjs`
       - `agent-atlas/agent-atlas.cmd` (Windows launcher checking Node >= 20 and invoking `node "%~dp0agent-atlas.cjs" %*`)
       - `agent-atlas/agent-atlas` (POSIX `#!/bin/sh` launcher, mode `0o755`)
       - `agent-atlas/agent-atlas-ui.command` (macOS Finder double-click launcher running `ui`, mode `0o755`)
       - `agent-atlas/README.txt` (bilingual quickstart)
       - `agent-atlas/LICENSE`
     - Updates `SHA256SUMS.txt` (`<sha256>  <filename>`) deterministically sorted!
   - `--target sea`:
     - Runs standalone bundler, writes temporary `sea-config.json` (`{ main: "agent-atlas.cjs", output: "<binary>", disableExperimentalSEAWarning: true, useCodeCache: false }`), invokes Node 26 `node --build-sea sea-config.json` (giving clear error if Node < 26 when actually invoked).
     - On macOS (`process.platform === "darwin"`), runs `codesign --force --sign - <binary>`.
     - Archives `agent-atlas-v<version>-<platform>.zip` (on Windows/macOS) or `.tar.gz` (on Linux) containing the binary + `README.txt` + `LICENSE` (plus `agent-atlas-ui.command` on macOS!), and updates `SHA256SUMS.txt`!
4. **`scripts/run-release-tests.mjs`**:
   - Comprehensive zero-dep verification suite runnable via `npm run test:release`:
     - Tests `archive.mjs` ZIP CRC32, UTF-8 filenames, Unix `0o755` mode bits, and `.tar.gz` USTAR header checksum + gunzip round-trip
     - Runs `scripts/build-standalone.mjs` and verifies `dist/release/agent-atlas.cjs` embeds `__AGENT_ATLAS_WEB_ASSETS__` and executes cleanly with `node`
     - Runs `scripts/package-release.mjs --target portable` into a temporary directory and verifies ZIP structure, launchers, `LICENSE`, and `SHA256SUMS.txt` SHA-256 verification
     - Validates `.github/workflows/release.yml` uses `@v4` actions, `npm run build` prior to packaging, Node `26` for SEA, all 4 OS runners (`windows-latest`, `macos-latest`, `macos-15-intel`, `ubuntu-latest`), and macOS `codesign`!
5. **`.github/workflows/release.yml`**:
   - Triggers on `push.tags: ["v*"]` and `workflow_dispatch`.
   - Jobs:
     - `portable` (`ubuntu-latest`, Node 22): `npm ci`, `npm run build`, `npm run package:portable`, upload artifact (`actions/upload-artifact@v4`).
     - `sea` matrix (`windows-latest` -> `win-x64`, `macos-latest` -> `macos-arm64`, `macos-15-intel` -> `macos-x64`, `ubuntu-latest` -> `linux-x64`, Node `26`): `npm ci`, `npm run build`, `npm run package:sea -- --platform ${{ matrix.target }}`, upload artifact (`actions/upload-artifact@v4`).
     - `publish` (`needs: [portable, sea]`, `permissions: { contents: write }`): downloads all artifacts (`actions/download-artifact@v4`), merges `SHA256SUMS.txt`, and publishes GitHub Release via `gh release create` (or updates existing tag release idempotently).

## Verification
Run `npm run package:portable` and `npm run test:release` — ensure 100% passing with 0 errors and clean git status (leaving `dist/` ignored).
