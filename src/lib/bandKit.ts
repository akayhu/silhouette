/**
 * 選色工具（純函式）：自訂色帶、預設、畫面色彩分布與建議、我的選色。
 * 色帶本身的運算在 colorBands.ts。
 */
import { BANDS, hueSat, MAX_CUSTOM_BANDS, nearestBand, normalizeHsl, type BandAdjust, type BandId, type CustomBand, type HslBands } from './colorBands.ts';

const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ZERO: BandAdjust = { h: 0, s: 0, l: 0 };
const isCustomId = (id: string) => id.startsWith('c-');

/* ---------- 讀寫單一色帶（標準或自訂） ---------- */
export function getBand(hsl: HslBands | undefined, id: string): BandAdjust & { hue?: number } {
  if (isCustomId(id)) return hsl?.custom?.find((c) => c.id === id) ?? ZERO;
  return hsl?.[id as BandId] ?? ZERO;
}
/** 改一個色帶；全 0 的標準色帶由 normalizeHsl 丟掉 */
export function setBand(hsl: HslBands | undefined, id: string, patch: Partial<BandAdjust & { hue: number }>): HslBands | undefined {
  if (isCustomId(id)) {
    const list = (hsl?.custom ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c));
    return normalizeHsl({ ...hsl, custom: list });
  }
  return normalizeHsl({ ...hsl, [id]: { ...getBand(hsl, id), ...patch } });
}
export function addCustom(hsl: HslBands | undefined, hue: number, id: string): HslBands | undefined {
  const list = hsl?.custom ?? [];
  if (list.length >= MAX_CUSTOM_BANDS) return hsl;
  const made: CustomBand = { id, hue: Math.round(((hue % 360) + 360) % 360), h: 0, s: 0, l: 0, range: 0.6 };
  // 自訂色帶一開始所有數值都是 0，標準色帶都沒調過時 normalizeHsl 仍會保留它
  return normalizeHsl({ ...hsl, custom: [...list, made] });
}
export function removeCustom(hsl: HslBands | undefined, id: string): HslBands | undefined {
  const list = (hsl?.custom ?? []).filter((c) => c.id !== id);
  const next: HslBands = { ...hsl };
  if (list.length) next.custom = list; else delete next.custom;
  return normalizeHsl(next);
}
export const newCustomId = (existing: HslBands | undefined): string => {
  const used = new Set((existing?.custom ?? []).map((c) => c.id));
  for (let i = 1; i <= MAX_CUSTOM_BANDS + 1; i++) if (!used.has(`c-${i}`)) return `c-${i}`;
  return `c-${Date.now() % 10000}`;
};
export const customLabel = (id: string) => `自訂 ${id.slice(2)}`;

/** 只留一個色帶有顏色（標準或自訂），其餘飽和度壓到 -100，給「看這個色影響哪裡」用 */
export function isolateBand(hsl: HslBands | undefined, id: string): HslBands {
  const next: HslBands = { ...hsl };
  for (const b of BANDS) next[b.id] = { ...(hsl?.[b.id] ?? ZERO), s: b.id === id ? 0 : -100 };
  if (hsl?.custom) next.custom = hsl.custom.map((c) => ({ ...c, s: c.id === id ? 0 : -100 }));
  return next;
}

/** 色相滑桿旁的預覽條：從這個色帶中心往左右各轉 40 度的色相列表，以及目前設定落在條上的位置（0～1） */
export function hueStrip(center: number, h: number, n = 9): { hues: number[]; at: number; result: number } {
  const hues = Array.from({ length: n }, (_, i) => (((center - 40 + (80 * i) / (n - 1)) % 360) + 360) % 360);
  return { hues, at: (clampN(h, -100, 100) + 100) / 200, result: (((center + (h * 40) / 100) % 360) + 360) % 360 };
}

