import { describe, expect, it } from "vitest";
import ts from "typescript";
import { AGENT_FORMATS } from "@agent-atlas/core";
import {
  atlasState, createWorkbench, escapeHtml, renderPage, renderView, topologySvg, type View,
} from "../src/index.js";
import { codeLayer } from "../src/audit.js";
import { shortLabel } from "../src/atlas.js";
import { renderDialog } from "../src/page.js";
import { html } from "../src/ui.js";

const views: View[] = ["audit", "convert", "atlas", "diff"];
const targetSets = [
  { key: "all", targets: AGENT_FORMATS.map(format => format.id) },
  { key: "common", targets: ["agents-md", "claude-md", "cursor-mdc", "copilot"] },
  { key: "cn", targets: ["workbuddy", "deepseek-dsh", "qwen-code", "qoder", "trae", "comate"] },
  { key: "none", targets: [] },
] as const;
const renderCombinations = targetSets.flatMap(selection =>
  (["zh", "en"] as const).flatMap(locale =>
    (["light", "dark"] as const).flatMap(theme =>
      views.map(view => ({ selection, locale, theme, view })))));
// Vitest replaces CSS modules with empty strings. Read original sources with
// the same TypeScript host that the workspace uses for its in-process build.
const sources = Object.fromEntries(ts.sys.readDirectory("src", undefined).map(file =>
  ["../" + file, ts.sys.readFile(file)!]));
const entry = sources["../src/index.html"]!;

