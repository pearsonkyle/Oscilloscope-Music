# Changelog

All notable changes follow [Semantic Versioning](https://semver.org). The app, project `schemaVersion`, MCP tool schemas and the bridge protocol each carry their own version.

## 0.2.0 — 2026-11-30

### Added
- Render quality tiers (high / medium / low) picked from device hints, plus an fps governor that steps the tier down or up from measured frame rate. `?quality=low|medium|high` forces a tier; the HUD shows the current tier. See ADR 0010.
- Phone layout (under 900 px): scope first, horizontal layer chips, sticky nav and transport, full-width assistant sheet that starts closed, 44 px touch targets on coarse pointers, safe-area aware viewport.
- The scope stops rendering while scrolled out of view.
- E2E: phone suite at 390×844 with touch (no horizontal overflow on every page, touch targets, tap-edit-undo, pause off-screen), desktop tier tests.

### Changed
- The assistant and stems page are code-split and load on demand, so first paint is lighter.
- Beam width is now set from the canvas size alone, so lines look the same at every tier.

### Fixed
- Pages no longer widen the layout viewport on phones (grid and nav could not shrink below their content).

## 0.1.1 — 2026-11-30

### Added
- GitHub Pages support: `pnpm build:pages` (base `/Oscilloscope-Music/`, CSP `<meta>`, `.nojekyll`), `pnpm deploy:pages` (branch-based deploy to `gh-pages`, no Actions needed).
- `pnpm ci:local` runs every CI workflow step locally. `pnpm test:e2e:pages` runs the e2e suite against a GitHub-Pages-style server (no headers, so isolation comes from the COI service worker). `E2E_TARGET=remote E2E_BASE_URL=…` runs it against a live site.
- `.mcp.json` allows the `https://pearsonkyle.github.io` origin on the local bridge (pairing token still required).

### Changed
- E2E tests navigate relative to `baseURL` and wait for cross-origin isolation, tolerating the service worker's one-time reload.

## 0.1.0 — 2026-11-29 (Phase 0)

### Added
- pnpm monorepo (apps/web, packages/core|engine|audio|ml|mcp-server, services/stems-hd), CI (lint, typecheck, dependency-cruiser, versions, unit, e2e, ruff, pytest).
- S2 path engine: edges → projection → Euler circuits (Chinese-postman approximation) → NN + 2-opt ordering → exact-N arc-length resampling with corner dwell and blanked jumps.
- S1 renderer: TSL Gaussian beam segments, per-layer half-float persistence, bloom, FPS overlay. WebGPU with automatic WebGL2 fallback.
- Osci AudioWorklet with per-layer SharedArrayBuffer rings feeding the scope. Stereo XY WAV (24-bit) and 2N-channel WAV + `layers.json` export.
- S3 stem split worker: HTDemucs ONNX (webgpu → wasm), consent dialog with size, Cache API caching, timing report, colored stem lanes.
- S5 MCP server (stdio) with `project_get_state`, `layer_add`, `layer_update`, `bridge_status`, `bridge_pair`; argument repair; localhost bridge with one-time pairing token. The same tools are available in the in-page assistant (OpenAI-compatible, key in localStorage) and through WebMCP.
- Command bus with global undo/redo for every mutation, including assistant and MCP calls.
- Project schema 0.1.0, tool schema 0.1.0, bridge protocol 0.1.0.