/* ---------- 畫面色彩分布 ---------- */
export interface BandStat { share: number; sat: number; hue: number }
export interface FrameBands { bands: Record<BandId, BandStat>; chromaFrac: number; skin: { share: number; hue: number } }
/** 分析一張畫面（RGBA）：有顏色的像素各歸到最近的色帶，算佔比、平均飽和度、平均色相；順便估膚色的平均色相 */
export function bandStats(data: ArrayLike<number>, step = 4): FrameBands {
  const acc = Object.fromEntries(BANDS.map((b) => [b.id, { n: 0, sat: 0, sin: 0, cos: 0 }])) as Record<BandId, { n: number; sat: number; sin: number; cos: number }>;
  let total = 0, chroma = 0, skinN = 0, skinSin = 0, skinCos = 0;
  for (let i = 0; i + 3 < data.length; i += 4 * step) {
    if (data[i + 3] === 0) continue;
    total++;
    const { hue, sat, light } = hueSat(data[i], data[i + 1], data[i + 2]);
    if (sat < 0.12 || light < 0.06 || light > 0.96) continue;
    chroma++;
    const a = acc[nearestBand(hue)];
    a.n++; a.sat += sat; a.sin += Math.sin((hue * Math.PI) / 180); a.cos += Math.cos((hue * Math.PI) / 180);
    if (hue >= 5 && hue <= 50 && sat >= 0.2 && sat <= 0.75 && light >= 0.25 && light <= 0.82) { skinN++; skinSin += Math.sin((hue * Math.PI) / 180); skinCos += Math.cos((hue * Math.PI) / 180); }
  }
  const avgHue = (s: number, c: number) => ((Math.atan2(s, c) * 180) / Math.PI + 360) % 360;
  const bands = Object.fromEntries(BANDS.map((b) => { const a = acc[b.id]; return [b.id, { share: chroma ? a.n / chroma : 0, sat: a.n ? a.sat / a.n : 0, hue: a.n ? avgHue(a.sin, a.cos) : b.hue }]; })) as Record<BandId, BandStat>;
  return { bands, chromaFrac: total ? chroma / total : 0, skin: { share: total ? skinN / total : 0, hue: skinN ? avgHue(skinSin, skinCos) : 30 } };
}

/* ---------- 建議 ---------- */
export interface BandSuggestion { patch: Partial<Record<BandId, { h?: number; s?: number; l?: number }>>; reasons: string[] }
/** 只給建議：很鮮豔又佔不少畫面的色帶建議收一點飽和度；膚色偏紅或偏黃綠建議轉一點色相 */
export function suggestBands(f: FrameBands): BandSuggestion {
  const patch: BandSuggestion['patch'] = {};
  const reasons: string[] = [];
  for (const b of BANDS) {
    const s = f.bands[b.id];
    if (s.share >= 0.05 && s.sat >= 0.8 && f.chromaFrac > 0.1) {
      patch[b.id] = { ...patch[b.id], s: -20 };
      reasons.push(`${b.label}色很鮮豔（平均飽和 ${Math.round(s.sat * 100)}%、佔有顏色的畫面 ${Math.round(s.share * 100)}%），飽和度 −20`);
    }
  }
  if (f.skin.share >= 0.03) {
    if (f.skin.hue < 14) {
      for (const id of ['red', 'orange'] as BandId[]) patch[id] = { ...patch[id], h: 10 };
      reasons.push(`膚色偏紅（平均色相 ${Math.round(f.skin.hue)}°），紅、橙色相 +10`);
    } else if (f.skin.hue > 38) {
      for (const id of ['orange', 'yellow'] as BandId[]) patch[id] = { ...patch[id], h: -10 };
      reasons.push(`膚色偏黃綠（平均色相 ${Math.round(f.skin.hue)}°），橙、黃色相 −10`);
    }
  }
  return { patch, reasons };
}
/** 把建議加到目前的選色上 */
export function applyBandSuggestion(hsl: HslBands | undefined, sug: BandSuggestion): HslBands | undefined {
  let next = hsl;
  for (const [id, p] of Object.entries(sug.patch) as [BandId, { h?: number; s?: number; l?: number }][]) {
    const cur = getBand(next, id);
    next = setBand(next, id, { h: cur.h + (p.h ?? 0), s: cur.s + (p.s ?? 0), l: cur.l + (p.l ?? 0) });
  }
  return next;
}

