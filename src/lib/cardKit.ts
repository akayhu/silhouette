/**
 * 圖卡的整理（純計算，不依賴 cards.ts）：每款的欄位與文字組合、配色、放置時間與位置、
 * 步驟編號一排、單張圖卡就地更新、圖卡清單管理、我的圖卡。
 */
import type { Caption, CaptionStyle } from './types.ts';

export type CardKind = NonNullable<Caption['cardKind']>;
export const SINGLE_KINDS: CardKind[] = ['banner', 'handle', 'end'];
export const TIMED_DEFAULT: Partial<Record<CardKind, number>> = { section: 3, lower: 3.5, quote: 4, price: 3.5, step: 3 };
export const isSingle = (k: CardKind): boolean => SINGLE_KINDS.includes(k);

/* ---------- 欄位與文字 ---------- */
export interface CardField { key: string; label: string; placeholder: string }
export const CARD_FIELDS: Record<CardKind, CardField[]> = {
  banner: [{ key: 'title', label: '標題', placeholder: '輸入你的標題' }],
  section: [{ key: 'title', label: '標籤文字', placeholder: '重點一' }],
  lower: [{ key: 'name', label: '姓名或地點', placeholder: '姓名' }, { key: 'role', label: '職稱（可留空）', placeholder: '職稱' }],
  handle: [{ key: 'handle', label: '帳號', placeholder: '你的帳號' }],
  end: [{ key: 'cta', label: '行動呼籲', placeholder: '追蹤看更多' }],
  quote: [{ key: 'quote', label: '金句', placeholder: '把這句話記下來' }, { key: 'author', label: '作者（可留空）', placeholder: '作者' }],
  step: [{ key: 'n', label: '第幾步', placeholder: '1' }, { key: 'title', label: '步驟標題', placeholder: '準備材料' }],
  price: [{ key: 'label', label: '標籤', placeholder: '特價' }, { key: 'now', label: '現價', placeholder: '299' }, { key: 'was', label: '原價（可留空）', placeholder: '599' }],
};
/** 表單一開始是空的（只顯示提示字），沒填的欄位組文字時用提示字當預設；標「可留空」的欄位留空就是沒有 */
export const defaultValues = (kind: CardKind): Record<string, string> => (kind === 'step' ? { n: '1' } : {});
const gKind = (kind: CardKind, v: Record<string, string>, k: string) => {
  const typed = (v[k] ?? '').trim();
  if (typed) return typed;
  const field = CARD_FIELDS[kind].find((x) => x.key === k);
  return !field || field.label.includes('可留空') ? '' : field.placeholder;
};
export function composeText(kind: CardKind, v: Record<string, string>): string {
  const g = (_v: Record<string, string>, k: string) => gKind(kind, v, k);
  switch (kind) {
    case 'banner': return g(v, 'title') || '標題';
    case 'section': return g(v, 'title') || '重點';
    case 'lower': return g(v, 'role') ? `${g(v, 'name') || '姓名'}｜${g(v, 'role')}` : g(v, 'name') || '姓名';
    case 'handle': { const h = g(v, 'handle').replace(/^@+/, ''); return `@${h || '你的帳號'}`; }
    case 'end': return g(v, 'cta') || '追蹤看更多';
    case 'quote': return g(v, 'author') ? `「${g(v, 'quote') || '金句'}」\n— ${g(v, 'author')}` : `「${g(v, 'quote') || '金句'}」`;
    case 'step': return `第 ${Math.max(1, Math.floor(Number(g(v, 'n'))) || 1)} 步${g(v, 'title') ? `｜${g(v, 'title')}` : ''}`;
    case 'price': return `${g(v, 'label') || '特價'} NT$${g(v, 'now') || '0'}${g(v, 'was') ? `\n原價 NT$${g(v, 'was')}` : ''}`;
  }
}
/** 下一個步驟編號：專案裡最大的「第 N 步」加一 */
export function nextStep(captions: Pick<Caption, 'text' | 'cardKind'>[]): number {
  let max = 0;
  for (const c of captions) if (c.cardKind === 'step') max = Math.max(max, Number(/第\s*(\d+)\s*步/.exec(c.text)?.[1] ?? 0));
  return max + 1;
}

