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
  /** 管理用的資料：建立、最近使用、次數、釘選（舊的模板沒有這些） */
  createdAt?: number;
  usedAt?: number;
  uses?: number;
  pinned?: boolean;
}

/** 存、套用時可以分開選的項目 */
export type TemplatePart = 'caption' | 'cards' | 'stickers' | 'music' | 'filter' | 'backdrop';
export const ALL_TEMPLATE_PARTS: Record<TemplatePart, boolean> = { caption: true, cards: true, stickers: true, music: true, filter: true, backdrop: true };
export const PART_NAMES: Record<TemplatePart, string> = { caption: '字幕樣式', cards: '圖卡', stickers: '貼紙／圖形／特效', music: '配樂', filter: '濾鏡', backdrop: '背景' };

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

export function captureTemplate(d: ProjectData, name: string, parts: Record<TemplatePart, boolean> = ALL_TEMPLATE_PARTS): UserTemplate {
  const duration = totalDuration(d);
  const speech = d.captions.find((c) => !c.role);
  const musicClip = d.audio.find((a) => isLibrary(d.media.find((m) => m.id === a.mediaId)));
  const media = d.media.find((m) => m.id === musicClip?.mediaId);
  const t: UserTemplate = {
    id: uid(),
    createdAt: Date.now(),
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
  // 沒勾的項目不存
  if (!parts.caption) t.captionStyle = undefined;
  if (!parts.cards) t.cards = [];
  if (!parts.stickers) t.stickers = [];
  if (!parts.music) t.music = undefined;
  if (!parts.filter) t.filter = undefined;
  if (!parts.backdrop) t.backdrop = undefined;
  return t;
}

/** 這個模板上次套用加進來的東西（重套時先移除，不會越疊越多） */
const MARK = 'tpl-';

export function applyTemplate(d: ProjectData, t: UserTemplate, parts: Record<TemplatePart, boolean> = ALL_TEMPLATE_PARTS): ProjectData {
  const duration = totalDuration({ ...d, captions: d.captions.filter((c) => !c.id.startsWith(MARK)), audio: d.audio.filter((a) => !a.id.startsWith(MARK)), stickers: d.stickers.filter((s) => !s.id.startsWith(MARK)) });
  if (!duration) return d;
  let { captions, stickers, audio, media, clips } = d;
  if (parts.caption && t.captionStyle && !isLocked(d, 'caption')) captions = captions.map((c) => (c.role ? c : { ...c, style: t.captionStyle! }));
  if (parts.cards && !isLocked(d, 'caption')) {
    captions = [
      ...captions.filter((c) => !c.id.startsWith(MARK)),
      ...t.cards.map(({ caption, anchor }) => ({ ...caption, id: MARK + uid(), ...placeAt(anchor, duration) })),
    ].sort((a, b) => a.start - b.start);
  }
  if (parts.stickers && !isLocked(d, 'sticker')) {
    stickers = [...stickers.filter((s) => !s.id.startsWith(MARK)), ...t.stickers.map(({ item, anchor }) => ({ ...item, id: MARK + uid(), ...placeAt(anchor, duration) }))];
  }
  if (parts.music && t.music && !isLocked(d, 'audio-music')) {
    const existing = media.find((m) => m.url === t.music!.media.url);
    const item: MediaItem = existing ?? { id: uid(), kind: 'audio', origin: 'library', ...t.music.media };
    if (!existing) media = [...media, item];
    const length = Math.min(item.duration, duration);
    const clip: AudioClip = { id: MARK + uid(), mediaId: item.id, start: 0, in: 0, out: length, volume: t.music.volume, fadeIn: t.music.fadeIn, fadeOut: t.music.fadeOut };
    // 換掉原本的背景音樂，免得兩首一起響
    audio = [...audio.filter((a) => !a.id.startsWith(MARK) && !isLibrary(media.find((m) => m.id === a.mediaId))), clip];
  }
  if (parts.filter && t.filter && !isLocked(d, 'main')) clips = clips.map((c) => ({ ...c, filter: t.filter }));
  return { ...d, captions, stickers, audio, media, clips, backdrop: parts.backdrop ? t.backdrop ?? d.backdrop : d.backdrop };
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

export interface TemplateImpact {
  /** 字幕樣式會被換掉的句數 */
  captions: number;
  cards: number;
  stickers: number;
  music: boolean;
  /** 濾鏡會被換掉的片段數 */
  clips: number;
  backdrop: boolean;
  /** 因為軌道鎖定而不會動的項目 */
  locked: string[];
}
/** 套用前先算會改到什麼（跟 applyTemplate 同一套判斷） */
export function templateImpact(d: ProjectData, t: UserTemplate, parts: Record<TemplatePart, boolean>): TemplateImpact {
  const locked: string[] = [];
  const check = (track: 'caption' | 'sticker' | 'audio-music' | 'main', label: string) => {
    if (!isLocked(d, track)) return true;
    locked.push(label);
    return false;
  };
  const cap = parts.caption && !!t.captionStyle && check('caption', '字幕樣式');
  const cards = parts.cards && t.cards.length > 0 && check('caption', '圖卡');
  const stk = parts.stickers && t.stickers.length > 0 && check('sticker', '貼紙');
  const mus = parts.music && !!t.music && check('audio-music', '配樂');
  const fil = parts.filter && !!t.filter && check('main', '濾鏡');
  return {
    captions: cap ? d.captions.filter((c) => !c.role).length : 0,
    cards: cards ? t.cards.length : 0,
    stickers: stk ? t.stickers.length : 0,
    music: mus,
    clips: fil ? d.clips.length : 0,
    backdrop: parts.backdrop && !!t.backdrop,
    locked,
  };
}
