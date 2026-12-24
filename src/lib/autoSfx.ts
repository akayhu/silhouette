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
export const CAPTION_SFX = 'sfx-swoosh-soft';
export const HIGHLIGHT_SFX = 'sfx-boing';
/** 講話的時候音效再小聲到這個比例 */
export const SPEECH_DUCK = 0.65;
/** 同一時間附近只留一個音效，避免疊在一起 */
const MIN_GAP = 0.6;

export const sfxIdForTransition = (type: string | undefined, map?: Record<string, string>) => (type && map?.[type]) || (BY_TRANSITION[type as TransitionType] ?? FALLBACK);

export interface AutoSfxOptions {
  transitions: boolean;
  stickers: boolean;
  /** 字幕出現（相隔夠久的才配）、重點特寫 */
  captions?: boolean;
  highlights?: boolean;
}
export interface AutoSfxExtra {
  /** 轉場種類 → 指定的音效 id */
  map?: Record<string, string>;
  /** 自動音效的基本音量 */
  volume?: number;
  /** 講話的時候自動再小聲 */
  duck?: boolean;
  /** 轉場音效提前幾秒 */
  lead?: number;
  /** 重點特寫的時間點（由呼叫端從主軌算出） */
  highlights?: number[];
}

export interface AutoSfxSettings extends Required<Pick<AutoSfxOptions, 'transitions' | 'stickers' | 'captions' | 'highlights'>> {
  map: Record<string, string>;
  volume: number;
  duck: boolean;
  lead: number;
}
export const DEFAULT_AUTO: AutoSfxSettings = { transitions: true, stickers: true, captions: false, highlights: false, map: {}, volume: AUTO_SFX_VOLUME, duck: true, lead: 0.15 };
const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb);
/** 讀回來的設定：壞值換預設、音效 id 只收 sfx- 開頭的短字串 */
export function cleanAutoSettings(raw: unknown): AutoSfxSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const map: Record<string, string> = {};
  if (r.map && typeof r.map === 'object') for (const [k, v] of Object.entries(r.map as Record<string, unknown>)) if (/^[a-zA-Z0-9]{1,24}$/.test(k) && typeof v === 'string' && /^sfx-[a-z0-9-]{1,40}$/.test(v)) map[k] = v;
  const b = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
  return {
    transitions: b(r.transitions, true), stickers: b(r.stickers, true), captions: b(r.captions, false), highlights: b(r.highlights, false),
    map, volume: Math.round(num(r.volume, 0.1, 1, AUTO_SFX_VOLUME) * 100) / 100, duck: b(r.duck, true), lead: Math.round(num(r.lead, 0, 0.5, 0.15) * 100) / 100,
  };
}

const speechAt = (d: Pick<ProjectData, 'captions'>, t: number) => (d.captions ?? []).some((c) => !c.role && c.start <= t && c.end > t);

/** 手動調過（位置或音量不一樣了）或釘住的自動音效，重配時保留 */
export const isTuned = (a: AudioClip): boolean => a.role === 'auto' && !!a.auto && (!!a.auto.pin || Math.abs(a.start - a.auto.start0) > 0.01 || Math.abs(a.volume - a.auto.vol0) > 0.01 || !!a.fadeIn || !!a.fadeOut || (a.speed ?? 1) !== 1);

const PRIORITY = { transition: 0, highlight: 1, sticker: 2, caption: 3 } as const;
const KIND_LABEL = { transition: '轉場', highlight: '重點特寫', sticker: '貼紙', caption: '字幕' } as const;