/* ---------- 配色 ---------- */
export const CARD_THEMES = [
  { id: 'brand', label: '品牌藍', bg: 'rgba(32,52,201,0.95)', fg: '#ffffff' },
  { id: 'yellow', label: '亮黃', bg: 'rgba(255,225,74,0.97)', fg: '#16171b' },
  { id: 'white', label: '白底黑字', bg: 'rgba(255,255,255,0.95)', fg: '#16171b' },
  { id: 'black', label: '黑底白字', bg: 'rgba(22,23,27,0.92)', fg: '#ffffff' },
  { id: 'red', label: '紅', bg: 'rgba(212,44,34,0.96)', fg: '#ffffff' },
  { id: 'green', label: '綠', bg: 'rgba(0,160,120,0.96)', fg: '#ffffff' },
] as const;
export type ThemeId = (typeof CARD_THEMES)[number]['id'];
/** 換配色：有底色的卡換底色與字色；浮水印沒有底色，只換字色 */
export function themeStyle(style: CaptionStyle, theme: ThemeId | null): CaptionStyle {
  const t = CARD_THEMES.find((x) => x.id === theme);
  if (!t) return style;
  return style.background ? { ...style, background: t.bg, color: t.fg } : { ...style, color: t.fg };
}

/* ---------- 放置 ---------- */
export type CardPos = 'preset' | 'top' | 'middle' | 'bottom';
const POS_Y: Record<Exclude<CardPos, 'preset'>, number> = { top: 0.15, middle: 0.5, bottom: 0.78 };
export const withCardPos = (style: CaptionStyle, pos: CardPos): CaptionStyle => (pos === 'preset' ? style : { ...style, y: POS_Y[pos] });
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** 單張型圖卡的時間範圍；定時型的從播放頭放、撞到同款就往後、超出影片尾端就往前縮回 */
export function cardRange(kind: CardKind, others: Pick<Caption, 'start' | 'end' | 'cardKind'>[], at: number, length: number, total: number): { start: number; end: number; moved: boolean } {
  if (kind === 'banner' || kind === 'handle') return { start: 0, end: r3(Math.max(3, total)), moved: false };
  const len = Math.max(0.5, length);
  if (kind === 'end') return total >= len ? { start: r3(total - len), end: r3(total), moved: false } : { start: r3(Math.max(0, at)), end: r3(Math.max(0, at) + len), moved: false };
  const same = others.filter((c) => c.cardKind === kind).sort((a, b) => a.start - b.start);
  let start = Math.max(0, at);
  let moved = false;
  for (let i = 0; i <= same.length; i++) {
    const hit = same.find((c) => c.start < start + len - 1e-6 && c.end > start + 1e-6);
    if (!hit) break;
    start = hit.end; moved = true;
  }
  if (total > len && start + len > total + 1e-6) { start = Math.max(0, total - len); moved = true; }
  return { start: r3(start), end: r3(start + len), moved };
}
/** 步驟編號一排：playhead 從播放頭依序接著放、spread 平均分配在整支影片 */
export function stepSeries(count: number, o: { mode: 'playhead' | 'spread'; at: number; total: number; length: number; first: number }): { n: number; start: number; end: number }[] {
  const n = Math.min(10, Math.max(1, Math.floor(count)));
  const out: { n: number; start: number; end: number }[] = [];
  if (o.mode === 'spread' && o.total > 0) {
    const seg = o.total / n;
    const len = Math.max(0.5, Math.min(o.length, seg - 0.1));
    for (let i = 0; i < n; i++) out.push({ n: o.first + i, start: r3(i * seg), end: r3(i * seg + len) });
  } else {
    const len = Math.max(0.5, o.length);
    for (let i = 0; i < n; i++) out.push({ n: o.first + i, start: r3(Math.max(0, o.at) + i * len), end: r3(Math.max(0, o.at) + (i + 1) * len) });
  }
  return out;
}

