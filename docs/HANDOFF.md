# Phase 0 handoff (v0.1.0)

Built and verified on 2026-11-29 in a cloud sandbox: 4-core Linux VM, Node 22, headless Google Chrome, **no GPU** (WebGL2 through SwiftShader). The sandbox could not reach huggingface.co. Every number below says where it was measured, and anything not measured is marked **unverified**.

## What works

| Spike | Status | Evidence |
|---|---|---|
| Monorepo + CI | ✓ | `pnpm lint`, `typecheck`, `depcruise` (no cycles, core purity, no GPL), `version:check`, `test`, `test:e2e`; ruff + pytest for stems-hd |
| S2 path engine | ✓ | Golden tests: cube is one closed circuit of 16 traversals (12 edges + 4 retraced), 0 jumps; N = round(sr/f) exact (436 @ 110 Hz/48 kHz); jumps blanked |
| S1 beam renderer | ✓ on WebGL2 / **WebGPU unverified** | e2e: 4 colored layers lit in the viewport, persistence decays to black, FPS overlay |
| Worklet → ring → scope | ✓ | e2e: live audio feeds the scope through SharedArrayBuffer rings (this test caught a real wiring bug, now fixed) |
| Cube in an external XY plot | ✓ (independent plotter) / **XXY unverified** | `cube-110hz-48k-24bit.wav` plotted by `scripts/xy_plot.py` (no PHOSPHOR code) shows a correct wireframe cube |
| S3 stem split | Built, **not timed** | Worker, consent + size, Cache API, webgpu → wasm fallback, timing report, colored lanes. Unit tests for cache and segmenting. huggingface.co was blocked (HTTP 403 from the sandbox proxy), so the model never ran |
| S5 MCP | ✓ | Real MCP SDK client over stdio → `bridge_pair` with the token shown in the tab → `layer_update` turns the bass layer orange live → ToolCallCard **Undo** reverts it in the UI. Token is single-use; non-local origins get 403 |
| In-page assistant | ✓ (mocked LLM) | e2e: OpenAI-compatible tool loop, key only in `localStorage['phosphor.keys.openai']` and only sent to the configured endpoint, `<img onerror>`/`<script>` in model output neutralised by DOMPurify |
| WebMCP | Built, **unverified** | Registers via `document.modelContext` → `navigator.modelContext`. No browser here exposes it |

## Measured numbers

| Metric | Value | Where |
|---|---|---|
| Path compute, cube (12 edges) | 0.45 ms median | Node 22, sandbox CPU (`pnpm bench:path`) |
| Path compute, 480 edges | 2.3 ms | same |
| Path compute, 1,920 edges | 7.4 ms | same |
| Path compute, 7,680 edges | 34 ms | same: **the 8 ms budget for 5k-edge meshes is missed** (Euler pairing is about 80% of it) |
| In-app path recompute, 4 demo layers | 0.3–0.6 ms per 30 Hz update | Chrome, shown in HUD |
| Render FPS, 4 layers | ~2–3 fps at 440×601, ~1.9 fps at 1440×993 | **Software rasteriser (SwiftShader); not meaningful for the 60 fps target** |
| Initial JS (gzip) | 367 KB total including three.js | `vite build`; the budget (350 KB excluding three) is met |
| Stem split time | **unverified** | model host unreachable |

## Acceptance criteria

- [x] `pnpm test` green, with tests written before code for core/osci, normalize.ts and the resampler (and the command bus, DSP, WAV, ring and model cache).
- [x] Cube drawn correctly in our viewport (e2e) **and** from the exported WAV in an independent XY plotter. **Still to do:** load `cube-110hz-48k-24bit.wav` into XXY Oscilloscope (dood.al/oscilloscope) or a hardware scope.
- [ ] **4 layers ≥ 60 fps at 1080p**: unverified (no GPU here).
- [ ] **Stem split completes with WebGPU or WASM and reports timing**: unverified (model download blocked here). The code path and the timing UI exist.
- [x] An MCP tool call changes a layer color live and it is undoable in the UI (SDK client over stdio, same protocol as Claude Code). **Still to do:** repeat from a real Claude Code session.
- [x] No GPL/AGPL dependencies (dependency-cruiser rule); no API key leaves the browser except to the user's own endpoint (e2e); DOMPurify on all rendered chat (e2e).

