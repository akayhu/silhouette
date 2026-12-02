/**
 * 重排主軌片段時，讓「掛在片段上」的字幕、貼紙、疊加跟著走。
 * 開始時間落在某個片段範圍內的項目，就跟著那個片段平移同樣的秒數；範圍外的項目不動。
 * 音樂、標記不移動（它們不是掛在某個片段上）；鎖定軌道上的項目也不動。
 */
import { isLocked, layoutMain, trackOf } from './timeline.ts';
import type { ProjectData } from './types';

const EPS = 1e-6;

export function relinkAfterReorder(before: ProjectData, after: ProjectData): ProjectData {
  const oldAt = new Map(layoutMain(before.clips).map((c) => [c.id, c]));
  const shifts = layoutMain(after.clips).flatMap((c) => {
    const old = oldAt.get(c.id);
    return old && Math.abs(c.start - old.start) > EPS ? [{ from: old.start, to: old.end, delta: c.start - old.start }] : [];
  });
  if (!shifts.length) return after;
  const deltaOf = (start: number) => shifts.find((s) => start >= s.from - EPS && start < s.to - EPS)?.delta ?? 0;
  let changed = false;
  const open = (type: 'caption' | 'sticker' | 'overlay', id: string) => !isLocked(after, trackOf({ type, id }, after));
  const shiftSpan = <T extends { id: string; start: number; end: number; words?: { start: number; end: number }[] }>(type: 'caption' | 'sticker', x: T): T => {
    const delta = open(type, x.id) ? deltaOf(x.start) : 0;
    if (!delta) return x;
    changed = true;
    return { ...x, start: x.start + delta, end: x.end + delta, ...(x.words ? { words: x.words.map((w) => ({ ...w, start: w.start + delta, end: w.end + delta })) } : {}) };
  };
  const captions = after.captions.map((c) => shiftSpan('caption', c));
  const stickers = after.stickers.map((st) => shiftSpan('sticker', st));
  const overlays = after.overlays.map((o) => {
    const delta = open('overlay', o.id) ? deltaOf(o.start) : 0;
    if (!delta) return o;
    changed = true;
    return { ...o, start: o.start + delta };
  });
  return changed ? { ...after, captions: captions.slice().sort((a, b) => a.start - b.start), stickers, overlays } : after;
}