/* ---------- 建立與更新 ---------- */
export function makeCard(kind: CardKind, text: string, style: CaptionStyle, range: { start: number; end: number }, id: string): Caption {
  return { id, start: range.start, end: range.end, text, style: { ...style }, role: 'card', cardKind: kind };
}
/** 單張型圖卡已經有一張：就地改文字（要換配色才換），保留原本的位置與樣式 */
export function updateSingle(captions: Caption[], kind: CardKind, text: string, theme: ThemeId | null): { captions: Caption[]; updated: boolean } {
  const old = captions.find((c) => c.role === 'card' && c.cardKind === kind);
  if (!old) return { captions, updated: false };
  return { captions: captions.map((c) => (c === old ? { ...c, text, style: themeStyle(c.style, theme), words: undefined, spans: undefined } : c)), updated: true };
}

/* ---------- 清單管理 ---------- */
export const cardList = (captions: Caption[]): Caption[] => captions.filter((c) => c.role === 'card').sort((a, b) => a.start - b.start);
export const outOfRange = (c: Pick<Caption, 'start' | 'end'>, total: number): boolean => total > 0 && (c.start >= total - 0.05 || c.end > total + 0.05);
export function removeCards(captions: Caption[], ids: Set<string>): { captions: Caption[]; removed: number } {
  const next = captions.filter((c) => !(c.role === 'card' && ids.has(c.id)));
  return { captions: next.length === captions.length ? captions : next, removed: captions.length - next.length };
}
/** 複製：定時型接在原卡後面；單張型不能複製（整支只放一張） */
export function duplicateCard(captions: Caption[], id: string, newId: () => string): { captions: Caption[]; id: string | null } {
  const c = captions.find((x) => x.id === id && x.role === 'card');
  if (!c || !c.cardKind || isSingle(c.cardKind)) return { captions, id: null };
  const nid = newId();
  const len = c.end - c.start;
  const { words: _w, spans: _s, ...rest } = c;
  return { captions: [...captions, { ...rest, id: nid, start: r3(c.end), end: r3(c.end + len) }], id: nid };
}
export function recolorCards(captions: Caption[], ids: Set<string>, theme: ThemeId): { captions: Caption[]; changed: number } {
  let changed = 0;
  const next = captions.map((c) => {
    if (c.role !== 'card' || !ids.has(c.id)) return c;
    const style = themeStyle(c.style, theme);
    if (style.background === c.style.background && style.color === c.style.color) return c;
    changed++;
    return { ...c, style };
  });
  return { captions: changed ? next : captions, changed };
}

/* ---------- 我的圖卡 ---------- */
export interface MyCard { id: string; name: string; kind: CardKind; text: string; style: CaptionStyle; length: number }
export const MY_CARDS_KEY = 'silhouette.myCards';
const KINDS: CardKind[] = ['banner', 'section', 'lower', 'end', 'handle', 'quote', 'step', 'price'];
export function makeMyCard(c: Caption, name: string, id: string): MyCard | null {
  if (c.role !== 'card' || !c.cardKind) return null;
  return { id, name: name.trim().slice(0, 12) || '我的圖卡', kind: c.cardKind, text: c.text, style: { ...c.style }, length: r3(c.end - c.start) };
}
export function parseMyCards(raw: string | null): MyCard[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string' && KINDS.includes(m.kind) && typeof m.text === 'string' && m.style && typeof m.style === 'object' && typeof m.style.size === 'number').slice(0, 30)
      .map((m) => ({ id: m.id, name: m.name, kind: m.kind, text: m.text, style: m.style, length: typeof m.length === 'number' && m.length > 0 ? m.length : 3 }));
  } catch { return []; }
}
