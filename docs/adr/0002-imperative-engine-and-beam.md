# 0002. Imperative three.js engine with a TSL Gaussian beam

- Status: accepted
- Date: 2026-11-29

## Context
WebGPURenderer does not support ShaderMaterial or onBeforeCompile. R3F v10 is still alpha.

## Decision
- `packages/engine` is plain three.js (`three/webgpu`, `three/tsl`). React mounts it through `ScopeViewport` and does nothing else.
- Beam: one instanced quad per sample-to-sample segment, padded by 4σ. The fragment shader integrates a Gaussian spot along the segment (woscope's analytic erf form, with the Winitzki erf approximation in TSL) and divides by segment length, so each segment carries constant energy. Zero-length segments fall back to a stationary 2D Gaussian, so corner dwell reads as a bright dot.
- Each layer has its own pair of half-float ping-pong render targets. Each frame: decay quad (`prev × exp(-dt/τ)`), then additive beams. Layers are summed in a `RenderPipeline` with `BloomNode` and ACES tone mapping.
- The beam σ scales with resolution. `bufferScale` is the first knob to lower under load, as the design guide says.

## Consequences
- Known r187 quirk: calling `renderer.clear()` on the canvas right before `RenderPipeline.render()` blanks the output on the WebGL2 backend. The engine doesn't clear, because the composite covers every pixel.
- One draw per layer per frame plus one decay quad, so 4 layers come to about 9 passes before bloom.
