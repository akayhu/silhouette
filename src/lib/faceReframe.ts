import type { ClipTransform, MediaItem } from './types';

/**
 * 臉部取景：瀏覽器支援臉部偵測（Shape Detection API 的 FaceDetector）時，用臉的位置決定裁切偏移；
 * 不支援（多數瀏覽器預設關閉）就回傳 null，由呼叫端改用畫面動態估計。全部在這台電腦上算。
 */
interface FaceDetectorLike {
  detect(source: CanvasImageSource): Promise<{ boundingBox: { x: number; width: number } }[]>;
}

export const faceDetectionSupported = () => typeof window !== 'undefined' && 'FaceDetector' in window;

/** 臉的水平中心（0–1，畫面比例）轉成裁切位移，算法跟 reframe.ts 的 x 相同 */
export function faceToX(faceCenter: number, dw: number, W: number): number {
  const edge = Math.abs((1 - dw / W) / 2);
  return Math.max(-edge, Math.min(edge, (dw / W) * (0.5 - faceCenter)));
}

export function frameAt(media: MediaItem, at: number): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.playsInline = true;
    v.crossOrigin = 'anonymous';
    const timer = setTimeout(() => reject(new Error('timeout')), 10_000);
    v.onerror = () => reject(new Error('load'));
    v.onloadeddata = () => {
      v.currentTime = Math.max(0.001, Math.min(at, (v.duration || at) - 0.05));
    };
    v.onseeked = () => {
      clearTimeout(timer);
      resolve(v);
    };
    v.src = media.url;
  });
}

export async function suggestFaceX(media: MediaItem, from: number, to: number, opts: { fit: ClipTransform['fit']; scale: number; W: number; H: number }): Promise<{ x: number } | null> {
  if (!faceDetectionSupported() || opts.fit !== 'cover' || media.kind !== 'video' || !media.width || !media.height) return null;
  const { W, H, scale } = opts;
  const dw = media.width * Math.max(W / media.width, H / media.height) * scale;
  if (Math.abs((1 - dw / W) / 2) < 0.04) return null;
  try {
    const Detector = (window as unknown as { FaceDetector: new (o?: { fastMode?: boolean; maxDetectedFaces?: number }) => FaceDetectorLike }).FaceDetector;
    const det = new Detector({ fastMode: true, maxDetectedFaces: 3 });
    const centers: number[] = [];
    for (const f of [0.25, 0.5, 0.75]) {
      const v = await frameAt(media, from + (to - from) * f);
      const faces = await det.detect(v);
      v.removeAttribute('src');
      if (faces.length) {
        const biggest = faces.reduce((a, b) => (b.boundingBox.width > a.boundingBox.width ? b : a));
        centers.push((biggest.boundingBox.x + biggest.boundingBox.width / 2) / (v.videoWidth || media.width));
      }
    }
    if (!centers.length) return null;
    centers.sort((a, b) => a - b);
    const x = faceToX(centers[centers.length >> 1], dw, W);
    return Math.abs(x) < 0.01 ? null : { x };
  } catch {
    return null;
  }
}

/** 某個時間點畫面上的臉（0–1，相對整個畫面）；不支援臉部偵測或讀不到畫面就回傳 null */
export async function faceBoxesAt(media: MediaItem, at: number): Promise<{ x: number; y: number; w: number; h: number }[] | null> {
  if (!faceDetectionSupported() || media.kind !== 'video') return null;
  try {
    const Detector = (window as unknown as { FaceDetector: new (o?: { fastMode?: boolean; maxDetectedFaces?: number }) => { detect(s: CanvasImageSource): Promise<{ boundingBox: { x: number; y: number; width: number; height: number } }[]> } }).FaceDetector;
    const v = await frameAt(media, at);
    const faces = await new Detector({ fastMode: true, maxDetectedFaces: 5 }).detect(v);
    const W = v.videoWidth || media.width || 1;
    const H = v.videoHeight || media.height || 1;
    v.removeAttribute('src');
    return faces.map((f) => ({ x: f.boundingBox.x / W, y: f.boundingBox.y / H, w: f.boundingBox.width / W, h: f.boundingBox.height / H }));
  } catch {
    return null;
  }
}
