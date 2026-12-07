import type { Aspect, AudioClip, BaseTrackKey, Caption, CaptionStyle, CaptionWord, ClipTransform, MediaItem, OverlayClip, ProjectData, TrackKey, VideoClip } from './types';
import { uid } from './format';
import { captionWords, splitCaptionByTime } from './captions';

export { captionWords };

export const MIN_CLIP = 0.1;

export const TRACK_LABELS: Record<BaseTrackKey, string> = {
  caption: '字幕軌',
  sticker: '貼紙軌',
  overlay: '疊加軌',
  main: '主軌',
  'audio-music': '背景音樂軌',
  'audio-voice': '人聲軌',
  'audio-sfx': '音效軌',
};

/** 軌道的完整名稱（鎖定提示用）：字幕依重疊分出來的列沒有固定名字，補上第幾列 */
export function trackLabel(track: TrackKey): string {
  if (track in TRACK_LABELS) return TRACK_LABELS[track as BaseTrackKey];
  return `字幕${Number(track.slice('caption-'.length)) + 1}軌`;
}

/** 重疊的字幕（含花字）依開始時間分到不同列，不會互相蓋住；沒有重疊時永遠是第 0 列 */
export function captionLanes(captions: Caption[]): { c: Caption; lane: number }[] {
  const ends: number[] = [];
  return [...captions]
    .sort((a, b) => a.start - b.start)
    .map((c) => {
      let lane = ends.findIndex((e) => e <= c.start + 0.001);
      if (lane < 0) lane = ends.length;
      ends[lane] = c.end;
      return { c, lane };
    });
}
/** 第 0 列沿用原本的 'caption'，不改變既有專案的鎖定設定；之後每列是獨立的 track key */
export const captionTrackKey = (lane: number): TrackKey => (lane === 0 ? 'caption' : (`caption-${lane}` as TrackKey));
/** 目前字幕用到的所有列（永遠含第 0 列），用在「只要有一列鎖定就不要整批動字幕」的批次操作 */
export function captionTrackKeys(captions: Caption[]): TrackKey[] {
  const lanes = new Set(captionLanes(captions).map((r) => r.lane));
  lanes.add(0);
  return [...lanes].map(captionTrackKey);
}

/** 音訊依素材判斷屬於哪一類：朗讀配音、音效庫的音效，其餘都算背景音樂 */
export const audioCategoryOf = (m: MediaItem | undefined): 'music' | 'voice' | 'sfx' => {
  if (m?.cat) return m.cat;
  if (m?.origin === 'tts' || m?.origin === 'record') return 'voice';
  if (m && /\/music\/sfx-/.test(m.url)) return 'sfx';
  return 'music';
};
export const audioTrackOf = (a: AudioClip, media: MediaItem[]): TrackKey => `audio-${audioCategoryOf(media.find((m) => m.id === a.mediaId))}`;

/**
 * 配樂自動閃避（ducking）：有人聲的時間範圍（非花字字幕、朗讀／錄音的音訊片段）配樂音量自動降低，
 * 沒人聲時回升，不用使用者自己調；純資料運算，不用任何 AI 模型。
 */
export interface DuckRange {
  start: number;
  end: number;
}
const DUCK_GAP = 0.4; // 間隔在這麼短的人聲片段合併成一段，避免配樂音量一直跳動
const DUCK_RAMP = 0.25; // 淡入淡出到閃避音量的秒數，避免音量瞬間跳一下很突兀
export const DUCK_AMOUNT = 0.35; // 閃避時配樂降到原音量的比例（預設）

/** 這個專案閃避時配樂剩下的音量比例；關掉閃避就是 1（不壓低） */
export const duckAmountOf = (d: Pick<ProjectData, 'duck'>) => (d.duck?.off ? 1 : Math.min(1, Math.max(0, d.duck?.amount ?? DUCK_AMOUNT)));

