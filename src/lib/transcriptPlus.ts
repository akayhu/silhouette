/** 文字剪輯進階（純計算）：停頓清單與建議門檻、估算逐字時間、反選與範圍選取、剪接點試聽、多關鍵字搜尋、說話者、匯出逐字稿、前後跳轉 */
import { matchText, type Range, type Tok } from './transcriptTools.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const timed = (t: Tok) => !t.key.endsWith('#*');
const clean = (s: string) => s.replace(/[\s\p{P}\p{S}]/gu, '');

/* ---------- 停頓 ---------- */
/** 依這支影片的停頓分布建議門檻：取明顯停頓（≥0.3 秒）的第 70 百分位，限制在 0.4～2 秒；停頓太少回傳 null */
export function suggestPauseMin(toks: Tok[]): number | null {
  const list = toks.filter(timed);
  const gaps: number[] = [];
  for (let i = 1; i < list.length; i++) { const g = list[i].start - list[i - 1].end; if (g >= 0.3) gaps.push(g); }
  if (gaps.length < 4) return null;
  gaps.sort((a, b) => a - b);
  const p = gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * 0.7))];
  return Math.min(2, Math.max(0.4, Math.round(p * 10) / 10));
}
export interface PauseRow { id: string; start: number; end: number; len: number; before: string; after: string }
/** 每個超過門檻的停頓一列，附前後幾個字方便辨認 */
export function listPauses(toks: Tok[], min: number): PauseRow[] {
  const list = toks.filter(timed);
  const out: PauseRow[] = [];
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1].end, b = list[i].start;
    if (b - a < min) continue;
    out.push({ id: `${r3(a)}-${r3(b)}`, start: r3(a), end: r3(b), len: r3(b - a), before: [...list.slice(Math.max(0, i - 3), i).map((t) => t.text).join('')].slice(-4).join(''), after: [...list.slice(i, i + 3).map((t) => t.text).join('')].slice(0, 4).join('') });
  }
  return out;
}
/** 停頓列變成要剪的範圍：shorten 只剪掉超過 keep 秒的那截 */
export function pauseRanges(rows: PauseRow[], off: Set<string>, mode: 'cut' | 'shorten', keep = 0.3): Range[] {
  const out: Range[] = [];
  for (const r of rows) {
    if (off.has(r.id)) continue;
    const a = mode === 'shorten' ? r3(r.start + keep) : r.start;
    if (r.end - a >= 0.1) out.push([a, r.end]);
  }
  return out;
}

/* ---------- 估算逐字時間 ---------- */
/** 沒有逐字時間的整句：依字數平均分配時間。標點與空白黏在前一個字上，字合起來等於原文 */
export function estimateWords(text: string, start: number, end: number): { text: string; start: number; end: number }[] | null {
  const chars = [...text];
  const groups: string[] = [];
  for (const ch of chars) {
    if (groups.length && /^[\s\p{P}\p{S}]$/u.test(ch)) groups[groups.length - 1] += ch;
    else if (!groups.length && /^[\s\p{P}\p{S}]$/u.test(ch)) groups.push(ch);
    else if (groups.length === 1 && /^[\s\p{P}\p{S}]+$/u.test(groups[0])) groups[0] += ch;
    else groups.push(ch);
  }
  if (groups.length < 2 || end - start < 0.2) return null;
  const step = (end - start) / groups.length;
  return groups.map((g, i) => ({ text: g, start: r3(start + i * step), end: r3(i === groups.length - 1 ? end : start + (i + 1) * step) }));
}

/* ---------- 選取 ---------- */
export const invertKeys = (toks: Tok[], picked: Set<string>): Set<string> => new Set(toks.filter((t) => !picked.has(t.key)).map((t) => t.key));
export function keysBetween(toks: Tok[], fromKey: string, toKey: string): Set<string> {
  const a = toks.findIndex((t) => t.key === fromKey), b = toks.findIndex((t) => t.key === toKey);
  if (a < 0 || b < 0) return new Set();
  return new Set(toks.slice(Math.min(a, b), Math.max(a, b) + 1).map((t) => t.key));
}
export const keysToEnd = (toks: Tok[], key: string): Set<string> => { const i = toks.findIndex((t) => t.key === key); return new Set(i < 0 ? [] : toks.slice(i).map((t) => t.key)); };
export const keysFromStart = (toks: Tok[], key: string): Set<string> => { const i = toks.findIndex((t) => t.key === key); return new Set(i < 0 ? [] : toks.slice(0, i + 1).map((t) => t.key)); };
export const keysInRange = (toks: Tok[], a: number, b: number): Set<string> => new Set(toks.filter((t) => (t.start + t.end) / 2 >= a && (t.start + t.end) / 2 <= b).map((t) => t.key));

