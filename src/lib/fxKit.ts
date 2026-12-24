/** 畫面特效的整理（純計算）：加入前設定、特效組合、套用範圍、閃光安全提醒、清單與批次修改 */
import type { ScreenEffectKind, StickerItem } from './types.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));
/** 閃光類本來就是瞬間的，不淡入淡出 */
export const INSTANT_FX: ScreenEffectKind[] = ['flash', 'strobe', 'rgbflash', 'invert'];
export const FX_LENGTHS = [1, 2, 4, 8];
export interface FxOpts { strength: number; length: number; fade: number }
export const DEFAULT_FX_OPTS: FxOpts = { strength: 60, length: 2, fade: 0.2 };

export function fxItem(kind: ScreenEffectKind, o: FxOpts, start: number, id: string, over: Partial<StickerItem['effect'] & object> = {}): StickerItem {
  const length = clamp(o.length, 0.2, 600);
  const fade = INSTANT_FX.includes(kind) ? {} : { fadeIn: r3(Math.min(clamp(o.fade, 0, 2), length / 2)), fadeOut: r3(Math.min(clamp(o.fade, 0, 2), length / 2)) };
  return { id, stickerId: `fx:${kind}`, effect: { kind, strength: clamp(Math.round(o.strength), 10, 100), ...fade, ...over }, start: r3(Math.max(0, start)), end: r3(Math.max(0, start) + length), x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' };
}

/* ---------- 組合 ---------- */
export interface FxCombo { id: string; name: string; parts: { kind: ScreenEffectKind; strength: number }[] }
export const FX_COMBOS: FxCombo[] = [
  { id: 'glitchy', name: '故障感', parts: [{ kind: 'glitch', strength: 70 }, { kind: 'chroma', strength: 60 }, { kind: 'shake', strength: 40 }] },
  { id: 'retro', name: '復古底片', parts: [{ kind: 'oldfilm', strength: 70 }, { kind: 'vignette', strength: 60 }, { kind: 'leak', strength: 40 }] },
  { id: 'dream', name: '夢幻柔光', parts: [{ kind: 'blur', strength: 25 }, { kind: 'flare', strength: 55 }, { kind: 'vignette', strength: 35 }] },
  { id: 'impact', name: '重擊', parts: [{ kind: 'zoompulse', strength: 70 }, { kind: 'shake', strength: 60 }, { kind: 'flash', strength: 50 }] },
  { id: 'crt', name: '舊螢幕', parts: [{ kind: 'scanlines', strength: 70 }, { kind: 'vhs', strength: 55 }, { kind: 'chroma', strength: 40 }] },
];
export const MY_FX_KEY = 'silhouette.myFx';
const KINDS: ScreenEffectKind[] = ['shake', 'flash', 'pulse', 'vhs', 'glitch', 'leak', 'oldfilm', 'flare', 'mirror', 'kaleido', 'blur', 'duotone', 'strobe', 'flicker', 'rgbflash', 'spotlight', 'magnify', 'chroma', 'pixelate', 'vignette', 'scanlines', 'zoompulse', 'invert', 'motionblur', 'handheld'];
export function makeMyFx(name: string, kinds: ScreenEffectKind[], strength: number, id: string): FxCombo | null {
  const uniq = [...new Set(kinds.filter((k) => KINDS.includes(k)))].slice(0, 6);
  if (uniq.length < 2) return null;
  return { id, name: name.trim().slice(0, 12) || '我的組合', parts: uniq.map((kind) => ({ kind, strength: clamp(Math.round(strength), 10, 100) })) };
}
export function parseMyFx(raw: string | null): FxCombo[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.parts) && c.parts.length > 0)
      .map((c) => ({ id: c.id, name: c.name, parts: c.parts.filter((p: { kind: ScreenEffectKind }) => KINDS.includes(p?.kind)).map((p: { kind: ScreenEffectKind; strength: number }) => ({ kind: p.kind, strength: clamp(Number(p.strength) || 60, 10, 100) })) }))
      .filter((c) => c.parts.length > 0).slice(0, 20);
  } catch { return []; }
}
export function comboItems(c: FxCombo, o: FxOpts, start: number, newId: () => string): StickerItem[] {
  return c.parts.map((p) => fxItem(p.kind, { ...o, strength: p.strength }, start, newId()));
}

/* ---------- 套用範圍 ---------- */
export type FxScope = 'here' | 'whole' | 'selection' | 'captions' | 'cuts';
export interface ScopeInfo { time: number; total: number; selection?: { start: number; end: number } | null; captionStarts: number[]; cuts: number[] }
/** 回傳要放特效的時間範圍（超出影片長度的裁掉、重複的合併） */
export function fxRanges(scope: FxScope, info: ScopeInfo, length: number): { start: number; end: number }[] {
  const total = Math.max(0, info.total);
  const len = clamp(length, 0.2, 600);
  const cut = (s: number, e: number) => { const a = clamp(s, 0, total), b = clamp(e, 0, total); return b - a >= 0.05 ? { start: r3(a), end: r3(b) } : null; };
  const out: ({ start: number; end: number } | null)[] = [];
  if (scope === 'here') out.push(cut(info.time, info.time + len));
  else if (scope === 'whole') out.push(cut(0, total));
  else if (scope === 'selection') out.push(info.selection && info.selection.end > info.selection.start ? cut(info.selection.start, info.selection.end) : null);
  else if (scope === 'captions') for (const t of [...new Set(info.captionStarts.map(r3))].sort((a, b) => a - b)) out.push(cut(t, t + len));
  else for (const t of [...new Set(info.cuts.map(r3))].sort((a, b) => a - b)) out.push(cut(t - len / 2, t + len / 2));
  return out.filter((x): x is { start: number; end: number } => !!x);
}

