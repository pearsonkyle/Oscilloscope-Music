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