/** 專案裡有人聲的時間範圍（合併相鄰很近的幾段） */
export function voiceActivityRanges(d: Pick<ProjectData, 'captions' | 'audio' | 'media'>): DuckRange[] {
  const fromCaptions = d.captions.filter((c) => !c.role).map((c) => ({ start: c.start, end: c.end }));
  const fromVoiceAudio = d.audio
    .filter((a) => audioCategoryOf(d.media.find((m) => m.id === a.mediaId)) === 'voice')
    .map((a) => ({ start: a.start, end: a.start + clipLength(a) }));
  const sorted = [...fromCaptions, ...fromVoiceAudio].sort((a, b) => a.start - b.start);
  const merged: DuckRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + DUCK_GAP) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged;
}

/** 有旁白（朗讀／錄音音訊）時，影片原聲剩下的比例；1 = 不壓低 */
export const originalDuckOf = (d: Pick<ProjectData, 'duck'>) => Math.min(1, Math.max(0, d.duck?.original ?? 1));

/** 旁白的時間範圍（只看朗讀／錄音的音訊片段，不看字幕：字幕常常就是原聲在說的話） */
export function voiceoverRanges(d: Pick<ProjectData, 'audio' | 'media'>): DuckRange[] {
  return voiceActivityRanges({ captions: [], audio: d.audio, media: d.media });
}

/** 某個時間點的配樂閃避增益（1 = 原音量，amount = 完全閃避），邊界有淡入淡出不會跳音量 */
export function duckGainAt(ranges: DuckRange[], t: number, amount = DUCK_AMOUNT): number {
  let gain = 1;
  for (const r of ranges) {
    let g = 1;
    if (t >= r.start && t <= r.end) g = amount;
    else if (t < r.start && t >= r.start - DUCK_RAMP) g = amount + (1 - amount) * ((r.start - t) / DUCK_RAMP);
    else if (t > r.end && t <= r.end + DUCK_RAMP) g = amount + (1 - amount) * ((t - r.end) / DUCK_RAMP);
    gain = Math.min(gain, g);
  }
  return gain;
}

/** 選取項目對應到哪一條軌道；音訊依素材類型分成三條獨立軌道，字幕依重疊分到的列各自獨立。標記不屬於任何軌道，不會真的鎖定 */
export const trackOf = (item: { type: 'clip' | 'audio' | 'caption' | 'sticker' | 'overlay' | 'marker'; id: string }, d: Pick<ProjectData, 'audio' | 'media' | 'captions'>): TrackKey => {
  if (item.type === 'clip' || item.type === 'marker') return 'main';
  if (item.type === 'caption') return captionTrackKey(captionLanes(d.captions).find((r) => r.c.id === item.id)?.lane ?? 0);
  if (item.type !== 'audio') return item.type;
  const clip = d.audio.find((a) => a.id === item.id);
  return clip ? audioTrackOf(clip, d.media) : 'audio-music';
};
export const isLocked = (d: Pick<ProjectData, 'locks'>, track: TrackKey) => !!d.locks?.[track];
/** 某一句字幕目前所在的列有沒有被鎖定 */
export const captionLocked = (d: Pick<ProjectData, 'locks' | 'captions'>, id: string) =>
  isLocked(d, captionTrackKey(captionLanes(d.captions).find((r) => r.c.id === id)?.lane ?? 0));

export const DEFAULT_TRANSFORM: ClipTransform = { x: 0, y: 0, scale: 1, rotation: 0, fit: 'contain' };
export const transformOf = (c: VideoClip): ClipTransform => ({ ...DEFAULT_TRANSFORM, ...c.transform });

export const clipLength = (c: { in: number; out: number; speed?: number }) => (c.out - c.in) / (c.speed ?? 1);

export interface PlacedClip extends VideoClip {
  start: number;
  end: number;
  index: number;
  /** 和前一段重疊的秒數（轉場長度），沒有轉場為 0 */
  overlap: number;
}

/** 轉場實際重疊的秒數：最多佔前後兩段各一半，避免三段同時重疊 */
export function transitionOverlap(prev: VideoClip | undefined, cur: VideoClip) {
  if (!prev || !cur.transition) return 0;
  return Math.max(0, Math.min(cur.transition.duration, clipLength(prev) / 2, clipLength(cur) / 2));
}

