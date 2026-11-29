/**
 * 自己的模板：把目前專案的字幕樣式、圖卡、圖形／貼紙／特效、配樂、背景存起來，套到別的影片上。
 * 只存設定，不存影片和上傳的檔案；配樂只記內建音樂庫的曲目。存在這台瀏覽器。
 */
import { uid } from './format';
import { audioCategoryOf, isLocked, totalDuration } from './timeline';
import type { ClipFilter } from './filters';
import type { AudioClip, Backdrop, Caption, CaptionStyle, MediaItem, ProjectData, StickerItem } from './types';

/** 出現時間記相對位置：貼著開頭、貼著結尾，或整支影片 */
export type Anchor = { at: 'start' | 'end'; offset: number; length: number } | { at: 'full' };

export interface UserTemplate {
  id: string;
  name: string;
  captionStyle?: CaptionStyle;
  cards: { caption: Omit<Caption, 'id' | 'start' | 'end' | 'words'>; anchor: Anchor }[];
  stickers: { item: Omit<StickerItem, 'id' | 'start' | 'end'>; anchor: Anchor }[];
  music?: { media: Pick<MediaItem, 'name' | 'url' | 'duration' | 'peaks' | 'bpm'>; volume: number; fadeIn: number; fadeOut: number };
  backdrop?: Backdrop;
  filter?: ClipFilter;
}

export function anchorOf(start: number, end: number, duration: number): Anchor {
  if (duration > 0 && end - start >= duration * 0.8) return { at: 'full' };
  // 結尾離片尾比開頭離片頭近，就當作片尾的東西
  if (duration - end < start) return { at: 'end', offset: Math.max(0, duration - end), length: end - start };
  return { at: 'start', offset: start, length: end - start };
}

export function placeAt(anchor: Anchor, duration: number): { start: number; end: number } {
  if (anchor.at === 'full') return { start: 0, end: duration };
  const length = Math.min(anchor.length, duration);
  const raw = anchor.at === 'start' ? anchor.offset : duration - anchor.offset - length;
  const start = Math.max(0, Math.min(raw, duration - length));
  return { start, end: start + length };
}

const isLibrary = (m: MediaItem | undefined): m is MediaItem => !!m && m.origin === 'library' && audioCategoryOf(m) === 'music';

export function captureTemplate(d: ProjectData, name: string): UserTemplate {
  const duration = totalDuration(d);
  const speech = d.captions.find((c) => !c.role);
  const musicClip = d.audio.find((a) => isLibrary(d.media.find((m) => m.id === a.mediaId)));
  const media = d.media.find((m) => m.id === musicClip?.mediaId);
  return {
    id: uid(),
    name: name.trim().slice(0, 30) || '我的模板',
    captionStyle: speech?.style,
    cards: d.captions
      .filter((c) => c.role === 'card')
      .map(({ id: _, start, end, words: __, ...caption }) => ({ caption, anchor: anchorOf(start, end, duration) })),
    stickers: d.stickers.map(({ id: _, start, end, ...item }) => ({ item, anchor: anchorOf(start, end, duration) })),
    music: musicClip && media
      ? { media: { name: media.name, url: media.url, duration: media.duration, peaks: media.peaks, bpm: media.bpm }, volume: musicClip.volume, fadeIn: musicClip.fadeIn ?? 0, fadeOut: musicClip.fadeOut ?? 0 }
      : undefined,
    backdrop: d.backdrop,
    filter: d.clips[0]?.filter,
  };
}

/** 這個模板上次套用加進來的東西（重套時先移除，不會越疊越多） */
const MARK = 'tpl-';

export function applyTemplate(d: ProjectData, t: UserTemplate): ProjectData {
  const duration = totalDuration({ ...d, captions: d.captions.filter((c) => !c.id.startsWith(MARK)), audio: d.audio.filter((a) => !a.id.startsWith(MARK)), stickers: d.stickers.filter((s) => !s.id.startsWith(MARK)) });
  if (!duration) return d;
  let { captions, stickers, audio, media, clips } = d;
  if (t.captionStyle && !isLocked(d, 'caption')) captions = captions.map((c) => (c.role ? c : { ...c, style: t.captionStyle! }));
  if (!isLocked(d, 'caption')) {
    captions = [
      ...captions.filter((c) => !c.id.startsWith(MARK)),
      ...t.cards.map(({ caption, anchor }) => ({ ...caption, id: MARK + uid(), ...placeAt(anchor, duration) })),
    ].sort((a, b) => a.start - b.start);
  }
  if (!isLocked(d, 'sticker')) {
    stickers = [...stickers.filter((s) => !s.id.startsWith(MARK)), ...t.stickers.map(({ item, anchor }) => ({ ...item, id: MARK + uid(), ...placeAt(anchor, duration) }))];
  }
  if (t.music && !isLocked(d, 'audio-music')) {
    const existing = media.find((m) => m.url === t.music!.media.url);
    const item: MediaItem = existing ?? { id: uid(), kind: 'audio', origin: 'library', ...t.music.media };
    if (!existing) media = [...media, item];
    const length = Math.min(item.duration, duration);
    const clip: AudioClip = { id: MARK + uid(), mediaId: item.id, start: 0, in: 0, out: length, volume: t.music.volume, fadeIn: t.music.fadeIn, fadeOut: t.music.fadeOut };
    // 換掉原本的背景音樂，免得兩首一起響
    audio = [...audio.filter((a) => !a.id.startsWith(MARK) && !isLibrary(media.find((m) => m.id === a.mediaId))), clip];
  }
  if (t.filter && !isLocked(d, 'main')) clips = clips.map((c) => ({ ...c, filter: t.filter }));
  return { ...d, captions, stickers, audio, media, clips, backdrop: t.backdrop ?? d.backdrop };
}

const KEY = 'pianke.userTemplates';
export const MAX_TEMPLATES = 20;

export function loadTemplates(): UserTemplate[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as UserTemplate[];
    return Array.isArray(list) ? list.filter((t) => t && typeof t.id === 'string' && Array.isArray(t.cards) && Array.isArray(t.stickers)) : [];
  } catch {
    return [];
  }
}

/** 存不下（空間不足、無痕模式）回傳 false */
export function saveTemplates(list: UserTemplate[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_TEMPLATES)));
    return true;
  } catch {
    return false;
  }
}
