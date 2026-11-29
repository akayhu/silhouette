import type { AudioClip } from './types';

/** 淡入／淡出最長 5 秒，而且不超過片段一半（和右側屬性面板的滑桿一致） */
export const maxFade = (a: Pick<AudioClip, 'in' | 'out' | 'speed'>) => Math.min(5, (a.out - a.in) / (a.speed ?? 1) / 2);

/** 拖曳圓點後的淡入／淡出秒數：淡入往右拖變長，淡出往左拖變長 */
export function fadeFromDrag(a: Pick<AudioClip, 'in' | 'out' | 'speed' | 'fadeIn' | 'fadeOut'>, side: 'fadeIn' | 'fadeOut', dt: number): number {
  const value = (a[side] ?? 0) + (side === 'fadeIn' ? dt : -dt);
  return Math.round(Math.min(maxFade(a), Math.max(0, value)) * 10) / 10;
}
