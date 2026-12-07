/** 字幕配音的規則：念哪些字、分角色、重按只換改過的句子、字幕與配音對時、重疊檢查、匯入稿子。純運算 */
import { SPEAKER_COLORS, SPEAKER_NAMES } from './captionSpeakers.ts';
import type { AudioClip, Caption, ProjectData } from './types';

/** 舊版字幕配音沒有記是哪一句，只能用檔名認 */
export const DUB_NAME = '字幕配音';
const PREFIX = /^\s*([A-D])\s*[：:]\s*/;

export interface DubLine {
  id: string;
  start: number;
  end: number;
  /** 實際要念的字（拿掉說話者前綴） */
  text: string;
  /** 0 = A…；沒有標說話者是 undefined */
  speaker?: number;
}

export type DubScope = { kind: 'all' } | { kind: 'selected'; ids: string[] } | { kind: 'range'; start: number; end: number };

/** 要配音的字幕：跳過花字和圖卡；說話者看前綴，沒有前綴就看顏色 */
export function dubLines(captions: Caption[], scope: DubScope = { kind: 'all' }): DubLine[] {
  const plain = captions.filter((c) => !c.role).sort((a, b) => a.start - b.start);
  const colorOf = (c: Caption) => SPEAKER_COLORS.indexOf(c.style?.color?.toLowerCase());
  const marked = plain.some((c) => PREFIX.test(c.text) || colorOf(c) > 0);
  return plain
    .filter((c) => (scope.kind === 'selected' ? scope.ids.includes(c.id) : scope.kind === 'range' ? c.start < scope.end && c.end > scope.start : true))
    .map((c) => {
      const letter = c.text.match(PREFIX)?.[1];
      const color = colorOf(c);
      const speaker = letter ? SPEAKER_NAMES.indexOf(letter) : marked && color >= 0 ? color : undefined;
      return { id: c.id, start: c.start, end: c.end, text: c.text.replace(PREFIX, '').trim(), speaker };
    })
    .filter((l) => l.text);
}

export const speakersIn = (lines: DubLine[]) => [...new Set(lines.flatMap((l) => (l.speaker === undefined ? [] : [l.speaker])))].sort();

export interface DubItem extends DubLine {
  /** 聲音、語速、念法組成的識別，一樣就不用重念 */
  key: string;
}

type DubData = Pick<ProjectData, 'audio' | 'media' | 'captions'>;
const round = (v: number) => Math.round(v * 10000) / 10000;

const legacyOf = (d: DubData) => {
  const ids = new Set(d.media.filter((m) => m.origin === 'tts' && m.name === DUB_NAME).map((m) => m.id));
  return (a: AudioClip) => !a.dub && ids.has(a.mediaId);
};

/** 哪幾句需要（重）念：沒配過、或聲音文字改過 */
export function needsDub(d: DubData, items: DubItem[]): DubItem[] {
  return items.filter((i) => !d.audio.some((a) => a.dub?.captionId === i.id && a.dub.key === i.key));
}

/**
 * 套用配音：重念的句子換掉舊的；沒改的保留（音量、速度不動），字幕移動過就跟著移。
 * full = 這次是全部字幕，順便清掉字幕已經刪掉的配音
 */
export function applyDub<T extends DubData>(d: T, items: DubItem[], made: AudioClip[], full: boolean): T {
  const redo = new Set(made.map((a) => a.dub!.captionId));
  const wanted = new Map(items.map((i) => [i.id, i]));
  const exists = new Set(d.captions.filter((c) => !c.role).map((c) => c.id));
  const legacy = legacyOf(d);
  const audio = d.audio.flatMap((a): AudioClip[] => {
    if (a.dub) {
      if (redo.has(a.dub.captionId)) return [];
      if (full && !exists.has(a.dub.captionId)) return [];
      const item = wanted.get(a.dub.captionId);
      return item && Math.abs(item.start - a.dub.at) > 0.001 ? [{ ...a, start: Math.max(0, round(a.start + item.start - a.dub.at)), dub: { ...a.dub, at: item.start } }] : [a];
    }
    return legacy(a) && items.some((i) => redo.has(i.id) && Math.abs(i.start - a.start) < 0.05) ? [] : [a];
  });
  return { ...d, audio: [...audio, ...made] };
}

// ---------- 字幕和配音對時 ----------
const lengthOf = (a: AudioClip) => (a.out - a.in) / (a.speed ?? 1);

