/**
 * 字幕工具的補強（純計算）：工具作用範圍、改前改後比對、贅字清理、自動換行、範本匯出入。
 */
import type { Caption } from './types.ts';

/* ---------- 1. 作用範圍 ---------- */
export type ToolScope = 'auto' | 'all' | 'after' | 'range' | `speaker:${number}`;
export interface ScopeInput { scope: ToolScope; picked: Set<string>; playhead: number; from: number; to: number; speakers?: Map<string, number> }

/** 回傳要動的字幕 id；undefined 代表全部一般字幕 */
export function resolveScope(plain: Pick<Caption, 'id' | 'start' | 'end'>[], o: ScopeInput): Set<string> | undefined {
  const pick = (f: (c: Pick<Caption, 'id' | 'start' | 'end'>) => boolean) => new Set(plain.filter(f).map((c) => c.id));
  switch (o.scope) {
    case 'all': return undefined;
    case 'auto': return o.picked.size ? pick((c) => o.picked.has(c.id)) : undefined;
    case 'after': return pick((c) => c.end > o.playhead + 1e-6);
    case 'range': {
      const a = Math.min(o.from, o.to), b = Math.max(o.from, o.to);
      return pick((c) => c.end > a && c.start < b);
    }
    default: {
      const n = Number(o.scope.slice(8));
      return pick((c) => o.speakers?.get(c.id) === n);
    }
  }
}
export const scopeCount = (plain: unknown[], ids: Set<string> | undefined): number => (ids ? ids.size : plain.length);

/* ---------- 2/7. 改前改後 ---------- */
export interface CaptionDiff { id: string; kind: 'edit' | 'delete' | 'add'; before: string; after: string; note: string }
const sig = (c: Caption) => JSON.stringify([c.text, c.translation, c.start, c.end, c.style, c.spans]);
export function diffCaptions(before: Caption[], after: Caption[]): CaptionDiff[] {
  const a = new Map(after.map((c) => [c.id, c]));
  const b = new Map(before.map((c) => [c.id, c]));
  const out: CaptionDiff[] = [];
  for (const c of before) {
    const n = a.get(c.id);
    if (!n) out.push({ id: c.id, kind: 'delete', before: c.text, after: '', note: '刪除或被拆開' });
    else if (sig(c) !== sig(n)) {
      const note = c.text !== n.text ? '改字' : c.translation !== n.translation ? '改翻譯' : c.start !== n.start || c.end !== n.end ? '時間調整' : '樣式或位置調整';
      out.push({ id: c.id, kind: 'edit', before: c.text, after: n.text, note });
    }
  }
  for (const c of after) if (!b.has(c.id)) out.push({ id: c.id, kind: 'add', before: '', after: c.text, note: '新增' });
  return out;
}
/** 只套用打勾的「修改」；刪除與新增是同一次拆併的一部分，一律照套 */
export function applyChosen(before: Caption[], after: Caption[], chosen: Set<string>): Caption[] {
  const nextById = new Map(after.map((c) => [c.id, c]));
  const beforeIds = new Set(before.map((c) => c.id));
  const diffs = new Map(diffCaptions(before, after).map((d) => [d.id, d]));
  const out: Caption[] = [];
  for (const c of before) {
    const d = diffs.get(c.id);
    if (!d) out.push(c);
    else if (d.kind === 'delete') continue;
    else out.push(chosen.has(c.id) ? nextById.get(c.id)! : c);
  }
  for (const c of after) if (!beforeIds.has(c.id)) out.push(c);
  return out;
}

