# 0010. Quality tiers, fps governor and mobile layout

- Status: accepted
- Date: 2026-11-30

## Context
The site must run well on desktop and on phones. The scope renderer is the main cost: pixel
count (devicePixelRatio up to 3 on phones), per-layer half-float persistence buffers and the
bloom pass. Phones also have small screens and touch input, and the desktop three-column grid
overflowed a 390 px viewport (mobile Chrome silently widened the layout viewport to ~690 px).

## Decision
- `packages/engine/src/quality.ts` defines three tiers:
  high (DPR cap 2, full buffers, bloom), medium (1.5, 0.75, bloom), low (1, 0.5, no bloom).
- `detectTier()` picks the starting tier from device hints: Save-Data → low; coarse pointer →
  low on ≤4 cores or ≤3 GB, else medium; ≤4 cores / ≤4 GB / unknown → medium; else high.
- `QualityGovernor` watches frame times. It steps down one tier when the window average is below
  48 fps and up when above 58 fps, with a window (90 frames and 1.5 s) and a cooldown (180 frames
  and 3 s) so it does not oscillate. Frames over 1 s (tab switch, stall) are ignored.
- `?quality=low|medium|high` forces and locks a tier; `?quality=auto` uses detection + governor.
- The scope pauses when scrolled out of view (IntersectionObserver); rAF already stops in
  hidden tabs.
- Under 900 px: scope first (square, ≤70 dvh), layer chips in a scrollable row, sticky sitebar
  and transport, assistant as a full-width sheet that starts closed. Coarse pointers get 44 px
  targets. Grid tracks use `minmax(0, 1fr)` and flex children `min-width: 0` so nothing widens
  the layout viewport.
- Code split: the assistant (marked + DOMPurify) and the stems page (ONNX glue) load on demand.
  They mount through a plain state update (`useDeferred`), not `React.lazy`: lazy re-renders on
  a time-sliced retry lane, which starved for 10–20 s while the scope kept the main thread busy.

## Consequences
- Low-end devices lose bloom and get softer lines, but keep 4 layers moving.
- The governor makes frame rate, not detection, the final judge, so wrong guesses self-correct
  within a few seconds.
- The e2e suite covers phone layout (390×844, touch, DPR 3) and the governor (which falls to low
  under the CI software GPU).
