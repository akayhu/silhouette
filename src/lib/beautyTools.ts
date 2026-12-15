/** 美肌的資料處理：是否開啟、膚色取樣、痘痘位置、我的美肌。純資料運算 */
import type { BeautySpot, ClipBeauty } from './types';

export const MAX_SPOTS = 32;
/** 0～100 的強度欄位；warm、blush 是 -50～50 */
export const BEAUTY_AMOUNTS = ['smooth', 'whiten', 'rosy', 'texture', 'tan', 'fill', 'matte', 'even'] as const;
export const BEAUTY_SHIFTS = ['warm', 'blush'] as const;

/** 有任何會改變畫面的設定（只勾「只修人」或只取了膚色不算） */
export const isBeautyOn = (b?: ClipBeauty) => !!b && (['smooth', 'whiten', 'rosy', 'tan', 'fill', 'matte', 'warm', 'blush', 'even'] as const).some((k) => !!b[k]) || !!b?.spots?.length;

/** 點到的顏色的色度（0～1），給膚色判斷當中心。太暗、爆掉或不像皮膚（沒有偏紅）回傳 null */
export function skinChroma(rgb: [number, number, number]): [number, number] | null {
  const [r, g, b] = rgb.map((v) => v / 255);
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 0.564 * (b - y) + 0.5;
  const cr = 0.713 * (r - y) + 0.5;
  if (y < 0.12 || y > 0.97 || cr < 0.505) return null;
  return [Math.round(cb * 1000) / 1000, Math.round(cr * 1000) / 1000];
}

/** 痘痘在素材第 t 秒的位置（0～1）；沒追蹤就固定在點下去的地方 */
export function spotAt(spot: BeautySpot, t: number): { u: number; v: number } {
  const pts = spot.points;
  if (!pts?.length) return { u: spot.u, v: spot.v };
  if (t <= pts[0].t) return { u: pts[0].u, v: pts[0].v };
  const i = pts.findIndex((p) => p.t >= t);
  if (i < 0) return { u: pts[pts.length - 1].u, v: pts[pts.length - 1].v };
  const a = pts[i - 1];
  const b = pts[i];
  const k = (t - a.t) / (b.t - a.t || 1);
  return { u: a.u + (b.u - a.u) * k, v: a.v + (b.v - a.v) * k };
}

/** 套到別的片段時只帶數值：痘痘位置和取樣的膚色是這段素材專屬的，保留目標自己的 */
export function copyBeauty(from: ClipBeauty, to?: ClipBeauty): ClipBeauty {
  const { spots: _spots, skinAt: _skin, faces: _faces, ...values } = from;
  return { ...values, ...(to?.spots ? { spots: to.spots } : {}), ...(to?.skinAt ? { skinAt: to.skinAt } : {}) };
}

export interface BeautyLook {
  id: string;
  name: string;
  beauty: ClipBeauty;
}

export const makeBeautyLook = (id: string, name: string, beauty: ClipBeauty): BeautyLook => ({ id, name: name.trim().slice(0, 20) || '我的美肌', beauty: copyBeauty(beauty) });

export function parseBeautyLooks(raw: string | null): BeautyLook[] {
  try {
    const list = JSON.parse(raw ?? '[]') as BeautyLook[];
    if (!Array.isArray(list)) return [];
    return list.filter((l) => l && typeof l.id === 'string' && typeof l.name === 'string' && ['smooth', 'whiten', 'rosy'].every((k) => Number.isFinite(l.beauty?.[k as 'smooth']))).slice(0, 30);
  } catch {
    return [];
  }
}
