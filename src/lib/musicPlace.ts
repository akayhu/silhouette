/**
 * 配樂放到音訊軌的規則（純計算）：放在哪一段、比影片短就重複、跟已有的配樂重疊怎麼辦、
 * 依歌本身的響度決定音量、換一首但保留設定，以及音樂庫的排序和篩選。
 */
import type { AudioClip, LibraryTrack } from './types';

export type MusicWhere = 'playhead' | 'start' | 'selection';
export type Range = [number, number];

export const clipLen = (a: Pick<AudioClip, 'in' | 'out' | 'speed'>) => (a.out - a.in) / (a.speed ?? 1);

/** 配樂要鋪在哪一段：播放頭到結尾、影片開頭到結尾，或選取的片段。範圍太短（沒影片）就放整首 */
export function placementRange(where: MusicWhere, ctx: { time: number; total: number; selected: Range | null; trackLen: number }): Range {
  let r: Range = where === 'start' ? [0, ctx.total] : where === 'selection' && ctx.selected ? ctx.selected : [ctx.time, ctx.total];
  if (r[1] - r[0] <= 1) r = [r[0], r[0] + ctx.trackLen];
  return r;
}

export interface MusicSpec {
  id: () => string;
  mediaId: string;
  mediaDuration: number;
  from: number;
  to: number;
  /** 第一輪從歌的哪裡開始（對齊重點特寫時不是 0）；之後重複的輪次從頭開始 */
  inOffset: number;
  /** 重複時每一輪從哪裡開始（只用歌的一段時是那一段的起點）；預設從頭 */
  loopFrom?: number;
  volume: number;
  fadeIn?: number;
  fadeOut?: number;
  speed?: number;
}

/** 把一首歌鋪滿 [from, to]：不夠長就從頭重複，只有第一段淡入、最後一段淡出 */
export function musicClips(s: MusicSpec): AudioClip[] {
  if (s.to - s.from <= 0.05 || s.mediaDuration - s.inOffset < 0.5) return [];
  const out: AudioClip[] = [];
  let at = s.from;
  let src = s.inOffset;
  while (at < s.to - 0.05 && out.length < 30) {
    const take = Math.min(s.mediaDuration - src, s.to - at);
    out.push({ id: s.id(), mediaId: s.mediaId, start: at, in: src, out: src + take, volume: s.volume, fadeIn: 0, fadeOut: 0, ...(s.speed && s.speed !== 1 ? { speed: s.speed } : {}) });
    at += take;
    src = s.loopFrom ?? 0;
  }
  const last = out[out.length - 1];
  out[0].fadeIn = s.fadeIn ?? 0.5;
  last.fadeOut = s.fadeOut ?? Math.min(2, (last.out - last.in) / 4);
  return out;
}

/** 跟 [from, to] 重疊的配樂（isMusic 由呼叫端決定哪些算配樂） */
export function overlappingIds(audio: AudioClip[], isMusic: (a: AudioClip) => boolean, from: number, to: number): string[] {
  return audio.filter((a) => isMusic(a) && a.start < to - 0.01 && a.start + clipLen(a) > from + 0.01).map((a) => a.id);
}

/** 換一首：同一首歌的所有段落（含重複的）整組換掉，保留起點、音量、速度和頭尾淡入淡出 */
export function swapMusic(audio: AudioClip[], clipId: string, next: { id: () => string; mediaId: string; mediaDuration: number; inOffset: number }): AudioClip[] | null {
  const old = audio.find((a) => a.id === clipId);
  if (!old) return null;
  const group = audio.filter((a) => a.mediaId === old.mediaId && !a.dub).sort((a, b) => a.start - b.start);
  const from = group[0].start;
  const to = Math.max(...group.map((a) => a.start + clipLen(a)));
  const last = group[group.length - 1];
  const made = musicClips({ ...next, from, to, volume: group[0].volume, fadeIn: group[0].fadeIn ?? 0, fadeOut: last.fadeOut ?? 0, speed: group[0].speed });
  if (!made.length) return null;
  const ids = new Set(group.map((a) => a.id));
  return [...audio.filter((a) => !ids.has(a.id)), ...made];
}

/** 依歌本身的響度決定加入時的音量：−16 LUFS 的歌是 50%，越吵越小聲、越輕越大聲 */
export function musicVolume(lufs: number | null | undefined): number {
  if (lufs == null || !Number.isFinite(lufs)) return 0.5;
  return Math.round(Math.max(0.15, Math.min(1, 0.5 * Math.pow(10, (-16 - lufs) / 20))) * 100) / 100;
}

const AUDIO_EXT = /\.(mp3|wav|m4a|aac|flac|ogg|oga|opus|aiff?|wma|caf|mp4|m4v|mov|webm|mkv)$/i;
/** 能當音樂上傳的檔：音訊檔，或帶聲音的影片檔；有些瀏覽器不給類型，就看副檔名 */
export function isAudioFile(f: { name: string; type: string }): boolean {
  if (f.type.startsWith('audio/') || f.type === 'video/mp4' || f.type === 'video/quicktime' || f.type === 'video/webm') return true;
  return !f.type && AUDIO_EXT.test(f.name);
}

export type SortKey = 'default' | 'bpmAsc' | 'bpmDesc' | 'length' | 'name';
export type BpmBand = 'all' | 'slow' | 'mid' | 'fast';

export const bpmBandOf = (bpm: number | null | undefined): BpmBand => (bpm == null ? 'all' : bpm < 90 ? 'slow' : bpm <= 120 ? 'mid' : 'fast');

export function filterBpm<T extends { bpm?: number | null }>(list: T[], band: BpmBand): T[] {
  return band === 'all' ? list : list.filter((t) => bpmBandOf(t.bpm) === band);
}

/** 排序：沒有 BPM 的排最後；「長度」是離影片長度最近的在前（影片還沒有內容就由短到長） */
export function sortTracks<T extends Pick<LibraryTrack, 'title' | 'duration'> & { bpm?: number | null }>(list: T[], key: SortKey, videoSec: number): T[] {
  if (key === 'default') return list;
  const out = [...list];
  const bpm = (t: T, asc: boolean) => t.bpm ?? (asc ? Infinity : -Infinity);
  if (key === 'bpmAsc') return out.sort((a, b) => bpm(a, true) - bpm(b, true));
  if (key === 'bpmDesc') return out.sort((a, b) => bpm(b, false) - bpm(a, false));
  if (key === 'name') return out.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hant', { numeric: true }));
  return out.sort((a, b) => (videoSec > 1 ? Math.abs(a.duration - videoSec) - Math.abs(b.duration - videoSec) : a.duration - b.duration));
}
