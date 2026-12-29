import { execFileSync } from "node:child_process";
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync
} from "node:fs";
import { isBuiltin } from "node:module";
import { join, posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const libraries = ["core", "auditor", "atlas", "templates"];
const packages = [...libraries, "cli"];
const assets = ["index.html", "styles.css", "app.js"];

function readWebAssets(project) {
  const dist = join(project, "apps/web/dist");
  const read = dir => Object.fromEntries(assets.map(name => ["/" + name, readFileSync(join(dir, name), "utf8")]));
  if (assets.every(name => existsSync(join(dist, name)))) return read(dist);

  // The web builder writes relative to its own location. On a fresh checkout,
  // run it in a temporary tree so packaging leaves the source workspaces alone.
  const output = join(root, "dist");
  mkdirSync(output, { recursive: true });
  const temp = mkdtempSync(join(output, ".web-"));
  try {
    for (const path of ["apps/web/scripts/build.mjs", "apps/web/src", ...libraries.map(name => "packages/" + name + "/src")]) {
      cpSync(join(project, path), join(temp, path), { recursive: true });
    }
    execFileSync(process.execPath, ["apps/web/scripts/build.mjs"], { cwd: temp, stdio: "inherit" });
    return read(join(temp, "apps/web/dist"));
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

function collectSources(project) {
  const sources = new Map();
  function visit(dir, prefix) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const id = prefix + "/" + entry.name;
      if (entry.isDirectory()) visit(path, id);
      else if (entry.isFile() && id.endsWith(".ts") && !id.endsWith(".d.ts")) {
        sources.set(id.replace(/\.ts$/, ".js"), path);
      }
    }
  }
  for (const name of packages) visit(join(project, "packages", name, "src"), name);
  return sources;
}

function resolveTarget(sources, id, request) {
  if (request.startsWith("@agent-atlas/")) {
    const name = request.slice("@agent-atlas/".length);
    if (packages.includes(name)) return name + "/index.js";
  }
  if (request.startsWith("./") || request.startsWith("../")) {
    const path = posix.join(posix.dirname(id), request);
    return [path, path + ".js", path + "/index.js"].find(candidate => sources.has(candidate));
  }
}

function linkImports(sources, id) {
  return context => {
    const { factory } = context;
    function visit(node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
        const [argument] = node.arguments;
        if (node.arguments.length !== 1 || !ts.isStringLiteral(argument)) {
          throw new Error("Dynamic require in " + id);
        }
        const request = argument.text;
        if (isBuiltin(request)) return node;
        const target = resolveTarget(sources, id, request);
        if (!sources.has(target)) throw new Error("Unresolved import " + request + " in " + id);
        return factory.createCallExpression(factory.createIdentifier("__load"), undefined, [factory.createStringLiteral(target)]);
      }
      if (ts.isIdentifier(node) && node.text === "require") {
        const parent = node.parent;
        if (parent && (ts.isPropertyAssignment(parent) || ts.isPropertyAccessExpression(parent)) && parent.name === node) {
          return node;
        }
        throw new Error("Indirect require in " + id);
      }
      return ts.visitEachChild(node, visit, context);
    }
    return source => ts.visitNode(source, visit);
  };
}

export function buildStandalone({ project = root, outDir = join(project, "dist/release") } = {}) {
  const sources = collectSources(project);
  const entry = sources.has("cli/bin.js") ? "cli/bin.js" : "cli/index.js";
  if (!sources.has(entry)) throw new Error("Missing CLI entrypoint");
  const output = [
    "#!/usr/bin/env node",
    '"use strict";',
    "globalThis.__AGENT_ATLAS_WEB_ASSETS__ = " + JSON.stringify(readWebAssets(project)) + ";",
    "const modules = {"
  ];
  for (const id of [...sources.keys()].sort()) {
    const fileName = sources.get(id);
    const source = readFileSync(fileName, "utf8").replace(/^#![^\n]*/, "");
    const result = ts.transpileModule(source, {
      fileName,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        newLine: ts.NewLineKind.LineFeed,
        removeComments: true
      },
      reportDiagnostics: true,
      transformers: { after: [linkImports(sources, id)] }
    });
    for (const diagnostic of result.diagnostics ?? []) {
      if (diagnostic.category === ts.DiagnosticCategory.Error) {
        throw new Error(id + " " + ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
      }
    }
    output.push(JSON.stringify(id) + "(module, exports) {", result.outputText.trimEnd(), "},");
  }
  output.push(
    "};",
    "const cache = new Map();",
    "function __load(id) {",
    "  if (cache.has(id)) return cache.get(id).exports;",
    "  const module = { exports: {} };",
    "  cache.set(id, module);",
    "  modules[id](module, module.exports);",
    "  return module.exports;",
    "}",
    "__load(" + JSON.stringify(entry) + ");",
    ""
  );
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, "agent-atlas.cjs");
  writeFileSync(path, output.join("\n"));
  chmodSync(path, 0o755);
  return path;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log("Built", buildStandalone());
}
