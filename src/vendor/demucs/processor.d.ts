export interface StereoTrack {
  left: Float32Array;
  right: Float32Array;
}
export class DemucsProcessor {
  constructor(options: {
    ort: unknown;
    sessionOptions?: Record<string, unknown>;
    onProgress?: (info: { progress: number; currentSegment: number; totalSegments: number }) => void;
  });
  loadModel(buffer: ArrayBuffer): Promise<unknown>;
  separate(left: Float32Array, right: Float32Array): Promise<Record<'drums' | 'bass' | 'other' | 'vocals', StereoTrack>>;
}
