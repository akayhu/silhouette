/** 加貼紙、出場音效、組合、節拍特效 */
import { uid } from '../../lib/format';
import { beatTimes, detectBeats, projectBeatTimes } from '../../lib/beats';
import { decodeAudio } from '../../lib/media';
import { applyCombo, beatEffects, popSamples, type Combo } from '../../lib/stickerTools';
import { audioCategoryOf, totalDuration } from '../../lib/timeline';
import { dingSamples } from '../../lib/transcriptEdit';
import type { MediaItem, ScreenEffectKind, StickerItem } from '../../lib/types';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { listOwn, ownMedia } from './stickerLibrary';
import { toneMedia, withMedia } from './transcriptActions';

export type StickerSound = 'none' | 'pop' | 'ding';
const SOUND_KEY = 'silhouette.stickerSound';
export const readSound = (): StickerSound => {
  try {
    const v = localStorage.getItem(SOUND_KEY);
    return v === 'pop' || v === 'ding' ? v : 'none';
  } catch {
    return 'none';
  }
};
export const saveSound = (v: StickerSound) => {
  try {
    localStorage.setItem(SOUND_KEY, v);
  } catch {
    /* 存不了就算了 */
  }
};

/** 在這些時間點各放一聲提示音（跟貼紙分開一次復原） */
export async function addSounds(times: number[], sound: StickerSound) {
  if (sound === 'none' || !times.length || !ensureUnlocked('audio-sfx')) return;
  const tone = sound === 'pop' ? await toneMedia('啵聲', () => popSamples()) : await toneMedia('強調音', () => dingSamples());
  useEditor.getState().live((d) => ({ ...withMedia(d, tone), audio: [...d.audio, ...times.map((start) => ({ id: uid(), mediaId: tone.id, start, in: 0, out: tone.duration, volume: 0.8 }))] }));
}

export const stickerAt = (stickerId: string, start: number, over: Partial<StickerItem> = {}): StickerItem => ({ id: uid(), stickerId, start, end: start + 3, x: 0.5, y: 0.38, scale: 1, rotation: 0, opacity: 1, animation: 'pop', ...over });

export function putStickers(items: StickerItem[]) {
  if (!items.length || !ensureUnlocked('sticker')) return false;
  const { commit, select } = useEditor.getState();
  commit((d) => ({ ...d, stickers: [...d.stickers, ...items] }));
  select({ type: 'sticker', id: items[items.length - 1].id });
  return true;
}

/** 組合裡有自己上傳的貼紙時，要先把圖片放進這個專案 */
export async function putCombo(combo: Combo, at: number): Promise<boolean> {
  if (!ensureUnlocked('sticker')) return false;
  const items = applyCombo(combo, at, uid);
  const own = items.some((s) => s.mediaId) ? await listOwn() : [];
  const media: MediaItem[] = [];
  const keep: StickerItem[] = [];
  for (const item of items) {
    if (!item.mediaId) {
      keep.push(item);
      continue;
    }
    const source = own.find((o) => item.stickerId === `my:${o.id}`);
    if (!source) continue;
    const m = media.find((x) => x.id.startsWith(`stk-${source.id}-`)) ?? (await ownMedia(source));
    media.push(m);
    keep.push({ ...item, mediaId: m.id });
  }
  if (!keep.length) return false;
  useEditor.getState().commit((d) => media.reduce(withMedia, { ...d, stickers: [...d.stickers, ...keep] }));
  return true;
}

export const BUILTIN_COMBOS: Combo[] = [
  {
    id: 'builtin-subscribe',
    name: '訂閱提醒',
    items: [
      { id: 'a', stickerId: 'badge-subscribe', start: 0, end: 3, x: 0.5, y: 0.34, scale: 1.2, rotation: -6, opacity: 1, animation: 'pop' },
      { id: 'b', stickerId: 'arrow-down', start: 0.4, end: 3, x: 0.5, y: 0.52, scale: 0.8, rotation: 0, opacity: 1, animation: 'bounce' },
    ],
  },
];

/** 重新鋪節拍特效：先拿掉上次自動加的。找不到節拍回傳 null */
/** 專案裡配樂的拍點；找不到音樂或抓不到節拍回傳 null */
export async function loadBeats(): Promise<number[] | null> {
  const d = useEditor.getState().data;
  let beats = projectBeatTimes(d);
  if (!beats.length) {
    const music = d.audio
      .filter((a) => audioCategoryOf(d.media.find((m) => m.id === a.mediaId)) === 'music')
      .sort((a, b) => b.out - b.in - (a.out - a.in))[0];
    const media = music && d.media.find((m) => m.id === music.mediaId);
    if (!media) return null;
    const buf = await decodeAudio(media.url);
    const beat = media.beat ?? detectBeats(buf.getChannelData(0), buf.sampleRate, media.bpm);
    if (!beat) return null;
    beats = beatTimes(music, beat);
  }
  return beats;
}

export async function applyBeatEffects(kind: ScreenEffectKind, every: number): Promise<number | null> {
  const d = useEditor.getState().data;
  const beats = await loadBeats();
  if (!beats) return null;
  if (!ensureUnlocked('sticker')) return 0;
  const items = beatEffects(beats, every, kind, totalDuration({ ...d, stickers: [] }), uid);
  useEditor.getState().commit((x) => ({ ...x, stickers: [...x.stickers.filter((s) => s.effect?.auto !== 'beat'), ...items] }));
  return items.length;
}

export const clearBeatEffects = () => useEditor.getState().commit((d) => ({ ...d, stickers: d.stickers.filter((s) => s.effect?.auto !== 'beat') }));
