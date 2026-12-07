import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { drawnRect, stickerPose } from './engine';
import { blobForUrl } from './localMedia';
import { cropRect, poseAt } from './pose';
import { aspectSize, transformOf, type PlacedClip } from './timeline';
import { canvasToSource, matchTemplate, sourceToCanvas, type Placement, type Track } from './tracking';
import type { MediaItem, StickerItem } from './types';

/** 追蹤時每秒取幾格、畫面縮到多寬（夠找到物體又不會拖很久） */
export const TRACK_FPS = 15;
const FRAME_WIDTH = 192;
/** 一次最多追蹤前後各幾秒 */
export const TRACK_MAX_SECONDS = 15;

/** 追蹤框的大小（畫面寬度的比例）：物體小就選小，大就選大 */
export const TRACK_SIZES = [
  { id: 'small', label: '小', half: 0.04 },
  { id: 'medium', label: '中', half: 0.06 },
  { id: 'large', label: '大', half: 0.09 },
] as const;
export type TrackSize = (typeof TRACK_SIZES)[number]['id'];

export const canTrack = (media: Pick<MediaItem, 'kind' | 'url'> | undefined) => !!media && media.kind === 'video' && !!media.url && typeof VideoDecoder !== 'undefined';

/** 這一刻原始畫面在畫布上的擺法（含運鏡、關鍵影格） */
function placementAt(clip: PlacedClip, mediaW: number, mediaH: number, sourceTime: number, W: number, H: number): Placement {
  const tf = { ...transformOf(clip), ...poseAt(clip.keyframes, sourceTime) };
  const r = drawnRect(tf, mediaW, mediaH, W, H);
  const c = tf.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  return { cx: r.cx, cy: r.cy, dw: r.dw, dh: r.dh, rotation: tf.rotation, flipX: tf.flipX, flipY: tf.flipY, crop: { l: c.l, t: c.t, r: c.r, b: c.b } };
}

/** 解出素材在這些秒數的灰階小畫格，給樣板比對用 */
export async function grayFrames(media: MediaItem, stamps: number[], onProgress?: (p: number) => void, signal?: AbortSignal) {
  const blob = blobForUrl(media.proxy ?? media.url) ?? blobForUrl(media.url);
  if (!blob) throw new Error('找不到素材檔案，請先重新提供素材');

  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const grays: Uint8Array[] = [];
  let fw = 0;
  let fh = 0;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('這個瀏覽器無法解碼這支影片');
    const sink = new CanvasSink(track, { width: FRAME_WIDTH, fit: 'fill', poolSize: 2 });
    const scratch = document.createElement('canvas');
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(stamps)) {
      signal?.throwIfAborted();
      if (!frame) {
        // 取不到這一格就沿用上一格（不要讓整次追蹤失敗）
        grays.push(grays[grays.length - 1] ?? new Uint8Array(Math.max(1, fw * fh)));
      } else {
        fw = frame.canvas.width;
        fh = frame.canvas.height;
        scratch.width = fw;
        scratch.height = fh;
        const g = scratch.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(frame.canvas as CanvasImageSource, 0, 0, fw, fh);
        const px = g.getImageData(0, 0, fw, fh).data;
        const out = new Uint8Array(fw * fh);
        for (let k = 0; k < out.length; k++) out[k] = (px[k * 4] * 77 + px[k * 4 + 1] * 150 + px[k * 4 + 2] * 29) >> 8;
        grays.push(out);
      }
      i++;
      if (i % 6 === 0) {
        onProgress?.((i / stamps.length) * 0.6);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } finally {
    input.dispose();
  }
  if (!fw || !fh || grays.length !== stamps.length) throw new Error('讀不到影片畫面');
  return { grays, fw, fh };
}

export interface TrackRequest {
  media: MediaItem;
  /** 播放頭所在的主軌片段 */
  clip: PlacedClip;
  sticker: StickerItem;
  /** 播放頭時間（時間軸秒數）：貼紙這一刻蓋住的地方就是要追蹤的物體 */
  time: number;
  aspect: Parameters<typeof aspectSize>[0];
  size: TrackSize;
}

/**
 * 從播放頭那一刻往後和往前追蹤，只追蹤這一個主軌片段和貼紙重疊的時間。
 * 回傳的位置已經換算成畫布位置（考慮片段縮放、位置、旋轉、翻轉、裁切和關鍵影格）。
 */
export async function trackSticker(req: TrackRequest, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<Track> {
  const { media, clip, sticker, time } = req;
  const { width: W, height: H } = aspectSize(req.aspect, 540);
  const lo = Math.max(sticker.start, clip.start, time - TRACK_MAX_SECONDS);
  const hi = Math.min(sticker.end, clip.end, time + TRACK_MAX_SECONDS);
  if (time < lo || time >= hi) throw new Error('播放頭要在貼紙的時間範圍內，而且下面要有主軌影片');
  const before = Math.floor((time - lo) * TRACK_FPS);
  const after = Math.max(1, Math.floor((hi - time) * TRACK_FPS));
  const times = Array.from({ length: before + after + 1 }, (_, i) => time + (i - before) / TRACK_FPS);
  const sourceTime = (t: number) => clip.in + (t - clip.start) * clip.speed;
  const { grays, fw, fh } = await grayFrames(media, times.map((t) => Math.max(0, sourceTime(t))), onProgress, signal);

  // 起點：貼紙這一刻的中心，換算成原始畫面上的位置
  const mw = media.width ?? fw;
  const mh = media.height ?? fh;
  const pose = stickerPose(sticker, time, W, H, false);
  const startSrc = canvasToSource(placementAt(clip, mw, mh, sourceTime(time), W, H), pose.cx, pose.cy);
  if (startSrc.u < 0 || startSrc.u > 1 || startSrc.v < 0 || startSrc.v > 1) throw new Error('貼紙不在影片畫面上，請先把貼紙放到要追蹤的物體上');
  const start = { x: startSrc.u * fw, y: startSrc.v * fh };
  const half = Math.max(4, Math.round(TRACK_SIZES.find((s) => s.id === req.size)!.half * fw));
  const opt = { half, radius: Math.max(6, Math.round(fw * 0.1)) };

  onProgress?.(0.65);
  const forward = matchTemplate(grays.slice(before), fw, fh, start, opt);
  onProgress?.(0.85);
  const backward = before > 0 ? matchTemplate(grays.slice(0, before + 1).reverse(), fw, fh, start, opt) : null;
  onProgress?.(1);

  const frameToCanvas = (index: number, x: number, y: number) => {
    const t = times[index];
    const p = sourceToCanvas(placementAt(clip, mw, mh, sourceTime(t), W, H), x / fw, y / fh);
    return { t: t - sticker.start, x: p.x / W, y: p.y / H };
  };
  const points = [
    ...(backward ? backward.positions.slice(1).map((p, k) => frameToCanvas(before - 1 - k, p.x, p.y)).reverse() : []),
    ...forward.positions.map((p, k) => frameToCanvas(before + k, p.x, p.y)),
  ];
  const anchor = points[before] ?? points[0];
  const lostAt = forward.lostAt !== null ? times[before + forward.lostAt] - sticker.start : undefined;
  return { origin: { x: anchor.x, y: anchor.y }, points, ...(lostAt !== undefined ? { lostAt } : {}) };
}
