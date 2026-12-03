/** 多選項目的對齊與等距排列（只動時間，不改長度）：字幕、貼紙、疊加片段、音訊 */
import type { ProjectData } from './types.ts';

export type AlignMode = 'start' | 'end' | 'distribute';
export interface AlignItem {
  type: string;
  id: string;
}

interface Span {
  type: 'caption' | 'sticker' | 'overlay' | 'audio';
  id: string;
  start: number;
  end: number;
}

const len = (c: { in: number; out: number; speed?: number }) => (c.out - c.in) / (c.speed ?? 1);

function spansOf(data: ProjectData, items: AlignItem[]): Span[] {
  const pick = (type: string) => new Set(items.filter((i) => i.type === type).map((i) => i.id));
  const caps = pick('caption');
  const stks = pick('sticker');
  const ovs = pick('overlay');
  const aus = pick('audio');
  return [
    ...data.captions.filter((c) => caps.has(c.id)).map((c): Span => ({ type: 'caption', id: c.id, start: c.start, end: c.end })),
    ...data.stickers.filter((c) => stks.has(c.id)).map((c): Span => ({ type: 'sticker', id: c.id, start: c.start, end: c.end })),
    ...data.overlays.filter((c) => ovs.has(c.id)).map((c): Span => ({ type: 'overlay', id: c.id, start: c.start, end: c.start + len(c) })),
    ...data.audio.filter((c) => aus.has(c.id)).map((c): Span => ({ type: 'audio', id: c.id, start: c.start, end: c.start + len(c) })),
  ];
}

/** 各項目要移到的新開始時間；少於 2 個（等距要 3 個）回傳 null */
export function alignTargets(spans: Span[], mode: AlignMode): Map<string, number> | null {
  if (spans.length < (mode === 'distribute' ? 3 : 2)) return null;
  const out = new Map<string, number>();
  if (mode === 'start') {
    const t = Math.min(...spans.map((s) => s.start));
    spans.forEach((s) => out.set(s.id, t));
  } else if (mode === 'end') {
    const t = Math.max(...spans.map((s) => s.end));
    spans.forEach((s) => out.set(s.id, Math.max(0, t - (s.end - s.start))));
  } else {
    const sorted = [...spans].sort((a, b) => a.start - b.start);
    const total = sorted.reduce((n, s) => n + (s.end - s.start), 0);
    const left = sorted[0].start;
    const right = Math.max(...sorted.map((s) => s.end));
    const gap = Math.max(0, (right - left - total) / (sorted.length - 1));
    let at = left;
    for (const s of sorted) {
      out.set(s.id, at);
      at += s.end - s.start + gap;
    }
  }
  return out;
}

export function alignItems(data: ProjectData, items: AlignItem[], mode: AlignMode): { data: ProjectData; count: number } {
  const targets = alignTargets(spansOf(data, items), mode);
  if (!targets) return { data, count: 0 };
  const shift = <T extends { id: string; start: number }>(x: T): number => (targets.has(x.id) ? targets.get(x.id)! - x.start : 0);
  let moved = 0;
  const mv = <T extends { id: string; start: number }>(x: T, f: (d: number) => T): T => {
    const d = shift(x);
    if (!targets.has(x.id) || Math.abs(d) < 1e-9) return x;
    moved++;
    return f(d);
  };
  const next: ProjectData = {
    ...data,
    captions: data.captions.map((c) => mv(c, (d) => ({ ...c, start: c.start + d, end: c.end + d, ...(c.words ? { words: c.words.map((w) => ({ ...w, start: w.start + d, end: w.end + d })) } : {}) }))),
    stickers: data.stickers.map((c) => mv(c, (d) => ({ ...c, start: c.start + d, end: c.end + d }))),
    overlays: data.overlays.map((c) => mv(c, (d) => ({ ...c, start: c.start + d }))),
    audio: data.audio.map((c) => mv(c, (d) => ({ ...c, start: c.start + d }))),
  };
  return { data: next, count: moved };
}