/* ---------- 閃光安全 ---------- */
/** 每秒大約閃幾次（超過 3 次對光敏感的人有風險） */
export const FLASH_RATE: Partial<Record<ScreenEffectKind, number>> = { flash: 2, strobe: 8, rgbflash: 6, flicker: 12, invert: 1.7 };
const SAFE_RATE = 3;
export const SAFE_STRENGTH = 35;
export const isFxItem = (s: StickerItem) => !!s.effect && s.effect.kind !== 'look';
export function riskyFx(stickers: StickerItem[]): StickerItem[] {
  return stickers.filter((s) => isFxItem(s) && (FLASH_RATE[s.effect!.kind] ?? 0) > SAFE_RATE && s.effect!.strength > SAFE_STRENGTH && s.end - s.start > 0.5);
}
export function fxWarnings(stickers: StickerItem[], nameOf: (k: ScreenEffectKind) => string): string[] {
  const out: string[] = [];
  const risky = riskyFx(stickers);
  if (risky.length) out.push(`${risky.length} 個頻繁閃光的特效（${[...new Set(risky.map((s) => nameOf(s.effect!.kind)))].join('、')}）每秒閃超過 3 次，光敏感的觀眾可能不舒服，可以一鍵降低強度`);
  const fx = stickers.filter(isFxItem);
  for (const s of fx) {
    const overlap = fx.filter((o) => o.start < s.end && o.end > s.start).length;
    if (overlap >= 4) { out.push(`${s.start.toFixed(1)} 秒附近同時疊了 ${overlap} 個特效，畫面可能太亂`); break; }
  }
  return out;
}
export function softenFx(stickers: StickerItem[]): { stickers: StickerItem[]; changed: number } {
  const ids = new Set(riskyFx(stickers).map((s) => s.id));
  if (!ids.size) return { stickers, changed: 0 };
  return { stickers: stickers.map((s) => (ids.has(s.id) ? { ...s, effect: { ...s.effect!, strength: SAFE_STRENGTH } } : s)), changed: ids.size };
}

/* ---------- 清單與批次 ---------- */
export const fxList = (stickers: StickerItem[]): StickerItem[] => stickers.filter(isFxItem).sort((a, b) => a.start - b.start);
export const beyondEnd = (s: StickerItem, total: number) => s.end > total + 0.05;
export function setFxStrength(stickers: StickerItem[], ids: Set<string>, strength: number): { stickers: StickerItem[]; changed: number } {
  const v = clamp(Math.round(strength), 10, 100);
  let changed = 0;
  const next = stickers.map((s) => { if (!isFxItem(s) || !ids.has(s.id) || s.effect!.strength === v) return s; changed++; return { ...s, effect: { ...s.effect!, strength: v } }; });
  return { stickers: changed ? next : stickers, changed };
}
export function swapFx(stickers: StickerItem[], ids: Set<string>, kind: ScreenEffectKind): { stickers: StickerItem[]; changed: number } {
  let changed = 0;
  const next = stickers.map((s) => {
    if (!isFxItem(s) || !ids.has(s.id) || s.effect!.kind === kind) return s;
    changed++;
    const { fadeIn, fadeOut, ...rest } = s.effect!;
    const fade = INSTANT_FX.includes(kind) ? {} : { fadeIn: fadeIn ?? 0.2, fadeOut: fadeOut ?? 0.2 };
    return { ...s, stickerId: `fx:${kind}`, effect: { ...rest, kind, ...fade } };
  });
  return { stickers: changed ? next : stickers, changed };
}
export function removeFx(stickers: StickerItem[], ids: Set<string>): { stickers: StickerItem[]; removed: number } {
  const next = stickers.filter((s) => !(isFxItem(s) && ids.has(s.id)));
  return { stickers: next.length === stickers.length ? stickers : next, removed: stickers.length - next.length };
}
/** 把超過影片結尾的特效裁到結尾；整個在結尾之後的刪掉 */
export function trimFx(stickers: StickerItem[], total: number): { stickers: StickerItem[]; trimmed: number; removed: number } {
  let trimmed = 0, removed = 0;
  const next: StickerItem[] = [];
  for (const s of stickers) {
    if (!isFxItem(s) || !beyondEnd(s, total)) { next.push(s); continue; }
    if (s.start >= total - 0.05) { removed++; continue; }
    trimmed++;
    next.push({ ...s, end: r3(total) });
  }
  return trimmed || removed ? { stickers: next, trimmed, removed } : { stickers, trimmed, removed };
}
