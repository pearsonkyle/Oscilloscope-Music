declare module 'demucs-web' {
  export interface StereoTrack {
    left: Float32Array;
    right: Float32Array;
  }
  export class DemucsProcessor {
    constructor(options: {
      ort: unknown;
      sessionOptions?: Record<string, unknown>;
      onProgress?: (p: { progress: number; currentSegment: number; totalSegments: number }) => void;
      onLog?: (phase: string, msg: string) => void;
    });
    onProgress: (p: { progress: number; currentSegment: number; totalSegments: number }) => void;
    loadModel(pathOrBuffer: string | ArrayBuffer): Promise<unknown>;
    separate(left: Float32Array, right: Float32Array): Promise<Record<'drums' | 'bass' | 'other' | 'vocals', StereoTrack>>;
  }
}
