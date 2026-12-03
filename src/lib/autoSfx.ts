/** 一鍵為轉場和貼紙配音效：每種轉場對應一個合適的音效，貼紙出現時配「啵」一聲 */
import { uid } from './format.ts';
import type { AudioClip, LibraryTrack, MediaItem, ProjectData, TransitionType } from './types.ts';

const BY_TRANSITION: Partial<Record<TransitionType, string>> = {
  fade: 'sfx-swoosh-soft', dip: 'sfx-swoosh-soft', flash: 'sfx-camera-ready', shutter: 'sfx-shutter',
  slideLeft: 'sfx-swipe', slideRight: 'sfx-swipe', slideUp: 'sfx-swipe', slideDown: 'sfx-swipe',
  zoom: 'sfx-zoom-blur', blur: 'sfx-zoom-blur', circle: 'sfx-pop', iris: 'sfx-pop',
  wipe: 'sfx-whoosh', wipeUp: 'sfx-whoosh', softWipe: 'sfx-whoosh', doubleWipe: 'sfx-whoosh', diagonal: 'sfx-whoosh',
  spin: 'sfx-whip-pan', rotate3d: 'sfx-whip-pan', flipCard: 'sfx-pageturn',
  pixelate: 'sfx-glitch', mosaic: 'sfx-glitch', glitch: 'sfx-glitch',
  mirrorSplit: 'sfx-slidein', doors: 'sfx-slidein', ripple: 'sfx-water-drop', stretch: 'sfx-boing', bounceUp: 'sfx-boing',
};
const FALLBACK = 'sfx-whoosh';
export const STICKER_SFX = 'sfx-pop';
export const AUTO_SFX_VOLUME = 0.7;
/** 同一時間附近只留一個音效，避免疊在一起 */
const MIN_GAP = 0.6;

export const sfxIdForTransition = (type: string | undefined) => BY_TRANSITION[type as TransitionType] ?? FALLBACK;

export interface AutoSfxOptions {
  transitions: boolean;
  stickers: boolean;
}

/** 回傳加好音效的專案資料和加了幾個；找不到音效庫曲目的略過。先前自動加的會先清掉，重按不會越疊越多 */
export function applyAutoSfx(
  d: ProjectData,
  library: LibraryTrack[],
  opts: AutoSfxOptions,
  junctions: { time: number; type: string }[],
): { data: ProjectData; added: number } {
  const points: { id: string; t: number }[] = [];
  if (opts.transitions) for (const j of junctions) points.push({ id: sfxIdForTransition(j.type), t: Math.max(0, j.time - 0.15) });
  // 貼紙：只有圖片貼紙和圖形（特效、波形、音量表是持續整段的，不配音）
  if (opts.stickers) for (const s of d.stickers) if (!s.effect && !s.viz && !s.meter) points.push({ id: STICKER_SFX, t: s.start });
  points.sort((a, b) => a.t - b.t);

  const kept = d.audio.filter((a) => a.role !== 'auto');
  let media = d.media;
  const placed: number[] = [];
  const added: AudioClip[] = [];
  const mediaFor = (t: LibraryTrack): MediaItem => {
    const found = media.find((m) => m.url === t.url);
    if (found) return found;
    const m: MediaItem = { id: uid(), name: t.title, kind: 'audio', url: t.url, duration: t.duration, origin: 'library' };
    media = [...media, m];
    return m;
  };
  for (const { id, t } of points) {
    const fx = library.find((x) => x.id === id);
    if (!fx || placed.some((p) => Math.abs(p - t) < MIN_GAP)) continue;
    const m = mediaFor(fx);
    added.push({ id: uid(), mediaId: m.id, start: t, in: 0, out: fx.duration, volume: AUTO_SFX_VOLUME, role: 'auto' });
    placed.push(t);
  }
  return { data: { ...d, media, audio: [...kept, ...added] }, added: added.length };
}

/** 清掉自動加的音效 */
export const removeAutoSfx = (d: ProjectData): ProjectData => ({ ...d, audio: d.audio.filter((a) => a.role !== 'auto') });
