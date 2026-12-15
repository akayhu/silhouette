/** 美肌的幾組純計算：強度曲線、臉部範圍、自動找痘痘、選擇性貼上、磨皮過頭提醒。不碰畫布與 WebGL，方便單獨測試 */
import type { ClipBeauty, BeautySpot } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------- 強度曲線 ----------

export interface EnvPoint { t: number; v: number }
/** 曲線在素材第 t 秒的倍數（0～1）；沒有曲線 = 1，頭尾維持第一點與最後一點的值，中間線性 */
export function envFactor(env: EnvPoint[] | undefined, t: number): number {
  if (!env?.length) return 1;
  const pts = [...env].sort((a, b) => a.t - b.t);
  if (t <= pts[0].t) return clamp(pts[0].v, 0, 1);
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i].t) {
      const a = pts[i - 1], b = pts[i];
      return clamp(a.v + ((b.v - a.v) * (t - a.t)) / Math.max(1e-6, b.t - a.t), 0, 1);
    }
  }
  return clamp(pts[pts.length - 1].v, 0, 1);
}

const SCALED = ['smooth', 'whiten', 'rosy', 'texture', 'tan', 'fill', 'matte', 'even', 'warm', 'blush'] as const;
/** 所有強度乘上 k（0～1）。痘痘、範圍設定不縮放 */
export function scaleBeauty(b: ClipBeauty, k: number): ClipBeauty {
  if (k >= 0.999) return b;
  const out: ClipBeauty = { ...b };
  for (const key of SCALED) if (typeof b[key] === 'number') out[key] = Math.round((b[key] as number) * k * 10) / 10;
  return out;
}

// ---------- 臉部範圍 ----------

export interface FaceSample { t: number; x: number; y: number; w: number; h: number }
/** 時間 t 的臉框：兩個取樣之間線性內插，頭尾維持最近一筆；沒有取樣回傳 null */
export function faceAt(samples: FaceSample[] | undefined, t: number): FaceSample | null {
  if (!samples?.length) return null;
  const s = [...samples].sort((a, b) => a.t - b.t);
  if (t <= s[0].t) return s[0];
  for (let i = 1; i < s.length; i++) {
    if (t <= s[i].t) {
      const a = s[i - 1], b = s[i];
      const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
      const m = (x: number, y: number) => x + (y - x) * k;
      return { t, x: m(a.x, b.x), y: m(a.y, b.y), w: m(a.w, b.w), h: m(a.h, b.h) };
    }
  }
  return s[s.length - 1];
}

/** 臉框 → 處理範圍的橢圓（中心與半徑，0–1，左上為原點）；包含脖子就往下延伸 */
export function faceEllipse(f: FaceSample, neck: boolean): { cx: number; cy: number; rx: number; ry: number } {
  const rx = f.w * 0.72;
  const baseRy = f.h * 0.8;
  const ry = neck ? baseRy * 1.7 : baseRy;
  return { cx: f.x + f.w / 2, cy: f.y + f.h / 2 + (neck ? baseRy * 0.65 : 0), rx, ry };
}

/** 偵測臉部的取樣時間：片段內每 step 秒一個，最多 max 個，一定包含頭尾 */
export function sampleTimes(from: number, to: number, step = 1, max = 90): number[] {
  const len = Math.max(0, to - from);
  const n = Math.min(max, Math.max(1, Math.ceil(len / step)));
  return Array.from({ length: n + 1 }, (_, i) => Math.round((from + (len * i) / n) * 1000) / 1000);
}

// ---------- 自動找痘痘 ----------

export interface Blemish { u: number; v: number; r: number; strength: number }

/** 皮膚判斷；loose 放寬偏紅的上限，痘痘本身比周圍更紅，嚴格的範圍會把它排除在外 */
const isSkin = (r: number, g: number, b: number, loose = false) => {
  const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const cb = 0.564 * (b / 255 - y) + 0.5;
  const cr = 0.713 * (r / 255 - y) + 0.5;
  return y > 0.14 && y < 0.97 && cb > 0.27 && cb < 0.54 && cr > 0.5 && cr < (loose ? 0.8 : 0.72);
};

/**
 * 在一格縮小後的畫面（建議寬 ≤ 400）找比周圍皮膚更紅的小圓斑，回傳位置（0–1）與半徑（相對畫面寬）。
 * 太大的紅區（臉頰、嘴唇）和不是圓形的（頭髮邊緣、皺紋）不算。
 */
