/** 讓點掉痘痘的位置跟著臉移動：以痘痘周圍的五官當樣板，往前往後逐格比對。全部在瀏覽器裡算 */
import { grayFrames, TRACK_FPS, TRACK_MAX_SECONDS } from './trackObject';
import { matchTemplate } from './tracking';
import type { BeautySpot, MediaItem } from './types';

/** at 是使用者看到痘痘的素材秒數（點的位置對應這一刻）；from、to 是片段用到的素材範圍 */
export async function trackSpot(media: MediaItem, spot: BeautySpot, at: number, from: number, to: number, onProgress?: (p: number) => void) {
  const lo = Math.max(from, at - TRACK_MAX_SECONDS);
  const hi = Math.min(to, at + TRACK_MAX_SECONDS);
  const before = Math.max(0, Math.floor((at - lo) * TRACK_FPS));
  const after = Math.max(1, Math.floor((hi - at) * TRACK_FPS));
  const times = Array.from({ length: before + after + 1 }, (_, i) => Math.max(0, at + (i - before) / TRACK_FPS));
  const { grays, fw, fh } = await grayFrames(media, times, onProgress);
  const start = { x: spot.u * fw, y: spot.v * fh };
  // 樣板要比痘痘大很多，才抓得到周圍的五官和輪廓
  const opt = { half: Math.max(8, Math.round(fw * 0.07)), radius: Math.max(6, Math.round(fw * 0.1)) };
  const forward = matchTemplate(grays.slice(before), fw, fh, start, opt);
  const backward = before > 0 ? matchTemplate(grays.slice(0, before + 1).reverse(), fw, fh, start, opt) : null;
  onProgress?.(1);
  const point = (index: number, p: { x: number; y: number }) => ({ t: Math.round(times[index] * 1000) / 1000, u: p.x / fw, v: p.y / fh });
  const points = [
    ...(backward ? backward.positions.slice(1).map((p, k) => point(before - 1 - k, p)).reverse() : []),
    ...forward.positions.map((p, k) => point(before + k, p)),
  ];
  return { points, lost: forward.lostAt !== null || (backward?.lostAt ?? null) !== null };
}
