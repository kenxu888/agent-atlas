# Session 8 Spec — `@agent-atlas/web` (iOS 27 Volumetric Liquid Glass Prism Workbench)

## Goal
Build the zero-backend, 100% browser-local **iOS 27 Volumetric Liquid Glass Prism** interactive web workbench in `apps/web/` on top of `@agent-atlas/core`, `@agent-atlas/auditor`, `@agent-atlas/atlas`, and `@agent-atlas/templates`.

## Hard Constraints
- **Scope**: ONLY create/edit files inside `apps/web/src/**` and `apps/web/tests/**`. Do NOT modify `packages/*`, `apps/web/scripts/build.mjs`, or root files.
- **Zero External Requests & Strict CSP**: ZERO `node:*` imports, ZERO third-party libraries, ZERO external CDN links, ZERO external Google Fonts, ZERO `fetch()` / `XMLHttpRequest` / WebSocket calls! Must run cleanly under `connect-src 'none'`.
- **HTML Script Order Contract**: `apps/web/src/index.html` MUST include:
  ```html
  <script defer src="./initial.js"></script>
  <script defer src="./app.js"></script>
  ```
  (in that exact order so `agent-atlas ui` can preload local repository rule files via `globalThis.__AGENT_ATLAS_INITIAL__` before `app.js` boots!).
- **Entry Contract**: `apps/web/scripts/build.mjs` loads `apps/web/src/entry.ts` (if present) and `apps/web/src/index.ts`. Keep pure testable logic in `apps/web/src/*.ts` (zero DOM globals required during Vitest Node tests) and browser DOM mounting in `apps/web/src/entry.ts` (guarded by `typeof document !== "undefined"`).
- **Security & Hygiene**: Never use `innerHTML` with unsanitized user rule text (escape all HTML or construct DOM safely via `textContent` / SVG `createElementNS`). Never include fake credentials or strong-copyleft abbreviations.

## Visual Craft — iOS 27 Volumetric Liquid Glass Prism
- **Dual Theme (`Light Pearlescent` default + `Dark Sapphire`)**:
  - `Light Pearlescent` (`data-theme="light"`): Soft luminous alabaster-pearl canvas (`#eef3fb` → `#f7f9fc`) with gentle iridescent pastel-prism ambient orbs (sky cyan, lavender mist, ice mint), frosted volumetric glass surfaces (`background: rgba(255,255,255,0.68)`, `backdrop-filter: blur(24px) saturate(185%)`), top-edge crisp white specular rim highlight (`inset 0 1px 0 rgba(255,255,255,0.88)`), layered soft ambient + contact shadows, deep slate ink (`#0f172a` / `#475569`) for WCAG AA+ contrast.
  - `Dark Sapphire` (`data-theme="dark"`): Deep midnight sapphire canvas (`#060b18` → `#0d1529`) with controlled glowing aurora-sapphire / indigo / cyan ambient orbs, obsidian liquid glass (`background: rgba(18,28,52,0.62)`, `backdrop-filter: blur(26px) saturate(180%)`), subtle electric-ice specular rim (`inset 0 1px 0 rgba(191,219,254,0.22)`), crisp snow-white / cool-mist typography (`#f1f5f9` / `#94a3b8`).
- **Typography & Layout**: Clean system sans + monospace stack, tabular numerals (`font-variant-numeric: tabular-nums`), generous whitespace, crisp 1440×900 desktop layout + responsive tablet/mobile stacking.
- **Bilingual (`zh` default + `en` instant toggle)**: Every label, tab, button, preset, metric, finding, template, and tooltip switches cleanly between Simplified Chinese and English without page reload.

## 4 Core Interactive Views (Top Floating Liquid Glass Segmented Bar)
1. **Header Bar**:
   - Brand mark ("Agent Atlas" volumetric compass/prism SVG icon + subtitle)
   - Segmented View Tabs: `审计与预算 / Audit & Budget` | `10 端转换与模板 / Convert & Templates` | `作用域拓扑与模拟 / Scope Atlas` | `差异对比 / Diff`
   - Right Controls: Preset loader dropdown (`冲突与超预算示例`, `干净单体仓库`, `多端 10 格式仓库`, `Skill + 规则混合`), `中 / EN` language pill, `浅色珠光 / 深色蓝宝石` theme pill.
