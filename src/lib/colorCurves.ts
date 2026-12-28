/**
 * 色彩曲線：亮度、紅、綠、藍四條曲線，橫軸是原本的明暗，縱軸是調整後的明暗。
 * 做法是把曲線烘成一張 3D 查表（跟匯入的 .cube 調色檔同一條路），預覽和匯出都在顯示卡上查表，結果一致。
 */
import { sampleLut, type Lut3D } from './lutCore.ts';
import { adjustRgb, normalizeHsl, type HslBands } from './colorBands.ts';
import { applyWheels, normalizeWheels, type ColorWheels } from './colorWheels.ts';
import { dehazeRgb, vibranceRgb } from './adjustKit.ts';

/** 烘進調色表的逐像素調整：自然飽和度、去霧（-1～1） */
export interface PixelExtra { vibrance?: number; dehaze?: number }

export interface CurvePt {
  x: number;
  y: number;
}
export type CurveChannel = 'master' | 'r' | 'g' | 'b';
export type ColorCurves = Partial<Record<CurveChannel, CurvePt[]>>;

export const CURVE_CHANNELS: { id: CurveChannel; label: string; color: string }[] = [
  { id: 'master', label: '亮度', color: '#6b7280' },
  { id: 'r', label: '紅', color: '#dc2626' },
  { id: 'g', label: '綠', color: '#16a34a' },
  { id: 'b', label: '藍', color: '#2563eb' },
];

export const MAX_CURVE_POINTS = 10;
const MIN_GAP = 0.03;
const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
export const identityCurve = (): CurvePt[] => [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];
const isIdentity = (pts: CurvePt[]) => pts.every((p) => Math.abs(p.x - p.y) < 0.002);

/** 整理一條曲線：排序、收斂到 0～1、頭尾固定在 x=0 和 x=1、太近的點去掉；是一條直線（沒調整）就回傳 undefined */
export function normalizeCurve(raw: unknown): CurvePt[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pts = raw
    .filter((p): p is CurvePt => !!p && typeof p === 'object' && Number.isFinite((p as CurvePt).x) && Number.isFinite((p as CurvePt).y))
    .map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }))
    .sort((a, b) => a.x - b.x);
  if (pts.length < 2) return undefined;
  const first = { x: 0, y: pts[0].y };
  const last = { x: 1, y: pts[pts.length - 1].y };
  const mid = pts.slice(1, -1).filter((p) => p.x > MIN_GAP && p.x < 1 - MIN_GAP);
  const out: CurvePt[] = [first];
  for (const p of mid) if (p.x - out[out.length - 1].x >= MIN_GAP) out.push(p);
  out.push(last);
  const limited = out.length > MAX_CURVE_POINTS ? [...out.slice(0, MAX_CURVE_POINTS - 1), last] : out;
  return isIdentity(limited) ? undefined : limited;
}

export function normalizeCurves(raw: unknown): ColorCurves | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: ColorCurves = {};
  for (const { id } of CURVE_CHANNELS) {
    const c = normalizeCurve((raw as ColorCurves)[id]);
    if (c) out[id] = c;
  }
  return Object.keys(out).length ? out : undefined;
}

export const hasCurves = (raw: unknown) => !!normalizeCurves(raw);

/** 曲線上 x 對應的 y：保持單調的三次內插（Fritsch–Carlson），不會在點之間衝過頭 */
export function curveAt(pts: CurvePt[], x: number): number {
  const n = pts.length;
  if (n < 2) return clamp01(x);
  if (x <= pts[0].x) return pts[0].y;
  if (x >= pts[n - 1].x) return pts[n - 1].y;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1].y - pts[i].y) / (pts[i + 1].x - pts[i].x));
  const m: number[] = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) m[i] = m[i + 1] = 0;
    else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
  }
  let i = 0;
  while (x > pts[i + 1].x) i++;
  const h = pts[i + 1].x - pts[i].x;
  const t = (x - pts[i].x) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const y = (2 * t3 - 3 * t2 + 1) * pts[i].y + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1].y + (t3 - t2) * h * m[i + 1];
  return clamp01(y);
}

export const LUT_SIZE = 33;

/**
 * 把曲線烘成 3D 查表。有匯入的調色檔就先套調色檔（強度 amount），再套曲線，兩個合成一張表。
 * 貼圖排法跟 lutCore 一樣：第 b 片藍色切片放在 x = b×N 起，列是綠色。
 */