/** 字幕結束時間改成配音實際念完的時間（不蓋到下一句）。回傳改了幾句 */
export function fitCaptionsToVoice(captions: Caption[], voice: AudioClip[], locked: (id: string) => boolean = () => false): { captions: Caption[]; changed: number } {
  const plain = captions.filter((c) => !c.role).sort((a, b) => a.start - b.start);
  const ends = new Map<string, number>();
  for (const [i, c] of plain.entries()) {
    if (locked(c.id)) continue;
    const clips = voice.filter((a) => (a.dub ? a.dub.captionId === c.id : Math.abs(a.start - c.start) < 0.15));
    if (!clips.length) continue;
    const spoken = Math.max(...clips.map((a) => a.start + lengthOf(a)));
    const next = plain[i + 1]?.start ?? Infinity;
    const end = round(Math.max(c.start + 0.2, Math.min(spoken, next)));
    if (Math.abs(end - c.end) > 0.05) ends.set(c.id, end);
  }
  return {
    changed: ends.size,
    captions: captions.map((c) => {
      const end = ends.get(c.id);
      if (end === undefined) return c;
      // 逐字時間依比例拉伸
      const k = (end - c.start) / Math.max(0.01, c.end - c.start);
      const at = (t: number) => round(c.start + (t - c.start) * k);
      return { ...c, end, ...(c.words ? { words: c.words.map((w) => ({ ...w, start: at(w.start), end: at(w.end) })) } : {}) };
    }),
  };
}

// ---------- 配音重疊 ----------
export interface VoiceOverlap {
  first: string;
  second: string;
  at: number;
  seconds: number;
}

export function voiceOverlaps(voice: AudioClip[]): VoiceOverlap[] {
  const list = [...voice].sort((a, b) => a.start - b.start);
  const out: VoiceOverlap[] = [];
  let last: AudioClip | undefined;
  for (const a of list) {
    if (last) {
      const end = last.start + lengthOf(last);
      if (end - a.start > 0.05) out.push({ first: last.id, second: a.id, at: a.start, seconds: round(Math.min(end, a.start + lengthOf(a)) - a.start) });
    }
    if (!last || a.start + lengthOf(a) > last.start + lengthOf(last)) last = a;
  }
  return out;
}

/** 撞在一起的往後順延；原本跟它同時開始的字幕一起移 */
export function pushApart<T extends DubData>(d: T, voiceIds: Set<string>, locked: (id: string) => boolean = () => false, gap = 0.05): { data: T; moved: number } {
  const list = d.audio.filter((a) => voiceIds.has(a.id)).sort((a, b) => a.start - b.start);
  const moves = new Map<string, number>();
  let free = 0;
  for (const a of list) {
    const start = a.start < free - gap - 0.001 ? round(free) : a.start;
    if (start !== a.start) moves.set(a.id, start - a.start);
    free = Math.max(free, start + lengthOf(a) + gap);
  }
  if (!moves.size) return { data: d, moved: 0 };
  const captionMoves = new Map<string, number>();
  for (const a of list) {
    const by = moves.get(a.id);
    if (!by) continue;
    for (const c of d.captions) {
      if (!c.role && !locked(c.id) && (a.dub ? a.dub.captionId === c.id : Math.abs(c.start - a.start) < 0.15)) captionMoves.set(c.id, by);
    }
  }
  const shift = <S extends { start: number; end: number }>(x: S, by: number) => ({ ...x, start: round(x.start + by), end: round(x.end + by) });
  return {
    moved: moves.size,
    data: {
      ...d,
      audio: d.audio.map((a) => {
        const by = moves.get(a.id);
        if (!by) return a;
        return { ...a, start: round(a.start + by), ...(a.dub && captionMoves.has(a.dub.captionId) ? { dub: { ...a.dub, at: round(a.dub.at + by) } } : {}) };
      }),
      captions: d.captions.map((c) => {
        const by = captionMoves.get(c.id);
        return by ? { ...shift(c, by), ...(c.words ? { words: c.words.map((w) => shift(w, by)) } : {}) } : c;
      }),
    },
  };
}

// ---------- 匯入稿子 ----------
export const SCRIPT_MAX = 2000;

/** .srt 只留字幕文字；.txt 原樣帶入。超過上限的切掉 */
export function importScript(name: string, content: string, max = SCRIPT_MAX): { text: string; cut: boolean } {
  let text = content.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (/\.(srt|vtt)$/i.test(name)) {
    text = text
      .split(/\n{2,}/)
      .map((block) => {
        const lines = block.split('\n');
        const at = lines.findIndex((l) => l.includes('-->'));
        return at < 0 ? '' : lines.slice(at + 1).join('').replace(/<[^>]*>|\{[^}]*\}/g, '').trim();
      })
      .filter(Boolean)
      .join('\n');
  }
  text = text.trim();
  return { text: text.slice(0, max), cut: text.length > max };
}
