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

/** 選色整體縮放：每個色帶的色相、飽和度、明度乘上 k（自訂色帶一起，範圍與敏感度不變） */
export function scaleHslSet(hsl: NonNullable<ClipFilter['hsl']>, k: number): NonNullable<ClipFilter['hsl']> {
  const sc = <T extends { h: number; s: number; l: number }>(v: T): T => ({ ...v, h: clamp(v.h * k, -100, 100), s: clamp(v.s * k, -100, 100), l: clamp(v.l * k, -100, 100) });
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(hsl)) {
    if (key === 'custom' && Array.isArray(v)) out.custom = v.map((c) => sc(c));
    else if (v && typeof v === 'object' && !Array.isArray(v)) out[key] = sc(v as { h: number; s: number; l: number });
    else out[key] = v;
  }
  return out as NonNullable<ClipFilter['hsl']>;
}

/** 曲線整體縮放：每個點的 y 往對角線（原樣）靠近或離開，k=1 原樣、0 = 沒調曲線、2 = 加倍 */
export function scaleCurveSet(curves: NonNullable<ClipFilter['curves']>, k: number): NonNullable<ClipFilter['curves']> {
  return Object.fromEntries(Object.entries(curves).map(([ch, pts]) => [ch, (pts ?? []).map((p) => ({ x: p.x, y: clamp(p.x + (p.y - p.x) * k, 0, 1) }))]));
}

