/**
 * 三向色輪：分別在陰影（暗部）、中間調、亮部推一個顏色、並調整明暗。
 * 每個色輪有「顏色方向（0～360 度）」「推多少（0～100）」「明暗（-100～100）」。
 * 和曲線、選色、調色檔一起烘成同一張 3D 查表，預覽和匯出一致。
 */

export type WheelId = 'shadows' | 'mids' | 'highs';

export interface Wheel {
  hue: number;
  amount: number;
  lum: number;
}
export type ColorWheels = Partial<Record<WheelId, Wheel>>;

export const WHEELS: { id: WheelId; label: string; hint: string }[] = [
  { id: 'shadows', label: '陰影', hint: '畫面最暗的部分' },
  { id: 'mids', label: '中間調', hint: '大部分的膚色、景物' },
  { id: 'highs', label: '亮部', hint: '畫面最亮的部分' },
];

const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);

/** 整理：數值收斂到範圍內（色相轉成 0～360），推 0 且明暗 0 的色輪丟掉；都沒調整回傳 undefined */
export function normalizeWheels(raw: unknown): ColorWheels | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: ColorWheels = {};
  for (const { id } of WHEELS) {
    const w = (raw as ColorWheels)[id];
    if (!w || typeof w !== 'object') continue;
    const hue = ((num(w.hue, -1e6, 1e6) % 360) + 360) % 360;
    const wheel = { hue: Math.round(hue), amount: Math.round(num(w.amount, 0, 100)), lum: Math.round(num(w.lum, -100, 100)) };
    if (wheel.amount || wheel.lum) out[id] = wheel;
  }
  return Object.keys(out).length ? out : undefined;
}

/** 色相（度）換成「偏哪個方向」的紅綠藍位移，各分量在 -1～1 */
export function hueDirection(hue: number): [number, number, number] {
  const h = (((hue % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  const [r, g, b] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
  // 純色減掉它的平均，剩下的就是偏色的方向（亮度不變）
  const mean = (r + g + b) / 3;
  return [(r - mean) * 1.5, (g - mean) * 1.5, (b - mean) * 1.5];
}

/** 這個亮度的畫素分別有多少屬於陰影、中間調、亮部（加起來是 1） */
export function zoneWeights(luma: number): { shadows: number; mids: number; highs: number } {
  const l = Math.min(1, Math.max(0, luma));
  const shadows = l < 0.5 ? 1 - l * 2 : 0;
  const highs = l > 0.5 ? l * 2 - 1 : 0;
  return { shadows, mids: 1 - shadows - highs, highs };
}

const MAX_TINT = 0.22;
const MAX_LIGHT = 0.2;

export function applyWheels(rgb: [number, number, number], wheels: ColorWheels): [number, number, number] {
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const w = zoneWeights(luma);
  const out: [number, number, number] = [rgb[0], rgb[1], rgb[2]];
  for (const { id } of WHEELS) {
    const wheel = wheels[id];
    if (!wheel) continue;
    const dir = hueDirection(wheel.hue);
    const k = w[id];
    for (let c = 0; c < 3; c++) out[c] += k * ((wheel.amount / 100) * MAX_TINT * dir[c] + (wheel.lum / 100) * MAX_LIGHT);
  }
  return [Math.min(1, Math.max(0, out[0])), Math.min(1, Math.max(0, out[1])), Math.min(1, Math.max(0, out[2]))];
}
