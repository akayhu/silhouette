/** 換畫面比例：主軌影片依畫面重點重新構圖（換比例按鈕和精彩片段匯出共用） */
import { ASPECT_RATIO, convertAspect } from './aspectConvert';
import { suggestFaceX } from './faceReframe';
import { suggestReframeX } from './reframe';
import { aspectSize } from './timeline';
import type { Aspect, ProjectData } from './types';

export async function reframeTo(d: ProjectData, target: Aspect) {
  const { width: W, height: H } = aspectSize(target, 1080);
  const sizes: Record<string, { w: number; h: number }> = {};
  const xs: Record<string, number> = {};
  for (const m of d.media) if (m.width && m.height) sizes[m.id] = { w: m.width, h: m.height };
  for (const c of d.clips) {
    const m = d.media.find((x) => x.id === c.mediaId);
    const s = sizes[c.mediaId];
    if (!m || !s || s.w / s.h <= ASPECT_RATIO[target] * 1.04) continue;
    const o = { fit: 'cover' as const, scale: 1, W, H };
    const r = (await suggestFaceX(m, c.in, c.out, o).catch(() => null)) ?? (await suggestReframeX(m, c.in, c.out, o).catch(() => null));
    if (r) xs[c.id] = r.x;
  }
  /** 套到任何一份相同片段的資料上（分析期間專案可能又變了） */
  return (now: ProjectData) => convertAspect(now, target, xs, sizes);
}