## For Kyle to check on a real machine

1. `pnpm install && pnpm dev` and open http://localhost:5173 in Chrome or Edge. The HUD should say `webgpu`. Resize to 1920×1080 with the assistant closed and note fps and 1% low. Try `?webgl` to force the fallback for comparison.
2. Click **▶ Play XY audio** (start with the volume low). Select a layer for solo, or tick Multiplex.
3. **Stems**: `pnpm fixtures` writes `fixtures-local/techno-4min-44k.wav`. Load it (or a Suno MP3), accept the ~172 MB download and note the timing line (backend, split s, × realtime). Repeat with **Force WASM**. The same numbers go to the console as `[phosphor] stem split timing`.
4. **Claude Code**: open the repo (the `.mcp.json` registers `phosphor`), click **Connect agent** in the app, then ask Claude to "pair with PHOSPHOR token XXXX-XXXX-XXXX and make the bass layer orange". Undo from the card.
5. Load `fixtures-local/cube-110hz-48k-24bit.wav` into XXY Oscilloscope.

## Open issues

1. **Path engine speed** at 5k+ edges (ADR 0003): typed-array heap, move recompute into a worker, then Rust/WASM if still needed.
2. **WebGPU path untested** here. TSL is backend-agnostic, but WGSL compile and perf need a real GPU.
3. **Headless WebGPU** in CI cannot render ("Instance dropped in popErrorScope"), so CI uses WebGL2.
4. Multiplex output switches per 128-sample block after a wrap, not sample-exactly (ADR 0004).
5. demucs-web's overlap window zeroes the first sample of the track (ADR 0005).
6. Hugging Face under COEP: model fetch CORS/CORP is unverified on a deployed origin.
7. Visual pixel baselines are not compared yet (screenshots are captured at 1280×720 and 390×844 on every page).
8. The Streamable HTTP MCP transport, the Anthropic adapter, Mediabunny MP4 export, Meyda/CLAP and the Story model are not started (Phase 1–2).

## Recommended next steps (Phase 1)

1. Run the hardware checks above and record the numbers in this file.
2. Move path recompute into a worker and optimise Euler pairing (target under 8 ms at 5k edges).
3. Import page: multi-file Suno stem auto-mapping by filename, provenance stored in the project.
4. Stems → layers: `stems_split` / `layer_assign_stem` tools; drive layer intensity from stem RMS (Visualizer mode).
5. Mediabunny offline MP4 export (S6) with ±1 frame A/V sync test.
6. Anthropic adapter; `.phos` project save/load with schema migration tests.

## Update 2026-11-30 (v0.1.1): local CI and GitHub Pages

GitHub Actions can't run on this account right now (the billing block). The same steps run locally instead:

- `pnpm ci:local` runs every step of `.github/workflows/ci.yml` in order. Run on 2026-11-30 from a clean clone of the PR branch: lint, typecheck, dependency-cruiser, version check, 89 unit tests, 22/22 e2e (vite preview), and stems-hd ruff + `pytest tests/ -v` 8/8 all passed. Playwright's own Chromium download is blocked in the sandbox, so the e2e step used installed Google Chrome (`PW_CHANNEL=chrome`). The script falls back to that automatically.
- `pnpm test:e2e:pages` builds the Pages bundle (`base=/Oscilloscope-Music/`) and serves it the way GitHub Pages does: under the repo path, with **no** COOP/COEP/CSP headers. 22/22 passed, so the COI service worker gives cross-origin isolation, the worklet, the SharedArrayBuffer rings, the assistant and the MCP bridge all work, and the `<meta>` CSP doesn't break anything.

