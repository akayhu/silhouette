/** 音訊片段的小工具：倒放範圍換算、配樂自動循環延長 */
import { uid } from './format.ts';
import type { AudioClip } from './types.ts';

/** 倒放後的檔案是原檔「前後顛倒」，所以原本用到的 [in, out] 會變成 [D-out, D-in]；再倒放一次就換回來 */
export const reverseWindow = (clip: { in: number; out: number }, duration: number) => ({
  in: Math.max(0, duration - clip.out),
  out: Math.min(duration, duration - clip.in),
});

export const MAX_COPIES = 60;
const len = (c: Pick<AudioClip, 'in' | 'out' | 'speed'>) => (c.out - c.in) / (c.speed ?? 1);

/**
 * 配樂比影片短時，接著自己重複到 total 秒為止。
 * 有速度（bpm）時，每一圈的長度對齊整數拍，接的地方就是拍點；每圈之間重疊一小段做交叉淡化，不會突然斷掉。
 * 已經夠長就回傳 null。回傳的第一個片段保留原本的 id。
 */
export function loopFill(clip: AudioClip, opts: { total: number; bpm?: number; crossfade?: number }): AudioClip[] | null {
  const L = len(clip);
  const speed = clip.speed ?? 1;
  if (L < 0.5 || clip.start + L >= opts.total - 0.05) return null;
  const beat = opts.bpm && opts.bpm > 30 && opts.bpm < 300 ? 60 / opts.bpm : 0;
  const lap = beat && L >= beat ? Math.floor(L / beat) * beat : L;
  const xf = Math.min(opts.crossfade ?? 1, lap / 3);
  const step = lap - xf;
  const out: AudioClip[] = [];
  for (let i = 0; i < MAX_COPIES; i++) {
    const start = clip.start + i * step;
    if (start >= opts.total - 0.05) break;
    const last = start + lap >= opts.total - 0.05;
    const length = last ? opts.total - start : lap;
    out.push({
      ...clip,
      id: i === 0 ? clip.id : uid(),
      start,
      in: clip.in,
      out: clip.in + length * speed,
      fadeIn: i === 0 ? clip.fadeIn : xf,
      fadeOut: last ? Math.min(length / 2, Math.max(clip.fadeOut ?? 0, 1.5)) : xf,
      role: i === 0 ? clip.role : clip.role,
    });
    if (last) break;
  }
  return out.length > 1 ? out : null;
}
