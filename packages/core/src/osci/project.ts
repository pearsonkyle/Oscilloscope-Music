import type { EdgeSet, Edges2D, Vec2, Vec3 } from './types.js';
import { cross3, dot3, norm3, sub3 } from './vec.js';

export interface Camera {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  /** Vertical field of view in degrees. */
  readonly fovDeg: number;
  readonly near: number;
}

export const defaultCamera = (): Camera => ({
  position: [2.2, 1.6, 2.8],
  target: [0, 0, 0],
  up: [0, 1, 0],
  fovDeg: 40,
  near: 0.05,
});

/** Camera basis: right, up, forward (forward points from camera to target). */
export function cameraBasis(cam: Camera): { r: Vec3; u: Vec3; f: Vec3 } {
  const f = norm3(sub3(cam.target, cam.position));
  const r = norm3(cross3(f, cam.up));
  const u = cross3(r, f);
  return { r, u, f };
}

/** View-space point: [x right, y up, depth forward]. */
export function toView(cam: Camera, basis: ReturnType<typeof cameraBasis>, p: Vec3): Vec3 {
  const d = sub3(p, cam.position);
  return [dot3(d, basis.r), dot3(d, basis.u), dot3(d, basis.f)];
}

/**
 * Perspective-project an edge set to scope space. Edges are clipped against the near plane;
 * edges fully behind it are dropped. Output points are de-duplicated per source vertex.
 */
export function projectEdges(set: EdgeSet, cam: Camera): Edges2D {
  const basis = cameraBasis(cam);
  const focal = 1 / Math.tan((cam.fovDeg * Math.PI) / 360);
  const view = set.vertices.map((v) => toView(cam, basis, v));
  const points: Vec2[] = [];
  const index = new Map<number, number>();
  const toScreen = (v: Vec3): Vec2 => [(v[0] * focal) / v[2], (v[1] * focal) / v[2]];
  const pointFor = (vi: number): number => {
    const hit = index.get(vi);
    if (hit !== undefined) return hit;
    points.push(toScreen(view[vi]!));
    index.set(vi, points.length - 1);
    return points.length - 1;
  };
  const edges: [number, number][] = [];
  for (const [a, b] of set.edges) {
    const va = view[a]!;
    const vb = view[b]!;
    const inA = va[2] >= cam.near;
    const inB = vb[2] >= cam.near;
    if (!inA && !inB) continue;
    if (inA && inB) {
      edges.push([pointFor(a), pointFor(b)]);
      continue;
    }
    const [inside, outside, insideIdx] = inA ? [va, vb, a] : [vb, va, b];
    const t = (cam.near - inside[2]) / (outside[2] - inside[2]);
    const clipped: Vec3 = [
      inside[0] + (outside[0] - inside[0]) * t,
      inside[1] + (outside[1] - inside[1]) * t,
      cam.near,
    ];
    points.push(toScreen(clipped));
    edges.push([pointFor(insideIdx), points.length - 1]);
  }
  return { points: points.map(clampUnit), edges };
}

const clampUnit = (p: Vec2): Vec2 => [Math.max(-1, Math.min(1, p[0])), Math.max(-1, Math.min(1, p[1]))];
