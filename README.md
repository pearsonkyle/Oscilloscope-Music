# PHOSPHOR (working title)

A free, browser-based studio for layered oscilloscope music and story-driven visuals. Split a song into stems, give each stem its own colored vector layer, and export video and scope-correct audio. All of it can be driven by an in-page assistant or by any MCP client.

**Status: v0.1.0, Phase 0 R&D spikes.** See [docs/HANDOFF.md](docs/HANDOFF.md) for what works and what was measured.

## Quick start

```bash
pnpm install
pnpm dev                  # http://localhost:5173 (COOP/COEP set)
pnpm test                 # unit tests (Vitest)
pnpm test:e2e             # Playwright (builds, then runs against vite preview)
pnpm fixtures             # writes cube WAV, multichannel WAV, 4-min test track to fixtures-local/
pnpm bench:path           # path-engine timings
pnpm ci:local             # every CI workflow step, locally (E2E_PAGES=1 adds the Pages build)
pnpm deploy:pages         # build for GitHub Pages and push to the gh-pages branch
cd services/stems-hd && pip install -e '.[dev]' && pytest tests/ -v
```

Hosted build: https://pearsonkyle.github.io/Oscilloscope-Music/ (once Pages is enabled; see docs/HANDOFF.md).

Agent control: see [docs/mcp.md](docs/mcp.md). Agent rules: [AGENTS.md](AGENTS.md). Decisions: [docs/adr](docs/adr).

## Layout

```
apps/web            React app (thin) — pages, assistant, bridge client, WebMCP
packages/core       pure TS: path engine, project schema, command bus, tool registry
packages/engine     three.js WebGPU/WebGL2 renderer, TSL beam material
packages/audio      osci worklet, DSP, SharedArrayBuffer ring, WAV
packages/ml         HTDemucs worker (onnxruntime-web), model cache
packages/mcp-server stdio MCP server, localhost bridge, normalize.ts
services/stems-hd   optional Python service (stub)
```

License: MIT. No GPL/AGPL code (dependency-cruiser checks this in CI).
