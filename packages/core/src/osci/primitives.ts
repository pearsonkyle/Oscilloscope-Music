import type { Mesh, Vec3 } from './types.js';
import { norm3 } from './vec.js';

/** Axis-aligned cube centred at the origin with outward-wound triangles. */
export function cube(size = 1): Mesh {
  const h = size / 2;
  const vertices: Vec3[] = [];
  for (let i = 0; i < 8; i++) vertices.push([i & 1 ? h : -h, i & 2 ? h : -h, i & 4 ? h : -h]);
  // Quads listed counter-clockwise when viewed from outside.
  const quads: [number, number, number, number][] = [
    [1, 3, 7, 5], // +x
    [0, 4, 6, 2], // -x
    [2, 6, 7, 3], // +y
    [0, 1, 5, 4], // -y
    [4, 5, 7, 6], // +z
    [0, 2, 3, 1], // -z
  ];
  const faces = quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]] as [number, number, number][]);
  return { vertices, faces };
}

/** Unit icosphere; `subdivisions` = 0 gives the icosahedron. */
export function icosphere(subdivisions = 0, radius = 1): Mesh {
  if (!Number.isInteger(subdivisions) || subdivisions < 0 || subdivisions > 5) {
    throw new RangeError(`icosphere subdivisions must be an integer 0..5, received ${subdivisions}`);
  }
  const t = (1 + Math.sqrt(5)) / 2;
  let vertices: Vec3[] = (
    [
      [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
      [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
      [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
    ] as Vec3[]
  ).map(norm3);
  let faces: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let s = 0; s < subdivisions; s++) {
    const cache = new Map<string, number>();
    const mid = (a: number, b: number): number => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const va = vertices[a]!;
      const vb = vertices[b]!;
      vertices.push(norm3([(va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2]));
      cache.set(key, vertices.length - 1);
      return vertices.length - 1;
    };
    const next: [number, number, number][] = [];
    for (const [a, b, c] of faces) {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }
  vertices = vertices.map((v) => [v[0] * radius, v[1] * radius, v[2] * radius]);
  return { vertices, faces };
}

type Tri = [number, number, number];
const quad = (a: number, b: number, c: number, d: number): Tri[] => [
  [a, b, c],
  [a, c, d],
];
const ring = (r: number, y: number, n: number, phase = 0): Vec3[] =>
  Array.from({ length: n }, (_, i) => {
    const t = phase + (2 * Math.PI * i) / n;
    return [r * Math.cos(t), y, r * Math.sin(t)] as Vec3;
  });

/** Square pyramid: 4 base edges and 4 sides. */
export function pyramid(): Mesh {
  const h = 0.7;
  const vertices: Vec3[] = [[-h, -0.6, -h], [h, -0.6, -h], [h, -0.6, h], [-h, -0.6, h], [0, 0.85, 0]];
  const faces: Tri[] = [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], ...quad(0, 3, 2, 1)];
  return { vertices, faces };
}

/** Low-poly torus (major x minor segments). Its quads are planar, so every grid line is drawn. */
export function torus(major = 10, minor = 5, R = 0.62, r = 0.28): Mesh {
  const vertices: Vec3[] = [];
  for (let i = 0; i < major; i++) {
    const u = (2 * Math.PI * i) / major;
    for (let j = 0; j < minor; j++) {
      const v = (2 * Math.PI * j) / minor;
      const d = R + r * Math.cos(v);
      vertices.push([d * Math.cos(u), r * Math.sin(v), d * Math.sin(u)]);
    }
  }
  const at = (i: number, j: number) => ((i + major) % major) * minor + ((j + minor) % minor);
  const faces: Tri[] = [];
  for (let i = 0; i < major; i++) for (let j = 0; j < minor; j++) faces.push(...quad(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)));
  return { vertices, faces };
}

/** Five-point star, extruded. */
export function star(points = 5, outer = 0.95, inner = 0.4, depth = 0.25): Mesh {
  const n = points * 2;
  const outline: [number, number][] = Array.from({ length: n }, (_, i) => {
    const t = Math.PI / 2 + (Math.PI * i) / points;
    const rad = i % 2 === 0 ? outer : inner;
    return [rad * Math.cos(t), rad * Math.sin(t)];
  });
  const vertices: Vec3[] = [...outline.map(([x, y]) => [x, y, depth / 2] as Vec3), ...outline.map(([x, y]) => [x, y, -depth / 2] as Vec3), [0, 0, depth / 2], [0, 0, -depth / 2]];
  const cf = 2 * n;
  const cb = 2 * n + 1;
  const faces: Tri[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([cf, i, j], [cb, n + j, n + i], ...quad(i, n + i, n + j, j));
  }
  return { vertices, faces };
}

/**
 * Mushroom: domed cap, a shallow conical underside whose radial edges read as gills,
 * and a stem that flares slightly at the base.
 */
export function mushroom(segments = 10): Mesh {
  const n = segments;
  const capRings = [ring(0.95, 0.0, n), ring(0.84, 0.4, n), ring(0.52, 0.68, n)];
  const stemTop = ring(0.2, 0.1, n);
  const stemBottom = ring(0.27, -0.88, n);
  const vertices: Vec3[] = [...capRings.flat(), [0, 0.8, 0], ...stemTop, ...stemBottom, [0, -0.88, 0]];
  const cap = (k: number, i: number) => k * n + (i % n);
  const apex = 3 * n;
  const top = (i: number) => apex + 1 + (i % n);
  const bottom = (i: number) => apex + 1 + n + (i % n);
  const base = apex + 1 + 2 * n;
  const faces: Tri[] = [];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 2; k++) faces.push(...quad(cap(k, i), cap(k + 1, i), cap(k + 1, i + 1), cap(k, i + 1)));
    faces.push([cap(2, i), apex, cap(2, i + 1)]);
    faces.push(...quad(cap(0, i), cap(0, i + 1), top(i + 1), top(i))); // underside (gills)
    faces.push(...quad(top(i), top(i + 1), bottom(i + 1), bottom(i))); // stem
    faces.push([bottom(i), bottom(i + 1), base]);
  }
  return { vertices, faces };
}
