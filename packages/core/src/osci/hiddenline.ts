import type { EdgeSet, Mesh } from './types.js';
import type { Camera } from './project.js';
import { faceNormal } from './edges.js';
import { dot3, sub3 } from './vec.js';

/**
 * Back-face hidden-line removal: drop an edge when every adjacent face faces away from the
 * camera. Exact for convex meshes; a depth-buffer pass handles concave ones later.
 */
export function removeHiddenEdges(mesh: Mesh, set: EdgeSet, cam: Camera): EdgeSet {
  const facing = mesh.faces.map((f, i) => {
    const toCam = sub3(cam.position, mesh.vertices[f[0]]!);
    return dot3(faceNormal(mesh, i), toCam) > 0;
  });
  const edges: (readonly [number, number])[] = [];
  const edgeFaces: (readonly number[])[] = [];
  set.edges.forEach((e, i) => {
    const faces = set.edgeFaces[i] ?? [];
    if (faces.length === 0 || faces.some((f) => facing[f])) {
      edges.push(e);
      edgeFaces.push(faces);
    }
  });
  return { vertices: set.vertices, edges, edgeFaces };
}