2. **View 1 — Audit & Token Budget (`audit`)**:
   - **Hero Glass Row**: Volumetric SVG Score Ring (`0–100` + Grade `A–F`), 5-category score capsules (`冲突 Conflict`, `预算 Budget`, `作用域 Scope`, `清晰度 Clarity`, `结构规范 Hygiene`), and **Token Budget Heatmap Bar** (Always-On tokens vs 4000 budget, Total tokens vs 10000 budget, per-file proportional segments with color-coded load levels).
   - **2-Column Workbench**:
     - Left: Multi-file Rule Editor (file pill tabs with format badge & token badge, `+ Add File`, `Delete`, drag-and-drop `.md`/`.mdc` file upload, live code textarea editing with instant re-audit!).
     - Right: Conflict Spotlight cards (side-by-side conflicting rule files & line numbers) + Filterable Findings List (`All / Error / Warning / Info`) with bilingual explanations, recommendations, and 1-click `Copy Fix` buttons!
3. **View 2 — 10-Client Convert & 10 Tech-Stack Templates (`convert`)**:
   - **5×2 Volumetric Glass Bento Grid** for all **10 AI Coding Clients** (`AGENTS.md`, `CLAUDE.md`, `Cursor .mdc`, `GitHub Copilot`, `Windsurf`, `Cline / Roo`, `GEMINI.md`, `Trae`, `Kiro`, `SKILL.md`) with multi-select toggles, mode switch (`Single-Source Sync` vs `Convert Workspace`), `Merge` toggle, `Sync Header` toggle, and live generated output preview tabs with token counter, `Copy`, and `Download` buttons!
   - **10 Bilingual Tech-Stack Template Composer** (`TypeScript`, `Node.js`, `Python`, `Go`, `Rust`, `React/Next.js`, `Docker`, `OpenWrt`, `Git Workflow`, `Security Hygiene`): clickable glass cards, live `projectName` / `packageManager` / `testCommand` inputs, and `Apply to Workspace` + `Copy Output` buttons!
4. **View 3 — 3-Layer Scope Atlas & Interactive File-Path Simulator (`atlas`)**:
   - **Interactive File-Path Scope Simulator Card**: Input box for any repo path + quick clickable sample pills (`apps/web/src/App.tsx`, `src/api/server.ts`, `src/generated/types.ts`, `Dockerfile`, `docs/README.md`) + `Include Manual` / `Include Model-Decision` glass switches → instant matched rules list (ordered by specificity, with reason badge, matched glob, token share bar), per-file context token meter, active clients, and active-only conflicts!
   - **3-Layer Interactive SVG Scope Topology Graph**: Visual glass diagram rendering Layer 0 Scope Buckets → Layer 1 Rule Documents → Layer 2 AI Clients with curved Bezier connectors (amber/crimson glow on `highRisk` conflict/error edges), node click-to-inspect details, and `Copy Mermaid` button!
5. **View 4 — Workspace Diff (`diff`)**:
   - Compare Baseline vs Current Workspace (includes `Capture Baseline` button + built-in `Before Bloat → After Split` demo button), displaying Always-On & Total Token Delta cards, Budget Regression pill, Added/Removed/Modified file cards, and Directive diff list!
6. **Footer**:
   - Privacy pill: `100% 本地浏览器离线运行 · 零数据上传` / `100% Local & Offline · Zero Data Uploaded`
   - Links: `GitHub (kenxu888/agent-atlas)` (`https://github.com/kenxu888/agent-atlas`) + `LINUX DO` (`https://linux.do/`).

## Verification
Write unit tests in `apps/web/tests/` covering presets, initial-state hydration (`__AGENT_ATLAS_INITIAL__`), view state derivation (audit/budget/convert/sync/templates/simulator/topology SVG/diff), HTML escaping safety, and zero `node:*` / zero network calls in `apps/web/src/**`.
Run `npm run -w @agent-atlas/web typecheck`, `build`, and `test` — all 0 errors.
