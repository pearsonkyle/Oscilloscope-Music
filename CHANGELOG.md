# Changelog

All notable changes follow [Semantic Versioning](https://semver.org). The app, project `schemaVersion`, MCP tool schemas and the bridge protocol each carry their own version.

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
