/**
 * 音樂波形：在畫面上放一排跟著聲音跳動的長條。
 * 做法：取目前這一格前後約 0.02 秒的聲音，做傅立葉轉換分成幾個頻帶，每個頻帶一條。
 * 沒有跨格平滑，所以同一個時間點永遠長一樣，預覽和逐格匯出一致。
 */

export type VizStyle = 'bars' | 'mirror' | 'dots';

export interface Viz {
  style: VizStyle;
  color: string;
  /** 長條數量 */
  count: number;
}

export const VIZ_STYLES: { id: VizStyle; label: string }[] = [
  { id: 'bars', label: '長條' },
  { id: 'mirror', label: '上下對稱' },
  { id: 'dots', label: '圓點' },
];

export const DEFAULT_VIZ: Viz = { style: 'bars', color: '#ff5a3c', count: 24 };
export const VIZ_MIN = 8;
export const VIZ_MAX = 48;

export function normalizeViz(v: Partial<Viz> | undefined | null): Viz | undefined {
  if (!v || typeof v !== 'object') return undefined;
  return {
    style: VIZ_STYLES.some((s) => s.id === v.style) ? (v.style as VizStyle) : 'bars',
    color: typeof v.color === 'string' && /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : DEFAULT_VIZ.color,
    count: Math.round(Math.min(VIZ_MAX, Math.max(VIZ_MIN, Number.isFinite(v.count) ? (v.count as number) : DEFAULT_VIZ.count))),
  };
}

export interface Pcm {
  data: Float32Array;
  rate: number;
}

export const WINDOW = 1024;

/** 就地做傅立葉轉換（長度要是 2 的次方） */
export function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

/** 一個聲源：pos 是素材的第幾秒，gain 是這一刻的音量倍數 */
export interface VizSource {
  pcm: Pcm;
  pos: number;
  gain: number;
}

/** 把所有聲源在這一刻混在一起，回傳 count 個 0～1 的高度（低音在左、高音在右） */
export function levelsAt(sources: VizSource[], count: number): number[] {
  const rate = sources[0]?.pcm.rate ?? 44100;
  const re = new Float32Array(WINDOW);
  const im = new Float32Array(WINDOW);
  for (const s of sources) {
    // 聲源取樣率不同時，把視窗長度換算成同樣的時間
    const span = Math.max(1, Math.round((WINDOW * s.pcm.rate) / rate));
    const start = Math.round(s.pos * s.pcm.rate) - Math.floor(span / 2);
    for (let i = 0; i < WINDOW; i++) {
      const at = start + Math.floor((i * span) / WINDOW);
      if (at >= 0 && at < s.pcm.data.length) re[i] += s.pcm.data[at] * s.gain;
    }
  }
  let any = false;
  for (let i = 0; i < WINDOW; i++) {
    if (re[i] !== 0) any = true;
    re[i] *= 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1));
  }
  if (!any) return new Array(count).fill(0);
  fft(re, im);
  const mag = new Float32Array(WINDOW / 2);
  // 滿格的正弦波經過視窗後振幅是 WINDOW/4，除掉它讓 1 = 滿格
  for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(re[i], im[i]) / (WINDOW / 4);
  const fMin = 60;
  const fMax = Math.min(9000, rate / 2);
  const out: number[] = [];
  for (let b = 0; b < count; b++) {
    const lo = fMin * Math.pow(fMax / fMin, b / count);
    const hi = fMin * Math.pow(fMax / fMin, (b + 1) / count);
    const i0 = Math.max(1, Math.floor((lo * WINDOW) / rate));
    const i1 = Math.max(i0 + 1, Math.ceil((hi * WINDOW) / rate));
    let peak = 0;
    for (let i = i0; i < Math.min(i1, mag.length); i++) peak = Math.max(peak, mag[i]);
    const db = 20 * Math.log10(peak + 1e-6);
    out.push(Math.min(1, Math.max(0, (db + 55) / 55)));
  }
  return out;
}

/** 在原點（置中）畫出波形；size 是整個區塊的高度，寬度是它的 3 倍 */
export function drawVisualizer(ctx: CanvasRenderingContext2D, viz: Viz, levels: number[], size: number) {
  const width = size * 3;
  const n = levels.length;
  const slot = width / n;
  const bar = slot * 0.62;
  ctx.fillStyle = viz.color;
  for (let i = 0; i < n; i++) {
    const level = Math.max(0.04, levels[i]);
    const x = -width / 2 + slot * i + (slot - bar) / 2;
    if (viz.style === 'dots') {
      const r = Math.max(bar * 0.18, (bar / 2) * (0.35 + level * 0.65));
      ctx.beginPath();
      ctx.arc(x + bar / 2, 0, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (viz.style === 'mirror') {
      const h = size * level;
      ctx.beginPath();
      ctx.roundRect(x, -h / 2, bar, h, bar / 2);
      ctx.fill();
    } else {
      const h = size * level;
      ctx.beginPath();
      ctx.roundRect(x, size / 2 - h, bar, h, [bar / 2, bar / 2, 0, 0]);
      ctx.fill();
    }
  }
}
