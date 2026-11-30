# 0009. Testing strategy for Phase 0

- Status: accepted
- Date: 2026-11-29

## Decision
- Vitest projects per package. Tests were written before code for core/osci, the resampler, normalize.ts, the command bus and tools, audio DSP and WAV, the ring, and the model cache.
- Playwright runs against `vite preview` (real COOP/COEP) in headless Chromium **with WebGL2**. Headless Chrome without a GPU exposes a WebGPU adapter that cannot render (three r187 reports "Instance dropped in popErrorScope" even for a one-mesh scene), so the WebGPU path is verified manually on hardware.
- E2E covers: beams lit in the viewport; persistence decaying to black; UI edit + undo; live audio → SAB ring → scope; the assistant tool loop with sanitised output and key containment; and the MCP stdio client → bridge → tab color change → Undo.
- Each page is screenshotted at 1280×720 and 390×844 and must load without page errors. Pixel-baseline comparison is deferred to Phase 1, once CI fonts and Chromium are fixed (canvas content is animated).
- `scripts/xy_plot.py` is an independent XY plotter (stdlib `wave` + numpy) used to check exported WAVs without PHOSPHOR code.

## Consequences
- The fps and split-time acceptance numbers have to come from real hardware. See docs/HANDOFF.md.
