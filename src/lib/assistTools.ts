/** 剪輯輔助的純計算：沒字幕時的章節、預告候選、口頭禪、縮到指定長度、處理紀錄。只用型別匯入，方便單元測試 */
import { captionHookScore } from './hookPrepend.ts';
import type { Caption } from './types';

// ---------- 章節 ----------
export interface ChapterItem {
  time: number;
  title: string;
}
const clip = (t: string, n = 12) => [...t.replace(/[\s，。！？、,.!?]/g, '')].slice(0, n).join('');

/** 字幕太少時的備案：每一段主軌片段一章，或每隔 N 秒一章。標題取那個時間點之後的第一句字幕 */
export function fallbackChapters(duration: number, placed: { start: number }[], captions: Pick<Caption, 'start' | 'text' | 'role'>[], mode: 'clips' | number): ChapterItem[] {
  const lines = captions.filter((c) => !c.role && c.text.trim()).sort((a, b) => a.start - b.start);
  const titleAt = (t: number, k: number) => {
    const hit = lines.find((c) => c.start >= t - 0.01);
    return hit ? clip(hit.text) || `章節 ${k + 1}` : `章節 ${k + 1}`;
  };
  let times: number[];
  if (mode === 'clips') times = placed.map((p) => Math.round(p.start * 10) / 10);
  else {
    const step = Math.max(10, mode);
    times = [];
    for (let t = 0; t < duration - step / 2; t += step) times.push(t);
  }
  times = [...new Set(times)].filter((t) => t < duration).sort((a, b) => a - b);
  if (times[0] !== 0) times.unshift(0);
  return times.map((time, k) => ({ time, title: titleAt(time, k) }));
}
export const retitleChapter = (list: ChapterItem[], i: number, title: string) => list.map((c, k) => (k === i ? { ...c, title: title.slice(0, 40) } : c));
/** 刪掉一章；第一章（0 秒）不能刪，YouTube 章節要從 0:00 開始 */
export const removeChapter = (list: ChapterItem[], i: number) => (i <= 0 ? list : list.filter((_, k) => k !== i));
/** 在 time 秒加一章（太靠近別章就不加） */
export function addChapterAt(list: ChapterItem[], time: number, title = ''): ChapterItem[] {
  const t = Math.round(time * 10) / 10;
  if (list.some((c) => Math.abs(c.time - t) < 3)) return list;
  return [...list, { time: t, title: title || `章節 ${list.length + 1}` }].sort((a, b) => a.time - b.time);
}

// ---------- 預告候選 ----------
export interface HookCandidate {
  start: number;
  end: number;
  text: string;
  score: number;
}
/** 最抓人的前 n 句（彼此不重疊），長度夾在 2.5–5 秒，可指定 */
export function hookCandidates(captions: Caption[], duration: number, emphasis: (t: string) => boolean, laugh: (t: string) => boolean, n = 3, lenSec?: number): HookCandidate[] {
  const early = Math.min(10, duration * 0.1);
  const ranked = captions
    .filter((c) => !c.role && c.start >= early && c.end <= duration)
    .map((c) => ({ c, score: captionHookScore(c, emphasis, laugh) }))
    .filter((x) => x.score >= 0.3)
    .sort((a, b) => b.score - a.score);
  const out: HookCandidate[] = [];
  for (const { c, score } of ranked) {
    const len = Math.min(5, Math.max(2.5, lenSec ?? c.end - c.start));
    const end = Math.min(duration, c.start + len);
    if (out.some((o) => c.start < o.end && end > o.start)) continue;
    out.push({ start: c.start, end, text: c.text.trim(), score });
    if (out.length >= n) break;
  }
  return out;
}

