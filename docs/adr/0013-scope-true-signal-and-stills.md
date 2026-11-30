# ADR 0013: Scope-true signal, stills for models, imported tracks

Status: accepted (v0.6.0)

## Context
From 0.4.0 the sound was a mix of synth voices and, from 0.5.0, each layer's picture was drawn
separately from that mix. It looked tidy but it was not oscilloscope music: a WAV of the mix
drew nothing recognisable on a real scope. The owner asked for the exported WAV to draw the
visuals, and for a way to let a model judge waveform and picture together.

## Decision
- **One beam.** `muxScope` (`packages/audio/src/scope-mux.ts`) time-multiplexes the layers'
  picture signals onto one X/Y pair. A layer holds the beam until its oscillator wraps (one
  full trace) and it has had at least 2 ms; idle layers (hidden, or shrunk to a point between
  hits) are skipped; if nothing draws the beam rests at the centre. Allocation-free.
- **Same code everywhere.** The worklet (`scope` output mode), the silent preview
  (`LocalSource`) and `FrameRenderer` (video, WAV, stills) all call it on the same sample
  clock. In scope mode a layer's stream is NaN where it does not hold the beam, and
  `SegmentBuffer` treats NaN as pen-up, so the coloured layers on screen are exactly the
  samples of the one signal. The signal is never soft-clipped or filtered after the mux.
- **Project setting** `signal: 'scope' | 'studio'` (default scope), changed with the undoable
  `scope_set_signal` tool. Studio keeps the 0.5.0 mix and continuous drawing.
- **Stills** (`packages/core/src/scope`): a pure rasteriser that deposits light per unit of
  beam time (so jumps between shapes are faint, as on a phosphor), metrics, and a
  dependency-free PNG writer (fixed-Huffman DEFLATE with run-length matches; written from the
  RFCs). `scope_still` gets the signal through a host capability on the tool context
  (`renderScope`), because core must not import the audio engine. `ToolOutput.image` is passed
  to the model by each surface: an `image_url` user message after the tool result for
  OpenAI-compatible endpoints, an image content part for MCP and WebMCP.
- **Imported tracks** stay in memory only. They are analysed in a worker into four band
  envelopes that drive layer size. This mode is not scope-true (the track is the soundtrack).

## Consequences
- Scope-true sound is the drawing signal: thinner and buzzier than the studio mix, and the
  sound-only effects (pump, delay, width, sub) are not heard. That is inherent to the medium.
- Refresh rate is the sum of one period per layer: four low voices give about 20 redraws a
  second. `scope_still` reports `refreshHz` per layer so a model (or a person) can see it.
- Not done yet: fitting a scene to a target picture. The rasteriser and metrics are the
  pieces a fitting loop needs (render, compare, adjust `picture`/shape parameters).
- Alternatives rejected: summing layers (draws one tangled figure, not a scene); switching on
  a fixed time slice (draws dashed fragments of low-pitched shapes).

## Amendment (v0.7.0)
- **Default is studio.** The owner found the scope-true sound wrong for everyday listening, so
  `signal` defaults to `studio`. The Scope WAV export and `scope_still` always use the
  scope-true signal, and can render one layer alone (`solo`).
- **No SharedArrayBuffer, still audio.** iOS browsers other than Safari, private windows and
  hard reloads cannot be isolated by the service worker. The worklet then runs in stream mode:
  it copies each ~21 ms of picture frames and posts them; the page writes them into ordinary
  rings. This breaks the "audio thread never allocates" rule on that path only (one copy per
  post); the isolated path is unchanged. Rejected: disabling audio (the 0.6.0 behaviour).
- **Latency.** `ringReadDelayed` holds the picture back by `outputLatency + baseLatency`
  (capped at 170 ms; less 30 ms in stream mode, which is already late).

