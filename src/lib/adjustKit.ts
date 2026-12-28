/** 濾鏡「調整」分頁的整理（純計算）：滑桿定義與分組、重設、預設組合、整體縮放、自動調整建議、單色像素運算（自然飽和度、去霧）、調整歷程 */
import type { ClipFilter } from './filters.ts';

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));
const round = (n: number) => Math.round(n);

export type AdjustKey = 'exposure' | 'highlights' | 'shadows' | 'blackPoint' | 'whitePoint' | 'brightness' | 'contrast' | 'dehaze'
  | 'saturation' | 'vibrance' | 'temperature' | 'tint' | 'hueShift'
  | 'clarity' | 'sharpen' | 'fadeAdj' | 'vignette' | 'vignetteSize' | 'grain' | 'grainSize';
export interface AdjustDef { key: AdjustKey; label: string; min: number; max: number; group: 'light' | 'color' | 'effect'; /** 預設值（有些滑桿從 0 開始，有些是「預設」） */ format?: (v: number) => string }
export const GROUPS: { id: AdjustDef['group']; label: string }[] = [{ id: 'light', label: '光線' }, { id: 'color', label: '顏色' }, { id: 'effect', label: '質感與效果' }];
export const ADJUST_DEFS: AdjustDef[] = [
  { key: 'exposure', label: '曝光', min: -100, max: 100, group: 'light', format: (v) => (v === 0 ? '0' : `${v > 0 ? '+' : ''}${(v / 50).toFixed(1)} 級`) },
  { key: 'highlights', label: '亮部', min: -100, max: 100, group: 'light' },
  { key: 'shadows', label: '陰影', min: -100, max: 100, group: 'light' },
  { key: 'whitePoint', label: '白點', min: -100, max: 100, group: 'light' },
  { key: 'blackPoint', label: '黑點', min: -100, max: 100, group: 'light' },
  { key: 'brightness', label: '亮度', min: -50, max: 50, group: 'light' },
  { key: 'contrast', label: '對比', min: -50, max: 50, group: 'light' },
  { key: 'dehaze', label: '去霧', min: -100, max: 100, group: 'light' },
  { key: 'saturation', label: '飽和度', min: -50, max: 50, group: 'color' },
  { key: 'vibrance', label: '自然飽和度', min: -100, max: 100, group: 'color' },
  { key: 'temperature', label: '色溫', min: -50, max: 50, group: 'color', format: (v) => (v === 0 ? '0' : v > 0 ? `暖 ${v}` : `冷 ${-v}`) },
  { key: 'tint', label: '色調', min: -50, max: 50, group: 'color', format: (v) => (v === 0 ? '0' : v > 0 ? `洋紅 ${v}` : `綠 ${-v}`) },
  { key: 'hueShift', label: '色相', min: -45, max: 45, group: 'color', format: (v) => (v === 0 ? '0' : `${v > 0 ? '+' : ''}${v}°`) },
  { key: 'clarity', label: '清晰度', min: 0, max: 100, group: 'effect' },
  { key: 'sharpen', label: '銳化', min: 0, max: 100, group: 'effect' },
  { key: 'fadeAdj', label: '霧面', min: 0, max: 100, group: 'effect' },
  { key: 'vignette', label: '暗角', min: 0, max: 100, group: 'effect' },
  { key: 'vignetteSize', label: '暗角範圍', min: -50, max: 50, group: 'effect', format: (v) => (v === 0 ? '預設' : v > 0 ? `縮小 ${v}` : `放大 ${-v}`) },
  { key: 'grain', label: '顆粒', min: 0, max: 100, group: 'effect' },
  { key: 'grainSize', label: '顆粒粗細', min: 0, max: 100, group: 'effect', format: (v) => (v === 0 ? '預設' : `${v}`) },
];
export const ADJUST_KEYS = ADJUST_DEFS.map((d) => d.key);
const REQUIRED = new Set<AdjustKey>(['brightness', 'contrast', 'saturation', 'temperature', 'vignette', 'grain']);
const defOf = (k: AdjustKey) => ADJUST_DEFS.find((d) => d.key === k)!;
export const clampAdjust = (k: AdjustKey, v: number) => { const d = defOf(k); return round(clamp(v, d.min, d.max)); };

export const adjustValue = (f: Partial<ClipFilter> | undefined, k: AdjustKey): number => (f?.[k] as number | undefined) ?? 0;
/** 動過的滑桿（值不是 0） */
export const modifiedKeys = (f: Partial<ClipFilter> | undefined): AdjustKey[] => ADJUST_KEYS.filter((k) => adjustValue(f, k) !== 0);
/** 設定某一條；回到 0 時把非必填欄位拿掉，保持資料乾淨 */
export function setAdjust(f: ClipFilter, k: AdjustKey, v: number): ClipFilter {
  const n = clampAdjust(k, v);
  const out = { ...f } as unknown as Record<string, unknown>;
  if (n === 0 && !REQUIRED.has(k)) delete out[k]; else out[k] = n;
  return out as unknown as ClipFilter;
}
export const resetKeys = (f: ClipFilter, keys: AdjustKey[]): ClipFilter => keys.reduce((acc, k) => setAdjust(acc, k, 0), f);