// ---------- 口頭禪 ----------
const FILLER = '(?:嗯+|呃+|欸+|哦+|喔+|啊+|那個|就是|然後|這個|對對對|對啊)';
const WHOLE = new RegExp(`^(?:${FILLER})+$`);
export interface FillerHit {
  captionId: string;
  start: number;
  end: number;
  text: string;
  /** 清掉口頭禪後剩下的字；空字串代表整句都是口頭禪 */
  cleaned: string;
}
/** 以標點切成小句，整小句都是口頭禪的拿掉；句首的「嗯、呃、欸」也拿掉。「這個很好」這種真的在說話的句子不會動 */
export function stripFillers(text: string): string {
  const parts = text.split(/([，,、。…！!？?\s]+)/);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    let seg = parts[i] ?? '';
    const sep = parts[i + 1] ?? '';
    if (WHOLE.test(seg.trim())) continue;
    seg = seg.replace(/^[嗯呃欸]+/, '');
    if (!seg) continue;
    out.push(seg + sep);
  }
  return out.join('').replace(/[，,、…\s]+$/, (m) => (/[。！!？?]/.test(m) ? m : '')).trim();
}
export function findFillers(captions: Caption[]): FillerHit[] {
  const out: FillerHit[] = [];
  for (const c of captions) {
    if (c.role) continue;
    const cleaned = stripFillers(c.text);
    if (cleaned !== c.text.trim()) out.push({ captionId: c.id, start: c.start, end: c.end, text: c.text, cleaned });
  }
  return out;
}
/** 整句口頭禪要剪掉的時間範圍：前後各留 0.05 秒；太短（不到 0.3 秒）不剪 */
export const fillerCuts = (hits: FillerHit[]): [number, number][] => hits.filter((h) => h.cleaned === '' && h.end - h.start >= 0.3).map((h) => [h.start + 0.05, h.end - 0.05]);
/** 只改字的口頭禪：文字換成清掉後的；逐字時間跟著失效所以拿掉 */
export function applyFillerText(captions: Caption[], hits: FillerHit[]): Caption[] {
  const map = new Map(hits.filter((h) => h.cleaned).map((h) => [h.captionId, h.cleaned]));
  return captions.map((c) => (map.has(c.id) ? { ...c, text: map.get(c.id)!, words: undefined } : c));
}

// ---------- 縮到指定長度 ----------
export interface ShrinkPlan {
  ranges: [number, number][];
  removed: number;
  resulting: number;
  reached: boolean;
  gaps: number;
  lines: number;
}
/** 先剪字幕之間的空檔（每段留 0.5 秒），還不夠就從最不抓人的字幕開始刪（不動第一句和重點句），最多刪掉全長的 40% */
export function shrinkPlan(captions: Caption[], duration: number, target: number, emphasis: (t: string) => boolean, laugh: (t: string) => boolean): ShrinkPlan {
  const need = duration - target;
  const empty: ShrinkPlan = { ranges: [], removed: 0, resulting: duration, reached: need <= 0, gaps: 0, lines: 0 };
  if (need <= 0) return empty;
  const lines = captions.filter((c) => !c.role && c.end <= duration + 0.5).sort((a, b) => a.start - b.start);
  if (lines.length < 3) return empty;
  const ranges: [number, number][] = [];
  let removed = 0;
  let gaps = 0;
  for (let i = 1; i < lines.length && removed < need; i++) {
    const g = lines[i].start - lines[i - 1].end;
    if (g >= 1.2) {
      const a = lines[i - 1].end + 0.25;
      const b = Math.min(lines[i].start - 0.25, a + (need - removed));
      if (b - a > 0.2) (ranges.push([a, b]), (removed += b - a), gaps++);
    }
  }
  let dropped = 0;
  if (removed < need) {
    const cap = duration * 0.4;
    const victims = lines
      .slice(1)
      .map((c) => ({ c, score: captionHookScore(c, emphasis, laugh) }))
      .filter((x) => x.score < 0.5)
      .sort((a, b) => a.score - b.score || b.c.end - b.c.start - (a.c.end - a.c.start));
    for (const { c } of victims) {
      if (removed >= need || removed >= cap) break;
      const a = c.start;
      const b = c.end;
      if (ranges.some(([x, y]) => a < y && b > x)) continue;
      ranges.push([a, b]);
      removed += b - a;
      dropped++;
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  return { ranges, removed, resulting: duration - removed, reached: duration - removed <= target + 0.5, gaps, lines: dropped };
}

// ---------- 處理紀錄 ----------
export type AssistKind = 'chapters' | 'hook' | 'boring' | 'aspect' | 'fillers' | 'shrink' | 'other';
export interface AssistEntry {
  id: string;
  kind: AssistKind;
  label: string;
  at: number;
}
export const MAX_LOG = 30;
export const pushLog = <T extends AssistEntry>(list: T[], e: T): T[] => [e, ...list].slice(0, MAX_LOG);
export const doneKinds = (list: Pick<AssistEntry, 'kind'>[]) => new Set(list.map((e) => e.kind));
export const KIND_LABELS: Record<AssistKind, string> = { chapters: '章節', hook: '預告開頭', boring: '畫面太平', aspect: '換比例', fillers: '口頭禪', shrink: '縮短長度', other: '其他' };
