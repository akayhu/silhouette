/**
 * 套用樣式的整理（純計算）：只套部分屬性、套到現有字幕、樣式一致性統計、
 * 新增字幕時避開已有的字幕。
 */
import type { Caption, CaptionStyle } from './types.ts';

export type StylePart = 'color' | 'position' | 'animation' | 'font' | 'shadow';
export const STYLE_PARTS: { id: StylePart; label: string; keys: (keyof CaptionStyle)[] }[] = [
  { id: 'color', label: '顏色與描邊', keys: ['color', 'stroke', 'background', 'highlight', 'emphasisColor'] },
  { id: 'font', label: '字型與大小', keys: ['font', 'size', 'bold', 'lineHeight'] },
  { id: 'position', label: '位置', keys: ['y', 'x'] },
  { id: 'animation', label: '動畫', keys: ['animation', 'animationOut'] },
  { id: 'shadow', label: '陰影', keys: ['shadow'] },
];
export const ALL_PARTS: StylePart[] = STYLE_PARTS.map((p) => p.id);
const OPTIONAL: (keyof CaptionStyle)[] = ['x', 'animationOut', 'highlight', 'shadow', 'emphasisColor', 'lineHeight'];

/** 把 src 的指定部分蓋到 base 上；replace 為真時，src 沒寫的選填屬性會被拿掉（完整樣式才用） */
export function applyParts(base: CaptionStyle, src: Partial<CaptionStyle>, parts: StylePart[], replace = false): CaptionStyle {
  const out: CaptionStyle = { ...base };
  const rec = out as unknown as Record<string, unknown>;
  const from = src as Record<string, unknown>;
  for (const p of STYLE_PARTS) {
    if (!parts.includes(p.id)) continue;
    for (const k of p.keys) {
      if (from[k] !== undefined) rec[k] = from[k];
      else if (replace && OPTIONAL.includes(k)) delete rec[k];
    }
  }
  return out;
}

export function applyStyleTo(captions: Caption[], ids: Set<string> | undefined, src: Partial<CaptionStyle>, parts: StylePart[], replace = false): { captions: Caption[]; changed: number } {
  let changed = 0;
  const next = captions.map((c) => {
    if (c.role || (ids && !ids.has(c.id))) return c;
    const style = applyParts(c.style, src, parts, replace);
    if (styleSig(style) === styleSig(c.style)) return c;
    changed++;
    return { ...c, style };
  });
  return { captions: changed ? next : captions, changed };
}

/* ---------- 一致性 ---------- */
const round = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
export function styleSig(style: Partial<CaptionStyle>): string {
  const o = style as Record<string, unknown>;
  return JSON.stringify(Object.keys(o).filter((k) => o[k] !== undefined && o[k] !== null).sort().map((k) => [k, k === 'shadow' ? JSON.stringify(o[k]) : round(o[k])]));
}
/** 這個樣式（可能只寫了一部分）是不是被字幕的樣式完全包含 */
export function styleHas(style: CaptionStyle, partial: Partial<CaptionStyle>): boolean {
  const s = style as unknown as Record<string, unknown>;
  return Object.entries(partial).every(([k, v]) => v === undefined || JSON.stringify(round(s[k])) === JSON.stringify(round(v)));
}
export interface StyleGroup { sig: string; style: CaptionStyle; count: number; ids: string[] }
export function styleGroups(captions: Caption[]): StyleGroup[] {
  const map = new Map<string, StyleGroup>();
  for (const c of captions) {
    if (c.role) continue;
    const sig = styleSig(c.style);
    const g = map.get(sig);
    if (g) { g.count++; g.ids.push(c.id); } else map.set(sig, { sig, style: c.style, count: 1, ids: [c.id] });
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}
/** 和最多句用的那款不同的句子 */
export const outlierIds = (groups: StyleGroup[]): string[] => groups.slice(1).flatMap((g) => g.ids);
/** 有幾句用到某款樣式（樣式可以只寫一部分） */
export const usageCount = (captions: Caption[], partial: Partial<CaptionStyle>): number => captions.filter((c) => !c.role && styleHas(c.style, partial)).length;
/** 這個樣式剛好是哪一款已知的樣式 */
export function nameOfStyle(style: CaptionStyle, known: { name: string; style: Partial<CaptionStyle> }[]): string | null {
  return known.find((k) => Object.keys(k.style).length > 0 && styleHas(style, k.style))?.name ?? null;
}

/* ---------- 新增字幕 ---------- */
/** 從播放頭開始放一句 length 秒的字幕；那裡已經有字幕就接在後面 */
export function placeCaption(captions: Pick<Caption, 'start' | 'end' | 'role'>[], at: number, length: number): { start: number; end: number; moved: boolean } {
  const len = Math.max(0.3, length);
  const plain = captions.filter((c) => !c.role).sort((a, b) => a.start - b.start);
  let start = Math.max(0, at);
  let moved = false;
  for (let i = 0; i < plain.length + 1; i++) {
    const hit = plain.find((c) => c.start < start + len - 1e-6 && c.end > start + 1e-6);
    if (!hit) break;
    start = hit.end; moved = true;
  }
  return { start: Math.round(start * 1000) / 1000, end: Math.round((start + len) * 1000) / 1000, moved };
}
export const sampleText = (captions: Pick<Caption, 'text' | 'role'>[], selectedText?: string): string => {
  const t = (selectedText ?? captions.find((c) => !c.role && c.text.trim())?.text ?? '字幕範例').replace(/\s+/g, ' ').trim();
  return [...t].slice(0, 10).join('');
};
