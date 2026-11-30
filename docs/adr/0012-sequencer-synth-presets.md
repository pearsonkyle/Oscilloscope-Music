# 0012. Step sequencer, synth voice and factory presets

- Status: accepted
- Date: 2026-11-30

## Context
Layers were drones: each played its shape at one pitch. Users want presets that sound like
music (trance, acid, psytrance, techno, phonk) with visuals that move with it.

## Decision
- **Per-layer pattern and synth** in the project (schema 0.3.0; older files load as drones):
  `seq` is a looping 16th-note step pattern (MIDI note or rest, accent, slide, gate), `synth`
  holds envelope, resonant low-pass, env mod, accent, glide, drive, kick pitch drop, noise, level.
- **One DSP for everything** (`packages/audio/src/synth.ts`): the osci wavetable oscillator (so
  the beam still draws the layer's shape) through envelope, a TPT state-variable low-pass on X and
  Y (acid squelch visibly bends the shape), tanh drive, pitch sweep and noise. Driven by an
  absolute sample clock, so the AudioWorklet, the silent preview and the video exporter produce
  identical results. Allocation-free; the worklet bundles only types from core.
- **Sequencing inside the worklet**, sample-accurate, instead of Tone.js transport events:
  timing needs to match the picture sample for sample, and offline export reuses the same code.
- **Picture vs sound**: audio follows the envelope to silence; the picture keeps a 30% floor
  so shapes pulse with the rhythm instead of collapsing into a burnt-in centre dot.
- **Output**: the worklet mixes all layers into the song (soft-clipped master) by default; solo
  and multiplexed XY (scope-correct) remain selectable.
- **New shapes**: mushroom, torus, pyramid, star (mushroom and torus with hidden back edges).
- **Presets** in core (`preset_list`, `preset_load`, undoable), five original patterns.
- **Note roll** in videos now draws the real patterns, with drum lanes for kicks and noise hits.

## Consequences
- The low-pass changes both sound and shape; presets keep mesh layers' filters fairly open so
  shapes stay readable, and use the closed, resonant filter on Lissajous layers.
- Pattern editing is tap-to-toggle for now; a full piano-roll editor belongs to the sequencer page.

## Amendment (v0.5.0): picture separate from sound
Drawing the filtered, driven signal made scenes look random: shapes smeared, rings squared off,
and four full-screen layers piled on the centre. Each layer now has a `picture` (x, y, scale,
pulse, warp, spin). The picture is the clean wavetable shape, bent toward the processed signal
by `warp` (0 by default in presets, higher on acid lines where the squelch is the point), sized
by the envelope (`pulse`), placed in the scene, with spin in turns per bar. Presets share one
composition: frame ring (kick), centre subject, accents. The trade-off: at warp 0 the picture
is no longer literally the audio signal; multiplexed XY output for a real scope is unchanged.