/* ---------- 整體縮放 ---------- */
/** adjustScale（0～200，預設 100）把所有調整滑桿按比例縮放；回傳新物件並拿掉 adjustScale，所以重複呼叫不會重複縮放 */
export function scaleAdjust(f: ClipFilter): ClipFilter;
export function scaleAdjust(f: ClipFilter | undefined): ClipFilter | undefined;
export function scaleAdjust(f: ClipFilter | undefined): ClipFilter | undefined {
  if (!f || f.adjustScale === undefined) return f;
  const { adjustScale, ...rest } = f;
  const k = clamp(adjustScale, 0, 200) / 100;
  if (k === 1) return rest as ClipFilter;
  const out = { ...rest } as unknown as Record<string, unknown>;
  for (const key of ADJUST_KEYS) {
    const v = adjustValue(f, key);
    if (!v) continue;
    const n = clampAdjust(key, v * k);
    if (n === 0 && !REQUIRED.has(key)) delete out[key]; else out[key] = n;
  }
  return out as unknown as ClipFilter;
}

/* ---------- 預設組合 ---------- */
export type AdjustPreset = { id: string; name: string; hint: string; values: Partial<Record<AdjustKey, number>> };
export const ADJUST_PRESETS: AdjustPreset[] = [
  { id: 'lift', name: '提亮暗部', hint: '逆光、室內偏暗', values: { shadows: 45, exposure: 8, blackPoint: -15 } },
  { id: 'crisp', name: '通透', hint: '灰濛濛的畫面', values: { dehaze: 35, contrast: 10, clarity: 25, vibrance: 20 } },
  { id: 'soft', name: '柔和', hint: '人像、日常', values: { contrast: -12, highlights: -20, clarity: 0, fadeAdj: 12, vibrance: 10 } },
  { id: 'rich', name: '濃郁', hint: '美食、花卉', values: { vibrance: 45, contrast: 12, shadows: -10, saturation: 8 } },
  { id: 'warmglow', name: '暖光', hint: '黃昏、咖啡廳', values: { temperature: 18, tint: 6, highlights: -15, vignette: 15 } },
  { id: 'coolclean', name: '冷冽', hint: '冬天、科技感', values: { temperature: -18, contrast: 8, vibrance: -10, whitePoint: 10 } },
  { id: 'dramatic', name: '戲劇', hint: '風景、建築', values: { contrast: 25, clarity: 45, shadows: -20, highlights: -25, vignette: 25, dehaze: 15 } },
  { id: 'dreamy', name: '夢幻', hint: '花、逆光人像', values: { highlights: 25, fadeAdj: 25, contrast: -15, hueShift: -4, clarity: 0, vibrance: 15 } },
];
/** 套上預設組合：先把全部調整歸零再放上去（強度 k 0～1 縮放每一條）；不碰濾鏡、曲線、色輪 */
export function applyAdjustPreset(f: ClipFilter, values: Partial<Record<AdjustKey, number>>, k = 1): ClipFilter {
  let out = resetKeys(f, ADJUST_KEYS);
  for (const key of ADJUST_KEYS) if (values[key]) out = setAdjust(out, key, values[key]! * k);
  return out;
}
/** 只取調整滑桿的值（存成自己的預設用） */
export function captureAdjust(f: ClipFilter | undefined): Partial<Record<AdjustKey, number>> {
  const out: Partial<Record<AdjustKey, number>> = {};
  for (const k of modifiedKeys(f)) out[k] = adjustValue(f, k);
  return out;
}
export interface MyAdjust { id: string; name: string; values: Partial<Record<AdjustKey, number>> }
export function makeMyAdjust(id: string, name: string, f: ClipFilter | undefined): MyAdjust | null {
  const values = captureAdjust(f);
  return Object.keys(values).length ? { id, name: name.trim().slice(0, 16) || '我的調整', values } : null;
}
export function parseMyAdjusts(raw: string | null): MyAdjust[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string' && m.values && typeof m.values === 'object').slice(0, 30).map((m) => {
      const values: Partial<Record<AdjustKey, number>> = {};
      for (const k of ADJUST_KEYS) if (Number.isFinite(m.values[k]) && m.values[k] !== 0) values[k] = clampAdjust(k, m.values[k]);
      return { id: m.id, name: String(m.name).slice(0, 16), values };
    }).filter((m) => Object.keys(m.values).length);
  } catch { return []; }
}

