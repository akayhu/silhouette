/** 章節：把標記點轉成 YouTube 說明欄可貼的時間戳（0:00 開頭、至少 3 個、每段至少 10 秒） */
import type { Marker } from './types';

/** 標記可以選的顏色（沒選就是預設的黃色） */
export const MARKER_COLORS = ['#f2b705', '#ff5a3c', '#22a55b', '#2f7bff', '#8b5cf6', '#16171b'] as const;
export const MAX_NOTE = 80;

/** 整理標記的顏色與備註：顏色不在清單裡就丟掉，備註去頭尾空白、限制長度 */
export function cleanMarkerExtras(m: { color?: unknown; note?: unknown }): { color?: string; note?: string } {
  const color = typeof m.color === 'string' && (MARKER_COLORS as readonly string[]).includes(m.color) ? m.color : undefined;
  const note = typeof m.note === 'string' && m.note.trim() ? m.note.trim().slice(0, MAX_NOTE) : undefined;
  return { ...(color ? { color } : {}), ...(note ? { note } : {}) };
}

export interface Chapter {
  time: number;
  title: string;
}

/** 時間戳：1:05、12:30，超過一小時用 1:02:03 */
export function stamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** 勾成章節的標記，依時間排序；沒填名稱的依序叫「章節 N」。第一章不在 0 秒就補一個「開頭」 */
export function chaptersOf(markers: Marker[], duration: number): Chapter[] {
  const list = markers
    .filter((m) => m.chapter && m.time < duration)
    .sort((a, b) => a.time - b.time)
    .map((m, i) => ({ time: m.time, title: m.label?.trim() || `章節 ${i + 1}` }));
  if (list.length && list[0].time >= 1) list.unshift({ time: 0, title: '開頭' });
  return list;
}

export const chapterText = (chapters: Chapter[]) => chapters.map((c) => `${stamp(c.time)} ${c.title}`).join('\n');

/** YouTube 的規則沒滿足時，章節不會顯示；先提醒 */
export function chapterWarnings(chapters: Chapter[]): string[] {
  const out: string[] = [];
  if (chapters.length < 3) out.push('至少要 3 個章節，YouTube 才會顯示章節');
  if (chapters.some((c, i) => i > 0 && c.time - chapters[i - 1].time < 10)) out.push('每個章節至少 10 秒');
  return out;
}
