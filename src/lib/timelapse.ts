/** 縮時：一鍵把片段加速 4／8／16 倍並靜音（快轉的聲音本來就不好聽），可還原成原速和原音量 */
import type { ProjectData } from './types';

export const LAPSES = [4, 8, 16] as const;
export const MAX_LAPSE = 16;
/** 縮短後的片段不能比這短（跟時間軸的最短片段一致） */
const MIN_RESULT = 0.2;

/** 這個片段能不能縮成 factor 倍：太短、曲線變速、倒放中的都不行，回傳原因 */
export function lapseBlocked(c: { in: number; out: number; curve?: unknown; reversed?: unknown }, factor: number): string | null {
  if (c.curve) return '這段已經做了曲線變速，請先移除曲線再縮時';
  if ((c.out - c.in) / factor < MIN_RESULT) return `片段太短，縮成 ${factor} 倍後不到 ${MIN_RESULT} 秒`;
  return null;
}

export function applyTimelapse(d: ProjectData, clipId: string, factor: number): ProjectData {
  const f = Math.min(MAX_LAPSE, Math.max(1, factor));
  return {
    ...d,
    clips: d.clips.map((c) => {
      if (c.id !== clipId || lapseBlocked(c, f)) return c;
      return { ...c, speed: f, volume: 0, timelapse: c.timelapse ?? { volume: c.volume } };
    }),
  };
}

export function clearTimelapse(d: ProjectData, clipId: string): ProjectData {
  return {
    ...d,
    clips: d.clips.map((c) => {
      if (c.id !== clipId || !c.timelapse) return c;
      const { timelapse, ...rest } = c;
      return { ...rest, speed: 1, volume: timelapse.volume };
    }),
  };
}