/** 主軌磁吸排列：依序接在一起，有轉場的片段會往前和上一段重疊 */
export function layoutMain(clips: VideoClip[]): PlacedClip[] {
  let t = 0;
  return clips.map((c, index) => {
    const overlap = transitionOverlap(clips[index - 1], c);
    const start = t - overlap;
    t = start + clipLength(c);
    return { ...c, start, end: t, index, overlap };
  });
}

export function mainDuration(clips: VideoClip[]) {
  const placed = layoutMain(clips);
  return placed.length ? placed[placed.length - 1].end : 0;
}

/** 某個時間點正在畫面上的主軌片段（轉場中會有兩段，前一段在前） */
export function activeClips(placed: PlacedClip[], t: number) {
  return placed.filter((c) => t >= c.start && t < c.end).slice(0, 2);
}

export function totalDuration(d: Pick<ProjectData, 'clips' | 'audio' | 'captions'> & { stickers?: ProjectData['stickers']; overlays?: ProjectData['overlays'] }) {
  return Math.max(
    mainDuration(d.clips),
    ...d.audio.map((a) => a.start + clipLength(a)),
    ...d.captions.map((c) => c.end),
    ...(d.stickers ?? []).map((s) => s.end),
    ...(d.overlays ?? []).map((o) => o.start + clipLength(o)),
    0,
  );
}

export function clipAt(placed: PlacedClip[], t: number) {
  return placed.find((c) => t >= c.start && t < c.end) ?? null;
}

export function aspectSize(aspect: Aspect, shortSide: number) {
  if (aspect === '9:16') return { width: shortSide, height: Math.round((shortSide * 16) / 9) };
  if (aspect === '16:9') return { width: Math.round((shortSide * 16) / 9), height: shortSide };
  return { width: shortSide, height: shortSide };
}

export const defaultCaptionStyle = (): CaptionStyle => ({
  font: 'Noto Sans TC',
  size: 80,
  color: '#ffffff',
  stroke: '#1f1d2b',
  background: null,
  bold: true,
  y: 0.78,
  animation: 'pop',
});

const USER_STYLE_KEY = 'pianke.captionStyleDefault';
const STYLE_KEYS: (keyof CaptionStyle)[] = ['font', 'size', 'color', 'stroke', 'background', 'bold', 'y', 'x', 'animation', 'highlight', 'shadow', 'emphasisColor', 'lineHeight'];

const readUserStyle = (): Partial<CaptionStyle> | null => {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(USER_STYLE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return null;
    return Object.fromEntries(STYLE_KEYS.filter((k) => k in parsed).map((k) => [k, parsed[k]])) as Partial<CaptionStyle>;
  } catch {
    return null;
  }
};

/** 新增字幕時用的樣式：使用者存過預設就用他的，沒有就是內建預設（存在這台瀏覽器，不用登入帳號同步） */
export const userCaptionStyle = (): CaptionStyle => ({ ...defaultCaptionStyle(), ...readUserStyle() });
export const hasCaptionStyleDefault = () => readUserStyle() !== null;
export function saveCaptionStyleDefault(style: CaptionStyle) {
  try {
    localStorage.setItem(USER_STYLE_KEY, JSON.stringify(Object.fromEntries(STYLE_KEYS.filter((k) => style[k] !== undefined).map((k) => [k, style[k]]))));
  } catch {
    /* 無痕模式等情況存不了就算了 */
  }
}
export function clearCaptionStyleDefault() {
  try {
    localStorage.removeItem(USER_STYLE_KEY);
  } catch {
    /* 同上 */
  }
}

export function newCaption(start: number, end: number, text: string, style?: CaptionStyle): Caption {
  return { id: uid(), start, end, text, style: style ? { ...style } : userCaptionStyle() };
}

/** 由語音辨識結果建立字幕：有逐字時間就一起存（時間軸秒數），文字以逐字內容為準 */
export function captionFromWords(start: number, end: number, text: string, style: CaptionStyle | undefined, words?: CaptionWord[]): Caption {
  // 片段結尾之後才開始的字（辨識時多聽到下一段的開頭）不屬於這句；其餘的字結束時間不超過字幕結尾
  const kept = words
    ?.filter((w) => w.start < end - 0.01)
    .map((w) => ({ ...w, end: Math.max(w.start + 0.01, Math.min(w.end, end)) }));
  const c = newCaption(start, end, kept?.length ? kept.map((w) => w.text).join('') : text, style);
  return kept?.length ? { ...c, words: kept } : c;
}

