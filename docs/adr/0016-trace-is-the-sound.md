# 0016. The trace is the sound

- Status: accepted (v0.10.0). Supersedes the picture/sound split in ADR 0012 (v0.5.0 amendment) and the track-follow mode in ADR 0013.
- Date: 2026-11-30

## Context
From v0.5.0 each layer had a `picture` (position, size, pulse, warp, spin) drawn from the clean
wavetable shape, separate from the processed sound. It made tidy scenes, but it broke the medium:
the owner moved sliders and the music did not change. A measurement on the Dune Runner bass
(2 s offline, studio mix) showed it plainly:

| Control | Changed the sound | Changed the picture |
|---|---|---|
| position, size, pulse, warp | no | yes |
| level, pump, delay, width, sub, accent | yes | no |
| cutoff, resonance, drive, noise | yes | barely (warp was 0 in presets) |
| intensity, persistence, glow | no | yes (screen) |

With an imported track the picture was a clean shape sized by a band envelope: nothing on screen
was the waveform being played. The owner's rule: we are plotting L/R, so either a control changes
sound and picture together, or it goes.

## Decision
- **Each layer's trace is its own stereo output**: X = left, Y = right, after every stage (key-tracked
  filter, drive, noise, envelope, accent, pump, unison width, sub, delay). In studio mode you hear
  the sum of the traces; in scope-true mode the traces are multiplexed onto one beam, as before.
  Unit tests check `vx - x == l` and `vy - y == r` on every sample with every effect on, and that
  each of the 14 sound knobs moves both the sound and the picture.
- **Size is volume.** `picture.scale` multiplies the layer's amplitude, heard and seen. The `level`
  knob is gone from the UI (the field stays; presets set it to 1).
- **Position is the only thing seen and not heard** (a DC offset). Spin rotates the 3D shape, which
  changes the waveform, so it is heard.
- **Removed:** `pulse` (the 30% size floor between hits) and `warp` (clean vs processed picture).
  Silent = nothing drawn: below 1% output level the beam is lifted (NaN = pen up), so a fading
  note does not burn a dot. Old files load; the two fields are dropped.
- **Key-tracked filter.** Cutoff is a number of harmonics of the note (2^(8·cutoff)), not a fixed Hz.
  A setting then rounds a shape the same way on every note, which keeps the picture readable now
  that it is the processed signal, and sounds the same brightness across the keyboard.
- **Screen knobs** (color, intensity, persistence, glow) are grouped as "Screen": they are the
  phosphor, not the signal.
- **Imported tracks:** the track is split into four bands with a complementary crossover (110, 350,
  3500 Hz; low = LP(x), rest = x - low, ...), so the bands add back to the track exactly. Each band
  belongs to one layer (by role, else the nearest layer), each layer plots its band(s) as L/R, and
  its size is that band's volume. The soundtrack is the sum of the traces. Live, the track plays
  into the scope worklet's input (same rings, same latency compensation); export runs the same
  code in `FrameRenderer` with 0.25 s of filter warm-up. Import sets every layer's size to 1 so the
  track plays as recorded (undoable).
- **Story morphs** grow a layer in from size 0 (and shrink it out), so its sound fades with its
  picture instead of popping on at full volume under a fading brightness.

## Consequences
- Presets look different: kicks are rings that shrink with their decay (a tunnel with persistence),
  drive squares a ring, noise hats are fuzz balls, delays leave ghost shapes. That is what the sound
  looks like. Levels were folded into sizes; accents are quieter than the kick in proportion to
  their size.
- Story section energy and flashes still change brightness only (screen).
- Songs not made for a scope look like fuzzy figures when imported: the low bands are mostly mono
  (a diagonal line) and the highs are noise. Honest, by the owner's choice.
- Rejected: two-way "synesthetic" couplings (x → pan, y → tone, glow → reverb). They would have made
  every slider do something to both, but the picture would still not be the waveform.
