import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { blobForUrl } from './localMedia';
import { buildStab, estimateShift, type ClipStab, type Shift, type StabLevel } from './stabilizeCore';
import type { MediaItem } from './types';

/** 分析用的取樣格數與畫面寬度：夠抓出手震，又不會拖很久 */
export const STAB_FPS = 15;
const ANALYSIS_WIDTH = 128;
/** 單段最長分析秒數（結果存在專案裡，太長會讓專案檔變很大） */
export const STAB_MAX_SECONDS = 300;

interface Analysis {
  motions: Shift[];
  width: number;
  height: number;
}
/** 同一段分析過就留著，換強度時不用重新解碼影片（這次開啟網頁期間有效） */
const analyses = new Map<string, Analysis>();

export const canStabilize = (media: Pick<MediaItem, 'kind' | 'url' | 'local'> | undefined, seconds: number) =>
  !!media && media.kind === 'video' && !!media.url && seconds > 0.5 && seconds <= STAB_MAX_SECONDS && typeof VideoDecoder !== 'undefined';

/**
 * 分析素材 [from, to] 秒的畫面抖動，回傳補償結果。
 * 有預覽代理檔就用代理檔解碼（4K 原檔解碼慢很多，位移分析不需要那麼高的解析度）。
 */
export async function stabilizeRange(media: MediaItem, from: number, to: number, level: StabLevel, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<ClipStab> {
  const key = `${media.id}:${from.toFixed(3)}:${to.toFixed(3)}`;
  let analysis = analyses.get(key);
  if (!analysis) {
    const blob = blobForUrl(media.proxy ?? media.url) ?? blobForUrl(media.url);
    if (!blob) throw new Error('找不到素材檔案，請先重新提供素材');
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error('這個瀏覽器無法解碼這支影片');
      const sink = new CanvasSink(track, { width: ANALYSIS_WIDTH, fit: 'fill', poolSize: 2 });
      const steps = Math.max(2, Math.floor((to - from) * STAB_FPS) + 1);
      const times = Array.from({ length: steps }, (_, i) => Math.min(to - 0.001, from + i / STAB_FPS));
      const scratch = document.createElement('canvas');
      const gray = (source: CanvasImageSource, w: number, h: number) => {
        scratch.width = w;
        scratch.height = h;
        const g = scratch.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(source, 0, 0, w, h);
        const px = g.getImageData(0, 0, w, h).data;
        const out = new Uint8Array(w * h);
        for (let i = 0; i < out.length; i++) out[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
        return out;
      };
      const motions: Shift[] = [];
      let prev: Uint8Array | null = null;
      let width = 0;
      let height = 0;
      let i = 0;
      for await (const frame of sink.canvasesAtTimestamps(times)) {
        signal?.throwIfAborted();
        if (!frame) {
          motions.push({ dx: 0, dy: 0 });
        } else {
          width = frame.canvas.width;
          height = frame.canvas.height;
          const cur = gray(frame.canvas as CanvasImageSource, width, height);
          motions.push(prev ? estimateShift(prev, cur, width, height) : { dx: 0, dy: 0 });
          prev = cur;
        }
        i++;
        if (i % 8 === 0) {
          onProgress?.(i / steps);
          // 讓出時間給畫面，分析時介面不會卡住
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      if (!width || !height) throw new Error('讀不到影片畫面');
      analysis = { motions, width, height };
      analyses.set(key, analysis);
    } finally {
      input.dispose();
    }
  }
  onProgress?.(1);
  return buildStab(analysis.motions, analysis.width, analysis.height, STAB_FPS, level, media.id, from);
}
