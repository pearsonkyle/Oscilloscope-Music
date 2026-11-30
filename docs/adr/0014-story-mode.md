# 0014. Story Mode: sections as looks over song time

- Status: accepted
- Date: 2026-11-30

## Context
Story Mode turns a techno track into a told story: sections (intro, build, drop, breakdown,
drop 2, outro) mapped to narrative roles, with stems as recurring motifs. The brief asks for
section detection snapped to 8/16/32-bar units, a card per section (layer states, palette,
transition, energy, note) and an energy lane. Everything already renders from one signal
(ADR 0013), and exported scope audio must keep drawing what the app shows.

## Decision
- The story lives in the project (`story`, schema 0.6.0): `enabled`, `title`, `theme`,
  `offsetSec` (first downbeat), `motifs[{layerId, name, meaning}]` and ordered `sections`.
  Sections are stored as **bar counts** played back to back from bar 0, so they are always
  contiguous; seconds are derived from the tempo and offset.
- Snapping rounds section **boundaries** (not lengths) to the unit, so rounding never
  accumulates along the song; each section keeps at least one unit.
- A section changes only how layers **look**: visibility, brightness, picture (size, place,
  pulse, warp, spin), palette (full, mono phosphor, rotate) and its entry (cut, morph over one
  bar, or one flash-safe swell). It never changes notes or shapes. One pure core function,
  `storyLayersAt(project, seconds)`, returns the layers at a song time; the live scope (30 Hz
  retable), the silent preview, the frame renderer (video export, Scope WAV, stills) and
  `scope_still` all call it, so they agree.
- Energy scales brightness (0.5 = as set). Flash is one swell per section start (at most
  1.7/s even with 1-bar sections at 400 BPM, under the 3/s limit).
- Voice gain is smoothed over 5 ms so a layer switched on or off at a boundary never clicks.
- Detection is pure TS on the band envelopes the Import page already computes: per-bar band
  means, a two-window novelty curve, boundaries only on unit multiples, labels from energy
  (quiet ends = intro/outro, loud = drop / drop 2, quiet middles = breakdown, the rise before a
  drop = build). The beat phase comes from the kick band's onsets. No Meyda/MFCC yet; the
  `BandEnvelopes` interface lets a richer feature set slot in later.

## Consequences
- Old projects load with an empty story (no behaviour change). Tool schema 0.7.0 adds six
  `story_*` tools; nothing existing changed shape.
- Section layer states are keyed by layer id; presets keep role ids (`layer_bass`), so a story
  survives a preset swap. Deleted layers' states are ignored.
- Not done yet: LLM-generated beats as a dedicated tool (the assistant writes them with
  `story_update_section`), per-section camera paths, lyric sync, branching endings.
