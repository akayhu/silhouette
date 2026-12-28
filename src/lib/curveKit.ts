/**
 * 曲線工具（純函式）：預設、編輯、複製翻轉、我的曲線、吸色與強度。
 * 曲線的內插與烘進調色表在 colorCurves.ts。
 */
import { identityCurve, MAX_CURVE_POINTS, moveCurvePoint, normalizeCurves, type ColorCurves, type CurveChannel, type CurvePt } from './colorCurves.ts';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const GAP = 0.03;

/* ---------- 預設 ---------- */
export interface CurvePreset { id: string; label: string; hint: string; curves: ColorCurves }
const P = (...xy: number[]): CurvePt[] => xy.reduce<CurvePt[]>((a, v, i) => (i % 2 ? a : [...a, { x: v, y: xy[i + 1] }]), []);
export const CURVE_PRESETS: CurvePreset[] = [
  { id: 'contrast', label: '增加對比', hint: '輕微 S 形', curves: { master: P(0, 0, 0.25, 0.18, 0.75, 0.83, 1, 1) } },
  { id: 's-soft', label: 'S 曲線（弱）', hint: '柔和的對比', curves: { master: P(0, 0, 0.25, 0.21, 0.75, 0.79, 1, 1) } },
  { id: 's-strong', label: 'S 曲線（強）', hint: '明顯的對比', curves: { master: P(0, 0, 0.25, 0.13, 0.75, 0.88, 1, 1) } },
  { id: 'flat', label: '降低對比', hint: '反 S 形，畫面變平', curves: { master: P(0, 0.06, 0.25, 0.3, 0.75, 0.72, 1, 0.94) } },
  { id: 'lift', label: '提亮暗部', hint: '暗部拉起來', curves: { master: P(0, 0, 0.25, 0.36, 1, 1) } },
  { id: 'dim', label: '壓暗亮部', hint: '亮部收回來', curves: { master: P(0, 0, 0.75, 0.64, 1, 1) } },
  { id: 'fade', label: '褪色底片', hint: '黑不死、白不滿', curves: { master: P(0, 0.1, 0.5, 0.5, 1, 0.92) } },
  { id: 'crush', label: '壓黑', hint: '暗部直接變黑，畫面更厚', curves: { master: P(0, 0, 0.18, 0, 1, 1) } },
  { id: 'cross', label: '交叉處理', hint: '紅綠藍各走各的，復古偏色', curves: { r: P(0, 0, 0.5, 0.58, 1, 1), g: P(0, 0, 0.5, 0.5, 1, 0.95), b: P(0, 0.08, 0.5, 0.45, 1, 0.9) } },
  { id: 'teal', label: '暗冷亮暖', hint: '暗部偏藍、亮部偏橘', curves: { r: P(0, 0, 0.3, 0.26, 1, 1.0 - 0.0), b: P(0, 0.06, 0.7, 0.66, 1, 0.92) } },
  { id: 'invert', label: '反相（負片）', hint: '亮暗顛倒', curves: { master: P(0, 1, 1, 0) } },
];

/** 套預設：預設裡有的通道取代，沒有的通道保留 */
export function applyCurvePreset(current: ColorCurves | undefined, preset: ColorCurves): ColorCurves | undefined {
  return normalizeCurves({ ...current, ...structuredClone(preset) }) ?? undefined;
}

/* ---------- 編輯 ---------- */
/** 把某個點設成指定的輸入與輸出（0～255，像滑桿上的數字）；頭尾的輸入固定 */
export function setPointValues(pts: CurvePt[], i: number, input: number, output: number): CurvePt[] {
  return moveCurvePoint(pts, i, clamp01(input / 255), clamp01(output / 255));
}
/** 用方向鍵微調：dx、dy 是 0～1 的位移 */
export function nudgePoint(pts: CurvePt[], i: number, dx: number, dy: number): CurvePt[] {
  return moveCurvePoint(pts, i, pts[i].x + dx, pts[i].y + dy);
}
export const to255 = (v: number) => Math.round(clamp01(v) * 255);

/**
 * 把頭或尾拉到橫向（等於色階的黑點、白點）：在頭尾旁邊放一個和端點一樣高的點，
 * 這一段就變成平的，後面的曲線從這裡開始。拉回邊緣（小於間隔）就拿掉那個點。
 * side 'start' 的 x 是離左邊多遠，'end' 的 x 是離右邊多遠（都是 0～0.5）。
 */
