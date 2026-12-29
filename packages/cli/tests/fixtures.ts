import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { afterEach } from "vitest";
import { runCli, type CliIo } from "../src/index.js";

const tests = existsSync("packages/cli/tests") ? resolve("packages/cli/tests") : resolve("tests");
const temporary = new Set<string>();

afterEach(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  temporary.clear();
});

export function fixture(files: Record<string, string> = {}) {
  const parent = mkdtempSync(join(tests, ".project-"));
  temporary.add(parent);
  const cwd = join(parent, "repo");
  mkdirSync(cwd);
  const path = (name: string) => join(cwd, name);
  function put(name: string, content: string) {
    mkdirSync(dirname(path(name)), { recursive: true });
    writeFileSync(path(name), content);
  }
  for (const [name, content] of Object.entries(files)) put(name, content);

  async function run(args: readonly string[], io: CliIo = {}) {
    let stdout = "";
    let stderr = "";
    const code = await runCli(args, {
      cwd, env: {}, stdout: text => { stdout += text; }, stderr: text => { stderr += text; }, ...io,
    });
    return { code, stdout, stderr };
  }

  return {
    cwd, path, put, run,
    read: (name: string) => readFileSync(path(name), "utf8"),
    has: (name: string) => existsSync(path(name)),
  };
}
