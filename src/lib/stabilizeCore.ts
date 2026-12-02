/**
 * 防手震（穩定）的計算：先估每一格相對前一格的位移，累加成「攝影機走過的路」，
 * 再把這條路平滑掉，兩者的差就是每一格要往回補的位移。只處理左右上下的抖動（平移），
 * 不處理旋轉，也不處理果凍效應。純計算，不碰瀏覽器，方便測試。
 */

export type StabLevel = 1 | 2 | 3;

export const STAB_LEVELS: { id: StabLevel; label: string; sigma: number; hint: string }[] = [
  { id: 1, label: '弱', sigma: 0.35, hint: '只壓掉細小的抖動，保留原本的運鏡。' },
  { id: 2, label: '中', sigma: 0.7, hint: '手持行走、一般抖動，推薦。' },
  { id: 3, label: '強', sigma: 1.2, hint: '最穩，但畫面放大較多，緩慢的運鏡也會被拉平。' },
];

/** 存在片段上的穩定結果；dx、dy 是每一格要補的位移（占畫面寬高的比例），依素材時間排列 */
export interface ClipStab {
  mediaId: string;
  /** 第一筆對應的素材時間（秒）和取樣格數 */
  from: number;
  fps: number;
  level: StabLevel;
  /** 為了蓋住邊緣需要放大的倍數 */
  zoom: number;
  dx: number[];
  dy: number[];
}

/** 補償最多移動畫面寬高的這個比例（也決定放大上限約 1.16 倍） */
export const MAX_SHIFT = 0.08;

export interface Shift {
  dx: number;
  dy: number;
}

/**
 * 估計 cur 相對 prev 的整體位移（像素，內容往右下移是正）。
 * 畫面分成 3×3 區塊各自找最像的位置，取中位數，這樣有人走過畫面也不會被帶偏；
 * 紋理太少（白牆、天空）的區塊不算。找不到可靠的區塊就回傳 0。
 */
export function estimateShift(prev: Uint8Array, cur: Uint8Array, w: number, h: number, range = 6): Shift {
  const margin = range + 1;
  const bw = Math.floor((w - 2 * margin) / 3);
  const bh = Math.floor((h - 2 * margin) / 3);
  if (bw < 4 || bh < 4) return { dx: 0, dy: 0 };
  const size = 2 * range + 1;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let by = 0; by < 3; by++) {
    for (let bx = 0; bx < 3; bx++) {
      const x0 = margin + bx * bw;
      const y0 = margin + by * bh;
      const sad = new Float64Array(size * size);
      for (let v = -range; v <= range; v++) {
        for (let u = -range; u <= range; u++) {
          let sum = 0;
          // 隔一個像素取樣就夠準，省四分之三的時間
          for (let y = y0; y < y0 + bh; y += 2) {
            const rowCur = y * w;
            const rowPrev = (y - v) * w - u;
            for (let x = x0; x < x0 + bw; x += 2) sum += Math.abs(cur[rowCur + x] - prev[rowPrev + x]);
          }
          sad[(v + range) * size + (u + range)] = sum;
        }
      }
      let best = 0;
      let lo = Infinity;
      let hi = 0;
      for (let i = 0; i < sad.length; i++) {
        if (sad[i] < sad[best]) best = i;
        lo = Math.min(lo, sad[i]);
        hi = Math.max(hi, sad[i]);
      }
      // 最像和最不像的差太小 = 沒有紋理可比，這個區塊不採用
      if (hi - lo < (bw * bh) / 4) continue;
      const bu = (best % size) - range;
      const bv = Math.floor(best / size) - range;
      const at = (u: number, v: number) => sad[(v + range) * size + (u + range)];
      // 拋物線內插，估到小數點以下
      const sub = (a: number, b: number, c: number) => {
        const d = a - 2 * b + c;
        return d > 1e-9 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d))) : 0;
      };
      xs.push(bu + (bu > -range && bu < range ? sub(at(bu - 1, bv), at(bu, bv), at(bu + 1, bv)) : 0));
      ys.push(bv + (bv > -range && bv < range ? sub(at(bu, bv - 1), at(bu, bv), at(bu, bv + 1)) : 0));
    }
  }
  if (xs.length < 2) return { dx: 0, dy: 0 };
  const median = (list: number[]) => {
    const s = [...list].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return { dx: median(xs), dy: median(ys) };
}

/** 高斯平滑；兩端只用有資料的那一側，並重新正規化 */
export function smooth(values: number[], sigma: number): number[] {
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)));
  return values.map((_, i) => {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = i + k;
      if (j < 0 || j >= values.length) continue;
      sum += values[j] * kernel[k + radius];
      weight += kernel[k + radius];
    }
    return sum / weight;
  });
}

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** 由每格位移算出補償：路徑 = 位移累加；補償 = 平滑後的路徑 − 原本的路徑，換成畫面寬高的比例 */
export function buildStab(motions: Shift[], width: number, height: number, fps: number, level: StabLevel, mediaId: string, from: number): ClipStab {
  const sigma = (STAB_LEVELS.find((l) => l.id === level) ?? STAB_LEVELS[1]).sigma * fps;
  const path = (key: 'dx' | 'dy') => {
    let sum = 0;
    return motions.map((m) => (sum += m[key]));
  };
  const clamp = (v: number) => Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, v));
  const px = path('dx');
  const py = path('dy');
  const sx = smooth(px, sigma);
  const sy = smooth(py, sigma);
  const dx = px.map((p, i) => clamp((sx[i] - p) / width));
  const dy = py.map((p, i) => clamp((sy[i] - p) / height));
  const worst = Math.max(0, ...dx.map(Math.abs), ...dy.map(Math.abs));
  return { mediaId, from, fps, level, zoom: round4(1 + 2 * worst + 0.01), dx: dx.map(round4), dy: dy.map(round4) };
}

/** 素材時間 t 要套用的補償；沒有、對不上素材或資料壞掉就回傳 null */
export function stabAt(stab: ClipStab | undefined, mediaId: string, t: number): { dx: number; dy: number; zoom: number } | null {
  if (!stab || stab.mediaId !== mediaId || !stab.dx?.length || stab.dx.length !== stab.dy?.length || !(stab.fps > 0)) return null;
  const f = Math.min(stab.dx.length - 1, Math.max(0, (t - stab.from) * stab.fps));
  const i = Math.floor(f);
  const k = f - i;
  const j = Math.min(stab.dx.length - 1, i + 1);
  const zoom = Number.isFinite(stab.zoom) ? Math.min(1.3, Math.max(1, stab.zoom)) : 1;
  const dx = stab.dx[i] + (stab.dx[j] - stab.dx[i]) * k;
  const dy = stab.dy[i] + (stab.dy[j] - stab.dy[i]) * k;
  return Number.isFinite(dx) && Number.isFinite(dy) ? { dx, dy, zoom } : null;
}
