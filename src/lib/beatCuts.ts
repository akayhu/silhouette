/**
 * 依節拍分割：從拍點挑出要切的時間點（純計算）。
 * every 是每幾拍切一刀（1 = 每一拍，4 = 每小節）；從這段音樂的第一拍開始算。
 */

/** 兩刀之間至少隔這麼久，太密的切點會切出一堆碎片段 */
export const MIN_BEAT_GAP = 0.3;
/** 離片段頭尾太近的拍點不切 */
const EDGE = 0.1;

export function cutPoints(beats: number[], every: number, total: number, minGap = MIN_BEAT_GAP): number[] {
  const step = Math.max(1, Math.floor(every));
  const out: number[] = [];
  let last = -Infinity;
  beats
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b)
    .forEach((t, i) => {
      if (i % step !== 0) return;
      if (t <= EDGE || t >= total - EDGE || t - last < minGap) return;
      out.push(Math.round(t * 1000) / 1000);
      last = t;
    });
  return out;
}