/* ---------- 6. 贅字與口頭禪 ---------- */
export const FILLERS_SAFE = ['嗯', '啊', '呃', '欸', '喔', '唉', '哎'];
export const FILLERS_RISKY = ['那個', '然後', '就是', '這個'];
const PUNCT_AFTER = '，、,；;。.！!？?…';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 清掉贅字連同它後面緊接的標點；整句只剩標點空白就整句刪掉 */
export function cleanFillers(captions: Caption[], ids: Set<string> | undefined, words: string[]): { captions: Caption[]; changed: number; deleted: number } {
  const list = [...new Set(words.map((w) => w.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!list.length) return { captions, changed: 0, deleted: 0 };
  const re = new RegExp(`(?:${list.map(esc).join('|')})[${esc(PUNCT_AFTER)}\\s]*`, 'gu');
  let changed = 0, deleted = 0;
  const out: Caption[] = [];
  for (const c of captions) {
    if (c.role || (ids && !ids.has(c.id))) { out.push(c); continue; }
    let text = c.text.replace(re, '').replace(/^[\s，、,；;]+/, '').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n');
    if (text === c.text) { out.push(c); continue; }
    if (!/[\p{L}\p{N}]/u.test(text)) { deleted++; continue; }
    changed++;
    out.push({ ...c, text, edited: true });
  }
  return { captions: out, changed, deleted };
}
/** 每個贅字各出現在幾句（給選項旁顯示） */
export function fillerCounts(captions: Caption[], words: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const w of words) out[w] = captions.filter((c) => !c.role && c.text.includes(w)).length;
  return out;
}

/* ---------- 9. 換行 ---------- */
const CLOSERS = '，。、；：！？）」』》〉】,.;:!?)]}…';
const BREAK_AFTER = '，。、；：！？,.;:!?';
const len = (s: string) => [...s].length;
/** 切成不可拆的單位：英文數字連續字串算一個 */
function units(line: string): string[] {
  return line.match(/[A-Za-z0-9][A-Za-z0-9.%$'’\-_/@:]*|[\s\S]/gu) ?? [];
}
/** 一行太長就均勻拆成幾行：優先在標點後斷、不拆英文單字、標點不放行首 */
export function wrapLine(line: string, max: number): string[] {
  if (len(line) <= max) return [line];
  const us = units(line);
  const total = us.reduce((n, u) => n + len(u), 0);
  const parts = Math.ceil(total / max);
  const target = Math.ceil(total / parts);
  const lines: string[] = [];
  let cur = '', curLen = 0;
  for (let i = 0; i < us.length; i++) {
    const u = us[i];
    const ul = len(u);
    const nextIsCloser = us[i + 1] !== undefined && CLOSERS.includes(us[i + 1]);
    cur += u; curLen += ul;
    const left = us.slice(i + 1).reduce((n, x) => n + len(x), 0);
    if (!left) break;
    const isPunct = BREAK_AFTER.includes(u);
    const full = curLen >= max || (curLen >= target && !nextIsCloser) || (isPunct && curLen >= Math.ceil(target * 0.6));
    if (full && !nextIsCloser && lines.length < parts - 1) { lines.push(cur.trim()); cur = ''; curLen = 0; }
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}
export const wrapText = (text: string, max: number): string => text.split('\n').flatMap((l) => wrapLine(l, max)).join('\n');
export const hasLongLine = (text: string, max: number): boolean => text.split('\n').some((l) => len(l.trim()) > max);
export const countLong = (captions: Caption[], ids: Set<string> | undefined, max: number): number => captions.filter((c) => !c.role && (!ids || ids.has(c.id)) && hasLongLine(c.text, max)).length;
export function wrapCaptions(captions: Caption[], ids: Set<string> | undefined, max: number): { captions: Caption[]; changed: number } {
  let changed = 0;
  const out = captions.map((c) => {
    if (c.role || (ids && !ids.has(c.id)) || !hasLongLine(c.text, max)) return c;
    const text = wrapText(c.text, max);
    if (text === c.text) return c;
    changed++;
    return { ...c, text, edited: true };
  });
  return { captions: out, changed };
}

/* ---------- 10. 範本匯出入 ---------- */
export interface TplLike { id: string; name: string; style: object; builtin?: boolean }
export const TEMPLATE_FILE_KIND = 'silhouette-caption-templates';
export function exportTemplates(list: TplLike[]): string {
  return JSON.stringify({ kind: TEMPLATE_FILE_KIND, version: 1, templates: list.filter((t) => !t.builtin).map(({ name, style }) => ({ name, style })) }, null, 2);
}
/** 讀範本檔：格式不對丟錯；同名的略過，最多留 30 個 */
export function importTemplates<T extends TplLike>(text: string, existing: T[], newId: () => string): { added: T[]; skipped: number } {
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw new Error('這不是範本檔（讀不出內容）。'); }
  const o = v as { kind?: string; templates?: unknown };
  if (!o || o.kind !== TEMPLATE_FILE_KIND || !Array.isArray(o.templates)) throw new Error('這不是字幕樣式範本檔。');
  const names = new Set(existing.map((t) => t.name));
  const added: T[] = [];
  let skipped = 0;
  for (const raw of o.templates as { name?: unknown; style?: unknown }[]) {
    const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 12) : '';
    if (!name || !raw.style || typeof raw.style !== 'object' || Array.isArray(raw.style) || names.has(name) || existing.length + added.length >= 30) { skipped++; continue; }
    names.add(name);
    const { x: _x, ...style } = raw.style as { x?: unknown };
    added.push({ id: newId(), name, style } as T);
  }
  return { added, skipped };
}
