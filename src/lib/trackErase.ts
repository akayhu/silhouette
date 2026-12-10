import { regionAt, trackPoints } from './eraseTools';
import { grayFrames, TRACK_FPS, TRACK_MAX_SECONDS } from './trackObject';
import { matchTemplate } from './tracking';
import type { EraseRegion, MediaItem } from './types';

/**
 * 讓框跟著畫面裡的東西移動：以 at 這一刻框住的內容當樣板，往後、往前各追最多 15 秒。
 * lo、hi：這個片段用到的素材範圍。跟丟之後框停在最後找到的位置（繼續蓋著，不會露出來）。
 */
export async function trackRegion(media: MediaItem, region: EraseRegion, at: number, lo: number, hi: number, onProgress?: (p: number) => void, signal?: AbortSignal) {
  const shown = regionAt(region, at) ?? region;
  const from = Math.max(lo, region.from ?? lo, at - TRACK_MAX_SECONDS);
  const to = Math.min(hi, region.to ?? hi, at + TRACK_MAX_SECONDS);
  if (at < from - 0.05 || at > to + 0.05) throw new Error('播放頭要在這個框出現的時間裡');
  const before = Math.max(0, Math.floor((at - from) * TRACK_FPS));
  const after = Math.max(1, Math.floor((to - at) * TRACK_FPS));
  const times = Array.from({ length: before + after + 1 }, (_, i) => Math.max(0, at + (i - before) / TRACK_FPS));
  const { grays, fw, fh } = await grayFrames(media, times, onProgress, signal);

  const start = { x: (shown.x + shown.w / 2) * fw, y: (shown.y + shown.h / 2) * fh };
  // 樣板是正方形，取框的短邊
  const half = Math.round(Math.max(4, Math.min((shown.w * fw) / 2, (shown.h * fh) / 2, fw * 0.12)));
  const opt = { half, radius: Math.max(6, Math.round(fw * 0.1)) };
  onProgress?.(0.65);
  const forward = matchTemplate(grays.slice(before), fw, fh, start, opt);
  signal?.throwIfAborted();
  onProgress?.(0.85);
  const backward = before > 0 ? matchTemplate(grays.slice(0, before + 1).reverse(), fw, fh, start, opt) : null;
  onProgress?.(1);

  // 比對用的中心會被限制在離邊緣 half 的範圍，換回框的位置時補上起點的偏差
  const origin = forward.positions[0];
  const fix = (p: { x: number; y: number }) => ({ x: p.x + start.x - origin.x, y: p.y + start.y - origin.y });
  const positions = [...(backward ? backward.positions.slice(1).reverse() : []), ...forward.positions].map(fix);
  const lost: number[] = [];
  if (forward.lostAt !== null) lost.push(times[before + forward.lostAt]);
  if (backward && backward.lostAt !== null) lost.push(times[before - backward.lostAt]);
  return { track: trackPoints(positions, times, fw, fh, shown.w, shown.h), lost, from: times[0], to: times[times.length - 1] };
}
