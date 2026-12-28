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
  /** 影響範圍的倍數（預設 1＝左右各 42 度），0.4～2.5 */
  range?: number;
}
/** 自訂色帶：自己指定中心色相（0～360 度） */
export interface CustomBand extends BandAdjust {
  id: string;
  hue: number;
}
export const MAX_CUSTOM_BANDS = 6;
/** custom 是自訂色帶；sens 是「低飽和也調」的敏感度（0～100，預設 0） */
export type HslBands = Partial<Record<BandId, BandAdjust>> & { custom?: CustomBand[]; sens?: number };

const clamp = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(-100, Math.round(v))) : 0);

/** 整理：數值收斂到 -100～100，全是 0 的色帶丟掉；都沒調整就回傳 undefined */
const clampRange = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(2.5, Math.max(0.4, v)) * 100) / 100 : 1);
const withRange = <T extends { h: number; s: number; l: number }>(adj: T, range: unknown): T & { range?: number } => {
  const r = clampRange(range);
  return r === 1 ? adj : { ...adj, range: r };
};
export function normalizeHsl(raw: unknown): HslBands | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: HslBands = {};
  for (const { id } of BANDS) {
    const b = (raw as HslBands)[id];
    if (!b || typeof b !== 'object') continue;
    const adj = { h: clamp(b.h), s: clamp(b.s), l: clamp(b.l) };
    if (adj.h || adj.s || adj.l) out[id] = withRange(adj, b.range);
  }
  const rawCustom = (raw as HslBands).custom;
  if (Array.isArray(rawCustom)) {
    const list: CustomBand[] = [];
    for (const c of rawCustom) {
      if (!c || typeof c !== 'object' || typeof (c as CustomBand).id !== 'string' || typeof (c as CustomBand).hue !== 'number' || !Number.isFinite((c as CustomBand).hue)) continue;
      const adj = { h: clamp(c.h), s: clamp(c.s), l: clamp(c.l) };
      // 自訂色帶就算數值都是 0 也保留（使用者剛建立、還沒開始調）
      list.push({ id: String(c.id).slice(0, 24), hue: Math.round((((c.hue % 360) + 360) % 360)), ...withRange(adj, c.range) });
      if (list.length >= MAX_CUSTOM_BANDS) break;
    }
    if (list.length) out.custom = list;
  }
  const sens = (raw as HslBands).sens;
  const hasBand = Object.keys(out).length > 0;
  if (hasBand && typeof sens === 'number' && Number.isFinite(sens) && Math.round(sens) > 0) out.sens = Math.min(100, Math.round(sens));
  return hasBand ? out : undefined;
}

/** 這個色相（度）和最接近的標準色帶 */
export function nearestBand(hue: number): BandId {
  let best = BANDS[0];
  for (const b of BANDS) if (hueDistance(hue, b.hue) < hueDistance(hue, best.hue)) best = b;
  return best.id;
}
/** 一個顏色（0～255）的色相（度）與飽和度（0～1，HSL 的飽和度） */
export function hueSat(r: number, g: number, b: number): { hue: number; sat: number; light: number } {
  const [h, s, l] = toHsl(r / 255, g / 255, b / 255);
  return { hue: h, sat: s, light: l };
}
/** 色相滑桿（±100）實際轉動的度數 */
export const hueShiftDeg = (h: number) => (h * MAX_HUE_SHIFT) / 100;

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
  const k = Math.min(1, Math.max(0, (bands.sens ?? 0) / 100));
  // 預設飽和度太低的顏色幾乎不動；敏感度拉高就連灰灰的顏色也會跟著調
  const chroma = smooth(0.04 - 0.035 * k, 0.22 - 0.14 * k, s);
  if (chroma === 0) return rgb;
  let dh = 0;
  let ds = 0;
  let dl = 0;
  const apply = (hue: number, adj: BandAdjust) => {
    const half = HALF_WIDTH * (adj.range ?? 1);
    const d = hueDistance(h, hue);
    if (d >= half) return;
    const w = 0.5 * (1 + Math.cos((Math.PI * d) / half)) * chroma;
    dh += (w * adj.h * MAX_HUE_SHIFT) / 100;
    ds += (w * adj.s) / 100;
    dl += (w * adj.l * MAX_LIGHT) / 100;
  };
  for (const band of BANDS) {
    const adj = bands[band.id];
    if (adj) apply(band.hue, adj);
  }
  for (const c of bands.custom ?? []) apply(c.hue, c);
  if (!dh && !ds && !dl) return rgb;
  const out = fromHsl((h + dh + 360) % 360, Math.min(1, Math.max(0, s * (1 + ds))), Math.min(1, Math.max(0, l + dl)));
  return [Math.min(1, Math.max(0, out[0])), Math.min(1, Math.max(0, out[1])), Math.min(1, Math.max(0, out[2]))];
}
