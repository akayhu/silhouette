/**
 * 字幕清單的整理（純計算）：篩選與排序、校對進度、單句操作（刪除、複製、挪動）、
 * 找播放頭所在的那一句。
 */
import type { Caption } from './types.ts';

export type ListFilter = 'all' | 'issue' | 'unreviewed' | 'reviewed' | 'words' | 'edited' | `kind:${string}`;
export type ListSort = 'time' | 'length' | 'cps';

export const readable = (text: string): number => [...text.replace(/[\s\p{P}\p{S}]/gu, '')].length;
/** 每秒要讀幾個字 */
export const cpsOf = (c: Pick<Caption, 'text' | 'start' | 'end'>): number => (c.end > c.start ? Math.round((readable(c.text) / (c.end - c.start)) * 10) / 10 : 0);

/** issues：字幕 id → 它有哪些問題種類（由呼叫端用 checkCaptions 算好） */
export function matchesFilter(c: Caption, f: ListFilter, issues: Record<string, string[]>): boolean {
  switch (f) {
    case 'all': return true;
    case 'issue': return (issues[c.id]?.length ?? 0) > 0;
    case 'unreviewed': return !c.reviewed;
    case 'reviewed': return !!c.reviewed;
    case 'words': return !!c.words?.length;
    case 'edited': return !!c.edited;
    default: return f.startsWith('kind:') ? (issues[c.id] ?? []).includes(f.slice(5)) : true;
  }
}
export function arrangeList(list: Caption[], o: { filter: ListFilter; sort: ListSort; issues: Record<string, string[]> }): Caption[] {
  const kept = list.filter((c) => matchesFilter(c, o.filter, o.issues));
  if (o.sort === 'time') return kept;
  const key = o.sort === 'length' ? (c: Caption) => c.end - c.start : cpsOf;
  return kept.map((c, i) => ({ c, i })).sort((a, b) => key(b.c) - key(a.c) || a.i - b.i).map((x) => x.c);
}
/** 各篩選條件有幾句（給篩選列顯示） */
export function filterCounts(list: Caption[], issues: Record<string, string[]>): Record<string, number> {
  const out: Record<string, number> = { all: list.length, issue: 0, unreviewed: 0, reviewed: 0, words: 0, edited: 0 };
  for (const c of list) {
    if ((issues[c.id]?.length ?? 0) > 0) out.issue++;
    if (c.reviewed) out.reviewed++;
    else out.unreviewed++;
    if (c.words?.length) out.words++;
    if (c.edited) out.edited++;
    for (const k of new Set(issues[c.id] ?? [])) out['kind:' + k] = (out['kind:' + k] ?? 0) + 1;
  }
  return out;
}
export const reviewProgress = (list: Caption[]): { done: number; total: number } => ({ done: list.filter((c) => c.reviewed).length, total: list.length });

const touch = (c: Caption): Caption => ({ ...c, edited: true });

export const deleteCaption = (cs: Caption[], id: string): Caption[] => cs.filter((c) => c.id !== id);
/** 複製一句，接在原句後面（長度一樣）；逐字時間、已校對標記不帶過去 */
export function duplicateCaption(cs: Caption[], id: string, newId: () => string): { captions: Caption[]; id: string | null } {
  const c = cs.find((x) => x.id === id);
  if (!c) return { captions: cs, id: null };
  const { words: _w, reviewed: _r, edited: _e, ...rest } = c;
  const nid = newId();
  const len = c.end - c.start;
  return { captions: [...cs, { ...rest, id: nid, start: c.end, end: c.end + len }], id: nid };
}
/** 整句往前或往後挪（逐字時間跟著動），不會挪到負的時間 */
export function nudgeCaption(cs: Caption[], id: string, delta: number): Caption[] {
  const c = cs.find((x) => x.id === id);
  if (!c || !Number.isFinite(delta)) return cs;
  const d = Math.max(-c.start, delta);
  if (d === 0) return cs;
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return cs.map((x) => (x.id === id ? touch({ ...x, start: r(x.start + d), end: r(x.end + d), ...(x.words ? { words: x.words.map((w) => ({ ...w, start: r(w.start + d), end: r(w.end + d) })) } : {}) }) : x));
}
export const setReviewed = (cs: Caption[], ids: Set<string>, flag: boolean): Caption[] => cs.map((c) => (ids.has(c.id) ? { ...c, reviewed: flag || undefined } : c));
/** 在已排好時間的一般字幕裡，這句前一句或後一句的 id */
export function neighborId(ordered: Pick<Caption, 'id'>[], id: string, dir: -1 | 1): string | null {
  const i = ordered.findIndex((c) => c.id === id);
  return i < 0 ? null : ordered[i + dir]?.id ?? null;
}
/** 播放頭所在的那一句；在兩句之間的空檔就回前一句，還沒到第一句回 null */
export function currentCaptionId(list: Pick<Caption, 'id' | 'start' | 'end' | 'role'>[], t: number): string | null {
  let best: { id: string; start: number } | null = null;
  for (const c of list) {
    if (c.role || c.start > t + 1e-6) continue;
    if (!best || c.start > best.start) best = { id: c.id, start: c.start };
  }
  return best?.id ?? null;
}
