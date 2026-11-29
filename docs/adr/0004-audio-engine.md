# 0004. Osci audio: one worklet, per-layer voices, SharedArrayBuffer rings

- Status: accepted
- Date: 2026-11-29

## Decision
- `phosphor-osci` AudioWorklet runs up to 8 wavetable voices. `process()` allocates nothing. Table swaps crossfade over 256 samples (unit test: no clicks at the switch).
- Every voice writes its XYZ into its own SPSC SharedArrayBuffer ring (`Atomics` publish). The renderer reads the newest frames each animation frame, so the scope shows exactly what is playing.
- The audible output is one stereo XY pair, either the selected layer (solo) or all layers multiplexed (switching voice at retrace boundaries, block-quantised in Phase 0). The multichannel path is offline export: a 2N-channel WAV plus `layers.json`.
- The same DSP (`osci-dsp.ts`) runs in the worklet, in unit tests, in offline export, and as the silent main-thread preview used before the user starts audio.
- WAV export: 24-bit PCM or 32-bit float, WAVE_FORMAT_EXTENSIBLE above 2 channels. No dither, limiter or normalisation (clips at ±1).

## Consequences
- Multiplex switching is per 128-sample block after a wrap, not sample-exact. Fix in Phase 2 if real-scope tests show artefacts.
- Tables are recomputed at 30 Hz on the main thread for now. They move to a worker with the path engine.
