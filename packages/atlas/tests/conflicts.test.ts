/// <reference types="vitest/importMeta" />
import { detectDirectiveConflicts } from "../src/index.js";
import type { ExtractedDirective } from "@agent-atlas/core";

const { describe, expect, it } = import.meta.vitest!;

function directive(
  value: string,
  polarity: ExtractedDirective["polarity"],
  key = "package-manager",
  category: ExtractedDirective["category"] = "package-manager",
  file = "AGENTS.md",
): ExtractedDirective {
  return {
    id: `${file}:${category}:${key}:${value}:${polarity}`,
    category,
    key,
    value,
    polarity,
    raw: `${polarity} ${value}`,
    format: "agents-md",
    file,
    line: 1,
  };
}

describe("directive conflict truth table", () => {
  it.each([
    ["require pnpm + forbid pnpm", [directive("pnpm", "require"), directive("pnpm", "forbid")], true],
    ["require pnpm + prefer npm", [directive("pnpm", "require"), directive("npm", "prefer")], true],
    ["require pnpm + forbid npm", [directive("pnpm", "require"), directive("npm", "forbid")], false],
    ["forbid npm + forbid yarn", [directive("npm", "forbid"), directive("yarn", "forbid")], false],
    ["require npm + prefer npm", [directive("npm", "require"), directive("npm", "prefer")], false],
    ["require npm + require pnpm", [directive("npm", "require"), directive("pnpm", "require")], true],
    ["prefer npm + prefer pnpm", [directive("npm", "prefer"), directive("pnpm", "prefer")], true],
    ["prefer pnpm + forbid pnpm", [directive("pnpm", "prefer"), directive("pnpm", "forbid")], true],
    ["one forbid directive", [directive("npm", "forbid")], false],
    ["duplicate require directive", [directive("npm", "require"), directive("npm", "require")], false],
  ] as const)("%s", (_name, directives, expected) => {
    expect(detectDirectiveConflicts(directives)).toHaveLength(expected ? 1 : 0);
  });

  it("keeps unrelated directive keys independent", () => {
    const conflicts = detectDirectiveConflicts([
      directive("npm", "require"),
      directive("en", "require", "reply-language", "language"),
    ]);
    expect(conflicts).toHaveLength(0);
  });

  it("retains all participating directives in a conflict", () => {
    const directives = [directive("npm", "require"), directive("pnpm", "require")];
    const conflicts = detectDirectiveConflicts(directives);
    expect(conflicts[0]).toMatchObject({
      key: "package-manager",
      values: ["npm", "pnpm"],
      directives,
    });
  });
});