/* ---------- 自動調整建議 ---------- */
export interface HistLike { l: ArrayLike<number>; r: ArrayLike<number>; b: ArrayLike<number> }
export interface AutoSuggestion { values: Partial<Record<AdjustKey, number>>; reasons: string[] }
const pct = (h: ArrayLike<number>, q: number) => { let total = 0; for (let i = 0; i < 256; i++) total += h[i]; let acc = 0; for (let i = 0; i < 256; i++) { acc += h[i]; if (acc >= total * q) return i; } return 255; };
const mean = (h: ArrayLike<number>) => { let t = 0, s = 0; for (let i = 0; i < 256; i++) { t += h[i]; s += h[i] * i; } return t ? s / t : 0; };
const frac = (h: ArrayLike<number>, from: number, to: number) => { let t = 0, s = 0; for (let i = 0; i < 256; i++) { t += h[i]; if (i >= from && i <= to) s += h[i]; } return t ? s / t : 0; };
/** 看亮度與紅藍分布，建議曝光、對比、亮部、陰影、色溫；只給建議值，不直接改。畫面已經很正常就回傳空 */
export function autoAdjust(h: HistLike): AutoSuggestion {
  const values: Partial<Record<AdjustKey, number>> = {};
  const reasons: string[] = [];
  const m = mean(h.l);
  if (m < 1) return { values, reasons };
  const stops = Math.log2(118 / m) * 0.7;
  const exposure = round(clamp(stops * 50, -60, 60));
  if (Math.abs(exposure) >= 8) { values.exposure = exposure; reasons.push(m < 100 ? '整體偏暗，提高曝光' : '整體偏亮，降低曝光'); }
  const spread = pct(h.l, 0.98) - pct(h.l, 0.02);
  const contrast = round(clamp((200 / Math.max(40, spread) - 1) * 60, -25, 35));
  if (Math.abs(contrast) >= 6) { values.contrast = contrast; reasons.push(spread < 190 ? '明暗層次偏平，加一點對比' : '明暗反差過大，降一點對比'); }
  if (frac(h.l, 240, 255) > 0.05) { values.highlights = -30; reasons.push('亮部有一小塊接近爆掉，壓一下亮部'); }
  if (frac(h.l, 0, 15) > 0.15) { values.shadows = 30; reasons.push('暗部有一大塊黑掉，提亮陰影'); }
  const warmth = mean(h.r) - mean(h.b);
  if (Math.abs(warmth) > 25) { values.temperature = round(clamp(-warmth / 5, -20, 20)); reasons.push(warmth > 0 ? '整體偏黃，拉冷一點' : '整體偏藍，拉暖一點'); }
  return { values, reasons };
}
/** 把建議值加到目前的調整上（不超過範圍） */
export function applySuggestion(f: ClipFilter, values: Partial<Record<AdjustKey, number>>): ClipFilter {
  let out = f;
  for (const k of Object.keys(values) as AdjustKey[]) out = setAdjust(out, k, adjustValue(f, k) + (values[k] ?? 0));
  return out;
}

/* ---------- 單色像素運算（烘進調色表） ---------- */
/** 自然飽和度 v（-1～1）：越不飽和的顏色補得越多，已經很艷的幾乎不動 */
export function vibranceRgb(rgb: [number, number, number], v: number): [number, number, number] {
  if (!v) return rgb;
  const [r, g, b] = rgb;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const s = mx ? (mx - mn) / mx : 0;
  const k = 1 + v * (1 - s) * 0.9;
  const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [clamp(gray + (r - gray) * k, 0, 1), clamp(gray + (g - gray) * k, 0, 1), clamp(gray + (b - gray) * k, 0, 1)];
}
/** 去霧 d（-1～1）：正值去掉蒙在整個畫面上的那層灰（依最暗的那個色版估計），負值加一層霧 */
export function dehazeRgb(rgb: [number, number, number], d: number): [number, number, number] {
  if (!d) return rgb;
  if (d > 0) {
    const veil = Math.min(...rgb) * d * 0.35;
    return rgb.map((c) => clamp((c - veil) / (1 - veil), 0, 1)) as [number, number, number];
  }
  const h = -d * 0.3;
  return rgb.map((c) => c * (1 - h) + 0.8 * h) as [number, number, number];
}
export const hasPixelAdjust = (f: Partial<ClipFilter> | undefined) => !!(f?.vibrance || f?.dehaze);

/* ---------- 調整歷程 ---------- */
export interface HistEntry { key: AdjustKey; from: number; to: number }
/** 連續調同一條只留一筆（from 取最早的）；調回原值就整筆拿掉；最多 12 筆 */
export function pushHistory(list: HistEntry[], key: AdjustKey, from: number, to: number): HistEntry[] {
  const i = list.findIndex((e) => e.key === key);
  const rest = list.filter((e) => e.key !== key);
  const first = i >= 0 ? list[i].from : from;
  if (first === to) return rest;
  return [{ key, from: first, to }, ...rest].slice(0, 12);
}
export const dropHistory = (list: HistEntry[], key: AdjustKey) => list.filter((e) => e.key !== key);
