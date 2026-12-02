/**
 * 去背邊緣修飾：用畫筆在畫面上塗「一定要留下」或「一定要去掉」的區域，疊在 AI 去背的結果上。
 * 筆劃記在原始畫面的位置（0～1 的比例），整段片段都套用，所以適合固定機位；人一直在動的影片只能修固定不動的地方。
 */

export interface Stroke {
  /** 筆刷粗細，占原始畫面寬度的比例 */
  size: number;
  pts: [number, number][];
  /** 畫下這一筆的時間，「收掉一筆」要找最後畫的那筆 */
  at?: number;
}
export interface CutoutFix {
  keep: Stroke[];
  erase: Stroke[];
}

export const MAX_STROKES = 80;
export const MAX_POINTS = 600;
export const BRUSH_MIN = 0.01;
export const BRUSH_MAX = 0.25;
export const BRUSH_DEFAULT = 0.06;

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

const cleanStrokes = (list: unknown): Stroke[] =>
  (Array.isArray(list) ? list : [])
    .slice(0, MAX_STROKES)
    .flatMap((s): Stroke[] => {
      if (!s || typeof s !== 'object' || !Array.isArray((s as Stroke).pts)) return [];
      const pts = (s as Stroke).pts
        .slice(0, MAX_POINTS)
        .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map((p) => [clamp(p[0], 0, 1, 0), clamp(p[1], 0, 1, 0)] as [number, number]);
      const at = (s as Stroke).at;
      return pts.length ? [{ size: clamp((s as Stroke).size, BRUSH_MIN, BRUSH_MAX, BRUSH_DEFAULT), pts, ...(typeof at === 'number' && Number.isFinite(at) ? { at } : {}) }] : [];
    });

/** 專案檔、舊資料裡亂填的筆劃收斂到合理範圍；都沒有筆劃就回傳 undefined */
export function normalizeFix(f: Partial<CutoutFix> | undefined | null): CutoutFix | undefined {
  if (!f) return undefined;
  const keep = cleanStrokes(f.keep);
  const erase = cleanStrokes(f.erase);
  return keep.length || erase.length ? { keep, erase } : undefined;
}

/** 收掉最後畫的一筆（兩種筆劃一起比時間） */
export function dropLastStroke(f: CutoutFix): CutoutFix {
  const latest = (list: Stroke[]) => list.reduce((best, s, i) => ((s.at ?? i) >= (list[best]?.at ?? -1) ? i : best), -1);
  const k = latest(f.keep);
  const e = latest(f.erase);
  if (k < 0 && e < 0) return f;
  const keepAt = k >= 0 ? f.keep[k].at ?? 0 : -1;
  const eraseAt = e >= 0 ? f.erase[e].at ?? 0 : -1;
  return keepAt > eraseAt ? { ...f, keep: f.keep.filter((_, i) => i !== k) } : { ...f, erase: f.erase.filter((_, i) => i !== e) };
}

/** 新的一點離上一點太近就不記，筆劃才不會有幾千個點 */
export function addPoint(pts: [number, number][], p: [number, number], minDist = 0.004): boolean {
  const last = pts[pts.length - 1];
  if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < minDist) return false;
  if (pts.length >= MAX_POINTS) return false;
  pts.push([clamp(p[0], 0, 1, 0), clamp(p[1], 0, 1, 0)]);
  return true;
}

/** 把筆劃畫到 w×h 的畫布上（顏色由呼叫端先設好） */
export function drawStrokes(g: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of strokes) {
    g.lineWidth = Math.max(1, s.size * w);
    g.beginPath();
    s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h)));
    // 只有一個點也要畫得出圓點
    if (s.pts.length === 1) g.lineTo(s.pts[0][0] * w + 0.01, s.pts[0][1] * h);
    g.stroke();
  }
}
