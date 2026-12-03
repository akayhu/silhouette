/**
 * 自動調色與色彩匹配：從畫面的直方圖算出一組色彩曲線（之後還能在「曲線」分頁微調）。
 * - 自動對比：把亮度拉開（去掉死黑、過曝的空間），中間調拉到比較舒服的亮度。
 * - 自動色彩：每個顏色通道各自拉開，順便修掉偏色。
 * - 配合另一個片段：把這個畫面的每個通道分佈對到參考畫面（直方圖匹配）。
 */
import type { ColorCurves, CurvePt } from './colorCurves.ts';
import type { Histogram } from './scopes.ts';

/** 第 p（0～1）百分位的值（0～255） */
export function percentile(counts: Uint32Array, p: number): number {
  let total = 0;
  for (const n of counts) total += n;
  if (!total) return p < 0.5 ? 0 : 255;
  let acc = 0;
  const target = total * p;
  for (let v = 0; v < 256; v++) {
    acc += counts[v];
    if (acc >= target) return v;
  }
  return 255;
}

/** 取樣一個 0～1 → 0～1 的函式，得到 9 個控制點（色彩曲線最多 10 個點） */
function curveOf(fn: (x: number) => number): CurvePt[] {
  return Array.from({ length: 9 }, (_, i) => {
    const x = i / 8;
    return { x, y: Math.min(1, Math.max(0, fn(x))) };
  });
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 一個通道的「色階」曲線：lo 以下變 0、hi 以上變 1，mid 是想拉到 0.5 的亮度（用 gamma 調） */
function levelsCurve(lo: number, hi: number, gamma: number): CurvePt[] {
  const span = Math.max(8, hi - lo) / 255;
  const l = lo / 255;
  return curveOf((x) => Math.pow(clamp((x - l) / span, 0, 1), gamma));
}

export interface AutoOptions {
  /** 套用多少（0～1）：1 是完全拉開，小一點比較保守 */
  strength?: number;
}

/**
 * 自動調色。mode 'contrast' 只動亮度（master）；'color' 每個通道各拉各的（會修偏色）。
 * 回傳的曲線有可能是直線（畫面已經很標準），呼叫端照樣存，之後曲線整理會把直線丟掉。
 */
export function autoCurves(h: Histogram, mode: 'contrast' | 'color', opt: AutoOptions = {}): ColorCurves {
  const k = clamp(opt.strength ?? 0.85, 0, 1);
  // 中間調目標：中位數拉到約 0.46；gamma 限制在 0.65～1.5，避免整張突然變太亮或太暗
  const gammaFor = (counts: Uint32Array, lo: number, hi: number) => {
    const mid = (percentile(counts, 0.5) - lo) / Math.max(8, hi - lo);
    const g = mid > 0.02 && mid < 0.98 ? Math.log(0.46) / Math.log(mid) : 1;
    return 1 + (clamp(g, 0.65, 1.5) - 1) * k;
  };
  if (mode === 'contrast') {
    const lo = percentile(h.l, 0.005) * k;
    const hi = 255 - (255 - percentile(h.l, 0.995)) * k;
    return { master: levelsCurve(lo, hi, gammaFor(h.l, lo, hi)) };
  }
  const out: ColorCurves = {};
  for (const [id, counts] of [['r', h.r], ['g', h.g], ['b', h.b]] as const) {
    const lo = percentile(counts, 0.005) * k;
    const hi = 255 - (255 - percentile(counts, 0.995)) * k;
    out[id] = levelsCurve(lo, hi, 1);
  }
  // 亮度另外用 master 調整中間調（通道已經拉開了，所以用整張的 0～255 範圍算）
  out.master = curveOf((x) => Math.pow(x, gammaFor(h.l, 0, 255)));
  return out;
}

/** 直方圖匹配：讓 src 的每個通道分佈變得像 ref。回傳每個通道一條曲線 */
export function matchCurves(src: Histogram, ref: Histogram, opt: AutoOptions = {}): ColorCurves {
  const k = clamp(opt.strength ?? 1, 0, 1);
  const cdf = (counts: Uint32Array) => {
    const out = new Float64Array(256);
    let acc = 0;
    let total = 0;
    for (const n of counts) total += n;
    for (let v = 0; v < 256; v++) {
      acc += counts[v];
      out[v] = total ? acc / total : v / 255;
    }
    return out;
  };
  const out: ColorCurves = {};
  for (const [id, a, b] of [['r', src.r, ref.r], ['g', src.g, ref.g], ['b', src.b, ref.b]] as const) {
    const ca = cdf(a);
    const cb = cdf(b);
    out[id] = curveOf((x) => {
      const v = Math.round(x * 255);
      // 在參考的累積分佈裡找「同樣百分比」的位置
      let lo = 0;
      let hi = 255;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cb[mid] < ca[v]) lo = mid + 1;
        else hi = mid;
      }
      const matched = lo / 255;
      return x + (matched - x) * k;
    });
  }
  return out;
}
