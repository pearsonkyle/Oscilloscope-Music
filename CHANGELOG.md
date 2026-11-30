# Changelog

All notable changes follow [Semantic Versioning](https://semver.org). The app, project `schemaVersion`, MCP tool schemas and the bridge protocol each carry their own version.

## 0.11.0 — 2026-11-30

### Added
- **Sequencer page** (Phase 2): a piano roll per layer. Tap a cell to place or clear a note, switch to accent or slide mode to flag steps, change the length (8-64 steps), transpose by a semitone or an octave, set the gate, or type the pattern as text. The synth and size controls sit beside it, and a playhead follows the song. Every note is heard and redraws the shape at its pitch.
- **Scene page** (Phase 2): every layer has a handle on the scope. Drag its centre to move it, drag the knob on its ring to resize it (size is volume, so you hear it). Layouts: frame, grid, row, centre.
- Tools (schema 0.10.0): `seq_set_pattern`, `seq_set_step`, `seq_transpose`, `seq_set_length` (Sequencer page) and `scene_arrange` (Scene page), for the assistant, WebMCP and MCP.

### Changed
- A slider or handle drag is one undo step (the command bus merges a gesture's changes), instead of one step per pixel.

### Fixed
- The multichannel export ("Layers WAV") now holds each layer's real trace (pattern, synth, size, place, story) instead of a plain drone of its shape. It follows the export length and is named after the project.

## 0.10.0 — 2026-11-30

### Changed
- **The trace is the sound** (ADR 0016). Each layer draws exactly its own left/right output (X = left, Y = right), so every sound knob (cutoff, resonance, env mod, decay, accent, slide, drive, noise, pitch drop, pump, delay, width, sub) changes what you hear and what you see together.
- **Size is volume.** One "size = volume" slider replaces size and level. Position moves a layer without changing its sound (a DC offset).
- Removed `pulse` and `warp` (picture-only controls). A silent layer is not drawn. Project schema 0.7.0 and tool schema 0.9.0; old files load with those fields dropped.
- The filter is key-tracked: cutoff counts harmonics of the note, so it shapes high and low notes alike.
- Color, intensity, persistence and glow are grouped under **Screen** (the phosphor, not the waveform). The pitch box shows only for drones.
- **Imported tracks are drawn as their real waveform.** The track is split into kick, bass, mid and high bands that add back to the track exactly; each layer plots its band as L/R and its size is that band's volume. Video export does the same.
- Story morphs grow a layer in (and shrink it out), so its sound fades with its picture.
- Presets retuned for the new rule (levels folded into sizes, gentler kick drive).

## 0.9.0 — 2026-11-30

### Added
- **Suggest look** (Layers inspector). Measures how the layer sounds (low or high, punchy, busy, sustained, noisy, moving pitch) from its pattern, or from its band of the imported track, and offers the three nearest looks from a hand-made table (pulse ring, heavy cube, rolling torus, acid figure, melody knot, star hit, spiral bloom, glass sphere, hat fuzz). Click one to apply it; Undo reverts it. A look keeps the layer's place, size, color and sound. ADR 0015.
- Tool `visual_match` (schema 0.8.0) for the assistant and MCP.

### Changed
- CLAP embeddings are dropped from the plan in favour of this mapping (no model download).

## 0.8.0 — 2026-11-30

### Added
- **Story Mode** (Story page). Arrange the song as sections (intro, build, drop, breakdown, drop 2, outro), each with a card: which layers are on screen, their brightness and size, the palette (full color, mono phosphor, rotate colors), how it enters (cut, morph over a bar, one flash-safe swell), a planned energy and a scene note. Start from the **classic arc** (128 bars, stretched to an imported track's length) or **detect sections** from an imported track (8/16/32-bar grid, first downbeat found from the kick). A strip with a playhead shows the arc; an energy lane compares planned energy with the track. **Play from here** starts any section. Story bible: title, theme and a motif per layer. ADR 0014.
- The story plays everywhere: the live scope and preview, video export, Scope WAV and stills. Sections only change how layers look, so the scope WAV still draws what you see.
- **Claude in the assistant.** ⚙ settings → Provider → Anthropic: your own key, stored only in this browser and sent only to api.anthropic.com. Default model `claude-opus-5-5`. If Claude declines a request for policy reasons, the API retries on its default fallback model.
- **MCP over Streamable HTTP**: `--http <port>` serves `/mcp` on 127.0.0.1 with a bearer token, Host and Origin checks (docs/mcp.md).
- Tools (schema 0.7.0): `story_template`, `story_detect_sections`, `story_set_sections`, `story_update_section`, `story_set_bible`, `story_set_timing`; `project_get_state` returns the story. The assistant gets Story page guidance for writing a story from a theme.

### Changed
- Project schema 0.6.0 (`story`; older files load with an empty story).
- Each voice's gain is smoothed over 5 ms, so layers switched on or off never click.

## 0.7.0 — 2026-11-30

### Added
- **Export one layer.** Export page: a Layers picker (all layers, or only one) for Scope WAV and Still. Layer inspector: "Export this layer (WAV, 15 s)". The file holds that layer alone, with its pattern, size and place, whether or not it is visible. `scope_still` takes `layerId`.
- **Audio on any browser.** When the page cannot be cross-origin isolated (Chrome and other browsers on iOS, private windows, hard reloads), Play no longer fails with "Page is not cross-origin isolated": the worklet posts the picture back over its message port instead of a SharedArrayBuffer. Same sound; the fallback is the only path where the audio thread allocates (ADR 0013 amendment).
- **Picture waits for the sound.** The live scope is held back by the device's output latency (up to 170 ms, e.g. Bluetooth), so what you see lands with what you hear.

### Changed
- **Studio mix is the default again** (owner's choice): Play gives the full synth sound. Scope-true is one switch away on the Signal menu, and Scope WAV exports are always the scope-true signal. Files saved without a `signal` now open as studio.
- If a device refuses a 48 kHz audio context the app runs at the device rate; tests cover pitch and step timing at 44.1, 48 and 96 kHz.
- Tool schema 0.6.0 (`scope_still.layerId`).

### Removed
- The inspector's old "Export XY WAV (10 s)" (a bare drone of the shape), replaced by the per-layer export above.

## 0.6.0 — 2026-11-30

### Added
- **Scope-true signal (new default).** An oscilloscope has one beam, so the whole scene is now one stereo X/Y signal that draws each layer in turn, handing over each time a shape has been traced once. That signal is both the picture and the sound in live playback, the silent preview and video export. **Scope WAV** (Layers transport and Export page) writes it as a 48 kHz / 24-bit stereo file: played into a scope in XY mode it draws the same scene, in one colour. Tests prove the WAV equals what the video draws, sample for sample. `scope_set_signal` switches to **Studio mix** (the 0.5.0 behaviour: full synth mix, every layer drawn continuously, not scope-correct). ADR 0013.
- **Stills for AI judging.** `scope_still` returns a PNG (the XY picture above the left/right waveforms that draw it) plus metrics: peak, offset, bounding box, coverage, clipping, each layer's share of the beam and refresh rate, jump share. The in-page assistant, WebMCP and the MCP server all hand the image to the model; tool-call cards show it. **Save still** downloads one.
- **Import your own track** (Import page): MP3/WAV/FLAC/OGG/M4A up to 200 MB and 15 minutes, decoded and analysed in the browser, never uploaded and never saved in the project. Kick, bass, mid and high levels drive the layers; tempo is detected and can be applied (`project_set_tempo`). Video export uses the track as the soundtrack, with a start offset.
- **Spiral shape** (turns, arms, petals) and the **Spiral Bloom** preset.
- **Sound pass**: sidechain-style pump, ping-pong delay, detuned stereo width and a sine sub per layer; presets retuned to use them (studio mix).

### Changed
- "Hear" menu replaced by **Signal** (Scope-true / Studio mix) and a **Solo selected** checkbox.
- A pen-up (NaN) sample in a layer's stream now breaks the line instead of being skipped.
- Project schema 0.5.0 (`signal`, spiral shapes, `duck`/`delay`/`detune`/`sub`; older files load with defaults, and now open scope-true). Tool schema 0.5.0 (`scope_set_signal`, `scope_still`, `project_set_tempo`; tool results may carry an `image`). Bridge protocol 0.2.0 (optional `image` on results).

### Fixed (UI audit, all pages at 1280×720 and 390×844)
- Deep links to other pages no longer start and tear down the scope renderer first.
- On phones the current page tab is scrolled into view.
- Transport text no longer hides behind the Ask button; button rows wrap with spacing; the stem file picker is a full-size touch target.

### Known limits
- Scope-true sound is the drawing signal, so it is buzzier and thinner than the studio mix, and filters, pump, delay, width and sub are only heard where they are drawn (warp). Scenes with several low notes redraw about 20 times a second and flicker, as they would on a real scope.
- With an imported track the soundtrack is the track, which does not draw the picture.

## 0.5.0 — 2026-11-30

### Changed
- **Coherent visuals.** Each layer now has a `picture`: position, size, pulse depth, warp and beat-locked spin, separate from its sound. Shapes are drawn clean by default (warp 0); warp lets the filter and drive bend the picture when wanted.
- **Presets are composed scenes**: the kick is a ring framing the screen, the main voice is the centre subject, and accents sit above/below or flank it. Lower persistence for crisp lines.
- Spin is locked to the bar (turns per bar), so motion loops with the music. Rings no longer drift into lines.
- Inspector: Picture controls (position, size, pulse, warp, spin).
- Project schema 0.4.0 (`picture` per layer; older files keep their look). Tool schema 0.4.0 (`layer_update` takes `picture`).

## 0.4.0 — 2026-11-30

### Added
- **Presets** (bar above the Layers page; `preset_list` / `preset_load` tools): Dune Runner (trance), Night Hunter (acid techno), Mushroom Garden (psytrance), Warehouse (techno), Drift Cowbell (phonk). Original patterns; one tap loads sound and visuals, undoable.
- **Step sequencer + synth voice** per layer: 16th-note patterns with accents and slides; envelope, resonant acid low-pass, env mod, glide, drive, kick pitch drop, noise hits. The same DSP runs live, in the silent preview and in video export. ADR 0012.
- **New shapes**: mushroom, torus, pyramid, star.
- Layers inspector: tap-to-toggle step pattern and sound knobs.
- Video note roll draws the actual patterns (drum lanes for kicks and hats).

### Changed
- Play now plays the song: all layers mixed, soft-clipped. "Hear" picks the song, the selected layer, or multiplexed XY for a real scope.
- Shapes pulse with their envelopes (a 30% floor keeps them on screen between notes).
- Project schema 0.3.0 (`seq`, `synth` per layer; older files load as drones). Tool schema 0.3.0.

## 0.3.0 — 2026-11-30

### Added
- **Video export** (Export page): portrait 9:16, feed 4:5, square 1:1 and landscape 16:9 at 720p or 1080p, 30 or 60 fps, 5–60 s. Rendered and encoded in the browser with WebCodecs (Mediabunny): MP4/H.264 (AAC or Opus audio), WebM fallback. Live preview, progress with ETA, cancel. See ADR 0011.
- **Music overlays** for videos: title card (title, artist, BPM, key), layer legend with glyphs and note names, scrolling piano-roll note roll with beat/bar grid, spectrum bars, progress bar. Each can be switched off; the scope grows to fill the space.
- `video_set` tool (assistant, WebMCP, MCP): undoable video settings. Tool schema 0.2.0.
- Project schema 0.2.0: `video` settings (0.1.0 files load with defaults).
- `FrameRenderer` (packages/audio): frame-locked render of all layers for export; `ScopeEngine.setBeamScale`.

### Changed
- **Assistant starts minimized** behind an "Ask" button. On desktop it opens as a small floating window you can drag by its title bar and resize from the top-left grip (arrow keys work too); position and size are remembered. On phones it is a bottom sheet with a draggable height. Minimizing keeps the conversation. Esc minimizes.
- Pages are full width now that the assistant floats.

### Fixed
- Phone nav buttons no longer squash into each other.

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