export function bakeCurves(curves: ColorCurves, base?: { lut: Lut3D; amount: number }, hsl?: HslBands, wheels?: ColorWheels, extra?: PixelExtra): Lut3D {
  const n = LUT_SIZE;
  const data = new Uint8Array(n * n * n * 4);
  const table = (id: CurveChannel) => {
    const pts = curves[id];
    const t = new Float32Array(256);
    for (let i = 0; i < 256; i++) t[i] = pts ? curveAt(pts, i / 255) : i / 255;
    return t;
  };
  const master = table('master');
  const chan = [table('r'), table('g'), table('b')];
  const look = (t: Float32Array, v: number) => t[Math.round(clamp01(v) * 255)];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        let rgb: [number, number, number] = [r / (n - 1), g / (n - 1), b / (n - 1)];
        if (base) {
          const s = sampleLut(base.lut, rgb);
          rgb = [0, 1, 2].map((k) => rgb[k] + (s[k] - rgb[k]) * base.amount) as [number, number, number];
        }
        if (hsl) rgb = adjustRgb(rgb, hsl);
        if (wheels) rgb = applyWheels(rgb, wheels);
        if (extra?.dehaze) rgb = dehazeRgb(rgb, extra.dehaze);
        if (extra?.vibrance) rgb = vibranceRgb(rgb, extra.vibrance);
        const to = (g * n * n + b * n + r) * 4;
        for (let k = 0; k < 3; k++) data[to + k] = Math.round(look(chan[k], look(master, rgb[k])) * 255);
        data[to + 3] = 255;
      }
  return { size: n, data };
}

const cache = new Map<string, Lut3D>();
const perCube = new WeakMap<Lut3D, Map<string, Lut3D>>();

/**
 * 這個片段最後要套的那張查表；同樣的設定只烘一次。
 * 沒有曲線就直接用調色檔（原本的行為）。回傳 null 表示不用查表。
 */
export function gradeLut(rawCurves: unknown, cube: Lut3D | undefined, amount: number, rawHsl?: unknown, rawWheels?: unknown, rawExtra?: PixelExtra): { lut: Lut3D; amount: number } | null {
  const curves = normalizeCurves(rawCurves);
  const hsl = normalizeHsl(rawHsl);
  const wheels = normalizeWheels(rawWheels);
  const extra: PixelExtra | undefined = rawExtra && (rawExtra.vibrance || rawExtra.dehaze) ? { vibrance: Math.max(-1, Math.min(1, Number(rawExtra.vibrance) || 0)), dehaze: Math.max(-1, Math.min(1, Number(rawExtra.dehaze) || 0)) } : undefined;
  if (!curves && !hsl && !wheels && !extra) return cube ? { lut: cube, amount } : null;
  const key = JSON.stringify(curves ?? {}) + JSON.stringify(hsl ?? {}) + JSON.stringify(wheels ?? {}) + JSON.stringify(extra ?? {}) + (cube ? `|${amount.toFixed(3)}` : '');
  let store = cache;
  if (cube) {
    store = perCube.get(cube) ?? new Map();
    perCube.set(cube, store);
  }
  let lut = store.get(key);
  if (!lut) {
    if (store.size >= 24) store.clear();
    lut = bakeCurves(curves ?? {}, cube ? { lut: cube, amount } : undefined, hsl, wheels, extra);
    store.set(key, lut);
  }
  return { lut, amount: 1 };
}

/** 新增一個點（x 位置夾在前後兩點之間，會先排好序） */
export function addCurvePoint(pts: CurvePt[] | undefined, x: number, y: number): CurvePt[] {
  const base = pts?.length ? pts : identityCurve();
  return normalizeCurveKeepFlat([...base, { x, y }]);
}

/** 同 normalizeCurve，但直線也保留（編輯中要留著點，不能因為剛好是直線就消失） */
function normalizeCurveKeepFlat(raw: CurvePt[]): CurvePt[] {
  const pts = raw.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) })).sort((a, b) => a.x - b.x);
  const out: CurvePt[] = [{ x: 0, y: pts[0].y }];
  for (const p of pts.slice(1, -1)) if (p.x > MIN_GAP && p.x < 1 - MIN_GAP && p.x - out[out.length - 1].x >= MIN_GAP && 1 - p.x >= MIN_GAP) out.push(p);
  out.push({ x: 1, y: pts[pts.length - 1].y });
  return out.slice(0, MAX_CURVE_POINTS);
}

/** 移動第 i 個點：頭尾只能上下動，中間的點不能越過前後的點 */
export function moveCurvePoint(pts: CurvePt[], i: number, x: number, y: number): CurvePt[] {
  const last = pts.length - 1;
  const lo = i > 0 ? pts[i - 1].x + MIN_GAP : 0;
  const hi = i < last ? pts[i + 1].x - MIN_GAP : 1;
  return pts.map((p, k) => (k === i ? { x: i === 0 ? 0 : i === last ? 1 : Math.min(hi, Math.max(lo, x)), y: clamp01(y) } : p));
}

/** 刪掉中間的點（頭尾不能刪） */
export function removeCurvePoint(pts: CurvePt[], i: number): CurvePt[] {
  return i <= 0 || i >= pts.length - 1 ? pts : pts.filter((_, k) => k !== i);
}