export function findBlemishes(rgba: ArrayLike<number>, w: number, h: number, opts: { threshold?: number; max?: number } = {}): Blemish[] {
  const thr = opts.threshold ?? 16;
  const N = w * h;
  const red = new Float32Array(N), skin = new Uint8Array(N), loose = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    red[i] = r - (g + b) / 2;
    if (isSkin(r, g, b)) skin[i] = 1;
    if (isSkin(r, g, b, true)) loose[i] = 1;
  }
  // 積分圖：皮膚像素的紅度總和與個數
  const W1 = w + 1;
  const sumR = new Float64Array(W1 * (h + 1)), cnt = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let rr = 0, cc = 0;
    for (let x = 0; x < w; x++) {
      rr += skin[y * w + x] ? red[y * w + x] : 0; cc += skin[y * w + x];
      sumR[(y + 1) * W1 + x + 1] = sumR[y * W1 + x + 1] + rr;
      cnt[(y + 1) * W1 + x + 1] = cnt[y * W1 + x + 1] + cc;
    }
  }
  const k = Math.max(4, Math.round(w * 0.04));
  const box = (a: Float64Array, x: number, y: number) => {
    const x0 = Math.max(0, x - k), x1 = Math.min(w, x + k + 1), y0 = Math.max(0, y - k), y1 = Math.min(h, y + k + 1);
    return a[y1 * W1 + x1] - a[y0 * W1 + x1] - a[y1 * W1 + x0] + a[y0 * W1 + x0];
  };
  const hot = new Uint8Array(N);
  const diff = new Float32Array(N);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!loose[i]) continue;
      const c = box(cnt, x, y);
      if (c < 12) continue;
      const d = red[i] - box(sumR, x, y) / c;
      if (d > thr) { hot[i] = 1; diff[i] = d; }
    }
  }
  const minA = Math.max(2, N * 0.00004), maxA = N * 0.0025;
  const seen = new Uint8Array(N);
  const found: Blemish[] = [];
  for (let s = 0; s < N; s++) {
    if (!hot[s] || seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    let area = 0, sx = 0, sy = 0, strength = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i / w) | 0;
      area++; sx += x; sy += y; strength += diff[i];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= N || seen[j] || !hot[j]) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue;
        seen[j] = 1; stack.push(j);
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (area < minA || area > maxA || Math.max(bw, bh) > 2.2 * Math.min(bw, bh) || area < 0.5 * bw * bh) continue;
    found.push({ u: Math.round((sx / area / w) * 1000) / 1000, v: Math.round((sy / area / h) * 1000) / 1000, r: clamp(Math.round((Math.sqrt(area / Math.PI) * 1.6 / w) * 1000) / 1000, 0.008, 0.04), strength: strength / Math.sqrt(area) });
  }
  return found.sort((a, b) => b.strength - a.strength).slice(0, opts.max ?? 24);
}

/** 自動找到的候選 → 要加進 clip.beauty.spots 的痘痘（已有的位置很近就略過）。at 是素材秒數 */
export function blemishSpots(picked: Blemish[], existing: BeautySpot[] | undefined, at: number, id: () => string, max: number): BeautySpot[] {
  const out = [...(existing ?? [])];
  for (const b of picked) {
    if (out.length >= max) break;
    if (out.some((s) => Math.hypot(s.u - b.u, s.v - b.v) < Math.max(s.r, b.r) * 1.5)) continue;
    out.push({ id: id(), u: b.u, v: b.v, r: b.r, at });
  }
  return out;
}

// ---------- 提醒與貼上 ----------

/** 磨皮拉高、保留膚質很低：容易變塑膠臉 */
export function plasticWarning(b: ClipBeauty | undefined): string | null {
  if (!b || b.smooth < 60 || (b.texture ?? 0) >= 25) return null;
  return '磨皮很強但「保留膚質」很低，皮膚容易變成塑膠感。建議把保留膚質拉到 30 以上，或降低磨皮。';
}

export type BeautyPart = 'smooth' | 'tone' | 'range' | 'spots' | 'env';
export const BEAUTY_PARTS: { id: BeautyPart; label: string }[] = [
  { id: 'smooth', label: '磨皮、美白、紅潤、勻膚色' },
  { id: 'tone', label: '膚色冷暖、偏黃偏粉、古銅' },
  { id: 'range', label: '處理範圍（只修人像、臉部範圍）' },
  { id: 'spots', label: '痘痘位置' },
  { id: 'env', label: '強度曲線' },
];
const ZERO: ClipBeauty = { smooth: 0, whiten: 0, rosy: 0 };
/** 只把選到的幾項從 src 貼進 dst。取樣的膚色與臉部取樣是各片段自己的畫面資料，一律保留 dst 的 */
export function pickBeauty(src: ClipBeauty, dst: ClipBeauty | undefined, parts: Set<BeautyPart>): ClipBeauty {
  const out: ClipBeauty = { ...(dst ?? ZERO) };
  const o = out as unknown as Record<string, unknown>;
  const s = src as unknown as Record<string, unknown>;
  const copy = (keys: string[]) => keys.forEach((k) => (s[k] !== undefined ? (o[k] = s[k]) : delete o[k]));
  if (parts.has('smooth')) { out.smooth = src.smooth; out.whiten = src.whiten; out.rosy = src.rosy; copy(['texture', 'even', 'fill', 'matte']); }
  if (parts.has('tone')) copy(['warm', 'blush', 'tan']);
  if (parts.has('range')) copy(['person', 'faceOnly', 'faceNeck']);
  if (parts.has('spots')) { if (src.spots) out.spots = structuredClone(src.spots); else delete out.spots; }
  if (parts.has('env')) { if (src.env) out.env = structuredClone(src.env); else delete out.env; }
  return out;
}