/** 回傳加好音效的專案資料和加了幾個；找不到音效庫曲目的略過。先前自動加的會先清掉（手動調過或釘住的留下），重按不會越疊越多 */
export function applyAutoSfx(
  d: ProjectData,
  library: LibraryTrack[],
  opts: AutoSfxOptions,
  junctions: { time: number; type: string }[],
  extra: AutoSfxExtra = {},
): { data: ProjectData; added: number; kept: number } {
  const lead = extra.lead ?? 0.15;
  const base = extra.volume ?? AUTO_SFX_VOLUME;
  const points: { id: string; t: number; kind: keyof typeof PRIORITY; label: string }[] = [];
  if (opts.transitions) for (const j of junctions) points.push({ id: sfxIdForTransition(j.type, extra.map), t: Math.max(0, j.time - lead), kind: 'transition', label: `轉場（${Math.round(j.time * 10) / 10} 秒）` });
  if (opts.highlights) for (const h of extra.highlights ?? []) points.push({ id: HIGHLIGHT_SFX, t: h, kind: 'highlight', label: `重點特寫（${Math.round(h * 10) / 10} 秒）` });
  // 貼紙：只有圖片貼紙和圖形（特效、波形、音量表是持續整段的，不配音）
  if (opts.stickers) for (const s of d.stickers) if (!s.effect && !s.viz && !s.meter) points.push({ id: STICKER_SFX, t: s.start, kind: 'sticker', label: `貼紙（${Math.round(s.start * 10) / 10} 秒）` });
  if (opts.captions) {
    let last = -Infinity;
    for (const c of [...(d.captions ?? [])].filter((x) => !x.role && x.text.trim()).sort((a, b) => a.start - b.start)) {
      if (c.start - last < 3) continue;
      last = c.start;
      points.push({ id: CAPTION_SFX, t: c.start, kind: 'caption', label: `字幕「${[...c.text.trim()].slice(0, 6).join('')}」` });
    }
  }
  // 重疊時依「轉場 > 重點特寫 > 貼紙 > 字幕」留，同類的留先出現的
  points.sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.t - b.t);

  const keptTuned = d.audio.filter((a) => isTuned(a));
  const kept = d.audio.filter((a) => a.role !== 'auto' || isTuned(a));
  let media = d.media;
  const placed: number[] = keptTuned.map((a) => a.start);
  const added: (AudioClip & { _t: number })[] = [];
  const mediaFor = (t: LibraryTrack): MediaItem => {
    const found = media.find((m) => m.url === t.url);
    if (found) return found;
    const m: MediaItem = { id: uid(), name: t.title, kind: 'audio', url: t.url, duration: t.duration, origin: 'library' };
    media = [...media, m];
    return m;
  };
  for (const { id, t, kind, label } of points) {
    const fx = library.find((x) => x.id === id);
    if (!fx || placed.some((p) => Math.abs(p - t) < MIN_GAP)) continue;
    const m = mediaFor(fx);
    const vol = Math.round(base * (extra.duck !== false && speechAt(d, t) ? SPEECH_DUCK : 1) * 100) / 100;
    added.push({ id: uid(), mediaId: m.id, start: t, in: 0, out: fx.duration, volume: vol, role: 'auto', auto: { kind, label, start0: t, vol0: vol }, _t: t });
    placed.push(t);
  }
  added.sort((a, b) => a._t - b._t);
  const clean = added.map(({ _t, ...rest }) => rest);
  return { data: { ...d, media, audio: [...kept, ...clean] }, added: clean.length, kept: keptTuned.length };
}

/** 清掉自動加的音效（釘住或手動調過的也清，這是使用者主動按的） */
export const removeAutoSfx = (d: ProjectData): ProjectData => ({ ...d, audio: d.audio.filter((a) => a.role !== 'auto') });

