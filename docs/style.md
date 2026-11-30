# PHOSPHOR design guide

The identity is a lab instrument at night: near-black CRT glass, a phosphor-green master color, and one colored phosphor per stem. Scanlines and grain go on the scope viewport only, never on text.

## Tokens (`apps/web/src/styles.css`)

| Token | Value | Use |
|---|---|---|
| `bg/0` | `#05070A` | App background |
| `bg/1` | `#0B1016` | Panels |
| `line/grid` | `#1A2A22` | Scope graticule |
| `phosphor` | `#39FF88` | Master/mono beam, focus ring, primary buttons |
| `stem/drums` | `#FFB020` ● | Drums layer + lane |
| `stem/bass` | `#00D8FF` ▲ | Bass |
| `stem/vocals` | `#FF3EA5` ◆ | Vocals |
| `stem/other` | `#B48CFF` ■ | Other/synths |
| `stem/fx` | `#F4F7F5` ✦ | User/FX layers |
| `danger` | `#FF5A4E` | Destructive actions |

## Rules
- **Never use hue alone.** Every stem has a glyph and a text label (`STEM_GLYPHS` in core). An Okabe-Ito alternate palette is planned for Phase 1.
- **Type:** Inter for UI (13/14/16/20/28 px). JetBrains Mono or IBM Plex Mono with tabular numerals for numbers, BPM, time and code.
- **Layout:** top site bar, left context panel, centre viewport, right inspector, bottom transport. 8 px grid. Must work at 1280×720 and 390×844.
- **Accessibility:** keyboard control of transport and grids, ARIA on custom controls, `prefers-reduced-motion` honoured. Full-field flashes are capped at 3 per second (WCAG 2.3.1), and strobe needs a deliberate opt-in.
- **Performance budget:** 60 fps at 1080p with 4 layers on integrated GPUs (lower `bufferScale` first); the audio thread never blocks; initial JS under 350 KB gzip excluding three.js; path recompute under 8 ms per frame in a worker for 5k-edge meshes.
