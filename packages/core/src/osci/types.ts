/** Shared geometric types for the oscilloscope path engine. Pure data, no DOM. */
export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

/** Indexed triangle mesh. */
export interface Mesh {
  readonly vertices: readonly Vec3[];
  readonly faces: readonly (readonly [number, number, number])[];
}

/** Edges extracted from a mesh; `edgeFaces[i]` lists face indices adjacent to edge i. */
export interface EdgeSet {
  readonly vertices: readonly Vec3[];
  readonly edges: readonly (readonly [number, number])[];
  readonly edgeFaces: readonly (readonly number[])[];
}

/** 2D projected edge graph in scope space (-1..1). */
export interface Edges2D {
  readonly points: readonly Vec2[];
  readonly edges: readonly (readonly [number, number])[];
}

/** An ordered drawing path. `blank[i]` is true when segment i -> i+1 is a beam jump. */
export interface OsciPath {
  readonly points: readonly Vec2[];
  readonly blank: readonly boolean[];
  readonly jumps: number;
}

/** One retrace of the beam: N samples of X, Y and Z (brightness, 0 = blanked). */
export interface Wavetable {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
}
