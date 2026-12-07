/**
 * 逐字稿上的編輯：改字保留逐字時間、分段、搬移整句、跳接遮掩、剪掉紀錄與救回、提示音。
 * 主軌的排版與分割由呼叫端傳入（timeline.ts 的 layoutMain／splitMainAt），這裡只做資料運算。
 */
import type { Caption, CutEntry, ProjectData, VideoClip } from './types';

export type Range = [number, number];
type Placed = VideoClip & { start: number; end: number };
export interface TimelineOps {
  layout: (clips: VideoClip[]) => Placed[];
  split: (d: ProjectData, t: number) => ProjectData;
}
type Word = NonNullable<Caption['words']>[number];

const EPS = 0.02;
const len = (s: string) => [...s].length;

/** 改一句字幕的文字：沒改到的字保留原本的逐字時間，改到的部分沿用被換掉那幾個字的時間 */
export function retimeText(c: Caption, text: string): Caption {
  const base = { ...c, text, spans: undefined };
  const words = c.words;
  if (!words?.length || words.reduce((n, w) => n + len(w.text), 0) !== len(c.text)) return { ...base, words: undefined };
  const before = [...c.text], after = [...text];
  let p = 0;
  while (p < before.length && p < after.length && before[p] === after[p]) p++;
  let s = 0;
  while (s < before.length - p && s < after.length - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;

  let at = 0;
  const spans = words.map((w) => {
    const from = at;
    at += len(w.text);
    return { w, from, to: at };
  });
  const head = spans.filter((x) => x.to <= p);
  const tail = spans.filter((x) => x.from >= before.length - s && x.to > p);
  const mid = spans.slice(head.length, spans.length - tail.length);
  const headChars = head.length ? head[head.length - 1].to : 0;
  const tailChars = tail.length ? before.length - tail[0].from : 0;
  const middle = after.slice(headChars, after.length - tailChars);

  let next: Word[] = head.map((x) => x.w);
  let rest: Word[] = tail.map((x) => x.w);
  if (middle.length && mid.length) {
    const old = mid.reduce((n, x) => n + len(x.w.text), 0);
    if (old === middle.length) {
      let i = 0;
      for (const x of mid) next.push({ ...x.w, text: middle.slice(i, (i += len(x.w.text))).join('') });
    } else next.push({ ...mid[0].w, text: middle.join(''), end: mid[mid.length - 1].w.end });
  } else if (middle.length) {
    // 純插入：併到前一個字（沒有前一個就併到後一個）
    if (next.length) next[next.length - 1] = { ...next[next.length - 1], text: next[next.length - 1].text + middle.join('') };
    else if (rest.length) rest = [{ ...rest[0], text: middle.join('') + rest[0].text }, ...rest.slice(1)];
  }
  next = [...next, ...rest];
  return next.length ? { ...base, words: next } : { ...base, words: undefined };
}

/** 依停頓把句子併成段落：回傳每段包含的句子索引。停頓超過 gap 秒或整段超過 maxLen 秒就換段 */
export function paragraphs(lines: { start: number; end: number }[], gap = 0.8, maxLen = 25): number[][] {
  const out: number[][] = [];
  lines.forEach((l, i) => {
    const group = out[out.length - 1];
    if (group && l.start - lines[i - 1].end <= gap && l.end - lines[group[0]].start <= maxLen) group.push(i);
    else out.push([i]);
  });
  return out;
}

/** 每一句在影片上佔的範圍：跟前後句之間的停頓各分一半，搬移時氣口跟著走 */
export function lineBounds(lines: { start: number; end: number }[], total: number, edge = 0.2): Range[] {
  return lines.map((l, i) => {
    const prev = lines[i - 1], next = lines[i + 1];
    const a = prev ? (prev.end + l.start) / 2 : Math.max(0, l.start - edge);
    const b = next ? (l.end + next.start) / 2 : Math.min(total, l.end + edge);
    return [Math.min(a, l.start), Math.max(b, Math.min(l.end, total))] as Range;
  });
}

/**
 * 把 [a, b] 這段搬到時間點 to（to 是搬移前的時間，必須在這段之外）。
 * 畫面、字幕、貼紙、疊加、旁白和音效一起搬；背景音樂（stays 回傳 true）留在原位。
 */
export function moveSpan(d: ProjectData, [a, b]: Range, to: number, ops: TimelineOps, stays: (mediaId: string) => boolean = () => false): ProjectData {
  if (b - a < 0.05 || (to > a - EPS && to < b + EPS)) return d;
  const cut = ops.split(ops.split(ops.split(d, a), b), to);
  const placed = ops.layout(cut.clips);
  const inside = (c: Placed) => (c.start + c.end) / 2 >= a && (c.start + c.end) / 2 < b;
  const moving = placed.filter(inside).map((c) => c.id);
  if (!moving.length) return d;
  const others = cut.clips.filter((c) => !moving.includes(c.id));
  const index = placed.filter((c) => !inside(c) && (c.start + c.end) / 2 < to).length;
  const picked = cut.clips.filter((c) => moving.includes(c.id));
  const clips = [...others.slice(0, index), ...picked, ...others.slice(index)];

  const size = b - a;
  const shiftOf = (t: number) => {
    if (t >= a && t < b) return to > b ? to - size - a : to - a;
    if (to > b && t >= b && t < to) return -size;
    if (to < a && t >= to && t < a) return size;
    return 0;
  };
  const move = <T extends { start: number; end: number; words?: Word[] }>(x: T): T => {
    const k = shiftOf((x.start + x.end) / 2);
    return k ? { ...x, start: x.start + k, end: x.end + k, ...(x.words ? { words: x.words.map((w) => ({ ...w, start: w.start + k, end: w.end + k })) } : {}) } : x;
  };
  const moveStart = <T extends { start: number; mediaId: string }>(x: T): T => ({ ...x, start: x.start + shiftOf(x.start + EPS) });
  return {
    ...cut,
    clips,
    captions: cut.captions.map(move).sort((x, y) => x.start - y.start),
    stickers: (cut.stickers ?? []).map(move),
    overlays: (cut.overlays ?? []).map(moveStart),
    audio: cut.audio.map((x) => (stays(x.mediaId) ? x : moveStart(x))),
  };
}

export const JUMP_SCALE = 1.08;
const plain = { x: 0, y: 0, rotation: 0, fit: 'cover' as const };

/** 跳接遮掩：同一支素材中間被剪掉的接點，前後兩段交替放大一點。on=false 就拿掉 */
export function jumpZoom(clips: VideoClip[], on: boolean): { clips: VideoClip[]; count: number } {
  let zoom = false, count = 0;
  const out = clips.map((c, i) => {
    const prev = clips[i - 1];
    if (!prev || prev.mediaId !== c.mediaId) zoom = false;
    else if (Math.abs(prev.out - c.in) > 0.05) zoom = !zoom;
    const scale = c.transform?.scale ?? 1;
    const want = on && zoom;
    // 使用者自己調過大小的片段不動
    if (want && Math.abs(scale - 1) < 1e-3) {
      count++;
      return { ...c, transform: { ...plain, ...c.transform, scale: JUMP_SCALE } };
    }
    if (!want && c.transform && Math.abs(scale - JUMP_SCALE) < 1e-3) {
      count++;
      return { ...c, transform: { ...c.transform, scale: 1 } };
    }
    return c;
  });
  return { clips: out, count };
}

const sourceAt = (placed: Placed[], t: number) => {
  const c = placed.find((p) => t >= p.start && t < p.end);
  return c ? { mediaId: c.mediaId, t: c.in + (t - c.start) * c.speed } : null;
};

/** 剪之前先記下每一段會剪掉什麼，之後可以單獨救回 */
export function cutEntries(d: ProjectData, ranges: Range[], ops: TimelineOps, id: () => string, at = Date.now()): CutEntry[] {
  const placed = ops.layout(d.clips);
  return ranges.flatMap(([a, b]) => {
    const clips = placed.flatMap((p) => {
      const s = Math.max(a, p.start), e = Math.min(b, p.end);
      if (e - s < 0.04) return [];
      const { start, end: _end, ...clip } = p;
      const { index: _i, overlap: _o, ...rest } = clip as typeof clip & { index?: number; overlap?: number };
      return [{ ...rest, transition: undefined, in: p.in + (s - start) * p.speed, out: p.in + (e - start) * p.speed }];
    });
    if (!clips.length) return [];
    const rel = (w: Word) => ({ ...w, start: w.start - a, end: w.end - a });
    const captions = d.captions.filter((c) => c.start < b - EPS && c.end > a + EPS).map((c) => {
      const words = c.words?.filter((w) => (w.start + w.end) / 2 >= a && (w.start + w.end) / 2 < b);
      const whole = c.words?.length ? words!.length === c.words.length : c.start >= a - EPS && c.end <= b + EPS;
      return { whole, words: words?.map(rel), caption: { ...c, start: c.start - a, end: c.end - a, words: c.words?.map(rel) } };
    });
    const text = captions.map((x) => (x.words ? x.words.map((w) => w.text).join('') : x.whole ? x.caption.text : '')).join('');
    return [{ id: id(), at, text, duration: b - a, before: a > EPS ? sourceAt(placed, a - 0.001) : null, after: sourceAt(placed, b + 0.001), clips, captions }];
  });
}

export const addToCutLog = (log: CutEntry[] | undefined, entries: CutEntry[], max = 30): CutEntry[] => [...entries, ...(log ?? [])].slice(0, max);

/** 把一段剪掉的內容放回去（依素材裡的位置找回原處，之後又剪過別的地方也不受影響）。素材已刪除就回傳 null */
export function restoreCut(d: ProjectData, e: CutEntry, ops: TimelineOps, id: () => string): ProjectData | null {
  if (e.clips.some((c) => !d.media.some((m) => m.id === c.mediaId))) return null;
  const placed = ops.layout(d.clips);
  const find = (x: CutEntry['before']) => {
    if (!x) return null;
    const c = placed.find((p) => p.mediaId === x.mediaId && x.t >= p.in - 0.05 && x.t <= p.out + 0.05);
    return c ? Math.min(c.end, Math.max(c.start, c.start + (x.t - c.in) / c.speed)) : null;
  };
  const end = placed.length ? placed[placed.length - 1].end : 0;
  const T = e.before === null ? 0 : (find(e.before) ?? find(e.after) ?? end);
  const base = ops.split(d, T);
  const index = ops.layout(base.clips).filter((c) => (c.start + c.end) / 2 < T).length;
  const clips = [...base.clips.slice(0, index), ...e.clips.map((c) => ({ ...c, id: id() })), ...base.clips.slice(index)];

  const L = e.duration;
  const later = (t: number) => t >= T - EPS;
  const shiftWords = (words: Word[] | undefined, k: number) => words?.map((w) => ({ ...w, start: w.start + k, end: w.end + k }));
  const spread = <T extends { start: number; end: number; words?: Word[] }>(x: T): T => {
    if (later(x.start)) return { ...x, start: x.start + L, end: x.end + L, ...(x.words ? { words: shiftWords(x.words, L) } : {}) };
    if (x.end <= T + EPS) return x;
    return { ...x, end: x.end + L, ...(x.words ? { words: x.words.map((w) => (later(w.start) ? { ...w, start: w.start + L, end: w.end + L } : w)) } : {}) };
  };
  const shiftStart = <T extends { start: number }>(x: T): T => (later(x.start) ? { ...x, start: x.start + L } : x);

  const captions = base.captions.map(spread);
  for (const saved of e.captions) {
    const i = captions.findIndex((c) => c.id === saved.caption.id);
    const full = { ...saved.caption, start: saved.caption.start + T, end: saved.caption.end + T, words: shiftWords(saved.caption.words, T) };
    if (i < 0) {
      if (saved.whole) captions.push(full);
      continue;
    }
    const cur = captions[i];
    const back = shiftWords(saved.words, T);
    if (back?.length && cur.words?.length) {
      const words = [...cur.words, ...back].sort((x, y) => x.start - y.start);
      captions[i] = { ...cur, words, text: words.map((w) => w.text).join(''), spans: undefined, start: Math.min(cur.start, words[0].start), end: Math.max(cur.end, words[words.length - 1].end) };
    } else if (!cur.words) {
      captions[i] = { ...cur, start: Math.min(cur.start, Math.max(full.start, T)), end: Math.max(cur.end, Math.min(full.end, T + L)) };
    }
  }
  return {
    ...base,
    clips,
    captions: captions.sort((x, y) => x.start - y.start),
    stickers: (base.stickers ?? []).map(spread),
    overlays: (base.overlays ?? []).map(shiftStart),
    // 原本跟影片一起結束的配樂，剪掉時被縮短過，放回去也跟著延長
    audio: base.audio.map((x) => {
      const m = base.media.find((k) => k.id === x.mediaId);
      const music = m && m.origin !== 'tts' && m.origin !== 'record' && m.cat !== 'voice' && m.cat !== 'sfx';
      const toEnd = music && !later(x.start) && Math.abs(x.start + (x.out - x.in) / (x.speed ?? 1) - end) < 0.05;
      return toEnd ? { ...x, out: Math.min(m!.duration, x.out + L * (x.speed ?? 1)) } : shiftStart(x);
    }),
    cutLog: (base.cutLog ?? []).filter((x) => x.id !== e.id),
  };
}

/** 消音用的嗶聲（1 kHz，頭尾淡入淡出避免爆音） */
export function beepSamples(seconds: number, sampleRate = 24000): Float32Array {
  const n = Math.max(1, Math.round(seconds * sampleRate));
  const ramp = Math.min(n / 2, sampleRate * 0.008);
  return Float32Array.from({ length: n }, (_, i) => 0.25 * Math.min(1, i / ramp, (n - 1 - i) / ramp) * Math.sin((2 * Math.PI * 1000 * i) / sampleRate));
}

/** 強調用的「叮」聲（兩個泛音、指數衰減） */
export function dingSamples(sampleRate = 24000): Float32Array {
  const n = Math.round(0.5 * sampleRate);
  return Float32Array.from({ length: n }, (_, i) => {
    const t = i / sampleRate;
    return Math.min(1, i / (sampleRate * 0.003)) * Math.exp(-t * 9) * 0.28 * (Math.sin(2 * Math.PI * 1320 * t) + 0.5 * Math.sin(2 * Math.PI * 2640 * t));
  });
}