/**
 * 改文字就剪影片：把選取的字（時間軸範圍）從影片剪掉，後面的畫面、字幕、聲音往前補。
 * 被剪到一部分的字幕會只留下沒被刪的字。
 */
export function cutTranscript(d: ProjectData, ranges: Range[]): ProjectData {
  const before = mainDuration(d.clips);
  const out = rippleRemove(d, ranges);
  // 原本跟影片一起結束的配樂，剪完也跟著縮短，結尾不會多出一段沒有畫面的聲音（鎖定的軌道不動）
  const after = mainDuration(out.clips);
  const audio = out.audio.map((a) => {
    if (isLocked(out, audioTrackOf(a, out.media))) return a;
    const end = a.start + clipLength(a);
    const original = d.audio.find((x) => x.id === a.id);
    const wasToEnd = original && Math.abs(original.start + clipLength(original) - before) < 0.05;
    return wasToEnd && end > after + 0.01 ? { ...a, out: a.in + (after - a.start) } : a;
  }).filter((a) => a.out - a.in > 0.05);
  return { ...out, audio };
}

// ---------- 編輯操作（皆回傳新的資料，不改動原物件） ----------

export function splitMainAt(d: ProjectData, t: number): ProjectData {
  const placed = layoutMain(d.clips);
  const hit = clipAt(placed, t);
  if (!hit || t - hit.start < MIN_CLIP || hit.end - t < MIN_CLIP) return d;
  const cut = hit.in + (t - hit.start) * hit.speed;
  const left: VideoClip = { ...strip(hit), out: cut };
  const right: VideoClip = { ...strip(hit), id: uid(), in: cut, transition: undefined };
  const clips = [...d.clips];
  clips.splice(hit.index, 1, left, right);
  return { ...d, clips };
}

/** 在範圍兩端切開主軌，只改範圍內的片段 */
export function patchRanges(d: ProjectData, ranges: Range[], patch: (c: VideoClip) => VideoClip): ProjectData {
  let x = d;
  for (const [a, b] of ranges) x = splitMainAt(splitMainAt(x, a), b);
  const ids = new Set(layoutMain(x.clips).filter((p) => ranges.some(([a, b]) => p.start >= a - 0.05 && p.end <= b + 0.05)).map((p) => p.id));
  return { ...x, clips: x.clips.map((c) => (ids.has(c.id) ? patch(c) : c)) };
}

export function splitAudioAt(d: ProjectData, id: string, t: number): ProjectData {
  const a = d.audio.find((x) => x.id === id);
  if (!a) return d;
  const end = a.start + clipLength(a);
  if (t - a.start < MIN_CLIP || end - t < MIN_CLIP) return d;
  const cut = a.in + (t - a.start);
  const left: AudioClip = { ...a, out: cut, fadeOut: 0 };
  const right: AudioClip = { ...a, id: uid(), start: t, in: cut, fadeIn: 0 };
  return { ...d, audio: d.audio.flatMap((x) => (x.id === id ? [left, right] : [x])) };
}

export function splitCaptionAt(d: ProjectData, id: string, t: number): ProjectData {
  const c = d.captions.find((x) => x.id === id);
  if (!c || t - c.start < MIN_CLIP || c.end - t < MIN_CLIP) return d;
  try {
    const pieces = splitCaptionByTime(c, t);
    return { ...d, captions: d.captions.flatMap((x) => x.id === id ? pieces : [x]) };
  } catch { return d; }
}

/** 排版後的片段還原成存檔用的片段（拿掉 start／end 等計算欄位） */
export const strip = (p: PlacedClip): VideoClip => ({
  id: p.id,
  mediaId: p.mediaId,
  in: p.in,
  out: p.out,
  speed: p.speed,
  volume: p.volume,
  transform: p.transform,
  transition: p.transition,
  filter: p.filter,
  motion: p.motion,
  beauty: p.beauty,
  denoise: p.denoise,
  vocals: p.vocals,
  keyframes: p.keyframes,
  chroma: p.chroma,
  cutout: p.cutout,
  anim: p.anim,
  voice: p.voice,
  curve: p.curve,
  reversed: p.reversed,
  mask: p.mask,
  stab: p.stab,
  cutoutFix: p.cutoutFix,
  cutoutBlur: p.cutoutBlur,
  volEnv: p.volEnv,
  timelapse: p.timelapse,
  group: p.group,
  eq: p.eq,
  comp: p.comp,
});

