# 0015. Our own waveform → visual mapping (no CLAP)

- Status: accepted
- Date: 2026-11-30

## Context
Phase 2 planned CLAP audio embeddings (transformers.js + ONNX) with a kNN over visual-preset
descriptors to suggest looks. The owner decided against it: PHOSPHOR draws pictures from music
it synthesises or imports, the result is judged by looking at it, and a model download (hundreds
of MB, slow on phones) buys little for that. We need a way to say "this stem should look like
that" that is small, explainable and easy to tune by hand.

## Decision
- Measure each layer with six numbers, 0..1, computed in `packages/core/src/visual/character.ts`
  (pure TS, no DOM, no model):
  register (median note, C1 → C7), punch (kick pitch drop, sharp attack without sustain,
  accents), density (hits per 16th step), sustain (how long a note rings within its step; a
  drone is 1), noise (the voice's noise burst) and motion (note range, slides, filter sweep).
- From an imported track, the layer's band envelope (kick, bass, mid, high) gives punch,
  density and sustain (onsets = fast rises, normalised to the band's own loud level, 60 ms
  refractory); register and noise come from the band; motion comes from the layer's pattern,
  since an envelope carries no pitch.
- A hand-made look table (`looks.ts`, nine looks: pulse ring, heavy cube, rolling torus, acid
  figure, melody knot, star hit, spiral bloom, glass sphere, hat fuzz). Each look has a
  profile in the same six numbers, optional weights, and a patch.
- Matching is weighted Euclidean distance to each profile; score = 1 − distance. Results are
  sorted, deterministic and come with a plain-words reason ("low, punchy, sparse → pulse ring").
- A look changes only how a layer is drawn (shape, pulse, warp, spin, trail). Place, size,
  color and sound are kept, so a preset's composition survives and the scope WAV still draws
  the picture.
- One tool, `visual_match` (suggest, or `apply` undoably), used by the Layers inspector's
  "Suggest look" button, the assistant and MCP alike.
- The table was checked by drawing scope stills of every look on every preset voice and every
  preset scene with its matched looks; pulse depths were lowered after the stills showed the
  kick ring collapsing to the centre between hits.

## Consequences
- No download, works offline and on phones, instant.
- The table is taste, not learning: tune profiles and patches in `looks.ts` (tests pin only
  the clear cases: kick, hats, drones, acid).
- CLAP and the `packages/ml` preset index stay unbuilt; Meyda features are not needed for this.