export function pullEnd(pts: CurvePt[], side: 'start' | 'end', dist: number): CurvePt[] {
  const d = Math.min(0.5, Math.max(0, dist));
  const last = pts.length - 1;
  const endY = side === 'start' ? pts[0].y : pts[last].y;
  const companion = side === 'start' ? 1 : last - 1;
  const has = pts.length > 2 && Math.abs(pts[companion].y - endY) < 1e-6 && (side === 'start' ? pts[1].x < 0.5 : pts[last - 1].x > 0.5);
  const x = side === 'start' ? d : 1 - d;
  if (d < GAP) return has ? pts.filter((_, k) => k !== companion) : pts;
  if (has) {
    const lo = side === 'start' ? GAP : (pts[last - 2]?.x ?? 0) + GAP;
    const hi = side === 'start' ? (pts[2]?.x ?? 1) - GAP : 1 - GAP;
    return pts.map((p, k) => (k === companion ? { x: Math.min(hi, Math.max(lo, x)), y: endY } : p));
  }
  if (pts.length >= MAX_CURVE_POINTS) return pts;
  const next = [...pts];
  next.splice(side === 'start' ? 1 : last, 0, { x, y: endY });
  return next;
}

/** 這個點拉的是端點旁的「黑點／白點」嗎（給畫面標示用） */
export const endPulls = (pts: CurvePt[]) => ({
  start: pts.length > 2 && Math.abs(pts[1].y - pts[0].y) < 1e-6 && pts[1].x < 0.5 ? pts[1].x : 0,
  end: pts.length > 2 && Math.abs(pts[pts.length - 2].y - pts[pts.length - 1].y) < 1e-6 && pts[pts.length - 2].x > 0.5 ? 1 - pts[pts.length - 2].x : 0,
});

/* ---------- 通道複製、翻轉 ---------- */
export function copyCurve(curves: ColorCurves | undefined, from: CurveChannel, to: CurveChannel[]): ColorCurves | undefined {
  const src = curves?.[from];
  if (!src) return curves;
  const next: ColorCurves = { ...curves };
  for (const t of to) if (t !== from) next[t] = structuredClone(src);
  return normalizeCurves(next);
}
/** 'x' 左右翻轉（暗亮對調），'y' 上下翻轉（變亮變成變暗，反相） */
export function flipCurve(pts: CurvePt[], axis: 'x' | 'y'): CurvePt[] {
  const flipped = axis === 'y' ? pts.map((p) => ({ x: p.x, y: 1 - p.y })) : pts.map((p) => ({ x: 1 - p.x, y: p.y })).reverse();
  return flipped;
}
export function flipChannel(curves: ColorCurves | undefined, ch: CurveChannel, axis: 'x' | 'y'): ColorCurves | undefined {
  const pts = curves?.[ch] ?? identityCurve();
  return normalizeCurves({ ...curves, [ch]: flipCurve(pts, axis) });
}

/* ---------- 吸色 ---------- */
/** 取樣顏色對應曲線橫軸的位置：亮度通道用亮度，紅綠藍通道用該顏色 */
export function sampleX(rgb: [number, number, number], ch: CurveChannel): number {
  const [r, g, b] = rgb;
  const v = ch === 'r' ? r : ch === 'g' ? g : ch === 'b' ? b : 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return clamp01(v / 255);
}

/* ---------- 我的曲線 ---------- */
export interface MyCurve { id: string; name: string; curves: ColorCurves }
export const MAX_MY_CURVES = 20;
export function makeMyCurve(name: string, curves: ColorCurves | undefined, id: string): MyCurve | null {
  const c = normalizeCurves(curves);
  const n = name.trim().slice(0, 16);
  return c && n ? { id, name: n, curves: c } : null;
}
export function parseMyCurves(raw: string | null | undefined): MyCurve[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    const list = Array.isArray(v) ? v : Array.isArray(v?.curves) ? v.curves : [];
    return list.flatMap((m: unknown) => {
      if (!m || typeof m !== 'object') return [];
      const { id, name, curves } = m as Record<string, unknown>;
      const made = typeof id === 'string' ? makeMyCurve(String(name ?? ''), curves as ColorCurves, id) : null;
      return made ? [made] : [];
    }).slice(0, MAX_MY_CURVES);
  } catch { return []; }
}
export const exportMyCurves = (list: MyCurve[]) => JSON.stringify({ app: 'silhouette', kind: 'curves', curves: list }, null, 1);
export function importMyCurves(raw: string, existing: MyCurve[], newId: () => string): { list: MyCurve[]; added: number } {
  const names = new Set(existing.map((m) => m.name));
  const fresh = parseMyCurves(raw).slice(0, Math.max(0, MAX_MY_CURVES - existing.length)).map((m) => { let name = m.name; if (names.has(name)) name = `${name.slice(0, 11)}（匯入）`; names.add(name); return { ...m, id: newId(), name }; });
  return { list: [...fresh, ...existing], added: fresh.length };
}

/* ---------- 直方圖 ---------- */
/** 把 256 格的直方圖壓成 n 格、最高 1，給曲線背景畫用；忽略最兩端（純黑純白會蓋過其他） */
export function histBars(bins: ArrayLike<number>, n = 64): number[] {
  const out = Array.from({ length: n }, (_, i) => { let s = 0; for (let k = Math.floor((i * 256) / n); k < Math.floor(((i + 1) * 256) / n); k++) s += bins[k] ?? 0; return s; });
  const peak = Math.max(1, ...out.slice(1, n - 1));
  return out.map((v) => Math.min(1, v / peak));
}
