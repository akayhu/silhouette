/** 方向鍵微調：把選取的字幕、貼紙、疊加片段在畫面上移動一點點（比例是畫布寬高的倍數） */
import type { ProjectData } from './types.ts';

export interface NudgeItem {
  type: string;
  id: string;
}

export const NUDGE_STEP = 0.005;
export const NUDGE_BIG = 0.02;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 10000) / 10000;

/** 回傳新資料與實際移動了幾個項目；沒有可移動的項目就是 count 0 */
export function nudgeItems(data: ProjectData, items: NudgeItem[], dx: number, dy: number): { data: ProjectData; count: number } {
  const ids = (type: string) => new Set(items.filter((i) => i.type === type).map((i) => i.id));
  const caps = ids('caption');
  const stks = ids('sticker');
  const ovs = ids('overlay');
  const count = caps.size + stks.size + ovs.size;
  if (!count) return { data, count: 0 };
  return {
    count,
    data: {
      ...data,
      captions: data.captions.map((c) => (caps.has(c.id) ? { ...c, style: { ...c.style, x: round(clamp((c.style.x ?? 0.5) + dx, 0, 1)), y: round(clamp(c.style.y + dy, 0, 1)) } } : c)),
      stickers: data.stickers.map((s) => (stks.has(s.id) ? { ...s, x: round(clamp(s.x + dx, -0.5, 1.5)), y: round(clamp(s.y + dy, -0.5, 1.5)) } : s)),
      overlays: data.overlays.map((o) => {
        if (!ovs.has(o.id)) return o;
        const t = o.transform ?? { x: 0, y: 0, scale: 1, rotation: 0, fit: 'contain' as const };
        return { ...o, transform: { ...t, x: round(clamp(t.x + dx, -1.5, 1.5)), y: round(clamp(t.y + dy, -1.5, 1.5)) } };
      }),
    },
  };
}