describe("local browser contract", () => {
  it("orders the preloaded CLI script before the app and forbids connections", () => {
    expect(entry).toContain("connect-src 'none'");
    expect(entry).toContain("script-src 'self'");
    expect(entry).toContain("style-src 'self'");
    expect(entry.match(/<script[^>]*><\/script>/g)).toEqual([
      '<script defer src="./initial.js"></script>', '<script defer src="./app.js"></script>',
    ]);
    expect(entry).toContain('lang="zh-CN" data-theme="light"');
  });

  it("scans every source for platform imports, outside dependencies and connection APIs", () => {
    expect(Object.keys(sources)).toEqual(expect.arrayContaining([
      "../src/entry.ts", "../src/index.ts", "../src/styles.css", "../src/index.html", "../src/atlas.ts",
    ]));
    for (const [file, source] of Object.entries(sources)) {
      expect(source, file).not.toMatch(/["']node:|(?:require|import)\s*\(/);
      expect(source, file).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|WebTransport|RTCPeerConnection)\b/i);
      expect(source, file).not.toMatch(/@import|@font-face|url\(\s*["']?(?:https?:|\/\/)|\b(?:src|action)=["'](?:https?:|\/\/)/i);
      if (file.endsWith(".ts")) {
        for (const { fileName } of ts.preProcessFile(source).importedFiles) {
          expect(fileName).toMatch(/^(?:\.\/[\w-]+\.js|@agent-atlas\/(?:core|auditor|atlas|templates))$/);
        }
      }
    }
  });

  it("only offers explicit external navigation and shows the offline badge in both languages", () => {
    const state = createWorkbench();
    const page = renderPage(state).value;
    expect(page).toContain("100% 本地浏览器离线运行 · 零数据上传");
    expect([...page.matchAll(/href="([^"]+)"/g)].map(m => m[1])).toEqual([
      "https://github.com/kenxu888/agent-atlas", "https://linux.do/",
    ]);
    expect(page.match(/rel="noopener noreferrer"/g)).toHaveLength(2);
    state.locale = "en";
    expect(renderPage(state).value).toContain("100% Local &amp; Offline · Zero Data Uploaded");
  });

  it("keeps styles in the local stylesheet and supports both color schemes", () => {
    const css = sources["../src/styles.css"]!;
    expect(css).toContain('[data-theme="dark"]');
    expect(css).toContain("backdrop-filter");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("tabular-nums");
    expect(css).toContain("repeat(4, minmax(0, 1fr));");
    expect(css.match(/{/g)?.length).toEqual(css.match(/}/g)?.length);
  });
});

describe("glass controls and scrolling", () => {
  const css = sources["../src/styles.css"]!;

  it("keeps the browser-native arrow as the only select arrow", () => {
    expect(css).not.toMatch(/\.preset select,\s*\.source select\s*\{[^}]*appearance\s*:/);
    expect(css).not.toContain("-webkit-appearance: none");
    const state = createWorkbench();
    state.view = "convert";
    const page = renderPage(state).value;
    const selects = page.match(/<select\b[^>]*>[\s\S]*?<\/label>/g)!;
    expect(selects).toHaveLength(2);
    for (const select of selects) {
      expect(select).not.toMatch(/<\/select>\s*<svg /);
    }
  });

  it("lets long Bento paths wrap and reserves padding for the scrollable regions", () => {
    expect(css).toMatch(/\.client small\s*\{[^}]*overflow-wrap:\s*anywhere/);
    expect(css).toMatch(/\.issues,\s*\.strip\s*\{[^}]*scrollbar-width:\s*thin/);
    expect(css).toContain(".issues::-webkit-scrollbar-thumb");
    expect(css).toContain(".strip::-webkit-scrollbar-thumb");
    expect(css).toMatch(/\.issues\s*\{[^}]*scroll-padding-block-end:\s*[1-9]/);
    expect(css).toMatch(/\.preview \.strip\s*\{[^}]*padding-bottom:\s*[1-9]/);
  });
});

describe("topology rendering", () => {
  it("paints zero-height client curves using user-space gradients", () => {
    const { graph } = atlasState(createWorkbench());
    const svg = topologySvg(graph, "en").value;
    for (const name of ["flow", "danger"]) {
      expect(svg).toContain('<linearGradient id="' + name + '" gradientUnits="userSpaceOnUse" x1="14" y1="0" x2="934" y2="0">');
    }
    const horizontal = svg.match(/stroke="url\(#flow\)"\s+d="M 598 (\d+) C \d+ \1, \d+ \1, 686 \1"/g);
    expect(horizontal).toHaveLength(4);
    const opacity = sources["../src/styles.css"]!.match(/\.edge\s*\{[^}]*opacity:\s*([\d.]+)/);
    expect(Number(opacity?.[1])).toBeGreaterThanOrEqual(.55);
  });

  it.each(["zh", "en"] as const)("preserves the full glob in %s and its accessible title", locale => {
    const pattern = "apps/web/**/*.tsx";
    const prefix = locale === "zh" ? "Glob：" : "Glob: ";
    expect(shortLabel(prefix + pattern)).toBe(pattern);
    const { graph } = atlasState(createWorkbench());
    const svg = topologySvg(graph, locale).value;
    expect(svg).toContain(">" + pattern + "</text>");
    expect(svg).toContain("<title>" + prefix + pattern + "</title>");
    expect(svg).not.toMatch(/…(?:lob|ob|b)[:：]/);
    expect(shortLabel(prefix + "packages/very-long-directory/" + pattern)).toBe("…/" + pattern);
  });

  it.each([0, 1, 2])("highlights both edges and all three vertices from layer %i", layer => {
    const { graph } = atlasState(createWorkbench());
    const index = graph.nodes.findIndex(node => node.layer === layer &&
      (node.scopeKind === "glob" || node.format === "cursor-mdc"));
    expect(index).toBeGreaterThanOrEqual(0);
    const svg = topologySvg(graph, "zh", index).value;
    const edges = svg.match(/<path class="edge [^"]*connected"[^>]+>/g)!;
    expect(edges).toHaveLength(2);
    expect(edges.join("")).toContain("url(#flow)");
    expect(edges.join("")).toContain("url(#danger)");
    expect(svg.match(/class="vertex \w+ linked"/g)).toHaveLength(3);
    expect(svg.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it("does not highlight a sibling scope or unrelated rules of a shared client", () => {
    const { graph } = atlasState(createWorkbench({ files: [
      { path: "one.mdc", content: '---\nglobs: ["src/**", "web/**"]\n---\n# Shared rule' },
      { path: "two.mdc", content: '---\nglobs: "docs/**"\n---\n# Docs rule' },
    ] }));
    const index = graph.nodes.findIndex(item => item.pattern === "src/**");
    const svg = topologySvg(graph, "en", index).value;
    expect(svg.match(/class="vertex scope linked"/g)).toHaveLength(1);
    expect(svg.match(/class="vertex rule linked"/g)).toHaveLength(1);
    expect(svg.match(/class="vertex client linked"/g)).toHaveLength(1);
    const client = graph.nodes.findIndex(item => item.layer === 2);
    expect(topologySvg(graph, "en", client).value.match(/class="edge [^"]*connected"/g)).toHaveLength(5);
  });
});

describe("safe markup", () => {
  const injection = `"><img src=x onerror='bad'>&</textarea><script>bad()</script>`;
  it("escapes text, quoted attributes, nested fragments and arrays exactly once", () => {
    expect(escapeHtml(`&<>"'`)).toEqual("&amp;&lt;&gt;&quot;&#39;");
    expect(html`<i title="${injection}">${[html`<b>${injection}</b>`, undefined, false, 0]}</i>`.value).toEqual(
      `<i title="${escapeHtml(injection)}"><b>${escapeHtml(injection)}</b>0</i>`);
  });

  it("protects headings, inline code and editor line numbers, preserving empty lines", () => {
    const layer = codeLayer("# " + injection + "\r\n- \`" + injection + "\`\n").value;
    expect(layer).toContain("1\n2\n3");
    expect(layer).toContain("md-title");
    expect(layer).toContain("md-literal");
    expect(layer).toContain(escapeHtml(injection));
    expect(layer).not.toContain("<img");
  });

  it.each(views)("renders hostile workspace text safely in %s", view => {
    const state = createWorkbench({ files: [] });
    state.files = [{ path: injection + ".md", content: "# " + injection + "\n" + injection }];
    state.path = injection;
    state.params.projectName = injection;
    state.view = view;
    const result = renderPage(state).value + renderDialog(state, true).value;
    expect(result).not.toMatch(/<img|<script>|<textarea>bad|<style| style=| onclick=/i);
    expect(result).toContain("&lt;img");
    expect(result).toContain("&quot;");
  });

  it("escapes the full SVG title and accessible name as well as the abbreviated node label", () => {
    const state = createWorkbench({ files: [{ path: '"><svg>.md', content: "# <b>Rule</b>" }] });
    const data = atlasState(state);
    const diagram = topologySvg(data.graph, "en").value;
    expect(diagram).toContain('aria-label="&quot;&gt;&lt;svg&gt;.md"');
    expect(diagram.match(/<svg/g)).toHaveLength(1);
    expect(data.mermaid).not.toContain("<svg>");
  });
});

describe("rendering the four views", () => {
  it.each(views)("renders %s with an empty injected repository, without missing values", view => {
    const state = createWorkbench({ files: [] });
    state.view = view;
    const page = renderPage(state).value;
    expect(page).not.toMatch(/NaN|undefined|Infinity|\[object Object\]|\bon\w+=| style=/);
    expect(page).toContain('data-action="view" data-value="' + view + '" aria-pressed="true"');
  });

  it("switches language and theme labels without altering the files", () => {
    const state = createWorkbench();
    const before = JSON.stringify(state.files);
    const zh = renderPage(state).value;
    expect(zh).toContain("浅色珠光");
    expect(zh).toContain("包管理器冲突");
    expect(zh).toContain("复制修复");
    state.theme = "dark";
    state.locale = "en";
    const en = renderPage(state).value;
    expect(en).toContain("Dark Sapphire");
    expect(en).toContain("Clean monorepo");
    expect(en).toContain("Copy fix");
    expect(en).not.toContain("包管理器冲突");
    expect(JSON.stringify(state.files)).toBe(before);
  });

  it("shows all 24 targets, all ten templates and parameterized output", () => {
    const state = createWorkbench();
    state.locale = "en";
    state.view = "convert";
    state.params.projectName = "Local sample";
    const page = renderView(state).value;
    expect(page.match(/data-action="target"/g)).toHaveLength(24);
    expect(page.match(/data-action="target-set"/g)).toHaveLength(4);
    for (const action of ["all", "common", "cn", "none"]) {
      expect(page).toContain(`data-action="target-set" data-value="${action}"`);
    }
    expect(page).toContain("All (24)");
    expect(page).toContain("Common 4");
    expect(page).toContain("CN Stack");
    expect(page).toContain("Clear");
    for (const format of AGENT_FORMATS) {
      expect(page).toContain(`data-value="${format.id}"`);
      expect(page).toContain(format.defaultPath);
    }
    expect(page.match(/data-action="template"/g)).toHaveLength(10);
    expect(page).toContain("Local sample");
    expect(page).toContain("Copy output");
  });

  it("renders six domestic-stack previews after a CN target selection", () => {
    const state = createWorkbench();
    state.view = "convert";
    state.targets = ["workbuddy", "deepseek-dsh", "qwen-code", "qoder", "trae", "comate"];
    const page = renderView(state).value;
    expect(page.match(/data-action="preview"/g)).toHaveLength(6);
    expect(page).toContain("workbuddy");
    expect(page).toContain("deepseek-dsh");
    expect(page).toContain("qwen-code");
    expect(page).toContain("qoder");
    expect(page).toContain("trae");
    expect(page).toContain("comate");
  });

  it.each(renderCombinations)("renders the 64-page combination safely", ({ selection, locale, theme, view }) => {
    const state = createWorkbench();
    state.targets = [...selection.targets];
    state.locale = locale;
    state.theme = theme;
    state.view = view;
    const page = renderPage(state).value;
    expect(page).not.toMatch(/NaN|undefined|Infinity|\[object Object\]|\bon\w+=| style=/);
    expect(page).toContain(`data-action="view" data-value="${view}" aria-pressed="true"`);
    if (view === "convert") {
      expect(page.match(/data-action="target"/g)).toHaveLength(24);
      expect(page.match(/data-action="target-set"/g)).toHaveLength(4);
      expect(page).toContain(locale === "zh" ? "快捷选择" : "Quick select");
    }
  });

  it("updates the path, selected node and inspection panel together", () => {
    const state = createWorkbench();
    state.view = "atlas";
    state.locale = "en";
    state.inspect = atlasState(state).graph.nodes.findIndex(item => item.path === "AGENTS.md");
    const page = renderView(state).value;
    expect(page).toContain("Connected to");
    expect(page).toContain("Edit rule");
    expect(page).toContain("Copy Mermaid");
    expect(page.match(/data-action="sample"/g)).toHaveLength(5);
    expect(page).toContain("Glob match");
    expect(page).toContain("Active conflicts");
  });
});