type Range = [number, number];

function normalize(ranges: Range[]): Range[] {
  const sorted = ranges.filter(([a, b]) => b - a > 0.001).sort((x, y) => x[0] - y[0]);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out;
}

/** 刪掉某段時間後，原本時間點 t 會移到哪裡 */
/** 剪掉 ranges 之後，原本時間 t 的新位置 */
export function remap(t: number, ranges: Range[]) {
  let shift = 0;
  for (const [a, b] of ranges) {
    if (t <= a) break;
    shift += Math.min(t, b) - a;
  }
  return t - shift;
}

/**
 * 波紋刪除：把時間軸上的多段範圍整段拿掉，後面的內容往前補。
 * 主軌片段會被切開；字幕與音訊跟著平移，讓畫面、字幕、聲音保持對齊。
 */
export function rippleRemove(d: ProjectData, input: Range[]): ProjectData {
  const ranges = normalize(input);
  if (!ranges.length) return d;

  const clips: VideoClip[] = [];
  for (const p of layoutMain(d.clips)) {
    let pieces: Range[] = [[p.start, p.end]];
    for (const [a, b] of ranges) {
      pieces = pieces.flatMap(([s, e]): Range[] => {
        if (b <= s || a >= e) return [[s, e]];
        const keep: Range[] = [];
        if (a > s) keep.push([s, a]);
        if (b < e) keep.push([b, e]);
        return keep;
      });
    }
    pieces
      .filter(([s, e]) => e - s >= 0.04)
      .forEach(([s, e], i) => {
        clips.push({
          ...strip(p),
          id: i === 0 ? p.id : uid(),
          transition: i === 0 ? p.transition : undefined,
          in: p.in + (s - p.start) * p.speed,
          out: p.in + (e - p.start) * p.speed,
        });
      });
  }

  // 鎖定的軌道不跟著移動；字幕依重疊分到的列各自獨立鎖定
  const captions = d.captions
    .map((c) => {
      if (captionLocked(d, c.id)) return c;
      const moved = { ...c, start: remap(c.start, ranges), end: remap(c.end, ranges) };
      const words = captionWords(c);
      if (!words) return c.words ? { ...moved, words: undefined } : moved;
      // 逐字時間跟著移動；整個字落在剪掉的範圍裡就拿掉，字幕文字只留剩下的字
      const kept = words.map((w) => ({ ...w, start: remap(w.start, ranges), end: remap(w.end, ranges) })).filter((w) => w.end - w.start >= 0.01);
      if (kept.length === words.length) return { ...moved, words: kept };
      if (!kept.length) return { ...moved, end: moved.start };
      return { ...moved, words: kept, text: kept.map((w) => w.text).join('') };
    })
    .filter((c) => captionLocked(d, c.id) || c.end - c.start >= 0.05);
  const audio = d.audio.map((a) => (isLocked(d, audioTrackOf(a, d.media)) ? a : { ...a, start: remap(a.start, ranges) }));
  const stickers = isLocked(d, 'sticker')
    ? (d.stickers ?? [])
    : (d.stickers ?? []).map((s) => ({ ...s, start: remap(s.start, ranges), end: remap(s.end, ranges) })).filter((s) => s.end - s.start >= 0.05);

  const overlays = isLocked(d, 'overlay') ? (d.overlays ?? []) : (d.overlays ?? []).map((o) => ({ ...o, start: remap(o.start, ranges) }));

  return { ...d, clips, captions, audio, stickers, overlays };
}

export function removeMainClip(d: ProjectData, id: string): ProjectData {
  const p = layoutMain(d.clips).find((c) => c.id === id);
  return p ? rippleRemove(d, [[p.start, p.end]]) : d;
}

