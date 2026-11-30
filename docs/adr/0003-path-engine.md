# 0003. Mesh → XY path engine

- Status: accepted
- Date: 2026-11-29

## Decision
Pure TypeScript in `packages/core/src/osci`:
1. `extractEdges`: crease and boundary edges with an angle threshold, like EdgesGeometry.
2. `projectEdges`: perspective projection with near-plane clipping.
3. `eulerize`: for each connected component, pair the odd-degree vertices (greedy by graph distance, then refined with pairwise 2-opt swaps) and duplicate the shortest path between each pair. The beam retraces existing lines instead of lifting, and Hierholzer then yields one closed circuit per component. On the cube this gives 12 edges + 4 duplicates = 16 traversals and 0 jumps (golden test).
4. `orderCircuits`: nearest-neighbour component order with best-entry rotation, then 2-opt. Inter-component moves are blanked jumps (Z = 0).
5. `resample`: exactly `N = round(sr/f)` samples, uniform in dwell-weighted arc length. Corners get dwell in proportion to turn angle (`cornerDwell`, default 10%). Jumps run `jumpSpeed`× faster (default 4).

The oscillator reads the table with a normalised fractional phase, so the pitch is exactly `f` even though N is rounded.

## Consequences
- Measured (Node 22, 4-core cloud VM): cube 0.45 ms, 480 edges 2.3 ms, 1,920 edges 7.4 ms, 7,680 edges 34 ms (median). The 8 ms budget for 5k-edge meshes is **not met yet**. Euler pairing is 80% of the time (Dijkstra per odd vertex). Next steps: typed-array heap, a worker, then Rust/WASM if still needed.
- Back-face hidden-line removal is exact only for convex meshes. The depth-pass version is Phase 2.