### Hosting
- `pnpm deploy:pages` builds and force-pushes the site to the `gh-pages` branch. No Actions workflow is involved.
- Pages for a **private** repository needs a paid plan (GitHub Pro/Team). For a public repo it's free.
- To turn it on: repo **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `gh-pages` / `(root)` → Save**. The site is then https://pearsonkyle.github.io/Oscilloscope-Music/.
- **Not verified from the sandbox:** the live github.io site. The sandbox can't reach `*.github.io` or the Pages settings API. Once it's up, run `E2E_TARGET=remote E2E_BASE_URL=https://pearsonkyle.github.io/Oscilloscope-Music/ PW_CHANNEL=chrome pnpm exec playwright test`.
- To pair the hosted site with a local MCP server, run the server with `--allow-origin https://pearsonkyle.github.io` (already in `.mcp.json`). Chrome may ask to allow the page to reach local network devices.

## Update 2026-11-30 (v0.2.0): desktop and mobile
- PR #1 (Phase 0) is merged into main.
- Quality tiers + fps governor (ADR 0010). The HUD's third line shows `quality: <tier> (auto|locked)`.
  Add `?quality=high` to the URL to force full quality on a fast machine, or `?quality=low` to
  test the phone path on desktop.
- Phone layout under 900 px, tested at 390×844 with touch in `tests/e2e/mobile.spec.ts`.
- Still to check on real hardware: a mid-range Android phone and an iPhone (Safari WebGPU or
  WebGL2), starting tier and where the governor settles, and audio start on iOS (needs a tap).

## Update 2026-11-30 (v0.3.0): video export and floating assistant
- Export page: pick a format, toggle overlays, watch the live preview, press Export. The file
  downloads when done. ADR 0011 has the design.
- Measured here (software GPU, Chrome on Linux): 5 s of 1080×1920 at 30 fps took 38 s to export;
  audio came out as Opus in MP4 because this Chrome has no AAC encoder.
- Assistant: "Ask" button bottom-right; floating window (drag title bar, resize top-left grip,
  Esc to minimize); bottom sheet on phones.
- To check on real hardware: export speed with a real GPU, AAC on Windows/macOS/Safari, and that
  Instagram/TikTok accept the MP4 as uploaded.

## Update 2026-11-30 (v0.4.0): presets, sequencer, synth
- Preset bar on the Layers page; press ▶ Play to hear the song. Five original presets, see
  `presets/README.md`. ADR 0012 covers the sequencer and synth.
- Rendered here: 8 s of each preset offline (peaks 0.85–0.94, no clipping), and 15 s preset
  videos at 1080p (87–118 s each on the software GPU).
- To check on real hardware: how the presets sound on speakers/headphones, live audio timing
  against the picture, and CPU use of 4 filtered voices on a phone.

## Update 2026-11-30 (v0.6.0): scope-true signal, stills, track import, audit
- Default output is now scope-true (ADR 0013): one X/Y signal draws all layers and is the
  sound. Signal menu on the Layers transport switches to Studio mix. Scope WAV and Save still
  buttons sit next to it and on the Export page.
- `scope_still` gives agents a PNG plus metrics; see docs/mcp.md.
- Import page loads a local track (memory only) that drives the layers; not scope-true.
- Checked here: unit tests prove WAV = drawn signal; stills of all six presets rendered and
  inspected (mushroom_garden redraws ~20 Hz, the others 25-65 Hz).
- Not checkable here: how scope-true sounds on speakers, and the WAV on a hardware scope.
  The sandbox's software WebGPU draws a white canvas; the WebGL2 path was used for screenshots.
- Next: a fitting loop on top of the rasteriser (target image -> picture parameters), and
  octave-up drawing for low voices to raise refresh rate.