/** 主軌要插在哪一個位置：中心點比 at 早的片段有幾段，就插在它們後面（拖素材到時間軸用） */
export const mainInsertIndex = (clips: VideoClip[], at: number) => layoutMain(clips).filter((c) => (c.start + c.end) / 2 < at).length;

export function moveMainClip(d: ProjectData, from: number, to: number): ProjectData {
  if (from === to) return d;
  const clips = [...d.clips];
  const [c] = clips.splice(from, 1);
  clips.splice(to, 0, c);
  return { ...d, clips };
}

/** 一次刪除多個項目：音訊與字幕直接移除，主軌片段用波紋刪除讓後面的內容補上。標記不是軌道項目，呼叫端應另外處理 */
export function removeItems(d: ProjectData, items: { type: 'clip' | 'audio' | 'caption' | 'sticker' | 'overlay' | 'marker'; id: string }[]): ProjectData {
  const ids = new Set(items.filter((i) => !isLocked(d, trackOf(i, d))).map((i) => i.id));
  const ranges = layoutMain(d.clips)
    .filter((c) => ids.has(c.id))
    .map((c): [number, number] => [c.start, c.end]);
  const rest = {
    ...d,
    audio: d.audio.filter((a) => !ids.has(a.id)),
    captions: d.captions.filter((c) => !ids.has(c.id)),
    stickers: (d.stickers ?? []).filter((s) => !ids.has(s.id)),
    overlays: (d.overlays ?? []).filter((o) => !ids.has(o.id)),
  };
  return rippleRemove(rest, ranges);
}

export type TrimSide = 'left' | 'right';
export type TrimItem = { type: 'clip' | 'audio' | 'caption' | 'sticker' | 'overlay' | 'marker'; id: string };

/**
 * 向左裁剪／向右裁剪：把項目在播放頭左邊（或右邊）的部分剪掉。
 * 沒有指定項目時，對播放頭所在的主軌片段操作；選取多個項目時，只處理播放頭有經過的項目。
 * 主軌片段用波紋刪除，後面的內容往前補；其他軌道只修改開始或結束，不移動別的東西。
 * 回傳 trimmed：實際裁剪了幾個；main：主軌被剪掉的範圍（呼叫端用來移動播放頭）。
 */
export function trimAt(d: ProjectData, items: TrimItem[], t: number, side: TrimSide): { data: ProjectData; trimmed: number; main: Range | null } {
  const placed = layoutMain(d.clips);
  const targets = items.length ? items : (() => {
    const hit = clipAt(placed, t);
    return hit ? [{ type: 'clip' as const, id: hit.id }] : [];
  })();
  const ok = (a: number, b: number) => t - a >= MIN_CLIP && b - t >= MIN_CLIP;
  let trimmed = 0;
  let out = d;

  const audio = out.audio.map((a) => {
    if (!targets.some((x) => x.type === 'audio' && x.id === a.id) || isLocked(d, audioTrackOf(a, d.media))) return a;
    const end = a.start + clipLength(a);
    if (!ok(a.start, end)) return a;
    trimmed++;
    return side === 'left' ? { ...a, start: t, in: a.in + (t - a.start), fadeIn: 0 } : { ...a, out: a.in + (t - a.start), fadeOut: 0 };
  });
  const captions = out.captions.map((c) => {
    if (!targets.some((x) => x.type === 'caption' && x.id === c.id) || captionLocked(d, c.id)) return c;
    if (!ok(c.start, c.end)) return c;
    trimmed++;
    return side === 'left' ? { ...c, start: t } : { ...c, end: t };
  });
  const stickers = out.stickers.map((st) => {
    if (!targets.some((x) => x.type === 'sticker' && x.id === st.id) || isLocked(d, 'sticker')) return st;
    if (!ok(st.start, st.end)) return st;
    trimmed++;
    return side === 'left' ? { ...st, start: t } : { ...st, end: t };
  });
  const overlays = out.overlays.map((o) => {
    if (!targets.some((x) => x.type === 'overlay' && x.id === o.id) || isLocked(d, 'overlay')) return o;
    if (!ok(o.start, overlayEnd(o))) return o;
    trimmed++;
    const cut = o.in + (t - o.start) * o.speed;
    return side === 'left' ? { ...o, start: t, in: cut } : { ...o, out: cut };
  });
  out = { ...out, audio, captions, stickers, overlays };

  // 主軌：剪掉播放頭左邊或右邊那段，後面的內容往前補
  let main: Range | null = null;
  if (!isLocked(d, 'main')) {
    const hits = placed.filter((p) => targets.some((x) => x.type === 'clip' && x.id === p.id) && ok(p.start, p.end));
    const ranges = hits.map((p): Range => (side === 'left' ? [p.start, t] : [t, p.end]));
    if (ranges.length) {
      out = rippleRemove(out, ranges);
      trimmed += ranges.length;
      main = ranges[0];
    }
  }
  return { data: trimmed ? out : d, trimmed, main };
}

