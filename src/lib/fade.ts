import type { AudioClip } from './types';

/** 淡入／淡出最長 5 秒，而且不超過片段一半（和右側屬性面板的滑桿一致） */
export const maxFade = (a: Pick<AudioClip, 'in' | 'out' | 'speed'>) => Math.min(5, (a.out - a.in) / (a.speed ?? 1) / 2);

/** 拖曳圓點後的淡入／淡出秒數：淡入往右拖變長，淡出往左拖變長 */
export function fadeFromDrag(a: Pick<AudioClip, 'in' | 'out' | 'speed' | 'fadeIn' | 'fadeOut'>, side: 'fadeIn' | 'fadeOut', dt: number): number {
  const value = (a[side] ?? 0) + (side === 'fadeIn' ? dt : -dt);
  return Math.round(Math.min(maxFade(a), Math.max(0, value)) * 10) / 10;
}

/** 淡入淡出的曲線：直線、平滑（S 形）、緩入（一開始慢、後面快）、緩出（一開始快、後面慢） */
export type FadeShape = 'linear' | 'smooth' | 'slow' | 'fast';

export const FADE_SHAPES: { id: FadeShape; label: string; hint: string }[] = [
  { id: 'linear', label: '直線', hint: '音量均勻地變化' },
  { id: 'smooth', label: '平滑', hint: '頭尾都變化得比較慢，聽起來最自然' },
  { id: 'slow', label: '緩入', hint: '一開始變化很慢，快結束才明顯' },
  { id: 'fast', label: '緩出', hint: '一開始就明顯變化，快結束時趨緩' },
];

/** 淡變進度 p（0 = 靜音、1 = 全音量）換成音量比例 */
export function shapeGain(shape: FadeShape | undefined, p: number): number {
  const x = Math.min(1, Math.max(0, p));
  if (shape === 'smooth') return x * x * (3 - 2 * x);
  if (shape === 'slow') return x * x;
  if (shape === 'fast') return 1 - (1 - x) * (1 - x);
  return x;
}

/** 片段內 local 秒（總長 len 秒）處的淡入淡出音量比例；預覽和匯出共用，所以兩邊聽起來一樣 */
export function fadeGain(a: Pick<AudioClip, 'fadeIn' | 'fadeOut' | 'fadeShape'>, local: number, len: number): number {
  const fi = a.fadeIn ? shapeGain(a.fadeShape, local / Math.min(a.fadeIn, len)) : 1;
  const fo = a.fadeOut ? shapeGain(a.fadeShape, (len - local) / a.fadeOut) : 1;
  return Math.max(0, Math.min(fi, fo));
}