/* ---------- 剪接點試聽 ---------- */
/** 每個剪掉的位置，前後各 pad 秒連著播（跳過被剪的部分）；貼近的合併 */
export function seamRanges(ranges: Range[], total: number, pad = 1): Range[] {
  const out: Range[] = [];
  const push = (a: number, b: number) => {
    a = Math.max(0, a); b = total > 0 ? Math.min(total, b) : b;
    if (b - a < 0.05) return;
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1e-6) last[1] = Math.max(last[1], b); else out.push([r3(a), r3(b)]);
  };
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) { push(a - pad, a); push(b, b + pad); }
  return out;
}

/* ---------- 多關鍵字搜尋 ---------- */
export const splitQuery = (q: string): string[] => [...new Set(q.split(/[、，,；;\n]/).map((s) => s.trim()).filter(Boolean))];
export function matchMany(toks: Tok[], query: string, wholeWords = false): { keys: Set<string>; starts: string[]; counts: Record<string, number> } {
  const keys = new Set<string>();
  const startSet = new Set<string>();
  const counts: Record<string, number> = {};
  for (const term of splitQuery(query)) {
    const r = matchText(toks, term, wholeWords);
    counts[term] = r.starts.length;
    r.keys.forEach((k) => keys.add(k));
    r.starts.forEach((k) => startSet.add(k));
  }
  const order = new Map(toks.map((t, i) => [t.key, i]));
  return { keys, starts: [...startSet].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)), counts };
}

/* ---------- 說話者 ---------- */
export const SPEAKERS = ['A', 'B', 'C', 'D'] as const;
export const SPEAKER_COLORS: Record<string, string> = { A: 'bg-sky-100 text-sky-800', B: 'bg-emerald-100 text-emerald-800', C: 'bg-amber-100 text-amber-800', D: 'bg-rose-100 text-rose-800' };
export interface SpLine { id: string; speaker?: string; tokens: Tok[] }
export const speakerKeys = (lines: SpLine[], sp: string): Set<string> => new Set(lines.filter((l) => l.speaker === sp).flatMap((l) => l.tokens.map((t) => t.key)));
export function speakerCounts(lines: SpLine[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) if (l.speaker) out[l.speaker] = (out[l.speaker] ?? 0) + 1;
  return out;
}

/* ---------- 匯出 ---------- */
export interface ExLine { start: number; end: number; text: string; speaker?: string; tokens: { key: string; text: string; start: number; end: number }[] }
/** 時間經過剪掉的範圍之後的新位置 */
export function remap(t: number, ranges: Range[]): number {
  let cut = 0;
  for (const [a, b] of ranges) { if (t >= b) cut += b - a; else if (t > a) cut += t - a; }
  return r3(t - cut);
}
const stamp = (t: number, comma: boolean) => {
  const ms = Math.round(Math.max(0, t) * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${comma ? ',' : '.'}${p(ms % 1000, 3)}`;
};
const mmss = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t) % 60).padStart(2, '0')}`;
/** mode before：原稿；after：拿掉選取的字之後（整句消失的不輸出，時間照剪掉後重算） */
export function exportTranscript(lines: ExLine[], picked: Set<string>, ranges: Range[], o: { format: 'txt' | 'md' | 'srt'; mode: 'before' | 'after' }): { text: string; count: number } {
  const rows: { start: number; end: number; text: string; speaker?: string }[] = [];
  for (const l of lines) {
    let text = l.text, start = l.start, end = l.end;
    if (o.mode === 'after') {
      const hit = l.tokens.some((t) => picked.has(t.key));
      if (hit) {
        const untimed = l.tokens.some((t) => t.key.endsWith('#*'));
        text = untimed ? '' : l.tokens.filter((t) => !picked.has(t.key)).map((t) => t.text).join('').trim();
      }
      if (!clean(text)) continue;
      start = remap(l.start, ranges); end = remap(l.end, ranges);
      if (end - start < 0.05) continue;
    }
    rows.push({ start, end, text, speaker: l.speaker });
  }
  const sp = (r: { speaker?: string }) => (r.speaker ? `${r.speaker}：` : '');
  let text = '';
  if (o.format === 'srt') text = rows.map((r, i) => `${i + 1}\n${stamp(r.start, true)} --> ${stamp(r.end, true)}\n${sp(r)}${r.text}\n`).join('\n');
  else if (o.format === 'md') text = rows.map((r) => `**[${mmss(r.start)}]** ${r.speaker ? `**${r.speaker}** ` : ''}${r.text}`).join('\n\n') + (rows.length ? '\n' : '');
  else text = rows.map((r) => `${sp(r)}${r.text}`).join('\n') + (rows.length ? '\n' : '');
  return { text, count: rows.length };
}

/* ---------- 前後跳轉 ---------- */
/** 在一串時間點裡找目前之後（或之前）最近的一個；沒有回傳 null */
export function stepTime(times: number[], now: number, dir: 1 | -1): number | null {
  const sorted = [...new Set(times.map(r3))].sort((a, b) => a - b);
  return (dir === 1 ? sorted.find((t) => t > now + 0.05) : [...sorted].reverse().find((t) => t < now - 0.05)) ?? null;
}
