# PHOSPHOR — Agent Guide

## Mission
Free, web-based studio for layered oscilloscope music and story-driven visuals. Users import a song
(e.g., Suno MP3/WAV or stems), split it into stems, give each stem a colored vector/oscilloscope
layer, arrange sections into a story, and export video + scope-correct audio. Techno first
(acid, techno, house, trap, phonk packs). Everything works client-side; servers are optional.

## Stack (do not change without an ADR in docs/adr/)
- TypeScript strict, React 19, Vite, pnpm workspaces, Vitest, Playwright.
- three.js r187+ via `three/webgpu` (WebGPURenderer, auto WebGL2 fallback). Custom shaders in TSL
  only (no ShaderMaterial/onBeforeCompile). Post-processing with RenderPipeline.
- Engine is imperative three.js mounted by a thin React component. No R3F in packages/engine.
- Audio: Web Audio + AudioWorklet (osci synthesis, synths); Tone.js only for transport in sequencer.
- Analysis: Meyda. Embeddings: transformers.js + CLAP ONNX. Stems: onnxruntime-web + HTDemucs ONNX.
- Export: Mediabunny (WebCodecs). State: Zustand + command bus (undo/redo for every mutation).
- Schemas: Zod; JSON Schema generated for MCP/WebMCP. Sanitization: DOMPurify.
- License: MIT. NEVER copy code from GPL/AGPL projects (osci-render, Essentia.js). Ideas only.

## Repo layout
apps/web/                 React app (pages: import, stems, layers, scene, sequencer, story, render, export)
apps/web/src/assistant/   chat panel, LLM adapters (openai-compatible, anthropic), tool-call cards
packages/core/            PURE TS, no DOM: project schema, path engine, story model, tool registry
  src/osci/               edges.ts, project.ts, euler.ts, tsp.ts, resample.ts, hiddenline.ts
  src/tools/              one file per tool domain: layer.ts, stems.ts, story.ts, scene.ts ...
packages/engine/          three.js renderer, TSL beam material, compositor, offline renderer
packages/audio/           worklets (osci-synth, acid303, drums909), transport, analysis
packages/ml/              stem split worker, CLAP worker, preset index, kNN
packages/mcp-server/      Node MCP server (stdio + Streamable HTTP), ws bridge, normalize.ts
services/stems-hd/        optional Python FastAPI RoFormer service
presets/                  genre packs (JSON), visual presets + descriptor embeddings
docs/                     style.md (design guide), adr/, mcp.md, HANDOFF.md
tests/ fixtures/          golden paths, audio fixtures (CC0 or self-generated only)

## Architecture rules
- One core, many surfaces: UI buttons, assistant tools, WebMCP and MCP server all call the SAME
  command functions in packages/core (via the command bus). No logic in React components.
- Prefer composition over inheritance; single-responsibility functions; no circular imports
  (enforce with eslint-plugin-import `no-cycle` and dependency-cruiser in CI).
- Audio thread: no allocation, no locks, no await inside process(); communicate via
  SharedArrayBuffer ring buffers. App must be cross-origin isolated (COOP/COEP); detect and warn.
- Heavy work (path optimization, stem split, CLAP) runs in Web Workers.

## Security & data
- Validate ALL user input (files: type/size/duration; text; tool args) with Zod at every boundary.
- Sanitize any HTML rendered from user or LLM output with DOMPurify; render markdown -> sanitize.
- NEVER send API keys to any server we operate. User-supplied keys (LLM, fal, Replicate, MiniMax,
  ComfyUI) live only in browser localStorage, namespaced `phosphor.keys.<provider>`; calls go
  browser→provider directly, or via the user's own local companion process. Strict CSP.
- MCP bridge: localhost only, one-time pairing token, no arbitrary code execution tool.
- Import UI records provenance; show Suno commercial-rights note.

## MCP / assistant conventions
- Tool names snake_case `domain_verb` (layer_add, stems_split, story_set_sections ...).
- Each page registers its tool subset + global tools; assistant sees only active-page tools + globals.
- packages/mcp-server/normalize.ts repairs only unambiguous arg shapes (numeric strings, null
  optionals, color names→hex); errors state received / expected / a working example call.
- Every tool returns a compact JSON result + human summary; mutating tools are undoable.
- Register tools with document.modelContext when present (fallback navigator.modelContext).

## Testing (tests first, always)
- Write failing tests before implementation; every feature ships with tests; never delete tests
  to make CI pass.
- Unit (Vitest): path engine golden tests (cube → expected Euler circuit length, jump count),
  resampler (N = sr/f exact), story section snapping, normalize.ts table tests.
- Audio: render worklet offline (OfflineAudioContext) and assert XY bounding boxes / no NaN / no
  clicks (max sample delta threshold) at layer switches.
- Visual: Playwright screenshot tests of each page at 1280×720 and 390×844.
- MCP: tool round-trip tests (stdio) and bridge tests with a headless browser.
- Commands: `pnpm test`, `pnpm test:e2e`, `pnpm --filter mcp-server test`;
  Python: `pytest tests/ -v`.

## Versioning
- Semantic versioning MAJOR.MINOR.PATCH for app, project file schema (`schemaVersion`), and MCP
  tool schemas. Changelog per release. Breaking tool-schema changes bump MAJOR.

## Python services (services/*)
- PEP 8 enforced with ruff (lint + format); type hints everywhere; pytest, tests first
  (`pytest tests/ -v`); context managers for files/models/temp dirs; threading.Lock around shared
  state (model cache, job registry, route-level mutable state); `pyproject.toml` version and
  `__init__.__version__` must match (CI check).

## Design system
See docs/style.md. Tokens: bg #05070A, phosphor #39FF88, drums #FFB020 ●, bass #00D8FF ▲,
vocals #FF3EA5 ◆, other #B48CFF ■, fx #F4F7F5. Never hue-only encoding. Flash limit ≤3/s by
default. 60 fps @1080p with 4 layers on integrated GPU.

## Definition of done
Tests written first and green; types strict; no cycles; a11y checks pass; docs updated; command
undoable; tool exposed to assistant + MCP if user-facing; version bumped appropriately.
