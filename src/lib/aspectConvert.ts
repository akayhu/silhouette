/** 一鍵換畫面比例：橫轉直、直轉橫。主軌影片重新構圖，沒辦法填滿的用背景補 */
import type { Aspect, ProjectData, VideoClip } from './types';

export const ASPECT_RATIO: Record<Aspect, number> = { '9:16': 9 / 16, '16:9': 16 / 9, '1:1': 1 };

export interface ConvertInfo {
  /** 要重新構圖（填滿畫面、依重點位移）的片段數 */
  cropped: number;
  /** 保留完整畫面、旁邊補背景的片段數 */
  letterboxed: number;
}

/**
 * 轉成目標比例。來源比目標「更寬」就填滿畫面並依重點左右位移（xs：片段 id → 位移）；
 * 來源比目標「更窄」填滿會切掉大半，改成完整放進去、其餘用背景補。
 * mediaSize：素材 id → 尺寸；不知道尺寸的當作剛好符合，不動。
 */
export function convertAspect(d: ProjectData, target: Aspect, xs: Record<string, number>, mediaSize: Record<string, { w: number; h: number }>): { data: ProjectData; info: ConvertInfo } {
  const t = ASPECT_RATIO[target];
  const info: ConvertInfo = { cropped: 0, letterboxed: 0 };
  const clips = d.clips.map((c): VideoClip => {
    const s = mediaSize[c.mediaId];
    if (!s || !s.w || !s.h) return c;
    const r = s.w / s.h;
    if (Math.abs(r - t) / t < 0.04) return { ...c, transform: c.transform ? { ...c.transform, fit: 'cover', x: 0, y: 0, scale: 1 } : c.transform };
    const tr = { x: 0, y: 0, scale: 1, rotation: 0, ...c.transform };
    if (r > t) {
      info.cropped++;
      return { ...c, transform: { ...tr, fit: 'cover', x: xs[c.id] ?? 0, y: 0, scale: 1 } };
    }
    info.letterboxed++;
    return { ...c, transform: { ...tr, fit: 'contain', x: 0, y: 0, scale: 1 } };
  });
  const needBackdrop = info.letterboxed > 0 && !d.backdrop;
  return {
    data: { ...d, aspect: target, clips, ...(needBackdrop ? { backdrop: { style: 'gradient' as const, color: '#16171b', color2: '#2b2d36' } } : {}) },
    info,
  };
}