/* ---------- 整體縮放 ---------- */
/** adjustScale（0～200，預設 100）把所有調整滑桿按比例縮放；回傳新物件並拿掉 adjustScale，所以重複呼叫不會重複縮放 */
export function scaleAdjust(f: ClipFilter): ClipFilter;
export function scaleAdjust(f: ClipFilter | undefined): ClipFilter | undefined;
export function scaleAdjust(f: ClipFilter | undefined): ClipFilter | undefined {
  if (f && f.curveScale !== undefined) {
    const { curveScale, ...r } = f;
    const k = clamp(curveScale, 0, 200) / 100;
    const next = { ...r } as ClipFilter;
    if (r.curves) next.curves = scaleCurveSet(r.curves, k);
    f = next;
  }
  if (f && f.hslScale !== undefined) {
    const { hslScale, ...r } = f;
    const next = { ...r } as ClipFilter;
    if (r.hsl) next.hsl = scaleHslSet(r.hsl, clamp(hslScale, 0, 200) / 100);
    f = next;
  }
  if (!f || f.adjustScale === undefined) return f;
  const { adjustScale, scaleLook, ...rest } = f;
  const k = clamp(adjustScale, 0, 200) / 100;
  if (k === 1) return rest as ClipFilter;
  const out = { ...rest } as unknown as Record<string, unknown>;
  for (const key of ADJUST_KEYS) {
    const v = adjustValue(f, key);
    if (!v) continue;
    const n = clampAdjust(key, v * k);
    if (n === 0 && !REQUIRED.has(key)) delete out[key]; else out[key] = n;
  }
  if (scaleLook) {
    if (f.curves) out.curves = Object.fromEntries(Object.entries(f.curves).map(([ch, pts]) => [ch, (pts ?? []).map((p) => ({ x: p.x, y: clamp(p.x + (p.y - p.x) * k, 0, 1) }))]));
    if (f.hsl) out.hsl = scaleHslSet(f.hsl, k);
    if (f.wheels) out.wheels = Object.fromEntries(Object.entries(f.wheels).map(([w, v]) => [w, { hue: v.hue, amount: clamp(v.amount * k, 0, 100), lum: clamp(v.lum * k, -100, 100) }]));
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
export function autoAdjust(h: HistLike, opts?: { targetLuma?: number }): AutoSuggestion {
  const values: Partial<Record<AdjustKey, number>> = {};
  const reasons: string[] = [];
  const m = mean(h.l);
  if (m < 1) return { values, reasons };
  const stops = Math.log2(clamp(opts?.targetLuma ?? 118, 60, 180) / m) * 0.7;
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

/* ---------- 疊加預設組合 ---------- */
/** 疊加：把預設組合（乘上強度）加到目前的調整上，不清掉原本的 */
export const addAdjustPreset = (f: ClipFilter, values: Partial<Record<AdjustKey, number>>, k = 1): ClipFilter => {
  const scaled: Partial<Record<AdjustKey, number>> = {};
  for (const key of ADJUST_KEYS) if (values[key]) scaled[key] = round(values[key]! * k);
  return applySuggestion(f, scaled);
};

/* ---------- 我的調整預設管理 ---------- */
export const renameMy = (list: MyAdjust[], id: string, name: string): MyAdjust[] => { const n = name.trim().slice(0, 16); return n ? list.map((m) => (m.id === id ? { ...m, name: n } : m)) : list; };
export function overwriteMy(list: MyAdjust[], id: string, f: ClipFilter | undefined): MyAdjust[] {
  const values = captureAdjust(f);
  return Object.keys(values).length ? list.map((m) => (m.id === id ? { ...m, values } : m)) : list;
}
export const exportMy = (list: MyAdjust[]): string => JSON.stringify({ app: 'silhouette', kind: 'adjusts', adjusts: list }, null, 1);
export function importMy(raw: string, existing: MyAdjust[], newId: () => string): { list: MyAdjust[]; added: number } {
  let arr: unknown;
  try { const v = JSON.parse(raw); arr = Array.isArray(v) ? v : v?.adjusts; } catch { return { list: existing, added: 0 }; }
  const names = new Set(existing.map((m) => m.name));
  const fresh = parseMyAdjusts(JSON.stringify(arr ?? [])).slice(0, Math.max(0, 30 - existing.length)).map((m) => { let name = m.name; if (names.has(name)) name = `${name.slice(0, 11)}（匯入）`; names.add(name); return { ...m, id: newId(), name }; });
  return { list: [...fresh, ...existing], added: fresh.length };
}

/* ---------- 多點自動調整 ---------- */
export const mergeHists = (list: HistLike[]): HistLike => {
  const sum = (k: keyof HistLike) => Array.from({ length: 256 }, (_, i) => list.reduce((a, h) => a + (h[k][i] ?? 0), 0));
  return { l: sum('l'), r: sum('r'), b: sum('b') };
};
export const meanLuma = (h: HistLike) => mean(h.l);

/* ---------- 直方圖上拖黑點、白點 ---------- */
/** 直方圖橫軸 0～1 ↔ 黑點、白點滑桿（正值＝往內壓，最多到 0.2／0.8 的位置） */
export const blackFromX = (x: number) => round(clamp(x / 0.2, 0, 1) * 100);
export const whiteFromX = (x: number) => round(clamp((1 - x) / 0.2, 0, 1) * 100);
export const xFromBlack = (bp: number) => (Math.max(0, bp) / 100) * 0.2;
export const xFromWhite = (wp: number) => 1 - (Math.max(0, wp) / 100) * 0.2;

/* ---------- 調整關鍵影格（隨時間變化） ---------- */
export interface KfPoint { t: number; v: number }
export type AdjustKf = Partial<Record<AdjustKey, KfPoint[]>>;
export const MAX_KF = 12;
export function normalizeKf(raw: unknown): AdjustKf | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: AdjustKf = {};
  for (const k of ADJUST_KEYS) {
    const list = (raw as Record<string, unknown>)[k];
    if (!Array.isArray(list)) continue;
    const pts = list.filter((p): p is KfPoint => !!p && Number.isFinite((p as KfPoint).t) && Number.isFinite((p as KfPoint).v)).map((p) => ({ t: Math.max(0, Math.round(p.t * 100) / 100), v: clampAdjust(k, p.v) })).sort((a, b) => a.t - b.t);
    const dedup: KfPoint[] = [];
    for (const p of pts) { if (dedup.length && p.t - dedup[dedup.length - 1].t < 0.05) dedup[dedup.length - 1] = p; else dedup.push(p); }
    if (dedup.length) out[k] = dedup.slice(0, MAX_KF);
  }
  return Object.keys(out).length ? out : undefined;
}
export function addKf(kf: AdjustKf | undefined, key: AdjustKey, t: number, v: number): AdjustKf {
  return normalizeKf({ ...kf, [key]: [...(kf?.[key] ?? []), { t, v }] }) ?? {};
}
export function removeKf(kf: AdjustKf | undefined, key: AdjustKey, index: number): AdjustKf | undefined {
  const list = (kf?.[key] ?? []).filter((_, i) => i !== index);
  const next = { ...kf, [key]: list };
  if (!list.length) delete next[key];
  return Object.keys(next).length ? next : undefined;
}
/** 第 t 秒（素材秒數）的值：兩點之間線性；第一點之前、最後一點之後維持端點的值 */
export function kfValue(pts: KfPoint[], t: number): number {
  if (!pts.length) return 0;
  if (t <= pts[0].t) return pts[0].v;
  for (let i = 1; i < pts.length; i++) if (t <= pts[i].t) { const a = pts[i - 1], b = pts[i]; return a.v + ((b.v - a.v) * (t - a.t)) / Math.max(1e-6, b.t - a.t); }
  return pts[pts.length - 1].v;
}
/** 把有關鍵影格的滑桿換成這一刻的值（取整數，調色表才不會每格重烤）；沒有關鍵影格就原樣回傳 */
export function applyKf(f: ClipFilter, t: number): ClipFilter {
  const kf = normalizeKf(f.adjustKf);
  if (!kf) return f;
  let out = f;
  for (const k of Object.keys(kf) as AdjustKey[]) out = setAdjust(out, k, kfValue(kf[k]!, t));
  return out;
}

/* ---------- 局部調整（漸層範圍） ---------- */
export interface LocalAdjust { shape: 'linear' | 'radial'; x: number; y: number; angle: number; size: number; feather: number; invert?: boolean; exposure: number; contrast: number; saturation: number }
export const DEFAULT_LOCAL: LocalAdjust = { shape: 'linear', x: 0.5, y: 0.4, angle: 0, size: 0.4, feather: 0.5, exposure: -30, contrast: 0, saturation: 0 };
export function normalizeLocal(raw: unknown): LocalAdjust | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
  const out: LocalAdjust = {
    shape: r.shape === 'radial' ? 'radial' : 'linear',
    x: n(r.x, 0, 1, 0.5), y: n(r.y, 0, 1, 0.4), angle: n(r.angle, -180, 180, 0), size: n(r.size, 0.05, 1, 0.4), feather: n(r.feather, 0.02, 1, 0.5),
    exposure: round(n(r.exposure, -100, 100, 0)), contrast: round(n(r.contrast, -50, 50, 0)), saturation: round(n(r.saturation, -50, 50, 0)),
  };
  if (r.invert) out.invert = true;
  return out.exposure || out.contrast || out.saturation ? out : undefined;
}
/** 局部範圍裡要多套的 CSS 濾鏡（曝光是 ±2 級） */
export const localCss = (l: LocalAdjust) => [l.exposure ? `brightness(${Math.pow(2, l.exposure / 50).toFixed(3)})` : '', l.contrast ? `contrast(${(1 + l.contrast / 100).toFixed(3)})` : '', l.saturation ? `saturate(${(1 + l.saturation / 100).toFixed(3)})` : ''].filter(Boolean).join(' ');
export type MaskSpec = { kind: 'linear'; x0: number; y0: number; x1: number; y1: number; a0: number; a1: number } | { kind: 'radial'; cx: number; cy: number; r0: number; r1: number; a0: number; a1: number };
/** 範圍的漸層：a0 是起點的不透明度、a1 是終點的；線性角度 0＝線以上是範圍，90＝線的右側是範圍 */
export function localMask(l: LocalAdjust, w: number, h: number): MaskSpec {
  const inv = !!l.invert;
  if (l.shape === 'radial') {
    const r1 = l.size * Math.min(w, h);
    return { kind: 'radial', cx: l.x * w, cy: l.y * h, r0: r1 * (1 - l.feather), r1, a0: inv ? 0 : 1, a1: inv ? 1 : 0 };
  }
  const a = (l.angle * Math.PI) / 180;
  const nx = Math.sin(a), ny = Math.cos(a);
  const half = Math.max(0.01, l.feather) * Math.hypot(w, h) * 0.25;
  const cx = l.x * w, cy = l.y * h;
  return { kind: 'linear', x0: cx - nx * half, y0: cy - ny * half, x1: cx + nx * half, y1: cy + ny * half, a0: inv ? 0 : 1, a1: inv ? 1 : 0 };
}
/** 某個位置的範圍強度 0～1（和畫布漸層一樣的算法；給測試與提示用） */
export function maskAlpha(m: MaskSpec, px: number, py: number): number {
  let t: number;
  if (m.kind === 'linear') { const dx = m.x1 - m.x0, dy = m.y1 - m.y0; t = ((px - m.x0) * dx + (py - m.y0) * dy) / Math.max(1e-9, dx * dx + dy * dy); }
  else t = (Math.hypot(px - m.cx, py - m.cy) - m.r0) / Math.max(1e-9, m.r1 - m.r0);
  t = clamp(t, 0, 1);
  return m.a0 + (m.a1 - m.a0) * t;
}
