import type { EdgeSet, Mesh, Vec3 } from './types.js';
import { cross3, dot3, norm3, sub3 } from './vec.js';

/** Unit normal of a triangle face. */
export function faceNormal(mesh: Mesh, face: number): Vec3 {
  const [a, b, c] = mesh.faces[face]!;
  const va = mesh.vertices[a]!;
  return norm3(cross3(sub3(mesh.vertices[b]!, va), sub3(mesh.vertices[c]!, va)));
}

/**
 * Crease + boundary edges, like three.js EdgesGeometry: an edge is kept when the angle
 * between its adjacent face normals exceeds `thresholdDeg`, or when it borders one face.
 */
export function extractEdges(mesh: Mesh, thresholdDeg = 1): EdgeSet {
  if (!Number.isFinite(thresholdDeg) || thresholdDeg < 0 || thresholdDeg > 180) {
    throw new RangeError(`thresholdDeg must be within 0..180, received ${thresholdDeg}`);
  }
  const cosLimit = Math.cos((thresholdDeg * Math.PI) / 180);
  const adjacency = new Map<number, { a: number; b: number; faces: number[] }>();
  const nv = mesh.vertices.length;
  mesh.faces.forEach((f, fi) => {
    for (let k = 0; k < 3; k++) {
      const a = f[k]!;
      const b = f[(k + 1) % 3]!;
      const key = a < b ? a * nv + b : b * nv + a;
      const entry = adjacency.get(key) ?? { a: Math.min(a, b), b: Math.max(a, b), faces: [] };
      entry.faces.push(fi);
      adjacency.set(key, entry);
    }
  });
  const normals = mesh.faces.map((_, i) => faceNormal(mesh, i));
  const edges: [number, number][] = [];
  const edgeFaces: number[][] = [];
  for (const { a, b, faces } of adjacency.values()) {
    const keep = faces.length !== 2 || dot3(normals[faces[0]!]!, normals[faces[1]!]!) <= cosLimit;
    if (keep) {
      edges.push([a, b]);
      edgeFaces.push(faces);
    }
  }
  return { vertices: mesh.vertices, edges, edgeFaces };
}
