# 0011. Social video export with music overlays

- Status: accepted
- Date: 2026-11-30

## Context
Users want short videos to post: portrait for Reels/TikTok/Shorts, 4:5 and square for feeds,
16:9 for YouTube. A bare scope looks plain on its own, so the frame needs music-driven
elements around it, while staying clear of the platforms' own UI.

## Decision
- **Formats** (`packages/core/src/video/formats.ts`): portrait 9:16, feed 4:5, square 1:1, landscape
  16:9, at 720p or 1080p by short side, with even dimensions for H.264.
- **Layout** (`layoutFrame`, pure and tested): a per-format safe area (portrait leaves the top 10%
  and bottom 18% clear for captions and buttons); portrait / feed / square stack title, square
  scope, legend, note roll, spectrum and progress; landscape puts the scope left and an info
  column right. Turning overlays off gives the scope the space.
- **Overlays** (Canvas 2D, `apps/web/src/video/overlays.ts`): title card (title, artist, BPM, key),
  layer legend (glyph + name + note, never colour alone), a scrolling piano-roll "note roll" with
  beat and bar lines, log-frequency spectrum bars with peak caps, and a progress bar with bar ticks.
  Motion is smooth (fade in, gentle beat swell); nothing strobes.
- **Frame-locked rendering**: `FrameRenderer` (`packages/audio`) renders exactly
  `frameSampleRange(i)` samples per video frame with the same DSP and wavetables as the live view,
  so beam and soundtrack match sample for sample. `VideoComposer` draws the beam with the scope
  engine on its own canvas (beam widened with `setBeamScale` so it keeps its weight at 1080p) and
  composes it with the overlays on a 2D canvas. The Export page preview uses the same composer.
- **Encoding**: Mediabunny (WebCodecs) in the browser. MP4 with H.264 when available, audio AAC,
  else Opus; WebM with VP9/VP8 + Opus as fallback. Progress, ETA and cancel. Nothing is uploaded.
- **Settings** live in the project (`video`, schema 0.2.0; older files load with defaults) and
  change only through the undoable `video_set` tool, so the assistant and MCP agents can set up a
  video. Rendering itself is a button, because tools are synchronous.

## Consequences
- Chrome on Linux has no AAC encoder, so audio there is Opus in MP4; the page says so. Windows,
  macOS Chrome/Edge and Safari produce AAC.
- Export runs at the speed of the device's GPU (a software GPU does ~4 fps at 1080p).
- The note roll currently shows each layer's fixed pitch; once the sequencer lands it reads the
  note timeline instead.
