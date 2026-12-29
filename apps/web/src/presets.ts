import { AGENT_FORMATS, normalizePath, type RuleFileInput } from "@agent-atlas/core";

export const presets = {
  conflicts: { zh: "冲突与超预算示例", en: "Conflicts & overrun" },
  clean: { zh: "干净单体仓库", en: "Clean monorepo" },
  clients: { zh: "多端 10 格式仓库", en: "All 10 formats" },
  skills: { zh: "Skill + 规则混合", en: "Skills & rules" },
};

export type Preset = keyof typeof presets;

export const samplePaths = [
  "apps/web/src/App.tsx", "src/api/server.ts", "src/generated/types.ts", "Dockerfile", "docs/README.md",
];

const root = `# Atlas · Workspace rules

## Development
- Use pnpm for all packages.
- Run \`pnpm test\` before opening a pull request.
- Keep strict mode enabled in TypeScript.

## Code review
- Prefer small, focused changes.
- Document exported types and public APIs.
- Check keyboard navigation for new controls.

## Boundaries
- Keep UI code in \`apps/web\`.
- Share utilities through \`packages/core\`.
- Do not edit generated files by hand.`;

const ui = `---
description: UI components and route transitions
globs: "apps/web/**/*.tsx"
alwaysApply: false
---
# Web components
- Use npm for UI packages.
- Keep components accessible with a keyboard.
- Check narrow layouts before merging.`;

const skill = `---
name: release-review
description: Check a release candidate before publication.
---
# Release review
- Run pnpm test and compare the package manifest.
- List migration steps for breaking changes.`;

// A deliberately oversized, inline review matrix that can be split into scoped rules.
function checklist(areas: string[], count: number) {
  const checks = [
    "Check the initial state and document the default options.",
    "Compare the visible result with the previous release.",
    "Verify recovery after an interrupted operation.",
    "Test the empty state with all optional settings disabled.",
    "Check the error message and the next available action.",
    "Cover mixed language input and long file names.",
    "Verify that repeated edits preserve the original order.",
    "Include a minimal reproduction in the regression suite.",
  ];
  return areas.map(area => `\n\n## ${area}\n` + Array.from({ length: count }, (_, i) =>
    `- ${area} / case ${i + 1} — ${checks[i % checks.length]}`).join("\n")).join("");
}

export function loadPreset(name: Preset): RuleFileInput[] {
  switch (name) {
    case "conflicts":
      return [
        { path: "AGENTS.md", content: root + "\n- Write clean code." },
        { path: ".cursor/rules/ui.mdc", content: ui + checklist(["Toolbar", "Search", "Menu", "Toast", "Dialog"], 7) },
        { path: "CLAUDE.md", content: "# Service checks" + checklist(["Queue", "Router", "Parser", "Cache", "Worker", "Logs", "Batch", "Events"], 8) },
        { path: "GEMINI.md", content: "# Release matrix" + checklist([
          "Core", "Editor", "Preview", "Reports", "History", "Imports", "Exports", "Rules", "Files",
          "Templates", "Diff", "Settings", "Scope", "Audit", "Tasks", "Plugins", "Storage", "Search index",
          "File watcher", "Scheduler", "Snapshots",
        ], 8) },
      ];
    case "clean":
      return [
        { path: "AGENTS.md", content: root },
        { path: "apps/web/AGENTS.md", content: "# Web\n- Use semantic HTML and test keyboard focus." },
        { path: "packages/core/AGENTS.md", content: "# Core\n- Export pure functions with explicit return types." },
      ];
    case "clients":
      return AGENT_FORMATS.map(({ id, defaultPath, label }) => ({
        path: defaultPath,
        content: id === "skill-md" ? skill : id === "agents-md" ? root : id === "cursor-mdc" ? ui :
          `# ${label}\n- Include a focused smoke test for changes to the ${label} integration.`,
      }));
    case "skills":
      return [
        { path: "AGENTS.md", content: root },
        { path: ".agents/skills/release-review/SKILL.md", content: skill },
        { path: ".windsurf/rules/manual.md", content: "---\ntrigger: manual\n---\n# Manual review\n- Use npm for legacy plugins." },
        { path: ".cursor/rules/api.mdc", content: "---\nglobs: [\"src/**/*.ts\", \"!src/generated/**\"]\n---\n# API\n- Validate request bodies." },
        { path: "src/api/AGENTS.md", content: "# Server\n- Run integration tests on server changes." },
      ];
  }
}

export function splitDemo() {
  const before = loadPreset("conflicts");
  const after = [
    { path: "AGENTS.md", content: root },
    { path: ".cursor/rules/ui.mdc", content: ui.replace("npm", "pnpm") },
    { path: ".agents/skills/release-review/SKILL.md", content: skill },
  ];
  return { before, after };
}

export function rulePath(value: string) {
  const name = value.trim();
  const path = normalizePath(name);
  return !/^(?:[\\/]|[a-z]:)/i.test(name) && !/[\u0000-\u001f]/.test(name) &&
    path !== ".." && !path.startsWith("../") ? path : "";
}

// Accept an explicitly empty repository. A malformed payload falls back to the demo.
export function initialFiles(payload: unknown): RuleFileInput[] | undefined {
  if (!payload || typeof payload !== "object" || !("files" in payload) || !Array.isArray(payload.files)) return;
  const files = new Map<string, RuleFileInput>();
  for (const item of payload.files) {
    if (!item || typeof item.path !== "string" || typeof item.content !== "string") continue;
    const path = rulePath(item.path);
    if (!path) continue;
    const file: RuleFileInput = { path, content: item.content };
    if (AGENT_FORMATS.some(info => info.id === item.format)) file.format = item.format;
    files.set(path, file);
  }
  if (files.size || !payload.files.length) return [...files.values()];
}
