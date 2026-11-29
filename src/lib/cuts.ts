/** 剪接點跳轉：主軌每一段的開頭和結尾 */
import { layoutMain } from './timeline';
import type { VideoClip } from './types';

export function nextCut(clips: VideoClip[], time: number, direction: 1 | -1): number {
  const points = [...new Set(layoutMain(clips).flatMap((c) => [c.start, c.end]))].sort((a, b) => a - b);
  const found = direction === 1 ? points.find((p) => p > time + 0.02) : [...points].reverse().find((p) => p < time - 0.02);
  return found ?? time;
}
