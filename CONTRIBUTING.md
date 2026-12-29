# Contributing to Agent Atlas

Thank you for your interest in contributing to **Agent Atlas**!

## Guiding Principles

1. **Zero Runtime Dependencies**: All 9 packages and release scripts use only standard ES2022 JavaScript/TypeScript and Node.js built-ins.
2. **Browser-Safe Core Engines**: `packages/core`, `packages/auditor`, `packages/atlas`, `packages/templates`, and `apps/web` must contain **zero `node:*` imports** and **zero network requests** so the web workbench runs 100% offline under `connect-src 'none'`.
3. **Standalone CJS Compatibility**: `packages/cli` must avoid `.mts`, `import.meta.url`, and dynamic `import()` so `scripts/build-standalone.mjs` produces a single-file portable executable cleanly.
4. **Bilingual Polish**: User-facing rule diagnostics, recommendations, templates, CLI tables, and web UI labels support both English (`en`) and Simplified Chinese (`zh`).

## Development Workflow

```bash
npm ci
npm run build
npm run typecheck
npm test
npm run test:release
npm run check:bundle
```

If you modify `packages/action/src/**` or any core package used by the GitHub Action, run `npm run build` and commit the updated deterministic `packages/action/dist/action.cjs` bundle so CI's `npm run check:bundle` passes cleanly.
