/**
 * 選色調整：只動畫面裡的某一個顏色（例如只讓綠色更飽和、天空偏青）。
 * 八個色帶，各自可調色相、飽和度、明度（-100～100）。灰色和幾乎沒顏色的地方不受影響。
 * 和色彩曲線一起烘成同一張 3D 查表，預覽和匯出一致。
 */

export type BandId = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'magenta';

export const BANDS: { id: BandId; label: string; hue: number; color: string }[] = [
  { id: 'red', label: '紅', hue: 0, color: '#e5484d' },
  { id: 'orange', label: '橘', hue: 30, color: '#f08a24' },
  { id: 'yellow', label: '黃', hue: 60, color: '#e5c200' },
  { id: 'green', label: '綠', hue: 120, color: '#2fa84f' },
  { id: 'cyan', label: '青', hue: 180, color: '#14b8c4' },
  { id: 'blue', label: '藍', hue: 225, color: '#3b6fe0' },
  { id: 'purple', label: '紫', hue: 275, color: '#8b5cf6' },
  { id: 'magenta', label: '洋紅', hue: 320, color: '#d946a8' },
];

export interface BandAdjust {
  h: number;
  s: number;
  l: number;
}
export type HslBands = Partial<Record<BandId, BandAdjust>>;

const clamp = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(-100, Math.round(v))) : 0);

/** 整理：數值收斂到 -100～100，全是 0 的色帶丟掉；都沒調整就回傳 undefined */
export function normalizeHsl(raw: unknown): HslBands | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: HslBands = {};
  for (const { id } of BANDS) {
    const b = (raw as HslBands)[id];
    if (!b || typeof b !== 'object') continue;
    const adj = { h: clamp(b.h), s: clamp(b.s), l: clamp(b.l) };
    if (adj.h || adj.s || adj.l) out[id] = adj;
  }
  return Object.keys(out).length ? out : undefined;
}

/** 色相最大轉動角度、明度最大增減 */
const MAX_HUE_SHIFT = 40;
const MAX_LIGHT = 0.25;
/** 每個色帶影響左右各幾度（跟相鄰色帶重疊，過渡才自然） */
const HALF_WIDTH = 42;

const smooth = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 1e-6) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, Math.min(1, s), l];
}

function fromHsl(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m];
}

const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** 對一個顏色（0～1）套用選色調整 */
export function adjustRgb(rgb: [number, number, number], bands: HslBands): [number, number, number] {
  const [h, s, l] = toHsl(rgb[0], rgb[1], rgb[2]);
  const chroma = smooth(0.04, 0.22, s);
  if (chroma === 0) return rgb;
  let dh = 0;
  let ds = 0;
  let dl = 0;
  for (const band of BANDS) {
    const adj = bands[band.id];
    if (!adj) continue;
    const d = hueDistance(h, band.hue);
    if (d >= HALF_WIDTH) continue;
    const w = 0.5 * (1 + Math.cos((Math.PI * d) / HALF_WIDTH)) * chroma;
    dh += (w * adj.h * MAX_HUE_SHIFT) / 100;
    ds += (w * adj.s) / 100;
    dl += (w * adj.l * MAX_LIGHT) / 100;
  }
  if (!dh && !ds && !dl) return rgb;
  const out = fromHsl((h + dh + 360) % 360, Math.min(1, Math.max(0, s * (1 + ds))), Math.min(1, Math.max(0, l + dl)));
  return [Math.min(1, Math.max(0, out[0])), Math.min(1, Math.max(0, out[1])), Math.min(1, Math.max(0, out[2]))];
}