/* ---------- 預設 ---------- */
export interface BandPreset { id: string; label: string; hint: string; hsl: HslBands }
export const BAND_PRESETS: BandPreset[] = [
  { id: 'skin-soft', label: '膚色柔和', hint: '紅、橙色飽和度收一點、亮一點', hsl: { red: { h: 0, s: -10, l: 6 }, orange: { h: 0, s: -12, l: 6 } } },
  { id: 'blue-sky', label: '藍天加深', hint: '藍、青更鮮更深', hsl: { blue: { h: 0, s: 30, l: -15 }, cyan: { h: 0, s: 15, l: -8 } } },
  { id: 'green-fresh', label: '草地鮮綠', hint: '綠更鮮、偏黃綠一點', hsl: { green: { h: -8, s: 30, l: 5 }, yellow: { h: 0, s: 10, l: 0 } } },
  { id: 'teal-orange', label: '青橙配色', hint: '膚色暖、背景偏青', hsl: { orange: { h: 0, s: 15, l: 0 }, cyan: { h: 0, s: 25, l: 0 }, blue: { h: -20, s: 10, l: -5 } } },
  { id: 'autumn', label: '秋色', hint: '綠轉黃、暖色更濃', hsl: { green: { h: -35, s: -10, l: 0 }, yellow: { h: 0, s: 25, l: 0 }, orange: { h: 0, s: 20, l: 0 }, red: { h: 0, s: 10, l: 0 } } },
  { id: 'muted', label: '低飽和質感', hint: '除了膚色，其他顏色都收一點', hsl: { red: { h: 0, s: -25, l: 0 }, yellow: { h: 0, s: -25, l: 0 }, green: { h: 0, s: -25, l: 0 }, cyan: { h: 0, s: -25, l: 0 }, blue: { h: 0, s: -25, l: 0 }, purple: { h: 0, s: -25, l: 0 }, magenta: { h: 0, s: -25, l: 0 }, orange: { h: 0, s: -10, l: 0 } } },
  { id: 'pastel', label: '粉嫩', hint: '洋紅、紅、紫變亮變柔', hsl: { magenta: { h: 0, s: -15, l: 15 }, red: { h: 0, s: -12, l: 10 }, purple: { h: 0, s: -10, l: 10 } } },
  { id: 'sunset', label: '夕陽', hint: '橙黃更濃，藍更深', hsl: { orange: { h: 0, s: 30, l: 0 }, yellow: { h: -10, s: 20, l: 0 }, red: { h: 0, s: 15, l: 0 }, blue: { h: 0, s: 10, l: -12 } } },
];
/** 套預設：預設裡有的色帶取代，沒有的保留；自訂色帶與敏感度不動 */
export function applyBandPreset(current: HslBands | undefined, preset: HslBands): HslBands | undefined {
  return normalizeHsl({ ...current, ...structuredClone(preset) });
}

/* ---------- 我的選色 ---------- */
export interface MyBands { id: string; name: string; hsl: HslBands }
export const MAX_MY_BANDS = 20;
export function makeMyBands(name: string, hsl: HslBands | undefined, id: string): MyBands | null {
  const n = normalizeHsl(hsl);
  const nm = name.trim().slice(0, 16);
  return n && nm ? { id, name: nm, hsl: n } : null;
}
export function parseMyBands(raw: string | null | undefined): MyBands[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    const list = Array.isArray(v) ? v : Array.isArray(v?.bands) ? v.bands : [];
    return list.flatMap((m: unknown) => {
      if (!m || typeof m !== 'object') return [];
      const { id, name, hsl } = m as Record<string, unknown>;
      const made = typeof id === 'string' ? makeMyBands(String(name ?? ''), hsl as HslBands, id) : null;
      return made ? [made] : [];
    }).slice(0, MAX_MY_BANDS);
  } catch { return []; }
}
export const exportMyBands = (list: MyBands[]) => JSON.stringify({ app: 'silhouette', kind: 'bands', bands: list }, null, 1);
export function importMyBands(raw: string, existing: MyBands[], newId: () => string): { list: MyBands[]; added: number } {
  const names = new Set(existing.map((m) => m.name));
  const fresh = parseMyBands(raw).slice(0, Math.max(0, MAX_MY_BANDS - existing.length)).map((m) => { let name = m.name; if (names.has(name)) name = `${name.slice(0, 11)}（匯入）`; names.add(name); return { ...m, id: newId(), name }; });
  return { list: [...fresh, ...existing], added: fresh.length };
}
