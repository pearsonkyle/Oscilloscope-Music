# Presets

Factory presets live in `packages/core/src/presets/index.ts` so every surface (UI preset bar, assistant, WebMCP, MCP server) gets the same list through the `preset_list` / `preset_load` tools.

| id | Style | BPM | Visuals |
|---|---|---|---|
| `dune_runner` | trance | 138 | 16th-note stab lead, offbeat bass on a pyramid, star hats |
| `night_hunter` | acid techno | 134 | 303-style acid line with slides and accents, icosphere stab, torus hats |
| `mushroom_garden` | psytrance | 145 | rolling bass on a spinning mushroom, gliding acid lead, a big pulsing mushroom |
| `warehouse` | techno | 128 | rumble bass on a cube, resonant torus stab, star ride |
| `drift_cowbell` | phonk | 140 | half-time 808, cowbell hook, star clap, pyramid hats |

All patterns are original, written for PHOSPHOR in the style of each genre; none reproduces an existing track. Sounds are synthesised (no samples). Any future sample must be CC0, with its license and source URL in the pack manifest.

## Pattern notation

Space-separated 16th-note steps: `A2` a note, `.` a rest, `>` accent, `~` slide into the next step, `#`/`b` for sharps/flats, `|` is ignored (use it to mark bars). Example: `A1 A2~ A1 . C2> A1`.

## Synth parameters

`cutoff`, `resonance`, `envMod`, `attack`, `decay`, `sustain`, `release`, `accent`, `glide`, `drive`, `pitchDrop` (kick sweep in semitones), `pitchDecay`, `noise` (hats/claps; fuzzes the beam), `level`. See `SynthSchema` in `packages/core/src/project/schema.ts`.
