import type { VideoClip } from './types';

/** 自訂曲線每一小段的倍速範圍 */
export const MIN_FACTOR = 0.25;
export const MAX_FACTOR = 4;
export const clampFactor = (v: number) => Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, Number.isFinite(v) ? v : 1));
/** 倍速在畫面上的位置（0～1，對數刻度，1 倍在中間偏上）和反過來 */
export const factorToUnit = (f: number) => (Math.log(clampFactor(f)) - Math.log(MIN_FACTOR)) / (Math.log(MAX_FACTOR) - Math.log(MIN_FACTOR));
export const unitToFactor = (u: number) => clampFactor(Math.exp(Math.log(MIN_FACTOR) + Math.min(1, Math.max(0, u)) * (Math.log(MAX_FACTOR) - Math.log(MIN_FACTOR))));

/** 這個片段所在的曲線變速那一組，各小段相對原速的倍數（沒有曲線回傳 null） */
export function curveFactors(clips: Pick<VideoClip, 'id' | 'speed' | 'curve'>[], clipId: string): number[] | null {
  const index = clips.findIndex((c) => c.id === clipId);
  const curve = clips[index]?.curve;
  if (!curve) return null;
  let from = index;
  while (from > 0 && clips[from - 1].curve?.id === curve.id) from--;
  let to = index;
  while (to + 1 < clips.length && clips[to + 1].curve?.id === curve.id) to++;
  return clips.slice(from, to + 1).map((c) => Math.round((c.speed / curve.speed) * 1000) / 1000);
}