## Update 2026-11-30 (v0.7.0): single-layer export, non-isolated audio, studio default
- Studio mix is the default; Scope WAV is always scope-true and can export one layer.
- Audio now starts without cross-origin isolation (message-port fallback), tested in Chromium
  with the service worker blocked and COOP/COEP stripped. Not tested on a real iPhone.
- Live picture is delayed by the reported output latency. Browsers that report 0 are not
  compensated.


## Update 2026-11-30 (v0.8.0): Story Mode (Phase 2)
- Story page: Classic arc or Detect sections (needs an imported track), then edit each
  section's card. The strip's playhead and the HUD's `story:` line show the section on screen.
  ADR 0014 has the design; `story_*` tools are listed in docs/mcp.md.
- Checked here: unit tests for snapping, lookup, transitions (flash ≤ 3/s), detection on a
  synthetic six-section song, every tool; the offline renderer follows the story (a hidden
  layer never holds the beam; no click at a boundary); e2e for the page at 1280×720 and
  390×844, undo, and Play from a section.
- Not checkable here: detection on real Suno tracks (only synthetic envelopes were tested),
  and how morphs and flashes feel on real hardware. Try: import a track, Detect sections, play,
  and check the boundaries land on the beat (nudge Downbeat if not).
- Also in v0.8.0: the Anthropic assistant adapter (e2e with a mocked api.anthropic.com; not
  run against the real API from here) and Streamable HTTP MCP (`--http`, tested with the SDK
  client).
- Still not started from Phases 1-2: Meyda features, CLAP embeddings (CLAP dropped in v0.9.0, see below).

## Update 2026-11-30 (v0.9.0): waveform → visual mapping
- CLAP is dropped (owner's call). Instead `packages/core/src/visual/` measures each layer
  (register, punch, density, sustain, noise, motion) and ranks a hand-made look table;
  `visual_match` and the Layers inspector's "Suggest look" use it. ADR 0015.
- Checked here: unit tests (kick → pulse ring, hats → hat fuzz, drone → pad, acid → acid
  figure, synthetic kick envelope, undo, errors), e2e for the button, and scope stills of every
  look and every preset with matched looks.
- To tune: edit profiles and patches in `looks.ts`. Not checked on real imported stems.

## Update 2026-11-30 (v0.10.0): the trace is the sound
- Every layer's trace is its own L/R output, every sound knob changes sound and picture
  together, size = volume, pulse/warp/level removed from the UI. ADR 0016 has the measurement that
  started it and the design.
- Imported tracks: each layer plots its band of the track; size is the band's volume.
- Checked here: unit tests (trace = sound on every sample with every effect on, each knob heard and
  seen, bands sum back to the track, export follows the bands), e2e that the size slider changes
  the level of what Play outputs (synth and track), preset stills re-rendered.
- Not checkable here: how the retuned presets sound on speakers, and how real Suno tracks look as
  bands. `scripts/preset-stills.ts <dir>` renders stills of every preset for a quick look.

## Update 2026-11-30 (v0.11.0): Sequencer and Scene pages (Phase 2)
- Phase 2 in the kickoff plan ("v1") is: Scene Editor + true osci mode, sequencer/303/909 + packs,
  Story Mode, MCP server, multichannel export. Story Mode and the MCP server shipped in v0.8.0;
  true osci mode is v0.10.0 (the trace is the sound). This adds the Sequencer page, a first Scene
  editor (drag handles on the scope, layouts) and fixes the multichannel export. Still open in
  Phase 2: shape import for the Scene editor (SVG/OBJ), dedicated 303/909 voices and genre packs as
  JSON (presets live in core today), and Meyda-style track features.
- Checked here: unit tests for the pattern helpers and every seq_* tool (undo, errors), the
  multichannel signals against the renderer, e2e for the roll (tap, undo, accent, transpose, text,
  length, play, phone width) and the Layers WAV (8 channels, manifest).