export interface AutoSfxRow {
  id: string;
  start: number;
  kind: string;
  label: string;
  mediaId: string;
  volume: number;
  pinned: boolean;
  tuned: boolean;
}
/** 自動加的每一個音效，依時間排好，給面板列出 */
export function autoSfxList(d: Pick<ProjectData, 'audio'>): AutoSfxRow[] {
  return d.audio
    .filter((a) => a.role === 'auto')
    .map((a) => ({ id: a.id, start: a.start, kind: a.auto ? KIND_LABEL[a.auto.kind] : '音效', label: a.auto?.label ?? '音效', mediaId: a.mediaId, volume: a.volume, pinned: !!a.auto?.pin, tuned: isTuned(a) }))
    .sort((x, y) => x.start - y.start);
}
export const removeAutoOne = (d: ProjectData, id: string): ProjectData => ({ ...d, audio: d.audio.filter((a) => a.id !== id) });
export const pinAuto = (d: ProjectData, id: string, pin: boolean): ProjectData => ({
  ...d,
  audio: d.audio.map((a) => (a.id === id && a.auto ? { ...a, auto: { ...a.auto, pin } } : a)),
});
/** 把某一個自動音效換成音效庫的另一個（位置與音量不變，並記為手動換過所以重配時保留） */
export function swapAutoSfx(d: ProjectData, id: string, track: LibraryTrack): ProjectData {
  const old = d.audio.find((a) => a.id === id);
  if (!old) return d;
  let media = d.media;
  let m = media.find((x) => x.url === track.url);
  if (!m) {
    m = { id: uid(), name: track.title, kind: 'audio', url: track.url, duration: track.duration, origin: 'library' };
    media = [...media, m];
  }
  return { ...d, media, audio: d.audio.map((a) => (a.id === id ? { ...a, mediaId: m!.id, out: track.duration, auto: a.auto ? { ...a.auto, pin: true } : a.auto } : a)) };
}

export interface SfxWarnings {
  /** 兩秒內塞了超過三個音效的位置數 */
  dense: number;
  /** 音量不比同時間的配樂小的自動音效數 */
  loud: number;
  texts: string[];
}
/** 音效用量檢查：太密、跟配樂一樣大聲 */
export function sfxWarnings(d: Pick<ProjectData, 'audio'>, isMusic: (a: AudioClip) => boolean): SfxWarnings {
  const autos = d.audio.filter((a) => a.role === 'auto').sort((x, y) => x.start - y.start);
  let dense = 0;
  for (let i = 0; i + 3 < autos.length; i++) if (autos[i + 3].start - autos[i].start < 2) (dense++, (i += 3));
  const music = d.audio.filter(isMusic);
  const loud = autos.filter((a) => music.some((m) => m.start <= a.start && m.start + (m.out - m.in) / (m.speed ?? 1) > a.start && a.volume >= m.volume)).length;
  const texts: string[] = [];
  if (dense) texts.push(`有 ${dense} 處兩秒內擠了 4 個以上的音效，聽起來會很吵，可以關掉字幕或貼紙的音效`);
  if (loud) texts.push(`有 ${loud} 個音效的音量不比同時的配樂小，容易蓋過配樂`);
  return { dense, loud, texts };
}
/** 把自動音效整體調小（不動手動調過的） */
export const quieterAuto = (d: ProjectData, factor = 0.7): ProjectData => ({
  ...d,
  audio: d.audio.map((a) => (a.role === 'auto' && !isTuned(a) ? { ...a, volume: Math.max(0.05, Math.round(a.volume * factor * 100) / 100), auto: a.auto ? { ...a.auto, vol0: Math.max(0.05, Math.round(a.volume * factor * 100) / 100) } : a.auto } : a)),
});

export interface SfxAddOpts {
  volMode: 'auto' | 'custom';
  volume: number;
  /** 比播放頭提早幾秒，讓聲音貼著畫面切點 */
  lead: number;
}
export const DEFAULT_SFX_ADD: SfxAddOpts = { volMode: 'auto', volume: 0.8, lead: 0 };
export function cleanSfxAdd(raw: unknown): SfxAddOpts {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { volMode: r.volMode === 'custom' ? 'custom' : 'auto', volume: Math.round(num(r.volume, 0.05, 1, 0.8) * 100) / 100, lead: Math.round(num(r.lead, 0, 0.5, 0) * 100) / 100 };
}
/** 單個音效加入時的音量與起點：自動時，播放頭那一刻有人講話就小聲一點 */
export function sfxAddPlan(o: SfxAddOpts, d: Pick<ProjectData, 'captions'>, time: number): { volume: number; start: number } {
  const volume = o.volMode === 'custom' ? o.volume : speechAt(d, time) ? Math.round(SPEECH_DUCK * 100) / 100 : 1;
  return { volume, start: Math.max(0, time - o.lead) };
}