export function splitStickerAt(d: ProjectData, id: string, t: number): ProjectData {
  const s = d.stickers.find((x) => x.id === id);
  if (!s || t - s.start < MIN_CLIP || s.end - t < MIN_CLIP) return d;
  return { ...d, stickers: d.stickers.flatMap((x) => (x.id === id ? [{ ...s, end: t }, { ...s, id: uid(), start: t }] : [x])) };
}

// ---------- 疊加軌（畫中畫） ----------

export const overlayEnd = (o: OverlayClip) => o.start + clipLength(o);

/** 疊加軌的層數（至少 1 層，方便放東西進來） */
export const overlayLaneCount = (overlays: OverlayClip[]) => Math.max(1, ...overlays.map((o) => o.lane + 1));

/** 找出 [start, end) 這段時間沒被佔用的最低層，佔滿就往上疊一層 */
export function freeOverlayLane(overlays: OverlayClip[], start: number, end: number, exceptId?: string) {
  for (let lane = 0; ; lane++) {
    const busy = overlays.some((o) => o.id !== exceptId && o.lane === lane && o.start < end - 0.001 && overlayEnd(o) > start + 0.001);
    if (!busy) return lane;
  }
}

export const DEFAULT_OVERLAY_TRANSFORM: ClipTransform = { x: 0, y: 0, scale: 0.5, rotation: 0, fit: 'contain' };
export const overlayTransform = (o: OverlayClip): ClipTransform => ({ ...DEFAULT_OVERLAY_TRANSFORM, ...o.transform });

export function splitOverlayAt(d: ProjectData, id: string, t: number): ProjectData {
  const o = d.overlays.find((x) => x.id === id);
  if (!o || t - o.start < MIN_CLIP || overlayEnd(o) - t < MIN_CLIP) return d;
  const cut = o.in + (t - o.start) * o.speed;
  return {
    ...d,
    overlays: d.overlays.flatMap((x) => (x.id === id ? [{ ...o, out: cut }, { ...o, id: uid(), start: t, in: cut }] : [x])),
  };
}

/** 移除空出來的層，讓層級從 0 連續往上 */
/**
 * 把疊加片段移到指定層。那層同時間已經有片段時，不重疊在一起，
 * 而是插入新的一層：往上移就放到擋住的片段上面，往下移就放到它下面。
 */
export function placeOverlayLane(overlays: OverlayClip[], id: string, lane: number, fromLane: number): OverlayClip[] {
  const o = overlays.find((x) => x.id === id);
  if (!o) return overlays;
  const target = Math.max(0, lane);
  const free = !overlays.some((x) => x.id !== id && x.lane === target && x.start < overlayEnd(o) - 0.001 && overlayEnd(x) > o.start + 0.001);
  if (free) return compactLanes(overlays.map((x) => (x.id === id ? { ...x, lane: target } : x)));
  const insert = target > fromLane ? target + 1 : target;
  return compactLanes(overlays.map((x) => (x.id === id ? { ...x, lane: insert } : x.lane >= insert ? { ...x, lane: x.lane + 1 } : x)));
}

export function compactLanes<T extends { lane: number }>(items: T[]): T[] {
  const used = [...new Set(items.map((i) => i.lane))].sort((a, b) => a - b);
  const map = new Map(used.map((lane, idx) => [lane, idx]));
  return items.map((i) => (map.get(i.lane) === i.lane ? i : { ...i, lane: map.get(i.lane)! }));
}
